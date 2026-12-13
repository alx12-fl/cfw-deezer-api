import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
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
