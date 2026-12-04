const idPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const MAX = 65536;
export const defaultRegions = Object.freeze({ regions: [] });

const range = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
function directAudioUrl(value) {
  if (typeof value !== 'string' || value.length > 1600) throw new Error('Enter a direct HTTPS audio URL.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Enter a direct HTTPS audio URL.'); }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password) throw new Error('Use a direct HTTPS audio URL.');
  return url.href;
}

export function parseRegions(input = defaultRegions) {
  if (!input || !Array.isArray(input.regions) || input.regions.length > 64) throw new Error('A scene can have up to 64 regions.');
  const ids = new Set();
  const regions = input.regions.map((item) => {
    const { id, kind = 'area', x, y, width, height, label = '', behavior = 'none', visibility = 'public' } = item ?? {};
    if (typeof id !== 'string' || !idPattern.test(id) || ids.has(id)) throw new Error('A region has an invalid ID.');
    ids.add(id);
    if (!['area', 'audio'].includes(kind) || !range(x, 0, MAX) || !range(y, 0, MAX)) throw new Error('A region has invalid bounds.');
    if (typeof label !== 'string' || label.length > 80) throw new Error('A region label can be up to 80 characters.');
    if (!['none', 'notify', 'difficult'].includes(behavior) || !['public', 'gm'].includes(visibility)) throw new Error('A region has an unsupported behavior or visibility.');
    const out = { id, kind, x, y, label: label.trim(), behavior, visibility };
    if (kind === 'area') {
      if (!range(width, 1, MAX) || !range(height, 1, MAX) || x + width > MAX || y + height > MAX) throw new Error('An area region has invalid bounds.');
      out.width = width; out.height = height;
    }
    if (kind === 'audio') {
      if (!range(item.radius, 1, MAX) || !range(item.volume, 0, 1)) throw new Error('An audio emitter has invalid settings.');
      out.radius = item.radius; out.volume = item.volume;
      if (item.url != null && item.url !== '') out.url = directAudioUrl(item.url);
    }
    return out;
  });
  return { regions };
}

// Audio sources are private until an owning-token client chooses its nearest emitter.
export function regionsForPlayer(regions = defaultRegions) {
  return { regions: regions.regions.filter((region) => region.visibility !== 'gm') };
}
