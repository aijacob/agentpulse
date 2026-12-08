import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", "integrations/openai": "src/integrations/openai.ts", "integrations/anthropic": "src/integrations/anthropic.ts" },
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  target: "node18",
  splitting: false,
});
