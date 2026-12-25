// A promessa: toda trava do banco tem uma frase em português na tela. Sem
// este teste, a próxima migration com um `ck_...` novo faria quem esbarra
// nela ler "violates check constraint", que não diz o que fazer.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/auth-js";
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/functions-js";
import { StorageApiError, StorageUnknownError } from "@supabase/storage-js";
import { afterEach, describe, expect, it } from "vitest";
import { TRAVAS_DO_BANCO } from "@/schemas/conferencia";
import { situacaoDoEsquema } from "@/schemas/versaoEsquema";
import {
  MENSAGEM_BANCO_DESATUALIZADO,
  MENSAGEM_DA_TRAVA,
  MENSAGEM_SEM_CONEXAO,
  MENSAGEM_SEM_PERMISSAO,
  MENSAGEM_TRAVAMENTO_MUTUO,
  bloqueiosDaRecusa,
  ehErroDeRede,
  fraseDaTravaDeConferencia,
  guardarSituacaoDoEsquema,
  mensagemDeErro,
  traduzirTrava,
} from "./errors";

const PASTA = "supabase/migrations";

function travasDasMigrations(): string[] {
  const nomes = new Set<string>();
  for (const arquivo of readdirSync(PASTA)) {
    if (!arquivo.endsWith(".sql")) continue;
    const texto = readFileSync(join(PASTA, arquivo), "utf8");
    for (const casou of texto.matchAll(/\b(ck_[a-z0-9_]+)\b/g)) nomes.add(casou[1]);
  }
  return [...nomes].sort();
}

describe("MENSAGEM_DA_TRAVA", () => {
  it("toda trava ck_ das migrations tem frase", () => {
    const semFrase = travasDasMigrations().filter((nome) => !(nome in MENSAGEM_DA_TRAVA));
    expect(semFrase, "Trava nova precisa de frase em src/lib/errors.ts").toEqual([]);
  });

  it("e não sobra frase de trava que não existe mais", () => {
    const existentes = new Set(travasDasMigrations());
    expect(Object.keys(MENSAGEM_DA_TRAVA).filter((n) => !existentes.has(n))).toEqual([]);
  });
});

describe("mensagemDeErro", () => {
  it("o e-mail que o Supabase recusa (usuário de operador com espaço) vira português (#1195)", () => {
    const doAuth = { name: "AuthApiError", status: 400, message: "Unable to validate email address: invalid format" };
    expect(mensagemDeErro(doAuth)).toBe(
      "O usuário não pode ter espaço, acento nem símbolo: use só letras, números, ponto, hífen ou sublinhado (ex.: joao.silva).",
    );
  });

  it("troca a mensagem crua da trava pela frase", () => {
    const erro = {
      code: "23514",
      message: 'new row for relation "pecas" violates check constraint "ck_pecas_preco_venda"',
    };
    expect(mensagemDeErro(erro)).toBe("O preço de venda não pode ser negativo.");
  });

  it("a trava que vem do gatilho do orçamento (0065) também vira frase", () => {
    const erro = {
      code: "23514",
      message:
        'new row for relation "ordens_servico" violates check constraint "ck_ordens_servico_transicao_orcamento"',
    };
    expect(mensagemDeErro(erro)).toMatch(/recusado só volta pelo botão "Reabrir orçamento"/);
  });

  it("trava desconhecida e erro comum passam como vieram", () => {
    expect(traduzirTrava('violates check constraint "algo_de_fora"')).toBeNull();
    expect(mensagemDeErro({ message: "falhou a rede" })).toBe("falhou a rede");
    expect(mensagemDeErro(new Error("x"))).toBe("x");
    expect(mensagemDeErro(null)).toMatch(/Erro desconhecido/);
  });
});

// A recusa do gatilho da 0101 ao encerrar a OS sem a liberação (#1108): o
// banco manda os ids das regras; a tela tem de dizer o que falta e o que fazer.
describe("trava das conferências da OS (#1108)", () => {
  const LIBERAR = 'Abra a OS e use "Liberar mesmo assim" (ou "Pedir liberação").';

  it("uma regra: diz o que falta e o caminho", () => {
    const erro = {
      code: "SK108",
      message: "trava_conferencia:km_faltando",
      details: "Esta OS não pode ser encerrada sem a liberação...",
      hint: null,
    };
    expect(mensagemDeErro(erro)).toBe(`Esta OS não pode ser encerrada: falta a quilometragem. ${LIBERAR}`);
  });

  it("duas e três regras, juntas em português, na ordem do banco", () => {
    expect(traduzirTrava("trava_conferencia:os_sem_veiculo,item_zerado")).toBe(
      `Esta OS não pode ser encerrada: está sem veículo e tem item de R$ 0,00. ${LIBERAR}`,
    );
    expect(traduzirTrava("trava_conferencia:km_faltando,os_sem_veiculo,item_zerado")).toBe(
      `Esta OS não pode ser encerrada: falta a quilometragem, está sem veículo e tem item de R$ 0,00. ${LIBERAR}`,
    );
  });

  it("falta preço (#1322): manda pôr o preço, e só fala em liberar se há o que liberar", () => {
    expect(traduzirTrava("trava_conferencia:falta_preco")).toBe(
      "Esta OS não pode ser encerrada: tem peça sem cadastro e sem preço. Abra a OS e ponha o preço.",
    );
    expect(traduzirTrava("trava_conferencia:falta_preco,item_zerado")).toBe(
      "Esta OS não pode ser encerrada: tem peça sem cadastro e sem preço e tem item de R$ 0,00. " +
        'Abra a OS, ponha o preço que falta e use "Liberar mesmo assim" (ou "Pedir liberação").',
    );
  });

  it("embrulhada por quem relançou só a mensagem também vira frase", () => {
    expect(mensagemDeErro(new Error("Não deu: trava_conferencia:item_zerado"))).toBe(
      `Esta OS não pode ser encerrada: tem item de R$ 0,00. ${LIBERAR}`,
    );
  });

  it("id que este programa não conhece (banco mais novo) não some com a recusa", () => {
    expect(bloqueiosDaRecusa({ message: "trava_conferencia:regra_nova,km_faltando" })).toEqual(["km_faltando"]);
    expect(bloqueiosDaRecusa("trava_conferencia:regra_nova")).toEqual([]);
    expect(bloqueiosDaRecusa("trava_conferencia:constructor")).toEqual([]);
    expect(traduzirTrava("trava_conferencia:regra_nova")).toBe(
      `Esta OS não pode ser encerrada: falta conferir um item. ${LIBERAR}`,
    );
  });

  it("o que não é a recusa devolve null", () => {
    expect(bloqueiosDaRecusa(null)).toBeNull();
    expect(bloqueiosDaRecusa({ code: "SK803", message: "Esta OS mudou em outro computador." })).toBeNull();
    expect(bloqueiosDaRecusa(new Error("km_faltando"))).toBeNull();
  });

  it("toda regra que o banco trava tem frase", () => {
    for (const id of TRAVAS_DO_BANCO) {
      expect(fraseDaTravaDeConferencia([id])).not.toMatch(/undefined|falta conferir um item/);
    }
  });
});

// Desde a 0056/0061 a permissão de módulo é conferida no banco. Quando ele
// recusa uma gravação, a frase crua do Postgres não diz o que fazer.
describe("recusa por permissão", () => {
  it("vira uma frase que diz a quem pedir", () => {
    const erro = {
      code: "42501",
      message: 'new row violates row-level security policy for table "contas_receber"',
    };
    expect(mensagemDeErro(erro)).toBe(MENSAGEM_SEM_PERMISSAO);
    expect(MENSAGEM_SEM_PERMISSAO).toMatch(/Configurações → Operadores/);
  });
});

// #803: dois computadores esbarrando um no outro (juntar peças × uma OS, por
// exemplo) fazem o Postgres desfazer um dos dois. O banco desfaz direito, mas
// a frase vinha em inglês.
describe("travamento mútuo (deadlock)", () => {
  it("vira uma frase em português que manda tentar de novo", () => {
    const erro = {
      code: "40P01",
      message: "deadlock detected",
      details: "Process 123 waits for ShareLock on transaction 456; blocked by process 789.",
    };
    expect(mensagemDeErro(erro)).toBe(MENSAGEM_TRAVAMENTO_MUTUO);
    expect(MENSAGEM_TRAVAMENTO_MUTUO).toMatch(/tente de novo/i);
  });

  it("pelo código 40P01, mesmo com a frase em outro idioma", () => {
    expect(mensagemDeErro({ code: "40P01", message: "impasse détecté" })).toBe(
      MENSAGEM_TRAVAMENTO_MUTUO,
    );
  });

  it("pela frase, mesmo embrulhada por quem chamou", () => {
    expect(mensagemDeErro(new Error("O orçamento não foi aprovado: deadlock detected"))).toBe(
      MENSAGEM_TRAVAMENTO_MUTUO,
    );
  });
});

// #1000: o aviso "o banco ainda não foi atualizado" é decidido pela VERSÃO do
// banco (a que o programa já lê ao abrir), não por uma lista de nomes escrita
// à mão. Banco atrás do programa + erro de "objeto que falta" = o aviso. Banco
// em dia, à frente ou de versão desconhecida = a mensagem original, que mostra
// o defeito em vez de escondê-lo (é aviso, nunca tranca).
describe("aviso de banco desatualizado, pela versão do banco", () => {
  const SITUACOES = {
    atrasado: situacaoDoEsquema(93, 94, {}),
    // Migration com `versao-minima-do-programa`: o programa chega antes de
    // propósito (ex.: criar orçamento antes da 0065). O banco também está atrás.
    esperando: situacaoDoEsquema(93, 94, { 94: "0.9.60" }),
    emDia: situacaoDoEsquema(94, 94, {}),
    aFrente: situacaoDoEsquema(95, 94, {}),
    desconhecido: situacaoDoEsquema(null, 94, {}),
  };

  // Um exemplo de cada erro de "objeto que falta", com a frase que o
  // PostgREST ou o Postgres mandam de verdade.
  const OBJETO_QUE_FALTA = [
    {
      code: "PGRST200",
      message: "Could not find a relationship between 'ordens_servico' and 'ordens_servico_clientes' in the schema cache",
    },
    {
      code: "PGRST202",
      message: "Could not find the function public.corrigir_valor_os(p_os_id) in the schema cache",
    },
    { code: "PGRST204", message: "Could not find the 'origem_detalhe' column of 'clientes' in the schema cache" },
    { code: "PGRST205", message: "Could not find the table 'public.configuracoes_atendimento' in the schema cache" },
    { code: "42703", message: "column clientes.origem_detalhe does not exist" },
    { code: "42P01", message: 'relation "configuracoes_atendimento" does not exist' },
    { code: "42883", message: "function public.corrigir_valor_os(uuid, numeric) does not exist" },
  ];

  afterEach(() => guardarSituacaoDoEsquema(SITUACOES.desconhecido));

  it.each(OBJETO_QUE_FALTA)("$code com o banco atrasado vira o aviso", (erro) => {
    guardarSituacaoDoEsquema(SITUACOES.atrasado);
    expect(mensagemDeErro(erro)).toBe(MENSAGEM_BANCO_DESATUALIZADO);
  });

  it.each(OBJETO_QUE_FALTA)("$code com o banco esperando os computadores vira o aviso", (erro) => {
    guardarSituacaoDoEsquema(SITUACOES.esperando);
    expect(mensagemDeErro(erro)).toBe(MENSAGEM_BANCO_DESATUALIZADO);
  });

  it.each(OBJETO_QUE_FALTA)("$code com o banco em dia passa como veio (é defeito, não atraso)", (erro) => {
    guardarSituacaoDoEsquema(SITUACOES.emDia);
    expect(mensagemDeErro(erro)).toBe(erro.message);
  });

  it.each(OBJETO_QUE_FALTA)("$code com o banco à frente do programa passa como veio", (erro) => {
    guardarSituacaoDoEsquema(SITUACOES.aFrente);
    expect(mensagemDeErro(erro)).toBe(erro.message);
  });

  it.each(OBJETO_QUE_FALTA)("$code com a versão do banco desconhecida passa como veio", (erro) => {
    guardarSituacaoDoEsquema(SITUACOES.desconhecido);
    expect(mensagemDeErro(erro)).toBe(erro.message);
  });

  it("com o banco atrasado, a frase embrulhada sem o código também vira o aviso", () => {
    // Quem chamou às vezes relança só a frase (`new Error(error.message)`).
    guardarSituacaoDoEsquema(SITUACOES.atrasado);
    for (const erro of OBJETO_QUE_FALTA) {
      expect(mensagemDeErro(new Error(erro.message)), erro.code).toBe(MENSAGEM_BANCO_DESATUALIZADO);
    }
  });

  it("com o banco atrasado, erro que não é de objeto que falta segue o caminho de sempre", () => {
    guardarSituacaoDoEsquema(SITUACOES.atrasado);
    const trava = {
      code: "23514",
      message: 'new row for relation "pecas" violates check constraint "ck_pecas_preco_venda"',
    };
    expect(mensagemDeErro(trava)).toBe("O preço de venda não pode ser negativo.");
    expect(mensagemDeErro({ code: "42501", message: "permission denied for table pecas" })).toBe(
      "permission denied for table pecas",
    );
    expect(mensagemDeErro({ message: "falhou a rede" })).toBe("falhou a rede");
    // Trava que falta (42704) cita "for relation", mas não é tabela que falta.
    const travaQueFalta = 'constraint "ck_x" for relation "pecas" does not exist';
    expect(mensagemDeErro(new Error(travaQueFalta))).toBe(travaQueFalta);
  });
});

// #374: a internet da loja cai (o roteador reinicia, o cabo solta) e a tela
// mostrava "TypeError: Failed to fetch". A queda chega de vários jeitos —
// cada biblioteca do Supabase embrulha o erro do navegador no seu próprio —,
// e nenhum deles pode ser confundido com uma recusa do banco: aí a frase
// "sem conexão" mandaria a pessoa conferir a rede à toa.
describe("ehErroDeRede", () => {
  const quedaDoNavegador = () => new TypeError("Failed to fetch");

  it("reconhece o TypeError do navegador, em cada navegador", () => {
    expect(ehErroDeRede(new TypeError("Failed to fetch"))).toBe(true); // Chromium/Electron
    expect(ehErroDeRede(new TypeError("NetworkError when attempting to fetch resource."))).toBe(true); // Firefox
    expect(ehErroDeRede(new TypeError("Load failed"))).toBe(true); // Safari
    expect(ehErroDeRede(new TypeError("Network request failed"))).toBe(true);
  });

  it("reconhece o erro do PostgREST (.from/.rpc), que vem como objeto e com o nome na frente", () => {
    // Do jeito que o postgrest-js 2.110.9 devolve em `{ error }` quando o fetch lança.
    const erro = {
      message: "TypeError: Failed to fetch",
      details: "TypeError: Failed to fetch\n    at ...",
      hint: "",
      code: "",
    };
    expect(ehErroDeRede(erro)).toBe(true);
  });

  it("reconhece o erro do login (auth), do arquivo (storage) e da função (functions)", () => {
    expect(ehErroDeRede(new AuthRetryableFetchError("Failed to fetch", 0))).toBe(true);
    expect(ehErroDeRede(new StorageUnknownError("Failed to fetch", quedaDoNavegador()))).toBe(true);
    expect(ehErroDeRede(new FunctionsFetchError(quedaDoNavegador()))).toBe(true);
  });

  it("não confunde com recusa do banco", () => {
    const rls = { code: "42501", message: 'new row violates row-level security policy for table "clientes"' };
    const trava = {
      code: "23514",
      message: 'new row for relation "pecas" violates check constraint "ck_pecas_preco_venda"',
    };
    const semTabela = { code: "42P01", message: 'relation "clientes_janela" does not exist' };
    const semTabelaNoCache = {
      code: "PGRST205",
      message: "Could not find the table 'public.clientes_janela' in the schema cache",
    };
    const deadlock = { code: "40P01", message: "deadlock detected" };
    for (const erro of [rls, trava, semTabela, semTabelaNoCache, deadlock]) {
      expect(ehErroDeRede(erro), erro.message).toBe(false);
    }
    // Código do banco preenchido manda, mesmo que a frase pareça de rede.
    expect(ehErroDeRede({ code: "08006", message: "Failed to fetch" })).toBe(false);
  });

  it("não confunde com o servidor que respondeu com erro (ele respondeu: a rede está de pé)", () => {
    expect(ehErroDeRede(new AuthRetryableFetchError("Service Unavailable", 503))).toBe(false);
    expect(ehErroDeRede(new AuthApiError("Invalid login credentials", 400, "invalid_credentials"))).toBe(false);
    expect(ehErroDeRede(new StorageApiError("Object not found", 404, "not_found"))).toBe(false);
    expect(ehErroDeRede(new FunctionsHttpError(new Response("x", { status: 500 })))).toBe(false);
  });

  it("cancelar não é queda (o AbortError de quem desistiu do pedido)", () => {
    const cancelado = new DOMException("This operation was aborted", "AbortError");
    expect(ehErroDeRede(cancelado)).toBe(false);
    expect(ehErroDeRede({ message: "AbortError: This operation was aborted", details: "", hint: "", code: "" }))
      .toBe(false);
    expect(ehErroDeRede(new AuthRetryableFetchError("This operation was aborted", 0))).toBe(false);
    expect(ehErroDeRede(new StorageUnknownError("aborted", cancelado))).toBe(false);
    expect(ehErroDeRede(new FunctionsFetchError(cancelado))).toBe(false);
  });

  it("não reconhece qualquer coisa", () => {
    expect(ehErroDeRede("Failed to fetch")).toBe(false);
    expect(ehErroDeRede("qualquer coisa")).toBe(false);
    expect(ehErroDeRede(null)).toBe(false);
    expect(ehErroDeRede(undefined)).toBe(false);
    expect(ehErroDeRede(new Error("x"))).toBe(false);
    expect(ehErroDeRede({ message: "falhou a rede" })).toBe(false);
    // Uma frase nossa que só cita a do navegador não é a queda.
    expect(ehErroDeRede(new Error("Não deu pra emitir: Failed to fetch the XML from Focus"))).toBe(false);
  });
});

describe("mensagemDeErro com a rede caída", () => {
  it("vira a frase de sem conexão, em todas as formas", () => {
    expect(mensagemDeErro(new TypeError("Failed to fetch"))).toBe(MENSAGEM_SEM_CONEXAO);
    expect(mensagemDeErro({ message: "TypeError: Failed to fetch", details: "", hint: "", code: "" }))
      .toBe(MENSAGEM_SEM_CONEXAO);
    expect(mensagemDeErro(new AuthRetryableFetchError("Failed to fetch", 0))).toBe(MENSAGEM_SEM_CONEXAO);
    expect(mensagemDeErro(new FunctionsFetchError(new TypeError("Failed to fetch")))).toBe(MENSAGEM_SEM_CONEXAO);
    expect(MENSAGEM_SEM_CONEXAO).toBe("Sem conexão com a internet. Confira a rede e tente de novo.");
  });

  it("e a recusa do banco continua com a frase dela", () => {
    expect(mensagemDeErro({ code: "42501", message: "new row violates row-level security policy" }))
      .toBe(MENSAGEM_SEM_PERMISSAO);
  });
});
