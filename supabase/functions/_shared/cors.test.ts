import { describe, expect, it } from "vitest";
import { cabecalhoDeOrigem, comCors } from "./cors";

describe("CORS das Edge Functions", () => {
  it("não devolve * para ninguém", () => {
    for (const origem of [null, "https://site-de-terceiro.example", "http://localhost:5173"]) {
      expect(cabecalhoDeOrigem(origem)["Access-Control-Allow-Origin"]).not.toBe("*");
    }
  });

  it("origem de terceiro e pedido sem origem não ganham permissão", () => {
    expect(cabecalhoDeOrigem("https://site-de-terceiro.example")["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(cabecalhoDeOrigem(null)["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("o servidor de desenvolvimento continua funcionando", () => {
    expect(cabecalhoDeOrigem("http://localhost:5173")["Access-Control-Allow-Origin"]).toBe("http://localhost:5173");
  });

  it("comCors põe o cabeçalho na resposta certa e preserva status e corpo", async () => {
    const pedido = new Request("https://f/x", { headers: { Origin: "http://127.0.0.1:5173" } });
    const r = comCors(pedido, new Response("{\"a\":1}", { status: 403 }));
    expect(r.status).toBe(403);
    expect(await r.text()).toBe("{\"a\":1}");
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("http://127.0.0.1:5173");
    const de3 = comCors(new Request("https://f/x", { headers: { Origin: "https://x.example" } }), new Response("ok"));
    expect(de3.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
