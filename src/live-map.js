// This bitmap is only a transport variant. Its dimensions must never replace
// the scene's original logical width and height.
export async function lowDataMap(blob) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
    const ratio = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.65));
    return result?.type === 'image/webp' && result.size < blob.size ? result : null;
  } catch { return null; }
  finally { bitmap?.close(); }
}
