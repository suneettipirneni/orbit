// Anki writes its profile dictionaries with pickle protocol 4. Interpret only
// scalar data, recent search strings and dictionary assignments. Qt records, reducers, persistent
// references and extension objects have no representation beyond an opaque token.
export const maxPickleBytes = 32 * 1024 * 1024;
const opaque = Symbol();
type Scalar = string | number | boolean | null;
type Fields = Map<string, Scalar | string[]>;
type Value = Scalar | string[] | Fields | typeof opaque;
const unavailable = () => Error("Unsupported or damaged legacy profile preferences.");
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function pickleFields(data: Uint8Array, wanted: readonly string[]): Fields {
  if (data.byteLength > maxPickleBytes) throw unavailable();
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const allowed = new Set(wanted);
  const stack: Value[] = [];
  const marks: number[] = [];
  const memo = new Map<number, Value>();
  let offset = 0;
  let end = bytes.length;
  let operations = 0;

  function take(n: number) {
    if (!Number.isSafeInteger(n) || n < 0 || n > end - offset) throw unavailable();
    const start = offset;
    offset += n;
    return bytes.subarray(start, offset);
  }
  function u8() {
    return take(1)[0];
  }
  function u32() {
    return take(4).readUInt32LE();
  }
  function u64() {
    return Number(take(8).readBigUInt64LE());
  }
  function line() {
    const next = bytes.indexOf(10, offset);
    if (next < offset || next >= end) throw unavailable();
    return take(next + 1 - offset).subarray(0, -1);
  }
  function top() {
    if (stack.length <= (marks.at(-1) ?? 0)) throw unavailable();
    return stack[stack.length - 1];
  }
  function pop() {
    const value = top();
    stack.pop();
    return value;
  }
  function collapse(count: number) {
    if (stack.length - count < (marks.at(-1) ?? 0)) throw unavailable();
    stack.length -= count;
    stack.push(opaque);
  }
  function mark() {
    const start = marks.pop();
    if (start === undefined) throw unavailable();
    return start;
  }
  function assign(dict: Value, key: Value, value: Value) {
    if (!(dict instanceof Map) || typeof key !== "string" || !allowed.has(key)) return;
    if (
      value === opaque ||
      value instanceof Map ||
      (Array.isArray(value) && key !== "searchHistory")
    )
      dict.delete(key);
    else dict.set(key, value);
  }
  function append(list: Value, item: Value) {
    if (Array.isArray(list) && list.length < 30 && typeof item === "string") list.push(item);
  }
  function pairs(dict: Value, start: number) {
    if ((stack.length - start) % 2) throw unavailable();
    for (let i = start; i < stack.length; i += 2) assign(dict, stack[i], stack[i + 1]);
    stack.length = start;
  }
  function readMemo(index: number) {
    if (!memo.has(index)) throw unavailable();
    stack.push(memo.get(index)!);
  }
  function long(n: number): Value {
    const value = take(n);
    if (n === 0) return 0;
    if (n > 7) return opaque;
    let result = value[n - 1] & 0x80 ? -1n : 0n;
    for (let i = n - 1; i >= 0; i--) result = (result << 8n) | BigInt(value[i]);
    const number = Number(result);
    return Number.isSafeInteger(number) ? number : opaque;
  }
  function text(value: Uint8Array): Value {
    // Long buffers from add-ons and Qt are irrelevant to these scalar settings.
    if (value.byteLength > 64 * 1024) return opaque;
    try {
      return decoder.decode(value);
    } catch {
      return opaque;
    }
  }
  while (offset < bytes.length) {
    if (++operations > 1_000_000 || stack.length > 100_000 || marks.length > 4096)
      throw unavailable();
    if (offset === end) end = bytes.length;
    const op = u8();
    switch (op) {
      case 0x80:
        if (u8() > 5) throw unavailable();
        break; // PROTO
      case 0x95: {
        // FRAME
        if (end !== bytes.length) throw unavailable();
        const size = u64();
        if (size > bytes.length - offset) throw unavailable();
        end = offset + size;
        break;
      }
      case 0x28:
        marks.push(stack.length);
        break; // MARK
      case 0x30: // POP may consume a MARK
        if (stack.length === marks.at(-1)) marks.pop();
        else pop();
        break;
      case 0x31:
        stack.length = mark();
        break;
      case 0x32:
        stack.push(top());
        break;
      case 0x2e: {
        // STOP
        if (marks.length || stack.length !== 1 || offset !== bytes.length) throw unavailable();
        const root = stack.pop();
        if (!(root instanceof Map)) throw unavailable();
        return root;
      }
      case 0x4e:
        stack.push(null);
        break;
      case 0x88:
        stack.push(true);
        break;
      case 0x89:
        stack.push(false);
        break;
      case 0x4a:
        stack.push(take(4).readInt32LE());
        break;
      case 0x4b:
        stack.push(u8());
        break;
      case 0x4d:
        stack.push(take(2).readUInt16LE());
        break;
      case 0x8a:
        stack.push(long(u8()));
        break;
      case 0x8b:
        stack.push(long(u32()));
        break;
      case 0x47:
        stack.push(take(8).readDoubleBE());
        break;
      case 0x46:
      case 0x49:
      case 0x4c: {
        const raw = line().toString("ascii");
        if (op === 0x49 && (raw === "00" || raw === "01")) stack.push(raw === "01");
        else stack.push(Number(raw.replace(/L$/, "")));
        break;
      }
      case 0x58:
      case 0x54:
        stack.push(text(take(u32())));
        break; // BINUNICODE, old BINSTRING
      case 0x8c:
      case 0x55:
        stack.push(text(take(u8())));
        break;
      case 0x8d:
        stack.push(text(take(u64())));
        break;
      case 0x56: {
        // protocol 0 raw-unicode-escape
        const raw = line();
        stack.push(
          raw.length > 64 * 1024
            ? opaque
            : raw
                .toString("latin1")
                .replace(/\\u([\da-fA-F]{4})|\\U([\da-fA-F]{8})/g, (_part, short, wide) =>
                  String.fromCodePoint(parseInt(short ?? wide, 16)),
                ),
        );
        break;
      }
      case 0x53: {
        // Old quoted Python 2 STRING. Avoid interpreting arbitrary repr.
        const raw = line().toString("latin1");
        const quote = raw[0];
        stack.push(
          raw.length > 1 &&
            (quote === "'" || quote === '"') &&
            raw.at(-1) === quote &&
            !raw.includes("\\")
            ? raw.slice(1, -1)
            : opaque,
        );
        break;
      }
      case 0x42:
        take(u32());
        stack.push(opaque);
        break; // BINBYTES
      case 0x43:
        take(u8());
        stack.push(opaque);
        break;
      case 0x8e:
      case 0x96:
        take(u64());
        stack.push(opaque);
        break;
      case 0x7d:
        stack.push(new Map());
        break; // EMPTY_DICT
      case 0x64: {
        // DICT
        const start = mark(),
          dict: Fields = new Map();
        pairs(dict, start);
        stack.push(dict);
        break;
      }
      case 0x73: {
        // SETITEM
        const value = pop(),
          key = pop();
        assign(top(), key, value);
        break;
      }
      case 0x75: {
        // SETITEMS
        const start = mark();
        if (start <= (marks.at(-1) ?? 0)) throw unavailable();
        pairs(stack[start - 1], start);
        break;
      }
      case 0x94:
        memo.set(memo.size, top());
        break;
      case 0x71:
        memo.set(u8(), top());
        break;
      case 0x72:
        memo.set(u32(), top());
        break;
      case 0x70:
        memo.set(Number(line().toString("ascii")), top());
        break;
      case 0x68:
        readMemo(u8());
        break;
      case 0x6a:
        readMemo(u32());
        break;
      case 0x67:
        readMemo(Number(line().toString("ascii")));
        break;
      case 0x5d:
        stack.push(allowed.has("searchHistory") ? [] : opaque);
        break; // EMPTY_LIST
      case 0x29:
      case 0x8f:
        stack.push(opaque);
        break; // empty tuple/list/set
      case 0x61: {
        const item = pop();
        append(top(), item);
        break; // APPEND
      }
      case 0x65: {
        const start = mark();
        if (start <= (marks.at(-1) ?? 0)) throw unavailable();
        const list = stack[start - 1];
        for (let i = start; i < stack.length; i++) append(list, stack[i]);
        stack.length = start;
        break; // APPENDS
      }
      case 0x90:
        stack.length = mark();
        top();
        break; // ADDITEMS
      case 0x6c: {
        const start = mark();
        const list = allowed.has("searchHistory") ? ([] as string[]) : opaque;
        for (let i = start; i < stack.length; i++) append(list, stack[i]);
        stack.length = start;
        stack.push(list);
        break; // LIST
      }
      case 0x74:
      case 0x91:
      case 0x6f: // LIST, TUPLE, FROZENSET, OBJ
        stack.length = mark();
        stack.push(opaque);
        break;
      case 0x85:
      case 0x86:
      case 0x87:
        collapse(op - 0x84);
        break;
      case 0x63:
        line();
        line();
        stack.push(opaque);
        break; // GLOBAL
      case 0x93:
      case 0x52:
      case 0x81:
      case 0x62:
        collapse(2);
        break; // STACK_GLOBAL, REDUCE, NEWOBJ, BUILD
      case 0x92:
        collapse(3);
        break; // NEWOBJ_EX
      case 0x69:
        line();
        line();
        stack.length = mark();
        stack.push(opaque);
        break; // INST
      case 0x82:
        take(1);
        stack.push(opaque);
        break; // EXT1
      case 0x83:
        take(2);
        stack.push(opaque);
        break;
      case 0x84:
        take(4);
        stack.push(opaque);
        break;
      case 0x50:
        line();
        stack.push(opaque);
        break; // PERSID
      case 0x51:
        collapse(1);
        break;
      default:
        throw unavailable();
    }
  }
  throw unavailable();
}
