import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cabecalhoDeOrigem, comCors } from "./cors";

// Trava de propósito: o programa instalado é `file://` e manda `Origin: null`
// no pré-voo. Fechar o CORS derruba a emissão de nota (ver cors.ts).

describe("CORS das Edge Functions: * por decisão", () => {
  it("responde * para o programa instalado (Origin null), para o dev e para qualquer outro", () => {
    for (const origem of [null, "null", "file://", "http://localhost:5173", "https://qualquer.example"]) {
      expect(cabecalhoDeOrigem(origem)["Access-Control-Allow-Origin"]).toBe("*");
    }
  });

  it("comCors põe o * na resposta e preserva status e corpo", async () => {
    const pedido = new Request("https://f/x", { headers: { Origin: "null" } });
    const r = comCors(pedido, new Response("{\"a\":1}", { status: 403 }));
    expect(r.status).toBe(403);
    expect(await r.text()).toBe("{\"a\":1}");
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("as 5 funções passam TODA resposta por comCors (nenhuma esquece)", () => {
    const pasta = path.resolve(__dirname, "..");
    const funcoes = readdirSync(pasta).filter(
      (n) => !n.startsWith("_") && statSync(path.join(pasta, n)).isDirectory(),
    );
    expect(funcoes.length).toBeGreaterThanOrEqual(5);
    for (const nome of funcoes) {
      const fonte = readFileSync(path.join(pasta, nome, "index.ts"), "utf8");
      expect(fonte, nome).toMatch(/import \{ comCors \} from "\.\.\/_shared\/cors\.ts"/);
      expect(fonte, nome).toMatch(/comCors\(req,/);
    }
  });
});
