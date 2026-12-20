// Anki's PackageMetadata protobuf carries the version in field 1.
export function packageVersion(bytes: Uint8Array) {
  let position = 0;
  function integer() {
    let value = 0n;
    for (let shift = 0n; shift < 70n && position < bytes.length; shift += 7n) {
      const byte = bytes[position++];
      value |= BigInt(byte & 127) << shift;
      if (!(byte & 128)) return value;
    }
    throw Error("Invalid Anki package metadata.");
  }
  let version = 0;
  while (position < bytes.length) {
    const key = integer();
    if (key === 8n) version = Number(integer());
    else {
      switch (Number(key & 7n)) {
        case 0:
          integer();
          break;
        case 1:
          position += 8;
          break;
        case 2: {
          const size = Number(integer());
          position += size;
          break;
        }
        case 5:
          position += 4;
          break;
        default:
          throw Error("Invalid Anki package metadata.");
      }
    }
    if (key < 8n || position > bytes.length) throw Error("Invalid Anki package metadata.");
  }
  if (![1, 2, 3].includes(version)) throw Error("Unsupported Anki package version.");
  return version;
}
