import { describe, expect, it } from "vitest";
import { ALFABETO_SENHA, gerarSenhaTemporaria, podeRedefinirSenha } from "./regras";

const op = (id: string, admin: boolean, ativo = true) => ({ id, admin, ativo });
// O dono da empresa (coluna operadores.dono, 0102): sempre admin.
const dono = (id = "dono") => ({ id, admin: true, ativo: true, dono: true });

describe("podeRedefinirSenha", () => {
  it("admin só da A NÃO redefine o dono (A+B)", () => {
    expect(podeRedefinirSenha(op("a", true), dono(), ["A"], ["A", "B"])).toBe(false);
  });
  it("o dono (A+B) redefine o admin só da A", () => {
    expect(podeRedefinirSenha(dono(), op("a", true), ["A", "B"], ["A"])).toBe(true);
  });
  it("loja de fachada: admin com lojas a mais NÃO redefine outro admin (#1395)", () => {
    expect(podeRedefinirSenha(op("a1", true), op("a2", true), ["A", "Z"], ["A"])).toBe(false);
  });
  it("loja de fachada: admin com lojas a mais NÃO redefine o dono (#1395)", () => {
    expect(podeRedefinirSenha(op("a1", true), dono(), ["A", "Z"], ["A"])).toBe(false);
  });
  it("o dono redefine outro admin com as mesmas lojas (empresa de 1 loja)", () => {
    expect(podeRedefinirSenha(dono(), op("a", true), ["A"], ["A"])).toBe(true);
  });
  it("o dono alcança quem é de loja em que ele não está", () => {
    expect(podeRedefinirSenha(dono(), op("b", false), ["A"], ["C"])).toBe(true);
  });
  it("o dono não redefine a própria senha por aqui", () => {
    expect(podeRedefinirSenha(dono(), dono(), ["A"], ["A"])).toBe(false);
  });
  it("dois admins da mesma loja única não tomam a conta um do outro", () => {
    expect(podeRedefinirSenha(op("a1", true), op("a2", true), ["A"], ["A"])).toBe(false);
  });
  it("admin da A redefine balconista da A", () => {
    expect(podeRedefinirSenha(op("a", true), op("b", false), ["A"], ["A"])).toBe(true);
  });
  it("balconista A+B: admin só da A recusa (uma loja do alvo está fora)", () => {
    expect(podeRedefinirSenha(op("a", true), op("b", false), ["A"], ["A", "B"])).toBe(false);
  });
  it("alvo sem loja nenhuma recusa", () => {
    expect(podeRedefinirSenha(op("a", true), op("b", false), ["A"], [])).toBe(false);
  });
  it("ninguém redefine a própria senha por aqui", () => {
    expect(podeRedefinirSenha(op("a", true), op("a", true), ["A", "B"], ["A"])).toBe(false);
  });
  it("não-admin, inativo ou desconhecido nunca redefine", () => {
    expect(podeRedefinirSenha(op("x", false), op("b", false), ["A"], ["A"])).toBe(false);
    expect(podeRedefinirSenha(op("x", true, false), op("b", false), ["A"], ["A"])).toBe(false);
    expect(podeRedefinirSenha(null, op("b", false), ["A"], ["A"])).toBe(false);
    expect(podeRedefinirSenha(op("a", true), null, ["A"], ["A"])).toBe(false);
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
