// MediaRecorder emits WebM/Opus in Chromium. Remux those already-compressed packets to Ogg:
// WhatsApp accepts Ogg/Opus, not WebM. Deliberately only handle simple browser capture streams;
// arbitrary files and multiplexed/laced tracks are outside this recorder's contract.
export const recorderMaxBytes = 4 * 1024 * 1024;
export const recorderMaxSeconds = 120;
const maxFrames = 12000;
const invalidFormat = () =>
  new Error('This recording could not be prepared. You can attach a saved audio file instead.');

const candidates = [
  'audio/ogg;codecs=opus',
  'audio/webm;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
];
export function voiceRecorderFormat(supports: (type: string) => boolean) {
  return candidates.find(supports);
}

type Element = { id: number; data: number; end: number; unknown: boolean };
function varint(bytes: Uint8Array, at: number, end: number, keepMarker = false) {
  const first = bytes[at];
  if (!first || at >= end) throw invalidFormat();
  let length = 1,
    marker = 0x80;
  while (!(first & marker)) {
    marker >>= 1;
    length++;
  }
  if (at + length > end || (keepMarker && length > 4)) throw invalidFormat();
  let value = keepMarker ? first : first & (marker - 1);
  let unknown = !keepMarker && value === marker - 1;
  for (let i = 1; i < length; i++) {
    const next = bytes[at + i];
    unknown &&= next === 255;
    value = value * 256 + next;
  }
  if (!unknown && !Number.isSafeInteger(value)) throw invalidFormat();
  return { value, next: at + length, unknown };
}

function readElement(bytes: Uint8Array, at: number, end: number): Element {
  const id = varint(bytes, at, end, true);
  const size = varint(bytes, id.next, end);
  if (!size.unknown && size.next + size.value > end) throw invalidFormat();
  return {
    id: id.value,
    data: size.next,
    end: size.unknown ? end : size.next + size.value,
    unknown: size.unknown,
  };
}

function* children(bytes: Uint8Array, at: number, end: number) {
  while (at < end) {
    const e = readElement(bytes, at, end);
    if (e.unknown) throw invalidFormat();
    yield e;
    at = e.end;
  }
}
function integer(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > 6) throw invalidFormat();
  let value = 0;
  for (const byte of bytes) value = value * 256 + byte;
  return value;
}

function opusPacketSamples(packet: Uint8Array) {
  if (!packet.length || packet.length > 8192) throw invalidFormat();
  const config = packet[0] >> 3;
  const frameSamples =
    config >= 16
      ? 120 << (config & 3)
      : config >= 12
        ? 480 << (config & 1)
        : (config & 3) === 3
          ? 2880
          : 480 << (config & 3);
  const code = packet[0] & 3;
  const frames = code === 0 ? 1 : code === 3 ? (packet[1] ?? 0) & 63 : 2;
  const total = frameSamples * frames;
  if (!total || total > 5760) throw invalidFormat();
  return total;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let crc = n << 24;
  for (let i = 0; i < 8; i++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  return crc >>> 0;
});
function page(
  packet: Uint8Array,
  serial: number,
  sequence: number,
  granule: number,
  flags: number,
) {
  const segments = Math.floor(packet.length / 255) + 1;
  const bytes = new Uint8Array(27 + segments + packet.length);
  bytes.set([79, 103, 103, 83, 0, flags]); // OggS version and page flags.
  const view = new DataView(bytes.buffer);
  view.setBigUint64(6, BigInt(granule), true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  bytes[26] = segments;
  bytes.fill(255, 27, 27 + segments - 1);
  bytes[27 + segments - 1] = packet.length % 255;
  bytes.set(packet, 27 + segments);
  let crc = 0;
  for (const byte of bytes) crc = ((crc << 8) ^ crcTable[(crc >>> 24) ^ byte]) >>> 0;
  view.setUint32(22, crc, true);
  return bytes;
}

const textDecoder = new TextDecoder();
const tags = new Uint8Array(16);
tags.set(new TextEncoder().encode('OpusTags')); // Empty vendor and comment list.
const segmentId = 0x18538067;
const clusterId = 0x1f43b675;
const segmentChildren = new Set([
  clusterId,
  0x1549a966,
  0x1654ae6b,
  0x114d9b74,
  0x1c53bb6b,
  0x1254c367,
  0x1043a770,
  0x1941a469,
]);

export function chromiumOpusToOgg(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > recorderMaxBytes) throw invalidFormat();
  const header = readElement(bytes, 0, bytes.length);
  if (header.id !== 0x1a45dfa3 || header.unknown || header.end >= bytes.length)
    throw invalidFormat();
  const segment = readElement(bytes, header.end, bytes.length);
  if (segment.id !== segmentId) throw invalidFormat();
  let track = 0;
  let opusHead: Uint8Array | undefined;
  const packets: { packet: Uint8Array; samples: number; pad: number }[] = [];
  const getBytes = (el: Element) => bytes.subarray(el.data, el.end);
  const addBlock = (el: Element, pad = 0) => {
    const number = varint(bytes, el.data, el.end);
    if (number.unknown || number.next + 3 >= el.end) throw invalidFormat();
    if (number.value !== track) return;
    if (bytes[number.next + 2] & 0x06 || packets.length >= maxFrames) throw invalidFormat();
    const packet = bytes.subarray(number.next + 3, el.end);
    packets.push({ packet, samples: opusPacketSamples(packet), pad });
  };
  for (let at = segment.data; at < segment.end;) {
    const el = readElement(bytes, at, segment.end);
    at = el.end;
    if (el.id === 0x1654ae6b) {
      if (el.unknown || track) throw invalidFormat();
      for (const entry of children(bytes, el.data, el.end)) {
        if (entry.id !== 0xae) continue;
        let number = 0,
          type = 0,
          codec = '';
        let head: Uint8Array | undefined;
        for (const field of children(bytes, entry.data, entry.end)) {
          if (field.id === 0xd7) number = integer(getBytes(field));
          if (field.id === 0x83) type = integer(getBytes(field));
          if (field.id === 0x86) codec = textDecoder.decode(getBytes(field));
          if (field.id === 0x63a2) head = getBytes(field);
        }
        if (type !== 2 || codec !== 'A_OPUS' || !number || !head || track) throw invalidFormat();
        if (
          head.length !== 19 ||
          textDecoder.decode(head.subarray(0, 8)) !== 'OpusHead' ||
          head[8] !== 1 ||
          head[9] !== 1 ||
          head[18] !== 0
        )
          throw invalidFormat();
        track = number;
        opusHead = head;
      }
    } else if (el.id === clusterId) {
      if (!track) throw invalidFormat();
      for (let pos = el.data; pos < el.end;) {
        const child = readElement(bytes, pos, el.end);
        if (el.unknown && segmentChildren.has(child.id)) {
          at = pos;
          break;
        }
        if (child.unknown) throw invalidFormat();
        pos = child.end;
        if (child.id === 0xa3) addBlock(child);
        if (child.id === 0xa0) {
          let block: Element | undefined;
          let pad = 0;
          for (const item of children(bytes, child.data, child.end)) {
            if (item.id === 0xa1) block = item;
            if (item.id === 0x75a2) {
              const value = getBytes(item);
              if (value[0] & 0x80) throw invalidFormat();
              pad = Math.round((integer(value) * 48000) / 1e9);
            }
          }
          if (block) addBlock(block, pad);
        }
      }
    } else if (el.unknown) throw invalidFormat();
  }
  if (!opusHead || !packets.length) throw invalidFormat();
  const serial = crypto.getRandomValues(new Uint32Array(1))[0];
  const pages = [page(opusHead, serial, 0, 0, 2), page(tags, serial, 1, 0, 0)];
  let granule = 0;
  packets.forEach(({ packet, samples, pad }, index) => {
    const last = index === packets.length - 1;
    if (pad && (!last || pad >= samples)) throw invalidFormat();
    granule += samples - pad;
    if (granule > (recorderMaxSeconds + 5) * 48000) throw invalidFormat();
    pages.push(page(packet, serial, index + 2, granule, last ? 4 : 0));
  });
  const joined = new Uint8Array(pages.reduce((size, item) => size + item.length, 0));
  let offset = 0;
  for (const item of pages) {
    joined.set(item, offset);
    offset += item.length;
  }
  return joined;
}

export async function voiceRecordingFile(recording: Blob) {
  if (!recording.size || recording.size > recorderMaxBytes) throw invalidFormat();
  const mime = recording.type.split(';', 1)[0];
  const bytes = new Uint8Array(await recording.arrayBuffer());
  if (mime === 'audio/webm') {
    const ogg = chromiumOpusToOgg(bytes);
    if (ogg.length > recorderMaxBytes) throw invalidFormat();
    return new File([ogg], 'Voice note.ogg', { type: 'audio/ogg' });
  }
  if (
    mime === 'audio/ogg' &&
    textDecoder.decode(bytes.subarray(0, 4)) === 'OggS' &&
    textDecoder.decode(bytes.subarray(28, 36)) === 'OpusHead' &&
    bytes[37] === 1
  )
    return new File([bytes], 'Voice note.ogg', { type: 'audio/ogg' });
  if (mime === 'audio/mp4' && textDecoder.decode(bytes.subarray(4, 8)) === 'ftyp')
    return new File([bytes], 'Voice recording.m4a', { type: 'audio/mp4' });
  throw invalidFormat();
}
