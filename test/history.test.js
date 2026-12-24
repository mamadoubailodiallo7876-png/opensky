const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  HistoryStore,
  sanitizeHistory,
  isClearHistoryCommand,
} = require("../app/history");
const { CustomGateway } = require("../app/vercel");
const LocalVision = require("../app/local-vision");
const { conversation } = require("../app/conversation");
const { setOption } = require("../app/options");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-history-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup(Client, request, extra = {}) {
  const answers = [];
  const errors = [];
  const client = new Client(
    "",
    {
      baseUrl: "https://gateway.example.com/v1",
      model: "sample:vision",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      observe: async () => "",
      act: async () => {},
      done: (text) => answers.push(text),
      error: (text) => errors.push(text),
      ...extra,
    },
    request,
  );
  return { client, answers, errors };
}

test("HistoryStore persists sanitized messages across instances and respects caps", (t) => {
  const file = path.join(tempDir(t), "nested", "conversation-history.json");
  const store = new HistoryStore(file, { maxMessages: 4, maxChars: 12 });
  assert.deepEqual(store.get(), []);
  assert.equal(store.count(), 0);

  store.replace([
    { role: "system", content: "ignored" },
    { role: "user", content: "   " },
    { role: "user", content: "first message that is too long", image: "x" },
    { role: "assistant", content: "reply one" },
    { role: "user", content: "second" },
    { role: "assistant", content: "reply two" },
    { role: "user", content: "third" },
  ]);

  const reloaded = new HistoryStore(file, { maxMessages: 4, maxChars: 12 });
  assert.equal(reloaded.count(), 4);
  assert.deepEqual(reloaded.get(), [
    { role: "assistant", content: "reply one" },
    { role: "user", content: "second" },
    { role: "assistant", content: "reply two" },
    { role: "user", content: "third" },
  ]);

  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(raw.version, 1);
  assert.deepEqual(Object.keys(raw.messages[0]), ["role", "content"]);

  reloaded.append("fourth", "reply four");
  const afterAppend = new HistoryStore(file, { maxMessages: 4, maxChars: 12 });
  assert.deepEqual(afterAppend.get(), [
    { role: "assistant", content: "reply two" },
    { role: "user", content: "third" },
    { role: "user", content: "fourth" },
    { role: "assistant", content: "reply four" },
  ]);

  const longClean = sanitizeHistory(
    [{ role: "user", content: "0123456789abcdef" }],
    { maxChars: 10 },
  );
  assert.deepEqual(longClean, [{ role: "user", content: "0123456789" }]);

  afterAppend.clear();
  assert.equal(afterAppend.count(), 0);
  assert.equal(fs.existsSync(file), false);
});

test("HistoryStore ignores corrupt or unexpected files", (t) => {
  const file = path.join(tempDir(t), "conversation-history.json");
  fs.writeFileSync(file, "{not valid json");
  assert.deepEqual(new HistoryStore(file).get(), []);
  fs.writeFileSync(file, JSON.stringify({ version: 99, messages: [] }));
  assert.deepEqual(new HistoryStore(file).get(), []);
});

test("isClearHistoryCommand matches explicit English and French requests only", () => {
  for (const text of [
    "clear history",
    "Reset conversation history.",
    "forget memory!",
    "new conversation",
    "Effacer l'historique",
    "effacer l’historique de conversation.",
    "Réinitialiser la mémoire",
    "oublier la conversation",
    "Nouvelle conversation",
  ])
    assert.equal(isClearHistoryCommand(text), true, text);

  for (const text of [
    "",
    null,
    "scroll down",
    "clear the search box",
    "open conversation",
    "what did I just ask?",
    "please click clear history button",
  ])
    assert.equal(isClearHistoryCommand(text), false, String(text));
});

test("ChatCompletions keeps persisted history across close() and restores it in a new session", async (t) => {
  const file = path.join(tempDir(t), "conversation-history.json");
  const store = new HistoryStore(file);
  const requests = [];
  const reply = (content) =>
    Response.json({ choices: [{ message: { content } }] });

  const first = setup(
    CustomGateway,
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return reply("The train is faster.");
    },
    {
      initialHistory: store.get(),
      historyLimit: store.maxMessages,
      onHistory: (entries) => store.replace(entries),
    },
  );
  await first.client.ask("Compare a ferry and a train.");
  assert.deepEqual(first.errors, []);
  first.client.close();
  assert.equal(store.count(), 2);

  const reopened = new HistoryStore(file);
  const second = setup(
    CustomGateway,
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return reply("You asked to compare a ferry and a train.");
    },
    {
      initialHistory: reopened.get(),
      historyLimit: reopened.maxMessages,
      onHistory: (entries) => reopened.replace(entries),
    },
  );
  await second.client.ask("What did I just ask?");
  assert.deepEqual(second.errors, []);
  assert.deepEqual(requests[1].messages.slice(1), [
    { role: "user", content: "Compare a ferry and a train." },
    { role: "assistant", content: "The train is faster." },
    { role: "user", content: "What did I just ask?" },
  ]);
  assert.equal(reopened.count(), 4);
});

test("LocalVision persists history across close() and restores it in a new session", async (t) => {
  const file = path.join(tempDir(t), "conversation-history.json");
  const store = new HistoryStore(file);
  const bodies = [];

  const mock = (content) => async (url, options) => {
    if (url.endsWith("/api/show"))
      return Response.json({ capabilities: ["vision"] });
    bodies.push(JSON.parse(options.body));
    return Response.json({ done: true, message: { content } });
  };

  const first = setup(
    LocalVision,
    mock(JSON.stringify({ answer: "Blue is selected.", steps: [] })),
    {
      provider: "ollama",
      initialHistory: store.get(),
      historyLimit: store.maxMessages,
      onHistory: (entries) => store.replace(entries),
    },
  );
  await first.client.ask("Which color is selected?");
  assert.deepEqual(first.errors, []);
  first.client.close();
  assert.equal(store.count(), 2);

  const reopened = new HistoryStore(file);
  const second = setup(LocalVision, mock("You asked about the color."), {
    provider: "ollama",
    initialHistory: reopened.get(),
    historyLimit: reopened.maxMessages,
    onHistory: (entries) => reopened.replace(entries),
  });
  await second.client.ask("What did I just ask?");
  assert.deepEqual(second.errors, []);
  assert.deepEqual(bodies[1].messages.slice(1), [
    { role: "user", content: "Which color is selected?" },
    { role: "assistant", content: "Blue is selected." },
    { role: "user", content: "What did I just ask?" },
  ]);
  assert.equal(reopened.count(), 4);
});

test("persistHistory option accepts only booleans", () => {
  assert.equal(setOption({}, "persistHistory", false).persistHistory, false);
  assert.equal(setOption({}, "persistHistory", true).persistHistory, true);
  assert.throws(() => setOption({}, "persistHistory", "yes"));
  assert.throws(() => setOption({}, "persistHistory", 1));
});

test("conversation recognizes French follow-up cues without catching visual or action requests", () => {
  const history = [
    { role: "user", content: "Compare un ferry et un train." },
    { role: "assistant", content: "Le train est plus rapide." },
  ];
  for (const text of [
    "Est-ce que tu te souviens de nos conversations ?",
    "De quoi on parlait ?",
    "Qu'est-ce que j'ai demandé ?",
    "Peux-tu résumer notre conversation ?",
  ]) {
    const result = conversation(text, history, "");
    assert.ok(Array.isArray(result), text);
    assert.deepEqual(result.slice(1), [
      ...history,
      { role: "user", content: text },
    ]);
  }
  for (const text of [
    "Qu'est-ce que j'ai demandé ? Ouvre la calculatrice",
    "Tu te souviens du bouton sur cet écran ?",
    "De quoi on parlait ? Clique sur Envoyer",
  ]) {
    assert.equal(conversation(text, history, ""), undefined, text);
  }
});
