import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, conexaoAtual, modoDemonstracao } = vi.hoisted(() => ({
  createClient: vi.fn(() => ({ auth: {} })),
  conexaoAtual: vi.fn(),
  modoDemonstracao: vi.fn(() => false),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient }));
vi.mock("./conexao", () => ({ conexaoAtual, modoDemonstracao }));
vi.mock("./supabase", () => ({ supabase: {} }));

import { fetchDemo } from "@/demo/fetchDemo";
import { criarClienteTemporario } from "./operadores";

describe("criarClienteTemporario", () => {
  beforeEach(() => {
    createClient.mockClear();
    conexaoAtual.mockReset();
    modoDemonstracao.mockReturnValue(false);
  });

  it("usa a conexão salva neste computador, sem guardar sessão", () => {
    conexaoAtual.mockReturnValue({ url: "https://empresa.supabase.co", chave: "chave-da-empresa" });
    criarClienteTemporario();
    expect(createClient).toHaveBeenCalledWith("https://empresa.supabase.co", "chave-da-empresa", {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  // #384: na demonstração o cadastro de operador também responde da memória;
  // sem isto ele ia pra rede e a tela dizia "sem conexão".
  it("na demonstração usa o fetch de mentira (nada sai do computador)", () => {
    modoDemonstracao.mockReturnValue(true);
    conexaoAtual.mockReturnValue({ url: "https://demonstracao.invalid", chave: "demo" });
    criarClienteTemporario();
    expect(createClient).toHaveBeenCalledWith("https://demonstracao.invalid", "demo", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetchDemo },
    });
  });

  it("dá erro claro em português quando não há conexão, sem cair no endereço de mentira", () => {
    conexaoAtual.mockReturnValue(null);
    expect(() => criarClienteTemporario()).toThrow(/não está ligado a nenhuma empresa/);
    expect(createClient).not.toHaveBeenCalled();
  });
});

// #1244: operador sem loja fica trancado fora. A trava vem antes de criar o
// login: depois dele, "criar de novo" já não funciona ("o usuário já existe").
describe("criarOperador", () => {
  it("recusa a lista de lojas vazia antes de criar o login", async () => {
    const signUp = vi.fn();
    createClient.mockReturnValueOnce({ auth: { signUp } } as never);
    conexaoAtual.mockReturnValue({ url: "https://empresa.supabase.co", chave: "chave" });
    const { criarOperador } = await import("./operadores");
    await expect(
      criarOperador(
        { usuario: "novo", nome: "Novo", admin: false, permissoes: [], ativo: true },
        "senha123",
        [],
      ),
    ).rejects.toThrow(/pelo menos uma loja/);
    expect(signUp).not.toHaveBeenCalled();
  });
});

// Leva 9 · 0.2 (#1317/#1370): a RLS nova (`operador_administra`) barra sem dar erro
// (zero linhas). A lib confere as linhas e a tela mostra o motivo.
describe("atualizarOperador confere as linhas afetadas", () => {
  async function comResposta(data: unknown, error: unknown = null) {
    const select = vi.fn().mockResolvedValue({ data, error });
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    const { supabase } = await import("./supabase");
    (supabase as unknown as { from: unknown }).from = vi.fn(() => ({ update }));
    const { atualizarOperador } = await import("./operadores");
    return { atualizarOperador, update, eq, select };
  }

  it("com uma linha alterada, segue", async () => {
    const { atualizarOperador, update } = await comResposta([{ id: "op-2" }]);
    await expect(atualizarOperador("op-2", { ativo: false })).resolves.toBeUndefined();
    expect(update).toHaveBeenCalledWith({ ativo: false });
  });

  it("com zero linhas (a RLS barrou calada), dá o erro com o motivo", async () => {
    const { atualizarOperador } = await comResposta([]);
    await expect(atualizarOperador("op-2", { ativo: false })).rejects.toThrow(
      "Você não pode alterar este operador: só o dono altera outro administrador, e ninguém altera quem trabalha em loja que não administra.",
    );
  });

  it("erro do banco sobe como veio (ex.: a loja ficaria sem admin)", async () => {
    const erroBanco = { message: 'A loja "Loja A" ficaria sem administrador ativo.', code: "23514" };
    const { atualizarOperador } = await comResposta(null, erroBanco);
    await expect(atualizarOperador("op-2", { ativo: false })).rejects.toBe(erroBanco);
  });
});

// Leva 9 · 0.3 (#1318): "Sair de todos os aparelhos". 1) signOut "others" apaga a
// renovação dos outros aparelhos; 2) o banco grava a hora, e todo crachá que já
// está na mão deixa de valer (até um renovado no meio do passo 1); 3) sai daqui.
describe("sairDeTodosOsAparelhos", () => {
  async function comRespostas(erros: { rpc?: unknown; others?: unknown } = {}) {
    const ordem: string[] = [];
    const rpc = vi.fn(async (nome: string) => {
      ordem.push(`rpc:${nome}`);
      return { data: null, error: erros.rpc ?? null };
    });
    const signOut = vi.fn(async (opcoes?: { scope?: string }) => {
      ordem.push(`signOut:${opcoes?.scope ?? "padrao"}`);
      return { error: opcoes?.scope === "others" ? (erros.others ?? null) : null };
    });
    const { supabase } = await import("./supabase");
    Object.assign(supabase as object, { rpc, auth: { signOut } });
    const { sairDeTodosOsAparelhos } = await import("./operadores");
    return { sairDeTodosOsAparelhos, ordem };
  }

  it("apaga a renovação dos outros, grava a hora no banco e só então sai daqui", async () => {
    const { sairDeTodosOsAparelhos, ordem } = await comRespostas();
    await expect(sairDeTodosOsAparelhos()).resolves.toBeUndefined();
    expect(ordem).toEqual(["signOut:others", "rpc:sair_de_todos_os_aparelhos", "signOut:local"]);
  });

  it("os outros não saíram: o erro sobe, nada é gravado e este aparelho fica (dá pra tentar de novo)", async () => {
    const erro = { message: "rede" };
    const { sairDeTodosOsAparelhos, ordem } = await comRespostas({ others: erro });
    await expect(sairDeTodosOsAparelhos()).rejects.toBe(erro);
    expect(ordem).toEqual(["signOut:others"]);
  });

  it("o banco recusou: o erro sobe e este aparelho fica (dá pra tentar de novo)", async () => {
    const erroBanco = { message: "sem conexão", code: "08006" };
    const { sairDeTodosOsAparelhos, ordem } = await comRespostas({ rpc: erroBanco });
    await expect(sairDeTodosOsAparelhos()).rejects.toBe(erroBanco);
    expect(ordem).toEqual(["signOut:others", "rpc:sair_de_todos_os_aparelhos"]);
  });
});

// Leva 9 · 0.3 (#1318): depois de trocar a senha, renova o crachá ANTES de
// confirmar. Assim a hora gravada é a do crachá novo, e todo crachá emitido
// antes da troca (até o de outro PC que entrou com a senha temporária) cai.
describe("confirmarTrocaSenha", () => {
  it("renova o crachá e só depois chama a confirmação", async () => {
    const ordem: string[] = [];
    const refreshSession = vi.fn(async () => {
      ordem.push("refreshSession");
      return { data: {}, error: null };
    });
    const invoke = vi.fn(async (nome: string, opcoes: { body: { acao: string } }) => {
      ordem.push(`invoke:${nome}:${opcoes.body.acao}`);
      return { data: { ok: true }, error: null };
    });
    const { supabase } = await import("./supabase");
    Object.assign(supabase as object, { auth: { refreshSession }, functions: { invoke } });
    const { confirmarTrocaSenha } = await import("./operadores");
    await expect(confirmarTrocaSenha()).resolves.toBeUndefined();
    expect(ordem).toEqual(["refreshSession", "invoke:redefinir-senha-operador:confirmar-troca"]);
  });

  it("não deu pra renovar: o erro sobe antes de confirmar", async () => {
    const erro = { message: "rede" };
    const invoke = vi.fn();
    const { supabase } = await import("./supabase");
    Object.assign(supabase as object, {
      auth: { refreshSession: vi.fn(async () => ({ data: {}, error: erro })) },
      functions: { invoke },
    });
    const { confirmarTrocaSenha } = await import("./operadores");
    await expect(confirmarTrocaSenha()).rejects.toBe(erro);
    expect(invoke).not.toHaveBeenCalled();
  });
});
