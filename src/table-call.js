import { liveApi } from './live.js';
import { parseDiscordVoiceUrl } from '../supabase/functions/tablewild-live/call-data.js';

const heartbeatInterval = 20000;
const pollInterval = 2200;
const iceServers = [{ urls: 'stun:stun.cloudflare.com:3478' }];

async function localDescription(connection) {
  await connection.setLocalDescription();
  if (connection.iceGatheringState !== 'complete') {
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        connection.removeEventListener('icegatheringstatechange', check);
        resolve();
      };
      const check = () => { if (connection.iceGatheringState === 'complete') done(); };
      const timer = setTimeout(done, 5500);
      connection.addEventListener('icegatheringstatechange', check);
    });
  }
  return connection.localDescription?.toJSON();
}

export function setupTableCall(panel, { saveDiscordVoice } = {}) {
  const join = panel.querySelector('#call-join');
  const discordJoin = panel.querySelector('#call-discord-join');
  const discordSettings = panel.querySelector('#call-discord-settings');
  const discordInput = panel.querySelector('#call-discord-url');
  const discordSave = panel.querySelector('#call-discord-save');
  const discordStatus = panel.querySelector('#call-discord-status');
  const leave = panel.querySelector('#call-leave');
  const microphone = panel.querySelector('#call-microphone');
  const camera = panel.querySelector('#call-camera');
  const play = panel.querySelector('#call-play');
  const status = panel.querySelector('#call-status');
  const people = panel.querySelector('#call-participants');
  const preview = panel.querySelector('#call-preview');
  const tab = document.getElementById('call-tab');
  const supported = typeof RTCPeerConnection === 'function';
  let room = null;
  let canJoin = false;
  let current = null;
  let message = '';
  let discordVoiceUrl = null;

  function render() {
    const joined = Boolean(current?.ready);
    const available = Boolean(room && canJoin && supported);
    join.hidden = joined;
    join.disabled = !available || Boolean(current);
    leave.hidden = !current;
    microphone.hidden = camera.hidden = !joined;
    microphone.disabled = !navigator.mediaDevices?.getUserMedia || Boolean(current?.pending.has('audio'));
    camera.disabled = !navigator.mediaDevices?.getUserMedia || Boolean(current?.pending.has('video'));
    const audioOn = Boolean(current?.tracks.audio);
    const videoOn = Boolean(current?.tracks.video);
    microphone.textContent = audioOn ? 'Mute mic' : 'Unmute mic';
    camera.textContent = videoOn ? 'Turn off camera' : 'Turn on camera';
    microphone.setAttribute('aria-pressed', String(audioOn));
    camera.setAttribute('aria-pressed', String(videoOn));
    tab.dataset.callActive = String(joined);
    tab.title = joined ? 'Call (connected)' : 'Call';
    tab.setAttribute('aria-label', tab.title);
    const text = message || (joined ? 'In the table call.' : current ? 'Joining the table call…'
      : !room ? 'Start or join a live room to use the built-in call.'
        : !canJoin ? 'The built-in call requires a named player invite.'
          : !supported ? 'This browser does not support table calls.' : 'Your mic and camera start off in the built-in call.');
    if (status.textContent !== text) status.textContent = text;
  }

  function closePeer(session, id) {
    const peer = session.peers.get(id);
    if (!peer) return;
    session.peers.delete(id);
    peer.connection.close();
    peer.video.srcObject = null;
    peer.item.remove();
  }

  function closeCall(text = '', notify = true) {
    const session = current;
    current = null;
    if (session) {
      clearTimeout(session.timer);
      for (const id of session.peers.keys()) closePeer(session, id);
      for (const track of Object.values(session.tracks)) track?.stop();
      if (notify && session.ready) void liveApi.updateCall(session.room, session.id, { kind: 'leave' }).catch(() => {});
    }
    preview.srcObject = null;
    preview.hidden = true;
    play.hidden = true;
    message = text;
    render();
  }

  async function attachTracks(session, connection) {
    await Promise.all(connection.getTransceivers().map(({ receiver, sender }) =>
      sender.replaceTrack(session.tracks[receiver.track.kind])));
  }

  async function sendDescription(session, peer) {
    const description = await localDescription(peer.connection);
    if (!description || current !== session || session.peers.get(peer.id) !== peer) return;
    const send = session.outgoing.then(async () => {
      if (current !== session || session.peers.get(peer.id) !== peer) return;
      await liveApi.updateCall(session.room, session.id, { kind: 'description', to: peer.id, description });
    });
    session.outgoing = send.catch(() => {});
    await send;
  }

  function connectionError(session, peer) {
    if (current !== session || session.peers.get(peer.id) !== peer) return;
    peer.state.textContent = 'Connection failed';
    message = 'A direct connection failed. Leave and join again to retry.';
    render();
  }

  function createPeer(session, { id, name }) {
    const connection = new RTCPeerConnection({ iceServers });
    const stream = new MediaStream();
    const item = document.createElement('li');
    const caption = document.createElement('strong');
    const state = document.createElement('span');
    const video = document.createElement('video');
    caption.textContent = name;
    state.textContent = 'Connecting…';
    video.autoplay = true;
    video.playsInline = true;
    video.hidden = true;
    video.setAttribute('aria-label', name + ' video');
    video.srcObject = stream;
    item.append(caption, state, video);
    people.append(item);
    const peer = { id, connection, item, video, state, received: false };
    session.peers.set(id, peer);
    connection.ontrack = ({ track }) => {
      stream.addTrack(track);
      const showVideo = () => { if (track.kind === 'video') video.hidden = track.muted; };
      track.addEventListener('unmute', () => {
        showVideo();
        void video.play().catch(() => { if (current === session && session.peers.has(id)) play.hidden = false; });
      });
      track.addEventListener('mute', showVideo);
      showVideo();
    };
    connection.onconnectionstatechange = () => {
      if (session.peers.get(id) !== peer) return;
      const connectionState = connection.connectionState;
      if (connectionState === 'failed') connectionError(session, peer);
      else if (connectionState === 'connected') state.textContent = 'Connected';
      else if (connectionState === 'disconnected') state.textContent = 'Reconnecting…';
    };
    if (session.id < id) {
      for (const kind of ['audio', 'video']) connection.addTransceiver(kind, { direction: 'sendrecv' });
      void attachTracks(session, connection)
        .then(() => sendDescription(session, peer))
        .catch(() => connectionError(session, peer));
    }
    return peer;
  }

  function applyCall(session, { participants, descriptions }) {
    const ids = new Set(participants.map(({ id }) => id));
    for (const id of session.peers.keys()) if (!ids.has(id)) closePeer(session, id);
    for (const participant of participants) {
      if (participant.id !== session.id && !session.peers.has(participant.id)) createPeer(session, participant);
    }
    for (const { from, description } of descriptions) {
      const peer = session.peers.get(from);
      if (!peer || peer.received) continue;
      peer.received = true;
      void peer.connection.setRemoteDescription(description).then(async () => {
        if (description.type === 'offer' && current === session && session.peers.get(from) === peer) {
          for (const transceiver of peer.connection.getTransceivers()) transceiver.direction = 'sendrecv';
          await attachTracks(session, peer.connection);
          await sendDescription(session, peer);
        }
      }).catch(() => connectionError(session, peer));
    }
  }

  async function poll(session) {
    if (current !== session) return;
    const heartbeat = Date.now() - session.lastHeartbeat >= heartbeatInterval;
    try {
      const data = heartbeat
        ? await liveApi.updateCall(session.room, session.id, { kind: 'heartbeat' })
        : await liveApi.call(session.room, session.id);
      if (current !== session) return;
      session.lastContact = Date.now();
      if (heartbeat) session.lastHeartbeat = session.lastContact;
      if (message === 'Call signaling interrupted. Reconnecting…') {
        message = '';
        render();
      }
      applyCall(session, data);
    } catch (error) {
      if (current !== session) return;
      if ([403, 404, 410].includes(error.status) || Date.now() - session.lastContact > 45000) {
        closeCall(error.message, false);
      } else {
        message = 'Call signaling interrupted. Reconnecting…';
        render();
      }
    } finally {
      if (current === session) session.timer = setTimeout(() => poll(session), pollInterval);
    }
  }

  join.addEventListener('click', async () => {
    if (current || !room || !canJoin || !supported) return;
    const session = {
      room, id: crypto.randomUUID(), ready: false, peers: new Map(), pending: new Set(),
      tracks: { audio: null, video: null },
      outgoing: Promise.resolve(),
    };
    current = session;
    message = '';
    render();
    try {
      const data = await liveApi.updateCall(session.room, session.id, { kind: 'join' });
      if (current !== session) {
        void liveApi.updateCall(session.room, session.id, { kind: 'leave' }).catch(() => {});
        return;
      }
      session.ready = true;
      session.lastContact = session.lastHeartbeat = Date.now();
      applyCall(session, data);
      render();
      session.timer = setTimeout(() => poll(session), pollInterval);
    } catch (error) {
      if (current === session) closeCall(error.status === 404 ? 'Table calls require the updated live room function.' : error.message);
    }
  });

  async function setTrack(session, kind, next) {
    const previous = session.tracks[kind];
    session.tracks[kind] = next;
    previous?.stop();
    if (kind === 'video') {
      preview.srcObject = next ? new MediaStream([next]) : null;
      preview.hidden = !next;
    }
    await Promise.all([...session.peers.values()].map(async (peer) => {
      try { await attachTracks(session, peer.connection); }
      catch { connectionError(session, peer); }
    }));
  }

  async function toggleTrack(kind) {
    const session = current;
    if (!session?.ready || session.pending.has(kind) || !navigator.mediaDevices?.getUserMedia) return;
    session.pending.add(kind);
    message = '';
    render();
    try {
      if (session.tracks[kind]) await setTrack(session, kind, null);
      else {
        const stream = await navigator.mediaDevices.getUserMedia({ [kind]: true });
        const [track] = stream.getTracks();
        if (current !== session) { track?.stop(); return; }
        if (!track) throw new Error('No device track is available.');
        track.addEventListener('ended', () => {
          if (current === session && session.tracks[kind] === track) void setTrack(session, kind, null).finally(render);
        }, { once: true });
        await setTrack(session, kind, track);
      }
    } catch (error) {
      if (current === session) message = `Could not start the ${kind === 'audio' ? 'microphone' : 'camera'}. ${error.message}`;
    } finally {
      session.pending.delete(kind);
      render();
    }
  }

  leave.addEventListener('click', () => closeCall());
  microphone.addEventListener('click', () => void toggleTrack('audio'));
  camera.addEventListener('click', () => void toggleTrack('video'));
  play.addEventListener('click', async () => {
    if (!current) return;
    const streams = [...current.peers.values()].filter(({ video }) => video.srcObject?.getTracks().some((track) => !track.muted));
    const results = await Promise.allSettled(streams.map(({ video }) => video.play()));
    play.hidden = !current || results.every(({ status }) => status === 'fulfilled');
  });
  discordSettings.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (discordSettings.hidden || discordSave.disabled || !saveDiscordVoice) return;
    const input = discordInput.value.trim();
    const url = parseDiscordVoiceUrl(input);
    if (input && !url) {
      discordStatus.textContent = 'Enter a Discord voice channel or invite link.';
      discordInput.focus();
      return;
    }
    discordInput.disabled = discordSave.disabled = true;
    discordStatus.textContent = 'Saving…';
    try {
      await saveDiscordVoice(url);
      discordInput.value = url ?? '';
      discordStatus.textContent = url ? 'Discord voice link saved.' : 'Discord voice link removed.';
    } catch (error) {
      discordStatus.textContent = error.message;
    } finally {
      discordInput.disabled = discordSave.disabled = false;
    }
  });
  window.addEventListener('pagehide', () => { if (current) closeCall(); });
  render();
  return {
    setRoom(nextRoom, allowed) {
      if (room === nextRoom && canJoin === allowed) return;
      room = nextRoom;
      canJoin = allowed;
      closeCall();
    },
    setDiscordVoice(url, editable) {
      discordSettings.hidden = !editable;
      if (discordVoiceUrl === url) return;
      discordVoiceUrl = url;
      discordInput.value = url ?? '';
      discordStatus.textContent = '';
      discordJoin.hidden = !url;
      if (url) discordJoin.href = url;
      else discordJoin.removeAttribute('href');
      join.classList.toggle('primary', !url);
      render();
    },
  };
}
