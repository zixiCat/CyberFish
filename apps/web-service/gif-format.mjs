// Portable equivalent of the desktop block inspector. Compare actual image
// descriptors and compressed pixels, ignoring delay-only changes.
export function inspectGif(bytes) {
  const fail = () => { throw new Error('invalid'); };
  if (bytes.length > 32 * 1024 * 1024 || bytes.length < 14 ||
      !/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))) fail();
  const word = i => bytes[i] | bytes[i + 1] << 8;
  const width = word(6), height = word(8);
  if (!width || !height || width > 3840 || height > 3840) fail();
  const palette = packed => packed & 128 ? 3 * (2 ** ((packed & 7) + 1)) : 0;
  const prefix = 13 + palette(bytes[10]);
  let i = prefix, count = 0, durationMs = 0, control = 0, first, preview, distinct = false;
  const skip = n => { i += n; if (i > bytes.length) fail(); };
  const blocks = () => {
    while (i < bytes.length) { const length = bytes[i++]; if (!length) return; skip(length); }
    fail();
  };
  while (i < bytes.length) {
    const start = i, type = bytes[i++];
    if (type === 59) {
      if (!distinct || count < 2) throw new Error('still');
      return { width, height, frames: count, durationMs, preview };
    }
    if (type === 33) {
      const label = bytes[i++];
      blocks();
      if (label === 249) {
        if (i - start !== 8 || bytes[start + 2] !== 4) fail();
        control = start;
      }
      continue;
    }
    if (type !== 44 || ++count > 16 || i + 9 > bytes.length ||
        !word(i + 4) || !word(i + 6) || word(i) + word(i + 4) > width || word(i + 2) + word(i + 6) > height) fail();
    skip(9 + palette(bytes[i + 8]) + 1);
    if (!bytes[i]) fail();
    blocks();
    const frame = bytes.subarray(start, i);
    if (control) durationMs += word(control + 4) * 10;
    if (!first) {
      first = frame;
      preview = new Uint8Array(prefix + (control ? 8 : 0) + frame.length + 1);
      preview.set(bytes.subarray(0, prefix));
      if (control) preview.set(bytes.subarray(control, control + 8), prefix);
      preview.set(frame, preview.length - frame.length - 1);
      preview[preview.length - 1] = 59;
    } else if (!distinct) distinct = frame.length !== first.length || frame.some((v, j) => v !== first[j]);
    control = 0;
  }
  fail();
}
