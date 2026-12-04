import { evaluateRoll } from './dice-engine.js';

export const chatLimit = 150;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const rollAudiences = ['public', 'gm', 'blind', 'self'];
const textAudiences = ['public', 'whisper'];
const randomWord = new Uint32Array(1);

export function makeChatEntry(input, author, canWhisper) {
  const { id, kind, audience } = input ?? {};
  if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid chat entry.');
  const entry = { id, kind, audience, authorId: author.id, authorName: author.name, at: Date.now() };
  if (kind === 'text' && textAudiences.includes(audience)) {
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > 2000) throw new Error('Enter a message of up to 2,000 characters.');
    if (audience === 'public') return { ...entry, text };
    if (typeof input.recipient !== 'string' || !canWhisper(input.recipient)) throw new Error('Choose an available whisper recipient.');
    return { ...entry, text, recipient: input.recipient };
  }
  if (kind === 'roll' && rollAudiences.includes(audience) && typeof input.expression === 'string') {
    const result = evaluateRoll(input.expression, {
      mode: input.mode, random: () => crypto.getRandomValues(randomWord)[0] / 4294967296,
    });
    const label = typeof input.label === 'string' ? input.label.trim().slice(0, 140) : '';
    return { ...entry, result, label };
  }
  throw new Error('Choose a valid chat or roll mode.');
}

export function chatForViewer(entries = [], viewerId) {
  return entries.flatMap((entry) => {
    const own = viewerId === entry.authorId;
    if (entry.audience === 'public'
      || (entry.audience === 'whisper' && (own || viewerId === entry.recipient))
      || (entry.audience === 'self' && own)
      || (entry.audience === 'gm' && (own || viewerId === 'gm'))
      || (entry.audience === 'blind' && viewerId === 'gm')) return [entry];
    if (own && entry.audience === 'blind') {
      const { id, kind, at, authorName, audience } = entry;
      return [{ id, kind, at, authorName, audience, hidden: true }];
    }
    return [];
  });
}
