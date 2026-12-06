import { defaultAnnotations, parseAnnotations, annotationsForPlayer } from '../supabase/functions/tablewild-live/annotations-data.js';
export { defaultAnnotations, parseAnnotations, annotationsForPlayer };

const makeId = () => globalThis.crypto?.randomUUID?.() ?? `00000000-0000-4000-8000-${Math.random().toString(16).slice(2).padEnd(12, '0').slice(0, 12)}`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const distanceToSegment = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p.x-a.x)*dx+(p.y-a.y)*dy)/length)) : 0;
  return Math.hypot(p.x - (a.x + t*dx), p.y - (a.y + t*dy));
};

export function createMapAnnotations({ canvas, panel, isGM, onChange = () => {}, onTool = () => {}, onOpenHandout = () => {}, onError = () => {}, confirmShare = async () => true }) {
  if (!canvas || !panel) throw new Error('Map annotations need a canvas and panel element.');
  const ctx = canvas.getContext('2d');
  let data = parseAnnotations(), handouts = [], camera = { x: 0, y: 0, scale: 1 }, preview = null;
  let tool = 'annotation-line', selected = null, destroyed = false;
  const color = '#ffcf5a';
  const visible = () => isGM ? data : data.filter((a) => a.visibility !== 'gm');

  function draw() {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(rect.width*dpr) || canvas.height !== Math.round(rect.height*dpr)) { canvas.width = Math.round(rect.width*dpr); canvas.height = Math.round(rect.height*dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, rect.width, rect.height);
    const scale = Number.isFinite(camera.scale) && camera.scale > 0 ? camera.scale : 1;
    ctx.translate(camera.x || 0, camera.y || 0); ctx.scale(scale, scale);
    ctx.lineWidth = 2 / scale; ctx.font = `${14/scale}px sans-serif`; ctx.textBaseline = 'middle';
    for (const a of [...visible(), ...(preview ? [preview] : [])]) {
      ctx.strokeStyle = ctx.fillStyle = a.color || color;
      if (a.type === 'line') { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x2, a.y2); ctx.stroke(); }
      else if (a.type === 'rect') ctx.strokeRect(Math.min(a.x,a.x2), Math.min(a.y,a.y2), Math.abs(a.x2-a.x), Math.abs(a.y2-a.y));
      else if (a.type === 'text') { const width = Math.max(40/scale, a.text.length*8/scale); ctx.fillStyle = '#17140e'; ctx.fillRect(a.x, a.y-10/scale, width, 20/scale); ctx.fillStyle = a.color; ctx.fillText(a.text, a.x+4/scale, a.y); }
      else { ctx.beginPath(); ctx.arc(a.x,a.y,11/scale,0,Math.PI*2); ctx.fill(); ctx.fillStyle='#201a0e'; ctx.font=`bold ${13/scale}px sans-serif`; ctx.textAlign='center'; ctx.fillText('i',a.x,a.y); ctx.textAlign='start'; }
    }
  }

  const toolNames = { 'annotation-line':'Line', 'annotation-rect':'Rectangle', 'annotation-text':'Text', 'annotation-pin':'Handout pin', 'annotation-remove':'Delete', 'annotation-open':'Open handout' };
  panel.innerHTML = `<div class="map-annotations-tools" aria-label="Map annotation tools">${Object.entries(toolNames).map(([id,label]) => `<button class="button compact" type="button" data-tool="${id}" aria-pressed="${id===tool}">${label}</button>`).join('')}</div><label>Handout <select data-handout></select></label><label><input type="checkbox" data-private> GM only</label><label>Text <input type="text" data-label maxlength="240" placeholder="Label text"></label><p data-error role="status" hidden></p>`;
  const handoutSelect = panel.querySelector('[data-handout]');
  function updateHandouts(next = []) {
    const previous = handoutSelect.value, list = Array.isArray(next) ? next : [];
    handoutSelect.replaceChildren(new Option('Choose a handout', ''));
    for (const h of list) if (typeof h?.id === 'string') handoutSelect.add(new Option(h.title || 'Untitled', h.id));
    if ([...handoutSelect.options].some((o) => o.value === previous)) handoutSelect.value = previous;
    handouts = list;
  }
  updateHandouts();
  function fail(error) { const message = error instanceof Error ? error.message : String(error); const el = panel.querySelector('[data-error]'); el.textContent = message; el.hidden = false; onError(error); }
  function publish(next) { try { data = parseAnnotations(next); onChange(data); panel.querySelector('[data-error]').hidden = true; draw(); } catch (error) { fail(error); } }
  panel.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tool]');
    if (button) { tool = button.dataset.tool; panel.querySelectorAll('[data-tool]').forEach((el) => el.setAttribute('aria-pressed', String(el === button))); onTool(tool); }
  });
  const observer = new ResizeObserver(draw); observer.observe(canvas); draw();
  function hitTest(point, tolerance) {
    return [...visible()].reverse().find((a) => {
      if (a.type === 'line') return distanceToSegment(point, {x:a.x,y:a.y}, {x:a.x2,y:a.y2}) <= tolerance;
      if (a.type === 'rect') {
        const x1=Math.min(a.x,a.x2),x2=Math.max(a.x,a.x2),y1=Math.min(a.y,a.y2),y2=Math.max(a.y,a.y2);
        return point.x>=x1-tolerance && point.x<=x2+tolerance && point.y>=y1-tolerance && point.y<=y2+tolerance
          && Math.min(Math.abs(point.x-x1),Math.abs(point.x-x2),Math.abs(point.y-y1),Math.abs(point.y-y2))<=tolerance;
      }
      if (a.type === 'text') return point.x>=a.x-tolerance && point.x<=a.x+Math.max(40,a.text.length*8)+tolerance && Math.abs(point.y-a.y)<=10+tolerance;
      return Math.hypot(point.x-a.x,point.y-a.y) <= 11+tolerance;
    });
  }
  function openPinAt(point, tolerance = 18) {
    const hit = [...visible()].reverse().find((a) => a.type === 'pin' && Math.hypot(point.x-a.x,point.y-a.y) <= tolerance);
    if (!hit) return false;
    onOpenHandout(hit.handoutId); return true;
  }
  return {
    render(next = data, nextHandouts = handouts) { try { data = parseAnnotations(next); updateHandouts(nextHandouts); draw(); } catch (error) { fail(error); } },
    drawMap(nextCamera, nextPreview = null) {
      camera = nextCamera || camera;
      preview = nextPreview && nextPreview.a && nextPreview.b ? {
        id:'preview', type:nextPreview.tool === 'annotation-rect' ? 'rect' : 'line', x:nextPreview.a.x, y:nextPreview.a.y,
        x2:nextPreview.b.x, y2:nextPreview.b.y, color,
      } : null;
      draw();
    },
    place(nextTool, from, to, moved = true, tolerance = 2) {
      if (!from || !to) return;
      if (nextTool === 'annotation-open') { openPinAt(from, tolerance); return; }
      if (!isGM) return;
      if (nextTool === 'annotation-remove') { const hit = hitTest(from, Math.max(4,tolerance)); if (hit) publish(data.filter((a) => a.id !== hit.id)); return; }
      const isDrawing = nextTool === 'annotation-line' || nextTool === 'annotation-rect';
      if (isDrawing && (!moved || Math.hypot(to.x-from.x,to.y-from.y) <= tolerance)) return;
      const base = { id:makeId(), x:from.x, y:from.y, color, visibility:panel.querySelector('[data-private]').checked?'gm':'all' };
      if (isDrawing) publish([...data,{...base,type:nextTool==='annotation-line'?'line':'rect',x2:to.x,y2:to.y}]);
      else if (nextTool === 'annotation-text') {
        const text = panel.querySelector('[data-label]').value.trim();
        if (text) { publish([...data,{...base,type:'text',text:text.slice(0,240)}]); panel.querySelector('[data-label]').value=''; }
        else fail(new Error('Enter label text before placing it.'));
      } else if (nextTool === 'annotation-pin') {
        const handoutId = handoutSelect.value;
        const handout = handouts.find(({ id }) => id === handoutId);
        if (!handout) { fail(new Error('Choose a handout before placing a pin.')); return; }
        const add = () => publish([...data, { ...base, type: 'pin', handoutId }]);
        if (base.visibility === 'gm') add();
        else void confirmShare(handout).then((accepted) => { if (accepted) add(); }).catch(fail);
      }
    },
    openPinAt,
    setAnnotations(next) { try { data = parseAnnotations(next); draw(); } catch (error) { fail(error); } },
    destroy() { destroyed = true; observer.disconnect(); panel.replaceChildren(); },
  };
}
