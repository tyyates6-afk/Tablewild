export const HANDOUT_IMAGE_LENGTH = 275000;
const SHARED_HANDOUT_BYTES = 1024 * 1024;
const handoutId = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const imageData = /^data:image\/(?:webp|png|jpeg);base64,[\da-z+/]+={0,2}$/i;

export function sharedHandouts(handouts) {
  return (handouts ?? []).filter((handout) => handout.shared === true);
}

export function parseHandouts(handouts) {
  if (!Array.isArray(handouts) || handouts.length > 100) throw new Error('A campaign can have up to 100 handouts.');
  const ids = new Set();
  const entries = handouts.map((handout) => {
    const { id, title, text, image, shared } = handout ?? {};
    if (typeof id !== 'string' || !handoutId.test(id) || ids.has(id)
      || typeof title !== 'string' || !title.trim() || title.length > 100
      || typeof text !== 'string' || text.length > 12000 || typeof shared !== 'boolean'
      || (image !== null && (typeof image !== 'string' || image.length > HANDOUT_IMAGE_LENGTH || !imageData.test(image)))
      || (!text.trim() && !image)) {
      throw new Error('Each handout needs a title and valid text or an image.');
    }
    ids.add(id);
    return { id, title, text, image, shared };
  });
  if (new TextEncoder().encode(JSON.stringify(sharedHandouts(entries))).length > SHARED_HANDOUT_BYTES) {
    throw new Error('The shared handouts are full. Unshare an older handout to make room.');
  }
  return entries;
}
