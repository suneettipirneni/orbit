// Remove selected protobuf fields while retaining the original wire encoding of every other field.
export function omitFields(input: Uint8Array, omitted: ReadonlySet<number>) {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const kept: Buffer[] = [];
  let offset = 0;
  function integer() {
    let value = 0n;
    for (let shift = 0n; shift <= 63n && offset < bytes.length; shift += 7n) {
      const b = bytes[offset++];
      value |= BigInt(b & 127) << shift;
      if (!(b & 128)) return value;
    }
    throw Error("Invalid Anki deck protobuf.");
  }
  while (offset < bytes.length) {
    const start = offset,
      key = Number(integer());
    const wire = key % 8;
    if (wire === 0) integer();
    else if (wire === 2) {
      const length = Number(integer());
      offset += length;
    } else if (wire === 5) offset += 4;
    else if (wire === 1) offset += 8;
    else throw Error("Invalid Anki deck protobuf.");
    if (offset > bytes.length) throw Error("Invalid Anki deck protobuf length.");
    if (!omitted.has(Math.floor(key / 8))) kept.push(bytes.subarray(start, offset));
  }
  return Buffer.concat(kept);
}

export function normalKind(payload: Uint8Array) {
  let length = payload.length;
  const header = [10];
  while (length >= 128) {
    header.push((length % 128) | 128);
    length = Math.floor(length / 128);
  }
  return Buffer.concat([Buffer.from([...header, length]), payload]);
}
