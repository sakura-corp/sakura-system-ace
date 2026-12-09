import { describe, expect, it } from "vitest";
import { podeAbrirNoNavegador } from "./linkExterno";

describe("podeAbrirNoNavegador", () => {
  it("abre o link do documento oficial da NFS-e no portal do Giap", () => {
    // Link no formato do que vem na confirmação da Giap (#773), com cidade fictícia.
    expect(podeAbrirNoNavegador("https://cidade-exemplo.giap.com.br/nfse/consulta")).toBe(true);
    // Outra prefeitura que também usa o Giap.
    expect(podeAbrirNoNavegador("https://outracidade.giap.com.br/ords/x")).toBe(true);
  });

  it("recusa qualquer outro site", () => {
    expect(podeAbrirNoNavegador("https://exemplo.test/")).toBe(false);
    expect(podeAbrirNoNavegador("https://giap.com.br.ladrao.test/")).toBe(false);
    expect(podeAbrirNoNavegador("https://ladraogiap.com.br/")).toBe(false);
    expect(podeAbrirNoNavegador("https://araraquara.giap.com.br@ladrao.test/")).toBe(false);
  });

  it("recusa o portal fora de https", () => {
    expect(podeAbrirNoNavegador("http://cidade-exemplo.giap.com.br/nfse/consulta")).toBe(false);
    expect(podeAbrirNoNavegador("file:///C:/Windows/System32/calc.exe")).toBe(false);
    expect(podeAbrirNoNavegador("javascript:alert(1)")).toBe(false);
  });

  it("recusa o que nem é endereço", () => {
    expect(podeAbrirNoNavegador("")).toBe(false);
    expect(podeAbrirNoNavegador("cidade-exemplo.giap.com.br")).toBe(false);
  });
});
