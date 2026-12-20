import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { exportTable, importTable } from '../src/storage.js';

const originalReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
const gifBytes = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const activeId = '00000000-0000-4000-8000-000000000001';
const innId = '00000000-0000-4000-8000-000000000002';
const yardId = '00000000-0000-4000-8000-000000000003';
const chunkSize = 768 * 1024;
const reads = [];
let pendingReads = 0;
let peakReads = 0;

class TestFileReader {
  async readAsDataURL(blob) {
    reads.push(blob.size);
    pendingReads++;
    peakReads = Math.max(peakReads, pendingReads);
    try {
      const contents = Buffer.from(await blob.arrayBuffer());
      this.result = `data:${blob.type};base64,${contents.toString('base64')}`;
    } catch (error) {
      this.error = error;
    } finally {
      pendingReads--;
    }
    if (this.error) this.onerror();
    else this.onload();
  }
}

before(() => {
  Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: TestFileReader });
});

after(() => {
  if (originalReader) Object.defineProperty(globalThis, 'FileReader', originalReader);
  else delete globalThis.FileReader;
});

test('exports map chunks and scene progress in order while retaining a readable v1 backup', async () => {
  // Keep the one-pixel GIF and append bytes so its base64 spans multiple chunks.
  const fieldBytes = Buffer.concat([gifBytes, Buffer.alloc(chunkSize + 7, 0x7f)]);
  const mapFile = new Blob([fieldBytes], { type: 'image/gif' });
  const innFile = new Blob([gifBytes], { type: 'image/gif' });
  const snapshot = {
    sceneId: activeId,
    mapName: 'Field "before dawn"',
    mapKind: 'upload',
    mapFile,
    discordVoiceUrl: 'https://discord.com/channels/123456789012345678/123456789012345679',
    scenePosition: 1,
    scenes: [
      { sceneId: innId, mapName: 'Inn', mapKind: 'upload', mapFile: innFile },
      { sceneId: yardId, mapName: 'Yard', mapKind: 'blank' },
    ],
    sceneSequence: { entries: [innId, activeId, yardId], next: 1 },
  };
  const progress = [];
  const file = await exportTable(snapshot, { onProgress: (step) => progress.push(step) });
  const document = JSON.parse(await file.text());
  const restored = await importTable(file);

  assert.equal(file.type, 'application/json');
  assert.equal(document.format, 'ultimate-vtt-table');
  assert.equal(document.version, 1);
  assert.equal(document.mapData, `data:image/gif;base64,${fieldBytes.toString('base64')}`);
  assert.deepEqual(progress, Array.from({ length: 4 }, (_, completed) => ({ completed, total: 3 })));
  assert.equal(peakReads, 1);
  assert.deepEqual(reads, [chunkSize, fieldBytes.length - chunkSize, gifBytes.length]);

  assert.equal(restored.sceneId, activeId);
  assert.equal(restored.mapName, snapshot.mapName);
  assert.equal(restored.mapFile.type, 'image/gif');
  assert.deepEqual(Buffer.from(await restored.mapFile.arrayBuffer()), fieldBytes);
  assert.deepEqual(restored.scenes.map(({ sceneId, mapName }) => ({ sceneId, mapName })), [
    { sceneId: innId, mapName: 'Inn' },
    { sceneId: yardId, mapName: 'Yard' },
  ]);
  assert.deepEqual(Buffer.from(await restored.scenes[0].mapFile.arrayBuffer()), gifBytes);
  assert.equal(restored.scenes[1].mapFile, null);
  assert.equal(restored.scenePosition, 1);
  assert.deepEqual(restored.sceneSequence, snapshot.sceneSequence);
  assert.equal(restored.discordVoiceUrl, snapshot.discordVoiceUrl);
  assert.equal(restored.scenes[0].discordVoiceUrl, undefined);
});

test('exports a single blank scene when there are no images or extra scenes', async () => {
  const progress = [];
  const file = await exportTable({ mapName: 'Blank table', mapKind: 'blank' }, {
    onProgress: (step) => progress.push(step),
  });
  const restored = await importTable(file);

  assert.deepEqual(progress, [{ completed: 0, total: 1 }, { completed: 1, total: 1 }]);
  assert.equal(restored.mapName, 'Blank table');
  assert.equal(restored.mapKind, 'blank');
  assert.equal(restored.mapFile, null);
  assert.equal(restored.discordVoiceUrl, null);
  assert.deepEqual(restored.scenes, []);
});

test('rejects unsupported images and invalid additional scene metadata on export', async () => {
  const unsupported = new Blob([gifBytes], { type: 'image/bmp' });
  const empty = new Blob([], { type: 'image/gif' });
  await assert.rejects(
    exportTable({ mapName: 'Unsupported active map', mapKind: 'upload', mapFile: unsupported }),
    /image/i,
  );
  await assert.rejects(
    exportTable({ mapKind: 'blank', scenes: [{ sceneId: innId, mapKind: 'upload', mapFile: unsupported }] }),
    /image/i,
  );
  await assert.rejects(
    exportTable({ mapKind: 'blank', scenes: [{ sceneId: innId, mapKind: 'upload', mapFile: empty }] }),
    /image/i,
  );
  await assert.rejects(
    exportTable({ mapKind: 'blank', scenes: [{ sceneId: 'invalid id', mapKind: 'blank' }] }),
    /scene ID/i,
  );
});
