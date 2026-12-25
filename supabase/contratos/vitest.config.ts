import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Só o scripts/testar-contratos.mjs usa isto. `@` aponta pro `src` da VERSÃO
// ANTERIOR do programa (tirado da tag do Git), e não pro deste código.
export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: { alias: { "@": `${process.env.CONTRATO_PROGRAMA}/src` } },
  test: {
    environment: "node",
    include: ["supabase/contratos/*.contrato.ts"],
    exclude: [],
    testTimeout: 20_000,
    env: { TZ: "America/Sao_Paulo" },
  },
});
