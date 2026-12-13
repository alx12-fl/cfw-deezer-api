import wasmModule from "./blowfish.wasm";
import { Blowfish } from "./blowfish";

interface WasmExports {
  memory: WebAssembly.Memory;
  bf_init: (keyPtr: number, keyLen: number) => void;
  bf_decrypt_cbc: (ptr: number, len: number) => void;
  scratch: WebAssembly.Global;
}

const SCRATCH_SIZE = 8192;
const KEY_OFFSET = 4096;

/**
 * WASM-backed Blowfish (src/crypto/blowfish.c, built by scripts/gen-blowfish-c.py
 * + `zig cc -target wasm32-freestanding -O3`). Its CBC mode hardcodes the
 * Deezer IV (00..07), so the IV argument is ignored here — callers must only
 * use this for Deezer chunk decryption. Falls back to the TS Blowfish when
 * the WASM module is unavailable (e.g. under vitest/node).
 */
export class WasmBlowfish {
  private readonly exports: WasmExports;
  private readonly scratchAddr: number;
  private readonly fallback: Blowfish;

  private constructor(exports: WasmExports, key: Uint8Array) {
    this.exports = exports;
    this.scratchAddr = exports.scratch.value;
    this.fallback = new Blowfish(key);
    const mem = new Uint8Array(exports.memory.buffer);
    mem.set(key, this.scratchAddr + KEY_OFFSET);
    exports.bf_init(this.scratchAddr + KEY_OFFSET, key.length);
  }

  static async create(key: Uint8Array): Promise<WasmBlowfish | null> {
    try {
      if (!(wasmModule instanceof WebAssembly.Module)) return null;
      const instance = await WebAssembly.instantiate(wasmModule, {});
      const exports = instance.exports as unknown as WasmExports;
      if (typeof exports.bf_init !== "function" || typeof exports.bf_decrypt_cbc !== "function") {
        return null;
      }
      return new WasmBlowfish(exports, key);
    } catch {
      return null;
    }
  }

  decryptCbcInPlace(bytes: Uint8Array, _iv: Uint8Array, length = bytes.length): void {
    if (length > SCRATCH_SIZE) {
      this.fallback.decryptCbcInPlace(bytes, _iv, length);
      return;
    }
    const mem = new Uint8Array(this.exports.memory.buffer);
    mem.set(bytes.subarray(0, length), this.scratchAddr);
    this.exports.bf_decrypt_cbc(this.scratchAddr, length);
    bytes.set(mem.subarray(this.scratchAddr, this.scratchAddr + length), 0);
  }
}
