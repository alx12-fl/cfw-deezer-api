import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      // WASM imports are a Workers-only bundling feature (CompiledWasm);
      // under vitest they resolve to null and the TS Blowfish fallback is used.
      name: "wasm-as-null",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith(".wasm")) {
          return { code: "export default null;", map: null };
        }
        return null;
      },
    },
    {
      name: "yaml-as-text",
      transform(code, id) {
        if (id.endsWith(".yaml")) {
          return { code: `export default ${JSON.stringify(code)};`, map: null };
        }
        return null;
      },
    },
  ],
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    unstubGlobals: true,
  },
});
