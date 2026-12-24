/**
 * #1400: o aparelho derrubado descobre sozinho que caiu. A regra é a do banco
 * (0103): o crachá vale se `iat >= sessoes_validas_desde`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));
vi.mock("./supabase", () => ({ supabase: { auth: { getSession }, from } }));

const { crachaAnteriorA, sessaoFoiEncerrada } = await import("./sessaoEncerrada");

const MEIO_DIA = 1_800_000_000; // segundos
const emTexto = (fracao = "") =>
  `${new Date(MEIO_DIA * 1000).toISOString().replace(".000Z", "")}${fracao}+00:00`;

function cracha(iat: unknown) {
  return `cab.${Buffer.from(JSON.stringify({ iat, nome: "Operação Exemplo" })).toString("base64url")}.assinatura`;
}
const sessao = (token: string, id = "u1") => ({ data: { session: { access_token: token, user: { id } } } });

beforeEach(() => {
  vi.clearAllMocks();
  getSession.mockResolvedValue(sessao(cracha(MEIO_DIA - 100)));
  maybeSingle.mockResolvedValue({ data: { sessoes_validas_desde: emTexto() }, error: null });
});

describe("crachaAnteriorA: a mesma conta do banco", () => {
  it("crachá mais velho que a data: recusado", () => {
    expect(crachaAnteriorA(MEIO_DIA - 1, emTexto())).toBe(true);
  });
  it("mesmo segundo, data sem fração: vale (é o aparelho que trocou a senha)", () => {
    expect(crachaAnteriorA(MEIO_DIA, emTexto())).toBe(false);
  });
  it("mesmo segundo, data com microssegundos: recusado, como no banco", () => {
    expect(crachaAnteriorA(MEIO_DIA, emTexto(".000456"))).toBe(true);
    expect(crachaAnteriorA(MEIO_DIA + 1, emTexto(".999999"))).toBe(false);
  });
  it("data nula, ausente ou ilegível: nunca recusa", () => {
    for (const desde of [null, undefined, "", "ontem", 123]) {
      expect(crachaAnteriorA(0, desde)).toBe(false);
    }
  });
});

describe("sessaoFoiEncerrada", () => {
  it("crachá anterior à data: sim, lendo só a própria linha", async () => {
    await expect(sessaoFoiEncerrada()).resolves.toBe(true);
    expect(from).toHaveBeenCalledWith("operadores");
    expect(select).toHaveBeenCalledWith("sessoes_validas_desde");
    expect(eq).toHaveBeenCalledWith("id", "u1");
  });
  it("crachá renovado durante a consulta: vale o atual", async () => {
    getSession
      .mockResolvedValueOnce(sessao(cracha(MEIO_DIA - 100)))
      .mockResolvedValue(sessao(cracha(MEIO_DIA)));
    await expect(sessaoFoiEncerrada()).resolves.toBe(false);
  });
  it("outra pessoa entrou durante a consulta: a resposta velha não vale", async () => {
    getSession
      .mockResolvedValueOnce(sessao(cracha(MEIO_DIA - 100)))
      .mockResolvedValue(sessao(cracha(MEIO_DIA - 100), "u2"));
    await expect(sessaoFoiEncerrada()).resolves.toBe(false);
  });
  it.each([
    ["erro do Supabase (banco sem a coluna)", () => maybeSingle.mockResolvedValue({ data: null, error: { code: "42703" } })],
    ["rede fora", () => maybeSingle.mockRejectedValue(new TypeError("Failed to fetch"))],
    ["resposta vazia", () => maybeSingle.mockResolvedValue({ data: null, error: null })],
    ["data nula", () => maybeSingle.mockResolvedValue({ data: { sessoes_validas_desde: null }, error: null })],
    ["crachá ilegível", () => getSession.mockResolvedValue(sessao("isto-nao-e-um-cracha"))],
    ["crachá sem iat", () => getSession.mockResolvedValue(sessao(cracha(undefined)))],
    ["sem sessão", () => getSession.mockResolvedValue({ data: { session: null } })],
    ["getSession falhou", () => getSession.mockRejectedValue(new Error("x"))],
  ])("%s: não", async (_nome, preparar) => {
    preparar();
    await expect(sessaoFoiEncerrada()).resolves.toBe(false);
  });
});
