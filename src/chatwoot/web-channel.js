// 21-dic: Mia también atiende el buzón del sitio web (CHATWOOT_WEB_INBOX_IDS) y vende ahí completo.
// En la web no hay número de WhatsApp ni plantillas de Twilio: los textos se adaptan y las plantillas
// se mandan como mensaje normal (el widget no tiene ventana de 24 h).

export const webInboxIds = config => (config?.chatwoot?.webInboxIds || []).map(Number).filter(Boolean);
export const isWebInbox = (config, inboxId) => webInboxIds(config).includes(Number(inboxId));
export const isMiaInbox = (config, inboxId) => Number(inboxId) === Number(config?.chatwoot?.inboxId) || isWebInbox(config, inboxId);
export const miaInboxIds = config => [Number(config?.chatwoot?.inboxId), ...webInboxIds(config)].filter(Boolean);

const RULES = [
  [/\bEste número(?: de WhatsApp)? no recibe llamadas, pero\b/g, "Por este chat no podemos llamarte, pero"],
  [/\beste número de WhatsApp no recibe llamadas\b/gi, "por este chat no podemos llamarte"],
  [/\by te marcamos a este número\b/g, "y me dejas tu número a 10 dígitos para marcarte"],
  [/\b(te (?:marcamos|marque|marca|llamamos|llame|llamará|llama|va a llamar|vamos a llamar|podemos marcar|podemos llamar)) a este número\b/gi, "$1 al número que me compartas"],
  [/\bal número que me compartas y ya le dejo\b/g, "al número que me compartiste y ya le dejo"],
  [/\b(escribir(?:nos|me)|escríbenos|escríbeme) a este número\b/gi, "$1 por aquí"],
  [/\bpor este WhatsApp\b/gi, "por este chat"],
  [/\bpor WhatsApp\b/g, "por este chat"],
  [/\beste WhatsApp\b/gi, "este chat"],
  [/\beste número\b/gi, "este chat"],
];

export function webAdapt(text) {
  let out = String(text ?? "");
  for (const [re, to] of RULES) out = out.replace(re, to);
  return out;
}

// Envuelve el cliente de Chatwoot: en conversaciones web adapta los textos públicos y cambia plantillas por texto.
export function installWebChannel(chatwoot, { isWeb }) {
  const sendMessage = chatwoot.sendMessage.bind(chatwoot);
  const sendTemplate = chatwoot.sendTemplate?.bind(chatwoot);
  chatwoot.sendMessage = (id, text, priv, ...rest) => sendMessage(id, !priv && isWeb(id) ? webAdapt(text) : text, priv, ...rest);
  if (sendTemplate) chatwoot.sendTemplate = (id, template, ...rest) => isWeb(id) ? sendMessage(id, webAdapt(template?.content || "")) : sendTemplate(id, template, ...rest);
  return chatwoot;
}
