// Anki stores its schema 18 metadata as protobuf records. SQLite ids and
// optional template/field ids must retain all 64 bits in schema 11 JSON.
type Value = Buffer | bigint;
const utf8 = new TextDecoder("utf-8", { fatal: true });

export function exactJson(text: string): unknown {
  return JSON.parse(text, (_key, value, context?: { source: string }) =>
    typeof value === "number" &&
    !Number.isSafeInteger(value) &&
    /^-?\d+$/.test(context?.source ?? "")
      ? BigInt(context!.source)
      : value,
  );
}

export function stringifyExact(value: unknown) {
  const json = JSON as JSON & { rawJSON(text: string): unknown };
  return JSON.stringify(value, (_key, item) =>
    typeof item === "bigint" ? json.rawJSON(String(item)) : item,
  );
}

function readInteger(input: Buffer, cursor: { pos: number }) {
  let result = 0n;
  for (let shift = 0n; shift <= 63n && cursor.pos < input.length; shift += 7n) {
    const byte = input[cursor.pos++];
    result |= BigInt(byte & 127) << shift;
    if (!(byte & 128)) return result;
  }
  throw Error("Invalid protobuf varint in collection metadata.");
}

// Match serde's shortest JSON representation of the original f32.
function decimal(value: number) {
  if (!Number.isFinite(value)) throw Error("Invalid floating point collection setting.");
  for (let digits = 1; digits <= 9; digits++) {
    const rounded = Number(value.toPrecision(digits));
    if (Math.fround(rounded) === value) return rounded;
  }
  return value;
}

export class Proto {
  #fields = new Map<number, Value[]>();

  constructor(input: Uint8Array) {
    const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
    const cursor = { pos: 0 };
    while (cursor.pos < bytes.length) {
      const key = Number(readInteger(bytes, cursor));
      const tag = Math.floor(key / 8);
      const wire = key % 8;
      if (!Number.isSafeInteger(key) || tag === 0) throw Error("Invalid collection metadata tag.");
      let value: Value;
      if (wire === 0) value = readInteger(bytes, cursor);
      else {
        const length =
          wire === 2 ? Number(readInteger(bytes, cursor)) : wire === 5 ? 4 : wire === 1 ? 8 : -1;
        if (length < 0 || !Number.isSafeInteger(length) || length > bytes.length - cursor.pos)
          throw Error("Invalid collection metadata payload.");
        value = bytes.subarray(cursor.pos, cursor.pos + length);
        cursor.pos += length;
      }
      const items = this.#fields.get(tag) ?? [];
      items.push(value);
      this.#fields.set(tag, items);
    }
  }
  has(tag: number) {
    return this.#fields.has(tag);
  }
  id(tag: number) {
    const v = this.#fields.get(tag)?.at(-1) ?? 0n;
    if (typeof v !== "bigint") throw Error("Expected an integer collection setting.");
    return BigInt.asIntN(64, v);
  }
  n(tag: number) {
    return Number(this.id(tag));
  }
  bool(tag: number) {
    return this.id(tag) !== 0n;
  }
  bytes(tag: number) {
    const v = this.#fields.get(tag)?.at(-1) ?? Buffer.alloc(0);
    if (!Buffer.isBuffer(v)) throw Error("Expected collection metadata bytes.");
    return v;
  }
  str(tag: number) {
    return utf8.decode(this.bytes(tag));
  }
  strings(tag: number) {
    return (this.#fields.get(tag) ?? []).map((value) => {
      if (!Buffer.isBuffer(value)) throw Error("Invalid protobuf string.");
      return utf8.decode(value);
    });
  }
  float(tag: number) {
    return this.has(tag) ? decimal(this.bytes(tag).readFloatLE()) : 0;
  }
  floats(tag: number) {
    const vals: number[] = [];
    for (const data of this.#fields.get(tag) ?? []) {
      if (!Buffer.isBuffer(data) || data.length % 4)
        throw Error("Invalid collection interval data.");
      for (let pos = 0; pos < data.length; pos += 4) vals.push(decimal(data.readFloatLE(pos)));
    }
    return vals;
  }
  uints(tag: number) {
    const vals: number[] = [];
    for (const value of this.#fields.get(tag) ?? []) {
      if (typeof value === "bigint") vals.push(Number(value));
      else {
        const cursor = { pos: 0 };
        while (cursor.pos < value.length) vals.push(Number(readInteger(value, cursor)));
      }
    }
    return vals;
  }
  records(tag: number) {
    return (this.#fields.get(tag) ?? []).map((value) => {
      if (!Buffer.isBuffer(value)) throw Error("Invalid nested collection metadata.");
      return new Proto(value);
    });
  }
  extras(): Record<string, unknown> {
    const text = this.str(255);
    if (!text) return {};
    const value = exactJson(text);
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw Error("Invalid extra collection metadata.");
    return value as Record<string, unknown>;
  }
}
