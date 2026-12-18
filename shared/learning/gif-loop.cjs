// Only called for validated animations. Walk leading extension blocks so a
// marker inside a comment, palette or compressed frame is never rewritten.
function loopingGif(bytes) {
  const packed = bytes[10];
  const prefix = 13 + (packed & 128 ? 3 * 2 ** ((packed & 7) + 1) : 0);
  let offset = prefix;
  while (bytes[offset] === 0x21) {
    const start = offset;
    offset += 2;
    while (bytes[offset]) offset += 1 + bytes[offset];
    offset++;
    if (bytes[start + 1] !== 0xff || bytes[start + 2] !== 11 || offset - start !== 19 ||
        bytes[start + 14] !== 3 || bytes[start + 15] !== 1) continue;
    const name = String.fromCharCode(...bytes.subarray(start + 3, start + 14));
    if (name !== 'NETSCAPE2.0' && name !== 'ANIMEXTS1.0') continue;
    if (!bytes[start + 16] && !bytes[start + 17]) return bytes;
    const result = new Uint8Array(bytes);
    result.fill(0, start + 16, start + 18);
    return result;
  }

  // Place the application extension after the global color table.
  const loop = [0x21, 0xff, 11, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0];
  const result = new Uint8Array(bytes.length + loop.length);
  result.set(bytes.subarray(0, prefix));
  result[4] = 0x39; // Application extensions require GIF89a.
  result.set(loop, prefix);
  result.set(bytes.subarray(prefix), prefix + loop.length);
  return result;
}

module.exports = { loopingGif };
