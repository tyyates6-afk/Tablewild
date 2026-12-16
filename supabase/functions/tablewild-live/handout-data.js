export const HANDOUT_IMAGE_LENGTH = 275000;
export const SHARED_HANDOUT_BYTES = 1024 * 1024;
export const MAX_HANDOUT_PDF_BYTES = 2 * 1024 * 1024;
export const MAX_JOURNAL_PAGES = 20;
const handoutId = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const imageData = /^data:image\/(?:webp|png|jpeg);base64,[\da-z+/]+={0,2}$/i;
const pdfData = /^data:application\/pdf;base64,JVBERi0[\da-z+/]*={0,2}$/i;

export function sharedHandouts(handouts) {
  return (handouts ?? []).filter((handout) => handout.shared === true);
}

export function targetedHandouts(handouts) {
  return (handouts ?? []).filter((handout) => handout.shared === false && Array.isArray(handout.sharedWith) && handout.sharedWith.length);
}

export function handoutsForPlayer(handouts, playerId) {
  const recipient = typeof playerId === 'string' && handoutId.test(playerId) ? playerId.toLowerCase() : null;
  return (handouts ?? []).flatMap((handout) => {
    if (handout.shared === true) return [handout];
    if (recipient && handout.shared === false && Array.isArray(handout.sharedWith) && handout.sharedWith.includes(recipient)) {
      return [{ ...handout, sharedWith: [recipient] }];
    }
    return [];
  });
}

export function parseHandouts(handouts) {
  if (!Array.isArray(handouts) || handouts.length > 100) throw new Error('A campaign can have up to 100 handouts.');
  const ids = new Set();
  const entries = handouts.map((handout) => {
    const { id, title, text, image, shared, sharedWith, pages, pdf, quest } = handout ?? {};
    if (typeof id !== 'string' || !handoutId.test(id) || ids.has(id)
      || typeof title !== 'string' || !title.trim() || title.length > 100
      || typeof text !== 'string' || text.length > 12000 || typeof shared !== 'boolean'
      || (image !== null && (typeof image !== 'string' || image.length > HANDOUT_IMAGE_LENGTH || !imageData.test(image)))
      || (!text.trim() && !image && !pages?.length && !pdf && !quest)) {
      throw new Error('Each handout needs a title and valid content.');
    }
    const entry = { id, title, text, image, shared };
    if (sharedWith !== undefined) {
      if (shared || !Array.isArray(sharedWith) || sharedWith.length < 1 || sharedWith.length > 100
        || sharedWith.some((recipient) => typeof recipient !== 'string' || !handoutId.test(recipient))) {
        throw new Error('Choose valid named player seats for this handout.');
      }
      entry.sharedWith = [...new Set(sharedWith.map((recipient) => recipient.toLowerCase()))].sort();
    }
    if (pages !== undefined) {
      if (!Array.isArray(pages) || pages.length > MAX_JOURNAL_PAGES || pages.some((page) =>
        typeof page?.title !== 'string' || !page.title.trim() || page.title.length > 100
        || typeof page.text !== 'string' || page.text.length > 12000)) {
        throw new Error('The journal contains an invalid page.');
      }
      if (pages.length) entry.pages = pages.map(({ title, text }) => ({ title: title.trim(), text }));
    }
    if (pdf !== undefined && pdf !== null) {
      const prefixLength = 'data:application/pdf;base64,'.length;
      if (typeof pdf !== 'string' || pdf.length > prefixLength + Math.ceil(MAX_HANDOUT_PDF_BYTES / 3) * 4
        || (pdf.length - prefixLength) % 4 !== 0 || !pdfData.test(pdf)) {
        throw new Error('Choose a valid PDF of up to 2 MB.');
      }
      entry.pdf = pdf;
    }
    if (quest !== undefined && quest !== null) {
      if (!['active', 'completed'].includes(quest)) throw new Error('The quest status is invalid.');
      entry.quest = quest;
    }
    ids.add(id);
    return entry;
  });
  const published = entries.filter((handout) => handout.shared || handout.sharedWith?.length);
  if (new TextEncoder().encode(JSON.stringify(published)).length > SHARED_HANDOUT_BYTES) {
    throw new Error('Shared handouts can total up to 1 MB. Unshare an older handout or attach a smaller file.');
  }
  return entries;
}
