import { BF_P_INIT, BF_S_INIT } from "./blowfish-tables";

/**
 * Minimal Blowfish block cipher (ECB block primitive) for Deezer chunk
 * decryption. No allocation in the decrypt path: the expanded key lives in
 * flat Uint32Arrays and blocks are decrypted in place in a DataView.
 *
 * Key schedule cost (~1042 block encryptions) dominates a cold request, so
 * callers should cache expanded keys per track (see deezer-decrypt.ts).
 */
export class Blowfish {
  private readonly p: Uint32Array;
  private readonly s: Uint32Array; // 4 boxes x 256 entries, flattened

  constructor(key: Uint8Array) {
    if (key.length < 1 || key.length > 56) {
      throw new Error(`Invalid Blowfish key length: ${key.length}`);
    }
    this.p = new Uint32Array(BF_P_INIT);
    this.s = new Uint32Array(1024);
    for (let box = 0; box < 4; box += 1) {
      this.s.set(BF_S_INIT[box]!, box * 256);
    }

    // XOR key bytes cyclically into the P-array.
    let j = 0;
    for (let i = 0; i < 18; i += 1) {
      let word = 0;
      for (let k = 0; k < 4; k += 1) {
        word = ((word << 8) | key[j]!) >>> 0;
        j = (j + 1) % key.length;
      }
      this.p[i] = (this.p[i]! ^ word) >>> 0;
    }

    // Encrypt the zero block successively to fill P then S.
    const block = new Uint32Array(2);
    for (let i = 0; i < 18; i += 2) {
      this.encryptPair(block, 0);
      this.p[i] = block[0]!;
      this.p[i + 1] = block[1]!;
    }
    for (let box = 0; box < 4; box += 1) {
      const base = box * 256;
      for (let i = 0; i < 256; i += 2) {
        this.encryptPair(block, 0);
        this.s[base + i] = block[0]!;
        this.s[base + i + 1] = block[1]!;
      }
    }
  }

  private f(x: number): number {
    const s = this.s;
    return ((((s[x >>> 24]! + s[256 + ((x >>> 16) & 0xff)]!) >>> 0 ^ s[512 + ((x >>> 8) & 0xff)]!) + s[768 + (x & 0xff)]!) >>> 0);
  }

  private encryptPair(block: Uint32Array, offset: number): void {
    const p = this.p;
    let l = block[offset]!;
    let r = block[offset + 1]!;
    for (let i = 0; i < 16; i += 2) {
      l = (l ^ p[i]!) >>> 0;
      r = (r ^ this.f(l)) >>> 0;
      r = (r ^ p[i + 1]!) >>> 0;
      l = (l ^ this.f(r)) >>> 0;
    }
    block[offset] = (r ^ p[17]!) >>> 0;
    block[offset + 1] = (l ^ p[16]!) >>> 0;
  }

  /** Decrypts one 8-byte block in place (big-endian, per Blowfish spec). */
  decryptBlockInPlace(bytes: Uint8Array, offset: number): void {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    let l = view.getUint32(0);
    let r = view.getUint32(4);
    const p = this.p;
    // Undo the final swap/xors of encryption: out = (r ^ P[17], l ^ P[16]),
    // where (l, r) here are the last pair's exit halves.
    const undoL = (r ^ p[16]!) >>> 0;
    r = (l ^ p[17]!) >>> 0;
    l = undoL;
    // Invert round pairs in reverse order (see encryptPair).
    for (let k = 7; k >= 0; k -= 1) {
      const a = (l ^ this.f(r)) >>> 0;
      const b = (r ^ p[2 * k + 1]!) >>> 0;
      r = (b ^ this.f(a)) >>> 0;
      l = (a ^ p[2 * k]!) >>> 0;
    }
    view.setUint32(0, l);
    view.setUint32(4, r);
  }

  /** CBC-decrypts `length` bytes (multiple of 8) in place given an 8-byte IV. */
  decryptCbcInPlace(bytes: Uint8Array, iv: Uint8Array, length = bytes.length): void {
    const prev = new Uint8Array(iv);
    const cipherBlock = new Uint8Array(8);
    for (let off = 0; off < length; off += 8) {
      cipherBlock.set(bytes.subarray(off, off + 8));
      this.decryptBlockInPlace(bytes, off);
      for (let i = 0; i < 8; i += 1) {
        bytes[off + i] = bytes[off + i]! ^ prev[i]!;
      }
      prev.set(cipherBlock);
    }
  }
}
