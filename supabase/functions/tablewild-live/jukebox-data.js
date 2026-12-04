const trackId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const defaultJukebox = Object.freeze({ tracks: [], playback: null, loop: false });

function audioUrl(value) {
  if (typeof value !== 'string' || value.length > 1600) throw new Error('Enter a direct audio URL.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Enter a direct audio URL.'); }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password) throw new Error('Use a direct HTTPS audio URL.');
  return url.href;
}

export function parseJukebox(input = defaultJukebox) {
  if (!input || !Array.isArray(input.tracks) || input.tracks.length > 50 || typeof input.loop !== 'boolean') {
    throw new Error('The jukebox can hold up to 50 tracks.');
  }
  const ids = new Set();
  const tracks = input.tracks.map((track) => {
    const { id, title, url } = track ?? {};
    if (typeof id !== 'string' || !trackId.test(id) || ids.has(id) || typeof title !== 'string' || !title.trim() || title.length > 80) {
      throw new Error('Each jukebox track needs a title of up to 80 characters.');
    }
    ids.add(id);
    return { id, title: title.trim(), url: audioUrl(url) };
  });
  const playback = input.playback ?? null;
  if (!playback) return { tracks, loop: input.loop, playback: null };
  const { id, offset, startedAt } = playback;
  if (!ids.has(id) || !Number.isFinite(offset) || offset < 0 || offset > 86400
    || (startedAt !== null && (!Number.isSafeInteger(startedAt) || startedAt < 0))) {
    throw new Error('The jukebox playback state is invalid.');
  }
  return { tracks, loop: input.loop, playback: { id, offset, startedAt } };
}

export function currentPlaybackTime(playback, now = Date.now()) {
  return playback.offset + (playback.startedAt === null ? 0 : Math.max(0, now - playback.startedAt) / 1000);
}

export function jukeboxForPlayer(jukebox = defaultJukebox) {
  return { ...jukebox, tracks: jukebox.tracks.filter(({ id }) => id === jukebox.playback?.id) };
}
