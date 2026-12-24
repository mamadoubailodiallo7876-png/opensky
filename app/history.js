const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const DEFAULT_MAX_MESSAGES = 20;
const DEFAULT_MAX_CHARS = 8000;
const VALID_ROLES = new Set(["user", "assistant"]);

const clearPatterns = [
  /^(?:clear|reset|forget|delete)\s+(?:conversation\s+)?(?:history|memory)$/,
  /^(?:new|reset|forget|clear)\s+conversation$/,
  /^(?:effacer|vider|réinitialiser|reinitialiser|supprimer|oublier)\s+(?:l[' ]historique(?:\s+de\s+conversation)?|la\s+m[eé]moire|la\s+conversation)$/,
  /^nouvelle\s+conversation$/,
];

function sanitizeHistory(
  entries,
  { maxMessages = DEFAULT_MAX_MESSAGES, maxChars = DEFAULT_MAX_CHARS } = {},
) {
  if (!Array.isArray(entries)) return [];
  const clean = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    if (!VALID_ROLES.has(entry.role)) continue;
    if (typeof entry.content !== "string") continue;
    const content = entry.content.trim().slice(0, maxChars);
    if (!content) continue;
    clean.push({ role: entry.role, content });
  }
  return clean.slice(-maxMessages);
}

function isClearHistoryCommand(text) {
  if (typeof text !== "string") return false;
  const normalized = text
    .trim()
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ");
  return clearPatterns.some((pattern) => pattern.test(normalized));
}

class HistoryStore {
  constructor(
    file,
    { maxMessages = DEFAULT_MAX_MESSAGES, maxChars = DEFAULT_MAX_CHARS } = {},
  ) {
    this.file = file;
    this.maxMessages = maxMessages;
    this.maxChars = maxChars;
    this.messages = this.load();
  }
  load() {
    if (!this.file || !fs.existsSync(this.file)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const entries = Array.isArray(parsed)
        ? parsed
        : parsed?.version === 1
          ? parsed.messages
          : [];
      return sanitizeHistory(entries, {
        maxMessages: this.maxMessages,
        maxChars: this.maxChars,
      });
    } catch {
      return [];
    }
  }
  get() {
    return this.messages.map(({ role, content }) => ({ role, content }));
  }
  count() {
    return this.messages.length;
  }
  replace(entries) {
    this.messages = sanitizeHistory(entries, {
      maxMessages: this.maxMessages,
      maxChars: this.maxChars,
    });
    this.save();
    return this.get();
  }
  append(userText, assistantText) {
    return this.replace([
      ...this.messages,
      { role: "user", content: userText },
      { role: "assistant", content: assistantText },
    ]);
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const data = JSON.stringify({ version: 1, messages: this.messages });
    const staged = this.file + "." + randomUUID();
    const fd = fs.openSync(staged, "wx", 0o600);
    try {
      try {
        fs.writeFileSync(fd, data);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(staged, this.file);
    } catch (error) {
      fs.rmSync(staged, { force: true });
      throw error;
    }
  }
  clear() {
    this.messages = [];
    if (this.file) fs.rmSync(this.file, { force: true });
  }
}

module.exports = {
  HistoryStore,
  sanitizeHistory,
  isClearHistoryCommand,
  DEFAULT_MAX_MESSAGES,
  DEFAULT_MAX_CHARS,
};
