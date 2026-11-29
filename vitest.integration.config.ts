import { defineConfig } from "vitest/config";
import path from "node:path";

// Testes de integração contra o Supabase vinculado. Criam contas temporárias e as removem ao final.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/test/integration/**/*.int.ts"],
    testTimeout: 60000,
    hookTimeout: 120000,
    fileParallelism: false,
  },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
});
