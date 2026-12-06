import { currentPlaybackTime, defaultJukebox } from '../supabase/functions/tablewild-live/jukebox-data.js';

const $ = (id) => document.getElementById(id);

export function setupJukebox({ isGM, onChange, getPreferences = () => ({}) }) {
  const audio = $('jukebox-audio');
  const list = $('jukebox-list');
  const enable = $('jukebox-enable');
  const error = $('jukebox-error');
  const volume = $('jukebox-volume');
  const volumeKey = `tablewild-audio-volume-${isGM ? 'gm' : 'player'}`;
  let state = defaultJukebox;
  let enabled = isGM;
  let requestedSource = '';
  let playingRequest = null;
  let previousRows = '';

  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
  }

  function setVolume(value) {
    audio.volume = value / 100;
    volume.value = value;
    $('jukebox-volume-label').textContent = value + '%';
  }

  try {
    const saved = localStorage.getItem(volumeKey);
    if (saved !== null && Number.isFinite(Number(saved))) setVolume(Math.max(0, Math.min(100, Number(saved))));
    else setVolume(65);
  } catch {
    setVolume(65);
  }
  volume.addEventListener('input', () => {
    setVolume(volume.valueAsNumber);
    try { localStorage.setItem(volumeKey, volume.value); } catch {}
  });

  function syncAudio() {
    const { playback, loop } = state;
    const personal = getPreferences();
    audio.muted = personal.muteJukebox === true || (personal.mutedTracks ?? []).includes(playback?.id);
    const track = state.tracks.find(({ id }) => id === playback?.id);
    const source = enabled ? track?.url ?? '' : '';
    if (source !== requestedSource) {
      requestedSource = source;
      playingRequest = null;
      showError();
      if (source) audio.src = source;
      else {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
    }
    if (!source || !playback) return;
    audio.loop = loop;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      const time = currentPlaybackTime(playback);
      const target = loop ? time % audio.duration : Math.min(time, audio.duration);
      const tolerance = playback.startedAt === null ? .08 : .7;
      if (Math.abs(audio.currentTime - target) > tolerance) audio.currentTime = target;
    }
    if (playback.startedAt === null) {
      audio.pause();
    } else if (audio.paused && !audio.ended && !playingRequest) {
      const attempt = audio.play();
      playingRequest = attempt;
      attempt.catch((failure) => {
        if (playingRequest !== attempt || failure.name === 'AbortError') return;
        if (failure.name === 'NotAllowedError') {
          enabled = false;
          enable.hidden = false;
        } else {
          showError('This URL could not play. Use a direct link to a browser-supported audio file.');
        }
      }).finally(() => {
        if (playingRequest === attempt) playingRequest = null;
      });
    }
  }

  function selectedTrack() {
    return state.tracks.find((item) => item.id === state.playback?.id);
  }

  function start(id) {
    showError();
    const current = state.playback?.id === id ? state.playback : null;
    const offset = current?.startedAt === null ? current.offset : 0;
    enabled = true;
    onChange({ ...state, playback: { id, offset, startedAt: Date.now() } });
  }

  function next() {
    const index = state.tracks.findIndex((item) => item.id === state.playback?.id);
    const track = state.tracks[index + 1];
    if (track) start(track.id);
    else onChange({ ...state, playback: null });
  }

  function render(nextState) {
    state = nextState;
    const { tracks, playback, loop } = state;
    const track = selectedTrack();
    $('jukebox-track').textContent = track?.title ?? 'Nothing playing';
    $('jukebox-state').textContent = playback ? playback.startedAt === null ? 'Paused' : 'Playing' : '';
    enable.hidden = enabled;
    if (isGM) {
      $('jukebox-play').textContent = playback?.startedAt != null ? 'Pause' : 'Play';
      $('jukebox-play').disabled = !tracks.length;
      $('jukebox-stop').disabled = !playback;
      $('jukebox-next').disabled = !tracks.length || tracks.at(-1)?.id === playback?.id;
      $('jukebox-loop').setAttribute('aria-pressed', String(loop));
      const rowsKey = JSON.stringify([tracks, playback?.id]);
      if (rowsKey !== previousRows) {
        previousRows = rowsKey;
        list.replaceChildren(...tracks.map((item) => {
          const row = document.createElement('li');
          const play = document.createElement('button');
          play.type = 'button';
          play.className = 'button compact jukebox-track-button';
          play.textContent = item.title;
          play.setAttribute('aria-label', 'Play ' + item.title);
          play.setAttribute('aria-pressed', String(item.id === playback?.id));
          play.addEventListener('click', () => start(item.id));
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'button compact quiet';
          remove.textContent = 'Remove';
          remove.setAttribute('aria-label', 'Remove ' + item.title);
          remove.addEventListener('click', () => onChange({
            ...state, tracks: state.tracks.filter(({ id }) => id !== item.id),
            playback: item.id === state.playback?.id ? null : state.playback,
          }));
          row.append(play, remove);
          return row;
        }));
      }
    }
    syncAudio();
  }

  enable.addEventListener('click', () => {
    enabled = true;
    enable.hidden = true;
    syncAudio();
  });
  audio.addEventListener('loadedmetadata', syncAudio);
  audio.addEventListener('error', () => {
    if (requestedSource) showError('The audio file could not be loaded.');
  });
  audio.addEventListener('ended', () => {
    if (isGM && state.playback?.startedAt != null && !state.loop) next();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncAudio();
  });
  $('jukebox-play').addEventListener('click', () => {
    const track = selectedTrack() ?? state.tracks[0];
    if (!isGM || !track) return;
    if (state.playback?.startedAt != null) {
      const time = Number.isFinite(audio.duration) && state.loop ? audio.currentTime : currentPlaybackTime(state.playback);
      onChange({ ...state, playback: { id: track.id, offset: Math.min(86400, time), startedAt: null } });
    } else start(track.id);
  });
  $('jukebox-stop').addEventListener('click', () => { if (isGM) onChange({ ...state, playback: null }); });
  $('jukebox-next').addEventListener('click', () => { if (isGM) next(); });
  $('jukebox-loop').addEventListener('click', () => { if (isGM) onChange({ ...state, loop: !state.loop }); });
  $('jukebox-add').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!isGM) return;
    try {
      const track = { id: crypto.randomUUID(), title: $('jukebox-title').value, url: $('jukebox-url').value.trim() };
      onChange({ ...state, tracks: [...state.tracks, track] });
      event.target.reset();
      showError();
    } catch (failure) {
      showError(failure.message);
    }
  });
  return { render, refreshPreferences: syncAudio };
}
