// Detect host capabilities without importing Node or requiring its globals
// in a browser or React Native bundle. Both codecs must round-trip Base64.
interface Binary {
  /** Encodes the bytes as hexadecimal. */
  toHex(): string;
  /** Encodes the bytes as Base64. */
  toBase64(): string;
}
interface TypedCodec {
  /** Decodes a hexadecimal string into bytes. */
  fromHex(value: string): Binary;
  /** Decodes a Base64 string into bytes. */
  fromBase64(value: string): Binary;
}
interface BufferCodec {
  /** Converts input to a buffer for encoding. */
  from(value: string, encoding: "hex" | "base64"): { toString(format: "base64" | "hex"): string };
}

// Probe once when the transport loads. Checking method names alone misses
// partial runtime implementations. In particular, a vectorized toHex can
// corrupt high bytes even if it works for a single byte. A known 16-byte
// sample exercises both directions before negotiating Base64 packets.
export function selectBinaryCodec(arrays: Partial<TypedCodec>, buffer?: BufferCodec) {
  const hex = "000102030405060708090a0b0c0dfeff";
  const base64 = "AAECAwQFBgcICQoLDA3+/w==";
  if (arrays.fromHex && arrays.fromBase64) {
    try {
      if (arrays.fromHex(hex).toBase64() === base64 && arrays.fromBase64(base64).toHex() === hex) {
        const typed = arrays as TypedCodec;
        return {
          encode: (body: string) => typed.fromHex(body).toBase64(),
          decode(body: string) {
            const bytes = typed.fromBase64(body);
            return bytes.toBase64() === body ? bytes.toHex() : undefined;
          },
        };
      }
    } catch {
      // An incomplete polyfill can throw even on valid input.
    }
  }
  if (typeof buffer?.from !== "function") return;
  return {
    encode: (body: string) => buffer.from(body, "hex").toString("base64"),
    decode(body: string) {
      const bytes = buffer.from(body, "base64");
      return bytes.toString("base64") === body ? bytes.toString("hex") : undefined;
    },
  };
}

export const binaryCodec = selectBinaryCodec(
  Uint8Array as typeof Uint8Array & Partial<TypedCodec>,
  (globalThis as { Buffer?: BufferCodec }).Buffer,
);
