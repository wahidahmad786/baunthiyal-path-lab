import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chromiumOpusToOgg,
  voiceRecorderFormat,
  voiceRecordingFile,
} from '../components/whatsapp-inbox-recorder-media';

function element(id: number[], data: number[]) {
  assert.ok(data.length < 127);
  return [...id, 0x80 + data.length, ...data];
}
function text(s: string) {
  return [...new TextEncoder().encode(s)];
}
function recording({ channels = 1, flags = 0x80, unsized = true } = {}) {
  const head = [...text('OpusHead'), 1, channels, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0];
  const track = element(
    [0xae],
    [
      ...element([0xd7], [1]),
      ...element([0x83], [2]),
      ...element([0x86], text('A_OPUS')),
      ...element([0x63, 0xa2], head),
    ],
  );
  const tracks = element([0x16, 0x54, 0xae, 0x6b], track);
  const payload = element([0xa3], [0x81, 0, 0, flags, 0xf8, 0xff, 0xfe]); // Opus 20ms DTX silence.
  const cluster = unsized
    ? [0x1f, 0x43, 0xb6, 0x75, 0xff, ...payload]
    : element([0x1f, 0x43, 0xb6, 0x75], payload);
  return Uint8Array.from([
    0x1a,
    0x45,
    0xdf,
    0xa3,
    0x80,
    0x18,
    0x53,
    0x80,
    0x67,
    0xff,
    ...tracks,
    ...cluster,
    ...cluster,
  ]);
}

test('prefers Ogg Opus, then Chromium WebM Opus, then ordinary AAC fallback', () => {
  assert.equal(
    voiceRecorderFormat(() => true),
    'audio/ogg;codecs=opus',
  );
  assert.equal(
    voiceRecorderFormat((value) => value.includes('webm')),
    'audio/webm;codecs=opus',
  );
  assert.equal(
    voiceRecorderFormat((value) => value === 'audio/mp4'),
    'audio/mp4',
  );
  assert.equal(
    voiceRecorderFormat(() => false),
    undefined,
  );
});

test('remuxes repeated live WebM clusters to Ogg Opus with header and advancing granule positions', async () => {
  const file = await voiceRecordingFile(
    new Blob([recording()], { type: 'audio/webm;codecs=opus' }),
  );
  assert.equal(file.name, 'Voice note.ogg');
  assert.equal(file.type, 'audio/ogg');
  const output = new Uint8Array(await file.arrayBuffer());
  const pages: { flags: number; granule: bigint; payload: Uint8Array }[] = [];
  for (let i = 0; i < output.length;) {
    assert.deepEqual([...output.subarray(i, i + 4)], text('OggS'));
    const view = new DataView(output.buffer, i);
    const start = i + 27 + output[i + 26];
    const end = start + output.subarray(i + 27, start).reduce((a, b) => a + b, 0);
    pages.push({
      flags: output[i + 5],
      granule: view.getBigUint64(6, true),
      payload: output.subarray(start, end),
    });
    i = end;
  }
  assert.deepEqual(
    pages.map((p) => [p.flags, p.granule]),
    [
      [2, 0n],
      [0, 0n],
      [0, 960n],
      [4, 1920n],
    ],
  );
  assert.deepEqual([...pages[2].payload], [0xf8, 0xff, 0xfe]);
  const native = await voiceRecordingFile(new Blob([output], { type: 'audio/ogg;codecs=opus' }));
  assert.equal(native.name, 'Voice note.ogg');
  assert.throws(() => chromiumOpusToOgg(recording({ channels: 2 })), /could not be prepared/);
  assert.throws(
    () => chromiumOpusToOgg(recording({ flags: 0x82, unsized: false })),
    /could not be prepared/,
  );
  assert.throws(() => chromiumOpusToOgg(recording().subarray(0, -1)), /could not be prepared/);
});

test('identifies AAC fallback as normal M4A and refuses mislabeled media', async () => {
  const fakeFtyp = Uint8Array.from([0, 0, 0, 16, ...text('ftyp'), ...text('mp42'), 0, 0, 0, 0]);
  const file = await voiceRecordingFile(
    new Blob([fakeFtyp], { type: 'audio/mp4;codecs=mp4a.40.2' }),
  );
  assert.equal(file.name, 'Voice recording.m4a');
  await assert.rejects(
    voiceRecordingFile(new Blob([new Uint8Array([0, 1, 2])], { type: 'audio/mp4' })),
    /could not be prepared/,
  );
});
