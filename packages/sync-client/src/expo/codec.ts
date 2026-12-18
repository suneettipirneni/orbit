// Some Hermes builds lack Uint8Array.fromHex/fromBase64. Convert directly
// between the two text formats without a bridge call or a large byte array.
// Three hex digits and two Base64 characters each represent twelve bits.
import { binaryCodec } from "../relay/binary-codec.ts";
import type { PacketCodec } from "../relay/types.ts";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function digits(chars: string) {
  const values = new Int16Array(128).fill(-1);
  for (let i = 0; i < chars.length; i++) values[chars.charCodeAt(i)] = i;
  return values;
}

function fallback(): PacketCodec {
  const hex = digits("0123456789abcdef");
  const base = digits(alphabet);
  const pairs: string[] = [],
    triples: string[] = [];
  for (let n = 0; n < 4096; n++) {
    pairs.push(alphabet[n >> 6] + alphabet[n & 63]);
    triples.push(n.toString(16).padStart(3, "0"));
  }
  return {
    // pack() has already verified even-length, lowercase hex.
    encode(text) {
      const padding = (3 - (text.length % 3)) % 3;
      const input = text + "0".repeat(padding);
      const out: string[] = [],
        parts: string[] = [];
      for (let i = 0; i < input.length; i += 3) {
        out.push(
          pairs[
            (hex[input.charCodeAt(i)] << 8) |
              (hex[input.charCodeAt(i + 1)] << 4) |
              hex[input.charCodeAt(i + 2)]
          ],
        );
        if (out.length === 4096) {
          parts.push(out.join(""));
          out.length = 0;
        }
      }
      // One byte -> two characters, two bytes -> three characters.
      parts.push(out.join(""));
      const encoded = parts.join("");
      if (padding === 1) return encoded + "==";
      if (padding === 2) return encoded.slice(0, -1) + "=";
      return encoded;
    },
    decode(text) {
      if (text.length % 4) return;
      const padding = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
      const input = text.slice(0, text.length - padding) + "A".repeat(padding);
      const out: string[] = [],
        parts: string[] = [];
      for (let i = 0; i < input.length; i += 2) {
        const a = base[input.charCodeAt(i)],
          b = base[input.charCodeAt(i + 1)];
        // Reject non-ASCII (undefined), alternate alphabets and internal padding.
        if (!(a >= 0 && b >= 0)) return;
        out.push(triples[(a << 6) | b]);
        if (out.length === 4096) {
          parts.push(out.join(""));
          out.length = 0;
        }
      }
      parts.push(out.join(""));
      const decoded = parts.join("");
      // Padding must only discard zero bits, including the unused low bits
      // of the last significant character.
      if (!decoded.endsWith("00".repeat(padding))) return;
      return decoded.slice(0, decoded.length - 2 * padding);
    },
  };
}

export function expoCodec(native: PacketCodec | undefined) {
  return native ?? fallback();
}
export const codec = expoCodec(binaryCodec);
