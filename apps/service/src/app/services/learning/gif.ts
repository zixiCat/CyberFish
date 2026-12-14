/** Validate container blocks and preserve the first actual frame for pause/reduced motion. */
export function inspectLearningGif(bytes: Buffer) {
  if (bytes.length > 32 * 1024 * 1024 || bytes.length < 14 || !/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString())) throw new Error('The provider did not return a valid GIF.');
  const width = bytes.readUInt16LE(6), height = bytes.readUInt16LE(8);
  if (!width || !height || width > 3840 || height > 3840) throw new Error('The GIF dimensions are unsupported.');
  let offset = 13 + ((bytes[10] & 128) ? 3 * (2 ** ((bytes[10] & 7) + 1)) : 0);
  const prefix = bytes.subarray(0, offset);
  const frames: Buffer[] = [];
  let first: Buffer | undefined;
  let graphicControl: Buffer | undefined;
  let durationMs = 0;
  const need = (length: number) => { if (offset + length > bytes.length) throw new Error('The generated GIF is truncated.'); };
  const blocks = () => {
    while (true) { need(1); const length = bytes[offset++]; if (!length) break; need(length); offset += length; }
  };
  while (offset < bytes.length) {
    need(1);
    const kind = bytes[offset++];
    if (kind === 0x3b) {
      if (frames.length < 2 || new Set(frames.map(frame => frame.toString('base64'))).size < 2) throw new Error('The provider returned a still image, not an animated GIF.');
      return { width, height, frames: frames.length, durationMs, preview: Buffer.concat([prefix, first!, Buffer.from([0x3b])]) };
    }
    if (kind === 0x21) {
      const start = offset - 1;
      need(1); const label = bytes[offset++]; blocks();
      if (label === 0xf9) {
        if (offset - start !== 8 || bytes[start + 2] !== 4) throw new Error('The GIF graphic control is invalid.');
        graphicControl = bytes.subarray(start, offset);
      }
      continue;
    }
    if (kind !== 0x2c) throw new Error('The generated GIF contains invalid blocks.');
    const start = offset - 1;
    need(9);
    const packed = bytes[offset + 8]; offset += 9;
    if (packed & 128) offset += 3 * (2 ** ((packed & 7) + 1));
    need(1); offset++; blocks();
    const frame = bytes.subarray(start, offset);
    durationMs += graphicControl ? graphicControl.readUInt16LE(4) * 10 : 0;
    frames.push(frame); first ??= Buffer.concat([graphicControl ?? Buffer.alloc(0), frame]);
    graphicControl = undefined;
    if (frames.length > 16) throw new Error('The generated GIF has too many frames.');
  }
  throw new Error('The generated GIF has no trailer.');
}
