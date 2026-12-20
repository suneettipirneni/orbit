// Wire types used by Anki's deck, preset and notetype metadata protobufs.
import { stringifyExact } from "./schema-protobuf.ts";

export type Json = Record<string, unknown>;
export function object(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}
export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function varint(value: bigint) {
  const bytes = [];
  let remaining = BigInt.asUintN(64, value);
  while (remaining >= 128n) {
    bytes.push(Number(remaining & 127n) | 128);
    remaining >>= 7n;
  }
  bytes.push(Number(remaining));
  return Buffer.from(bytes);
}

export class Message {
  #parts: Buffer[] = [];
  bytes() {
    return Buffer.concat(this.#parts);
  }
  int(tag: number, value: unknown, optional = false) {
    if (value == null) return;
    const integer = BigInt(value as number | bigint | boolean | string);
    if (integer || optional) this.#parts.push(varint(BigInt(tag * 8)), varint(integer));
  }
  binary(tag: number, bytes: Buffer) {
    this.#parts.push(varint(BigInt(tag * 8 + 2)), varint(BigInt(bytes.length)), bytes);
  }
  text(tag: number, value: unknown) {
    if (typeof value === "string" && value.length) this.binary(tag, Buffer.from(value));
  }
  float(tag: number, value: unknown, optional = false) {
    if (value == null || (!value && !optional)) return;
    const bytes = Buffer.alloc(4);
    bytes.writeFloatLE(Number(value));
    this.#parts.push(varint(BigInt(tag * 8 + 5)), bytes);
  }
  floats(tag: number, value: unknown) {
    const values = list(value);
    if (!values.length) return;
    const bytes = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => bytes.writeFloatLE(Number(v), i * 4));
    this.binary(tag, bytes);
  }
  extras(unknownFields: Json) {
    if (Object.keys(unknownFields).length) this.text(255, stringifyExact(unknownFields));
  }
}

// Consume recognized legacy keys. Remaining keys are add-on metadata in field 255.
export class Fields {
  readonly extra: Json;
  constructor(record: Json) {
    this.extra = { ...record };
  }
  take(key: string) {
    const value = this.extra[key];
    delete this.extra[key];
    return value;
  }
  skip(...keys: string[]) {
    keys.forEach((k) => this.take(k));
  }
  map(
    message: Message,
    keys: Record<number, string>,
    kind: "int" | "text" | "float" | "floats" | "optional" = "int",
  ) {
    for (const [tag, key] of Object.entries(keys)) {
      const value = this.take(key);
      if (kind === "optional") message.int(Number(tag), value, true);
      else message[kind](Number(tag), value);
    }
  }
}
