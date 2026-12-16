import { evaluateRoll, normalizePlayerColor } from './dice-engine.js';

export const chatLimit = 150;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const rollAudiences = ['public', 'gm', 'blind', 'self'];
const textAudiences = ['public', 'whisper'];
const randomWord = new Uint32Array(1);
export const chatReactions = { like: ['👍', 'Like'], heart: ['❤️', 'Love'], laugh: ['😄', 'Laugh'], dice: ['🎲', 'Dice'] };

export function chatSpeaker(characters, characterId, viewer) {
  if (typeof characterId !== 'string' || !uuid.test(characterId) || !viewer) return '';
  const character = (characters ?? []).find(({ id, ownerId }) => id === characterId && (viewer === 'gm' || ownerId === viewer));
  return character?.fields?.name ?? '';
}

export function makeChatEntry(input, author, { canWhisper = () => false, allowSpeaker = () => '', handouts = [] } = {}) {
  const { id, kind, audience } = input ?? {};
  if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid chat entry.');
  const entry = { id, kind, audience, authorId: author.id, authorName: author.name, at: Date.now() };
  if (kind === 'handout') {
    if (author.id !== 'gm') throw new Error('Only the GM can post handouts to chat.');
    const { handoutId } = input;
    if (audience !== 'public' || typeof handoutId !== 'string' || !uuid.test(handoutId)
      || !handouts.some(({ id, shared }) => id === handoutId && shared === true)) {
      throw new Error('Share this handout before posting it to chat.');
    }
    // Older clients can display the generic message without reading the link.
    return { ...entry, kind: 'text', text: 'Shared a handout.', handoutId };
  }
  if (['text', 'emote'].includes(kind) && textAudiences.includes(audience)) {
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > 2000) throw new Error('Enter a message of up to 2,000 characters.');
    const speakerName = input.speaker ? allowSpeaker(input.speaker) : '';
    if (input.speaker && !speakerName) throw new Error('Choose a character assigned to you.');
    const message = { ...entry, text, ...(speakerName && { speakerName }) };
    if (audience === 'public') return message;
    if (typeof input.recipient !== 'string' || !canWhisper(input.recipient)) throw new Error('Choose an available whisper recipient.');
    return { ...message, recipient: input.recipient };
  }
  if (kind === 'roll' && rollAudiences.includes(audience) && typeof input.expression === 'string') {
    const result = evaluateRoll(input.expression, {
      mode: input.mode, random: () => crypto.getRandomValues(randomWord)[0] / 4294967296,
    });
    const color = normalizePlayerColor(author.color) ?? normalizePlayerColor(input.diceColor);
    if (color) result.color = color;
    const label = typeof input.label === 'string' ? input.label.trim().slice(0, 140) : '';
    return { ...entry, result, label };
  }
  throw new Error('Choose a valid chat or roll mode.');
}

function canReadEntry(entry, viewerId) {
  const own = viewerId === entry.authorId;
  return entry.audience === 'public'
    || (entry.audience === 'whisper' && (own || viewerId === entry.recipient))
    || (entry.audience === 'self' && own)
    || (entry.audience === 'gm' && (own || viewerId === 'gm'))
    || (entry.audience === 'blind' && viewerId === 'gm');
}

export function latestVisibleRollId(entries, viewerId) {
  return (entries ?? []).findLast((entry) => entry.kind === 'roll' && !entry.hidden
    && canReadEntry(entry, viewerId))?.id ?? null;
}

export function applyChatReaction(entries, input, viewerId) {
  const { entryId, reaction, active } = input ?? {};
  if (typeof entryId !== 'string' || !uuid.test(entryId) || typeof reaction !== 'string'
    || !Object.hasOwn(chatReactions, reaction) || typeof active !== 'boolean') {
    throw new Error('Choose a valid chat reaction.');
  }
  const index = entries.findIndex(({ id }) => id === entryId);
  const entry = entries[index];
  if (!entry || !viewerId || !canReadEntry(entry, viewerId)) return null;
  const people = entry.reactions?.[reaction] ?? [];
  if (people.includes(viewerId) === active) return { entries, entry, changed: false };
  if (active && people.length >= 250) throw new Error('That reaction has reached the room limit.');
  const next = { ...entry, reactions: { ...entry.reactions, [reaction]: active ? [...people, viewerId] : people.filter((id) => id !== viewerId) } };
  const updated = [...entries];
  updated[index] = next;
  return { entries: updated, entry: next, changed: true };
}

export function chatForViewer(entries = [], viewerId) {
  return entries.flatMap((entry) => {
    const own = viewerId === entry.authorId;
    if (canReadEntry(entry, viewerId)) {
      const { reactions, ...message } = entry;
      if (message.action && viewerId !== 'gm') {
        const { applied, sceneId, mapVersion, ...action } = message.action;
        message.action = action;
      }
      if (!reactions) return [message];
      const summary = Object.entries(reactions).filter(([, people]) => people.length).map(([name, people]) =>
        [name, { count: people.length, active: people.includes(viewerId) }]);
      return [{ ...message, reactions: Object.fromEntries(summary) }];
    }
    if (own && entry.audience === 'blind') {
      const { id, kind, at, authorName, audience } = entry;
      return [{ id, kind, at, authorName, audience, hidden: true }];
    }
    return [];
  });
}
