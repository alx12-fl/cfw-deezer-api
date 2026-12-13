import { Blowfish } from "./blowfish";
import { WasmBlowfish } from "./blowfish-wasm";
import { md5Hex } from "./md5";

export type DeezerCipher = Blowfish | WasmBlowfish;

export const DEEZER_CHUNK_SIZE = 2048;
const SECRET = new TextEncoder().encode("g4el58wc0zvf9na1");
const IV = Uint8Array.from({ length: 8 }, (_, i) => i);

/**
 * Deezer per-track Blowfish key:
 *   md5hex = MD5(trackId) as lowercase hex
 *   key[i] = md5hex[i] XOR md5hex[i+16] XOR SECRET[i], i in 0..15
 */
export function deriveDeezerKey(trackId: string): Uint8Array {
  const hex = md5Hex(trackId);
  const key = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    key[i] = hex.charCodeAt(i) ^ hex.charCodeAt(i + 16) ^ SECRET[i]!;
  }
  return key;
}

// Expanded-key cache: the Blowfish key schedule costs ~1042 encryptions, far
// more than decrypting one typical Range request. Workers isolates are
// reused across requests, so caching per trackId is the single biggest
// free-tier CPU saving available. Bounded to avoid unbounded memory.
const MAX_CACHED_KEYS = 32;
const keyCache = new Map<string, DeezerCipher>();
const pendingKeys = new Map<string, Promise<DeezerCipher>>();

export function resetDeezerKeyCacheForTests(): void {
  keyCache.clear();
  pendingKeys.clear();
}

export async function getDeezerBlowfish(trackId: string): Promise<DeezerCipher> {
  const cached = keyCache.get(trackId);
  if (cached !== undefined) {
    keyCache.delete(trackId);
    keyCache.set(trackId, cached); // LRU refresh
    return cached;
  }
  let pending = pendingKeys.get(trackId);
  if (pending === undefined) {
    pending = (async () => {
      const key = deriveDeezerKey(trackId);
      return (await WasmBlowfish.create(key)) ?? new Blowfish(key);
    })();
    pendingKeys.set(trackId, pending);
  }
  try {
    const cipher = await pending;
    keyCache.set(trackId, cipher);
    while (keyCache.size > MAX_CACHED_KEYS) {
      keyCache.delete(keyCache.keys().next().value!);
    }
    return cipher;
  } finally {
    pendingKeys.delete(trackId);
  }
}

/**
 * Streaming decryptor for one Deezer media file.
 *
 * Layout: the file is processed in 2048-byte chunks; every chunk whose index
 * is a multiple of 3 (0, 3, 6, ...) is Blowfish-CBC encrypted (IV = 00..07);
 * the other chunks are plaintext. A trailing partial chunk (< 2048 bytes)
 * is never encrypted and passes through on flush().
 *
 * `startChunk` is the index of the first chunk in this stream, so callers
 * serving a Range request aligned down to a 2048 boundary stay in sync.
 */
export class DeezerChunkDecryptor {
  private carry: Uint8Array = new Uint8Array(0);
  private chunkIndex: number;

  constructor(
    private readonly blowfish: DeezerCipher,
    startChunk = 0,
  ) {
    this.chunkIndex = startChunk;
  }

  push(input: Uint8Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    let data = input;
    if (this.carry.length > 0) {
      const combined = new Uint8Array(this.carry.length + input.length);
      combined.set(this.carry);
      combined.set(input, this.carry.length);
      data = combined;
      this.carry = new Uint8Array(0);
    }
    let offset = 0;
    while (data.length - offset >= DEEZER_CHUNK_SIZE) {
      // Copy out of the (possibly large) network buffer before decrypting in
      // place, so the caller's buffer is never mutated. Plain chunks are
      // subarray views (zero-copy) when no carry reassembly was needed.
      let chunk: Uint8Array;
      if (offset === 0 && data === input && this.carry.length === 0) {
        chunk = data.subarray(0, DEEZER_CHUNK_SIZE);
      } else {
        chunk = data.slice(offset, offset + DEEZER_CHUNK_SIZE);
      }
      if (this.chunkIndex % 3 === 0) {
        this.blowfish.decryptCbcInPlace(chunk as Uint8Array, IV);
      }
      out.push(chunk);
      this.chunkIndex += 1;
      offset += DEEZER_CHUNK_SIZE;
    }
    if (offset < data.length) {
      this.carry = data.slice(offset);
    }
    return out;
  }

  flush(): Uint8Array[] {
    if (this.carry.length === 0) return [];
    const rest = this.carry;
    this.carry = new Uint8Array(0);
    return [rest];
  }
}
