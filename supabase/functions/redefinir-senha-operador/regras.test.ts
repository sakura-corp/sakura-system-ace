import { describe, expect, it } from "vitest";
import { ALFABETO_SENHA, gerarSenhaTemporaria, podeRedefinirSenha } from "./regras";

const ADMIN = { admin: true, ativo: true };

describe("podeRedefinirSenha", () => {
  it("admin ativo redefine quem divide loja com ele", () => {
    expect(podeRedefinirSenha(ADMIN, ["A"], ["A"])).toBe(true);
    expect(podeRedefinirSenha(ADMIN, ["A", "B"], ["B", "C"])).toBe(true);
  });

  it("admin de uma loja NÃO redefine quem é só de outra (o dono, por exemplo)", () => {
    expect(podeRedefinirSenha(ADMIN, ["B"], ["A"])).toBe(false);
  });

  it("alvo sem loja nenhuma não é de ninguém", () => {
    expect(podeRedefinirSenha(ADMIN, ["A"], [])).toBe(false);
  });

  it("não-admin, inativo ou desconhecido nunca redefine", () => {
    expect(podeRedefinirSenha({ admin: false, ativo: true }, ["A"], ["A"])).toBe(false);
    expect(podeRedefinirSenha({ admin: true, ativo: false }, ["A"], ["A"])).toBe(false);
    expect(podeRedefinirSenha(null, ["A"], ["A"])).toBe(false);
    expect(podeRedefinirSenha(undefined, ["A"], ["A"])).toBe(false);
  });
});

describe("gerarSenhaTemporaria", () => {
  it("tem 10 caracteres, todos do alfabeto sem ambíguos", () => {
    const senha = gerarSenhaTemporaria();
    expect(senha).toHaveLength(10);
    for (const c of senha) expect(ALFABETO_SENHA).toContain(c);
  });

  it("usa o sorteador criptográfico (não Math.random) e descarta o viés", () => {
    const limite = 256 - (256 % ALFABETO_SENHA.length);
    let chamadas = 0;
    const senha = gerarSenhaTemporaria((n) => {
      chamadas++;
      // 1ª rodada: só bytes acima do limite (viés) — todos descartados.
      return chamadas === 1 ? new Uint8Array(n).fill(limite) : new Uint8Array(n).fill(0);
    });
    expect(chamadas).toBeGreaterThan(1);
    expect(senha).toBe(ALFABETO_SENHA[0].repeat(10));
  });

  it("duas senhas seguidas não repetem", () => {
    expect(gerarSenhaTemporaria()).not.toBe(gerarSenhaTemporaria());
  });
});
