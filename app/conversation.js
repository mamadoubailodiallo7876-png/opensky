// A new desktop frame can drown out a correction to the previous answer.
// Recognize only explicit conversation cues. An ambiguous follow-up, a visual
// question or a request to act still goes through the normal desktop path.
const followUps = [
  /^(?:what|which (?:one|option|name)) did (?:i|you|we) (?:just |originally )?(?:say|ask|mean|mention|choose|pick|recommend|call|decide|discuss)\b/,
  /^what (?:was|were) (?:my|your|our) (?:last|previous|original|first) (?:answer|question|message|choice)\b/,
  /^(?:what were we (?:talking about|discussing)|do you remember what (?:i|we) (?:said|asked|discussed))\b/,
  /^(?:can you )?(?:repeat|rephrase|explain|summarize) (?:that answer|your (?:last |previous )?(?:answer|reply)|our conversation)\b/,
  /^(?:(?:no|actually|sorry)[, ]+)?(?:i (?:meant|was (?:asking|talking) about|had that backwards)|that(?:'s| is) not what i (?:meant|asked)|you misunderstood (?:me|my question))\b/,
  /^why (?:did you |do you (?:keep )?)(?:misunderstand|misread) (?:me|my question)\b/,
  /^(?:qu'est-ce que |que )(?:j'ai|tu as|on a|nous avons) (?:juste |tout juste )?(?:dit|demand[eé]|voulu dire|mentionn[eé]|choisi|recommand[eé]|d[eé]cid[eé])(?=$|[^\p{L}\p{N}_])/u,
  /^(?:qu'est-ce que )?je viens de (?:dire|demander)(?=$|[^\p{L}\p{N}_])/u,
  /^(?:quelle|quelles) (?:[eé]tait|[eé]taient) (?:ma|ta|notre|mes|tes|nos) (?:derni[eè]re|pr[eé]c[eé]dente|premi[eè]re)s? (?:r[eé]ponse|question|message|choix)s?(?=$|[^\p{L}\p{N}_])/u,
  /^(?:de quoi (?:on parlait|parlions-nous|avons-nous parl[eé]|on a parl[eé])|(?:est-ce que )?tu te souviens (?:de (?:ce que j'ai|ce qu'on a|nos conversations|notre conversation|ma question)|que ))/u,
  /^(?:(?:peux-tu|tu peux|pourrais-tu) )?(?:r[eé]p[eé]ter|reformuler|expliquer|r[eé]sumer) (?:cette r[eé]ponse|ta (?:derni[eè]re |pr[eé]c[eé]dente )?r[eé]ponse|notre conversation|nos [eé]changes)(?=$|[^\p{L}\p{N}_])/u,
  /^(?:(?:non|en fait|d[eé]sol[eé])[, ]+)?(?:je voulais dire|ce n'est pas ce que je voulais dire|tu m'as mal compris)(?=$|[^\p{L}\p{N}_])/u,
];
const visual =
  /(?:^|[^\p{L}\p{N}_])(?:screen|screenshot|display|visible|selected|highlighted|window|tab|page|link|button|dialog|menu|field|panel|cursor|icon|sidebar|error|heading|document|image|on the (?:left|right)|écran|capture|fenêtre|onglet|bouton|champ|curseur|icône|barre|erreur|titre|à gauche|à droite)(?=$|[^\p{L}\p{N}_])/u;
const action =
  /(?:^|[^\p{L}\p{N}_])(?:click|press|select|open|close|launch|switch|scroll|type|copy|paste|move|drag|search|show|point|read|send|save|delete|run|play|do it|do that|try again|go to|bring up|navigate|take me|fill in|clique|cliquer|appuie|appuyer|sélectionne|sélectionner|ouvre|ouvrir|ferme|fermer|lance|lancer|défile|défiler|tape|taper|écris|écrire|copie|copier|colle|coller|montre|montrer|pointe|pointer|lis|lire|envoie|envoyer|enregistre|enregistrer|supprime|supprimer)(?=$|[^\p{L}\p{N}_])/u;

function conversation(text, history, preferences) {
  if (typeof text !== "string" || !history.length) return;
  const question = text
    .trim()
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/\s+/g, " ");
  if (
    visual.test(question) ||
    action.test(question) ||
    !followUps.some((pattern) => pattern.test(question))
  )
    return;
  return [
    {
      role: "system",
      content: [
        "Answer briefly from the conversation. Use the user's latest correction to resolve references, even if it contradicts an earlier answer. If the conversation does not say, ask for clarification. No current screen or desktop actions are available for this reply.",
        preferences,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    ...history,
    { role: "user", content: text },
  ];
}
module.exports = { conversation };
