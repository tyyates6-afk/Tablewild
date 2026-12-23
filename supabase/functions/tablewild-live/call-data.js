const sessionPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
const participantLimit = 8;
const presenceLifetime = 90000;

export function parseDiscordVoiceUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return null;
  let url;
  try { url = new URL(value.trim()); }
  catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname === 'discord.com') {
    const channel = /^\/channels\/\d{17,20}\/\d{17,20}\/?$/.exec(url.pathname);
    if (channel) return `https://discord.com${channel[0].replace(/\/$/, '')}`;
  }
  const invite = url.hostname === 'discord.gg' ? /^\/([a-z0-9_-]{1,100})\/?$/i.exec(url.pathname)
    : url.hostname === 'discord.com' ? /^\/invite\/([a-z0-9_-]{1,100})\/?$/i.exec(url.pathname) : null;
  return invite ? `https://discord.gg/${invite[1]}` : null;
}

export function callSessionId(value) {
  return typeof value === 'string' && sessionPattern.test(value);
}

function activeCall(value, now) {
  const people = (value?.people ?? []).filter(({ seen }) => now - seen < presenceLifetime);
  const activeIds = new Set(people.map(({ id }) => id));
  const descriptions = (value?.descriptions ?? []).filter(({ from, to }) => activeIds.has(from) && activeIds.has(to));
  return { people, descriptions };
}

export function callView(value, actor, session, now = Date.now()) {
  const { people, descriptions } = activeCall(value, now);
  if (!people.some(({ id, owner }) => id === session && owner === actor.id)) return null;
  return {
    participants: people.map(({ id, name, video }) => ({ id, name, video })),
    descriptions: descriptions.filter(({ to }) => to === session).map(({ from, description }) => ({ from, description })),
  };
}

export function changeCall(value, actor, input, now = Date.now()) {
  if (!callSessionId(input?.session)) return { error: 'Invalid call session.', status: 400 };
  const { session, kind } = input;
  const call = activeCall(value, now);
  const current = call.people.find(({ owner }) => owner === actor.id);

  if (kind === 'join') {
    if (!current && call.people.length >= participantLimit) return { error: 'This call has room for eight people.', status: 409 };
    if (current && current.id !== session) {
      call.people = call.people.filter(({ id }) => id !== current.id);
      call.descriptions = call.descriptions.filter(({ from, to }) => from !== current.id && to !== current.id);
    }
    if (call.people.some(({ id, owner }) => id === session && owner !== actor.id)) {
      return { error: 'That call session is already in use.', status: 409 };
    }
    if (current?.id === session) current.seen = now;
    else call.people.push({ id: session, owner: actor.id, name: actor.name, seen: now,
      video: typeof input.video === 'boolean' ? input.video : undefined });
    return { call };
  }

  if (current?.id !== session) {
    return kind === 'leave' ? {} : { error: 'Your table call session ended. Join again to reconnect.', status: 410 };
  }
  if (kind === 'leave') {
    call.people = call.people.filter(({ id }) => id !== session);
    call.descriptions = call.descriptions.filter(({ from, to }) => from !== session && to !== session);
    return { call };
  }
  if (kind === 'heartbeat') {
    current.seen = now;
    if (typeof input.video === 'boolean') current.video = input.video;
    return { call };
  }
  if (kind !== 'description') return { error: 'Invalid call action.', status: 400 };
  const { to, description } = input;
  if (!callSessionId(to) || !call.people.some(({ id }) => id === to && id !== session)) {
    return { error: 'That participant left the call.', status: 404 };
  }
  const expectedType = session < to ? 'offer' : 'answer';
  if (description?.type !== expectedType || typeof description.sdp !== 'string' ||
    description.sdp.length > 20000 || !description.sdp.startsWith('v=0')) {
    return { error: 'Invalid call connection description.', status: 400 };
  }
  if (expectedType === 'answer' && !call.descriptions.some(({ to: target, from }) => target === session && from === to)) {
    return { error: 'The call offer is no longer available.', status: 409 };
  }
  call.descriptions = call.descriptions.filter(({ from, to: target }) => from !== session || target !== to);
  call.descriptions.push({ from: session, to, description: { type: expectedType, sdp: description.sdp } });
  return { call };
}

export function removeCallParticipant(value, owner, now) {
  if (!value) return value;
  const call = activeCall(value, now);
  const participant = call.people.find(person => person.owner === owner);
  return participant ? changeCall(call, { id: owner }, { session: participant.id, kind: 'leave' }, now).call : call;
}
