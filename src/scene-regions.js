import { defaultRegions, parseRegions } from '../supabase/functions/tablewild-live/regions-data.js';

export function regionContains(region, point) {
  return point.x >= region.x && point.x <= region.x + region.width
    && point.y >= region.y && point.y <= region.y + region.height;
}

export function regionTransitionEvents(regions, from, to) {
  return regions.filter((r) => r.kind === 'area' && r.behavior === 'notify'
    && !regionContains(r, from) && regionContains(r, to)).map((r) => ({ id: r.id, label: r.label }));
}

export function emitterVolumeAt(emitter, point) {
  const distance = Math.hypot(point.x - emitter.x, point.y - emitter.y);
  return distance >= emitter.radius ? 0 : emitter.volume * (1 - distance / emitter.radius);
}

export function setupSceneRegions({ root, isGM, onChange, onTool, getOwnedTokenPositions = () => [], getPreferences = () => ({}) }) {
  let regions = defaultRegions.regions;
  let audio = null, optedIn = false, muted = false;
  const el = (tag, attrs = {}, text = '') => {
    const node = document.createElement(tag); Object.assign(node, attrs); node.textContent = text; return node;
  };
  const panel = el('section', { className: 'scene-regions-panel' });
  const heading = el('h3', {}, 'Scene regions'); panel.append(heading);
  const error = el('p', { role: 'alert', className: 'input-error' }); error.hidden = true; panel.append(error);
  const controls = el('div', { className: 'region-controls' }); panel.append(controls);
  const areaButton = el('button', { type: 'button', className: 'button compact' }, 'Draw area');
  areaButton.addEventListener('click', () => onTool?.('region-area'));
  const audioButton = el('button', { type: 'button', className: 'button compact' }, 'Place audio');
  audioButton.addEventListener('click', () => onTool?.('region-audio'));
  if (isGM) controls.append(areaButton, audioButton);
  const list = el('ul'); panel.append(list);
  const form = el('form'); form.hidden = true;
  const labelInput = el('input', { type: 'text', maxLength: 80, placeholder: 'Label' });
  const behaviorInput = el('select');
  for (const value of ['none', 'notify', 'difficult']) behaviorInput.append(el('option', { value }, value === 'none' ? 'No behavior' : value === 'notify' ? 'Notify on entry' : 'Difficult terrain marker'));
  const visibilityInput = el('select');
  visibilityInput.append(el('option', { value: 'public' }, 'Visible to players'), el('option', { value: 'gm' }, 'GM only'));
  const urlInput = el('input', { type: 'url', placeholder: 'Direct HTTPS audio URL' });
  const radiusInput = el('input', { type: 'number', min: 1, max: 65536, step: 1, value: 240 });
  const volumeInput = el('input', { type: 'number', min: 0, max: 1, step: .05, value: .6 });
  const submit = el('button', { type: 'submit', className: 'button compact' }, 'Save region');
  const cancel = el('button', { type: 'button', className: 'button compact quiet' }, 'Cancel');
  function field(label, input) {
    const wrapper = el('label', {}, label);
    wrapper.append(input);
    form.append(wrapper);
    return wrapper;
  }
  field('Name', labelInput);
  const behaviorField = field('Behavior', behaviorInput);
  field('Visibility', visibilityInput);
  const urlField = field('Audio URL', urlInput);
  const radiusField = field('Radius (map px)', radiusInput);
  const volumeField = field('Maximum volume (0–1)', volumeInput);
  form.append(submit, cancel);
  panel.append(form);
  let pending = null;
  function resetDraft() {
    pending = null;
    form.hidden = true;
    error.hidden = true;
  }
  cancel.addEventListener('click', resetDraft);
  form.addEventListener('submit', (event) => {
    event.preventDefault(); if (!pending) return;
    try {
      const item = { ...pending, label: labelInput.value.trim(), behavior: pending.kind === 'audio' ? 'none' : behaviorInput.value, visibility: visibilityInput.value };
      if (pending.kind === 'audio') {
        item.url = urlInput.value.trim();
        if (!item.url) throw new Error('Enter a direct audio URL.');
        item.radius = radiusInput.valueAsNumber;
        item.volume = volumeInput.valueAsNumber;
      }
      const next = parseRegions({ regions: [...regions, item] });
      resetDraft();
      onChange?.(next);
    } catch (cause) { error.textContent = cause.message; error.hidden = false; }
  });
  const opt = el('button', { type: 'button', className: 'button compact' }, 'Enable ambient audio');
  opt.addEventListener('click', () => { optedIn = true; opt.hidden = true; refreshAudio(); });
  const mute = el('button', { type: 'button', className: 'button compact' }, 'Mute');
  mute.addEventListener('click', () => { muted = !muted; mute.textContent = muted ? 'Unmute' : 'Mute'; refreshAudio(); });
  panel.append(opt, mute);
  if (root) root.append(panel);
  function refreshAudio() {
    if (!audio) return;
    const positions = getOwnedTokenPositions() ?? [];
    const personal = getPreferences();
    const emitters = regions.filter((r) => r.kind === 'audio' && r.url && (isGM || r.visibility !== 'gm') && !(personal.mutedEmitters ?? []).includes(r.id));
    let chosen = null, strength = 0;
    for (const p of positions) for (const emitter of emitters) {
      const v = emitterVolumeAt(emitter, p); if (v > strength) { strength = v; chosen = emitter; }
    }
    if (!optedIn || muted || personal.muteAmbient === true || !chosen) { audio.pause(); return; }
    if (audio.src !== chosen.url) { audio.src = chosen.url; audio.load(); }
    audio.volume = Math.max(0, Math.min(1, strength));
    if (audio.paused) audio.play().catch(() => { opt.hidden = false; });
  }
  function render(input = { regions }) {
    regions = parseRegions(input).regions;
    const shown = isGM ? regions : regions.filter((r) => r.visibility !== 'gm');
    list.replaceChildren(...shown.map((r) => {
      const li = el('li', {}, `${r.label || (r.kind === 'audio' ? 'Ambient audio' : 'Area')} · ${r.behavior}`);
      if (isGM) { const remove = el('button', { type: 'button', className: 'button compact quiet' }, 'Remove'); remove.addEventListener('click', () => onChange?.({ regions: regions.filter((x) => x.id !== r.id) })); li.append(' ', remove); }
      return li;
    }));
    const hasAudio = shown.some((r) => r.kind === 'audio' && r.url);
    opt.hidden = !hasAudio || optedIn;
    mute.hidden = !hasAudio;
    refreshAudio();
  }
  function place(tool, from, to, moved = true, tolerance = 8) {
    if (!isGM || !moved || Math.hypot(to.x - from.x, to.y - from.y) < tolerance) return false;
    const kind = tool === 'region-audio' ? 'audio' : 'area';
    if (kind === 'area' && (Math.abs(to.x - from.x) < tolerance || Math.abs(to.y - from.y) < tolerance)) return false;
    pending = kind === 'audio'
      ? { id: crypto.randomUUID(), kind, x: from.x, y: from.y, radius: Math.max(1, Math.hypot(to.x - from.x, to.y - from.y)), volume: .6 }
      : { id: crypto.randomUUID(), kind, x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
    labelInput.value = kind === 'audio' ? 'Ambient audio' : '';
    behaviorInput.value = 'notify'; visibilityInput.value = 'public';
    const isAudio = kind === 'audio';
    behaviorField.hidden = isAudio;
    urlField.hidden = radiusField.hidden = volumeField.hidden = !isAudio;
    urlInput.value = '';
    radiusInput.value = Math.round(pending.radius ?? 240);
    volumeInput.value = .6;
    form.hidden = false; error.hidden = true; return true;
  }
  function drawMap({ camera, regions: supplied = regions, preview = null, ctx } = {}) {
    if (!ctx || !camera) return;
    ctx.save(); ctx.translate(camera.x, camera.y); ctx.scale(camera.scale, camera.scale);
    for (const r of supplied) {
      ctx.fillStyle = r.kind === 'audio' ? 'rgba(65,170,220,.1)' : 'rgba(242,184,75,.16)'; ctx.strokeStyle = r.kind === 'audio' ? '#55b8e8' : '#f2b84b'; ctx.lineWidth = 2 / camera.scale;
      if (r.kind === 'audio') { ctx.beginPath(); ctx.arc(r.x,r.y,r.radius,0,Math.PI*2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(r.x,r.y,5/camera.scale,0,Math.PI*2); ctx.fillStyle='#55b8e8'; ctx.fill(); }
      else { ctx.fillRect(r.x,r.y,r.width,r.height); ctx.strokeRect(r.x,r.y,r.width,r.height); }
    }
    if (preview) {
      const { a, b, tool } = preview;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / camera.scale;
      ctx.setLineDash([6 / camera.scale, 4 / camera.scale]);
      if (tool === 'region-audio') {
        ctx.beginPath();
        ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2);
        ctx.stroke();
      } else ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    ctx.restore();
  }
  function destroy() { audio?.pause(); audio?.remove(); panel.remove(); }
  audio = el('audio'); audio.preload = 'none'; audio.loop = true; panel.append(audio);
  return { render, place, drawMap, refreshAudio, refreshPreferences: refreshAudio, resetDraft, destroy };
}
