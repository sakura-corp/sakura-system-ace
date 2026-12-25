/**
 * Excluir loja (#951): toda tabela cujo `loja_id` aponta pra `lojas` SEM
 * `on delete cascade`/`set null` prende a loja — o delete em `lojas` falha
 * com 23503 e a tela diz "essa loja ainda tem dados vinculados".
 *
 * Isso é o certo pra dado de negócio (de propósito), mas é defeito pra tabela
 * de configuração: essas têm que ser apagadas pela função `excluir_loja` do
 * banco (0109), antes da loja. Já esqueceram três vezes (Pix #941,
 * link de avaliação #945, textos de WhatsApp #951). Este teste lê as
 * migrations e exige que cada tabela dessas esteja numa das duas listas — a
 * próxima `configuracoes_*` nova reprova aqui, em vez de prender a loja.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Dado de negócio: trava a exclusão da loja DE PROPÓSITO (perder dado de
 * verdade sem querer é muito pior que deixar a loja inativa). Nunca apagar
 * uma destas dentro de `excluir_loja`.
 */
const TRAVAM_DE_PROPOSITO: Record<string, string> = {
  estoque_movimentos: "histórico de entrada e saída de estoque (0032)",
  contagens_estoque: "contagens de estoque feitas na loja (0032)",
  ordens_servico: "ordens de serviço, vendas e notas da loja (0032)",
  caixa_movimentos: "dinheiro que entrou e saiu do caixa (0032)",
  contas_pagar: "contas a pagar da loja (0032)",
  notas_fiscais_arquivos: "XML/PDF de notas fiscais, guarda obrigatória (0032)",
  funcionarios: "cadastro de funcionários e comissões (0032)",
  contas_receber: "contas a receber de clientes (0036)",
  pedidos_compra: "pedidos de compra a fornecedor (0039)",
  whatsapp_mensagens: "histórico de mensagens abertas, responde 'já cobrei?' (0052)",
  fechamentos_caixa: "fechamentos de caixa conferidos (0058)",
  comissoes_fechamentos: "fechamentos de comissão pagos (0059)",
  ordens_servico_trocas: "histórico das trocas em OS faturada (0087, #1145)",
  caixa_taxas_cartao: "taxa de cada venda no cartão (0089); sai junto com o lançamento",
  caixa_cartao_a_receber: "datas do cartão a receber (0089); saem junto com o lançamento",
  liberacoes: "quem liberou uma conferência da OS e por quê (0101, #1108); sai junto com a OS",
};

/** Tira os comentários `/* ... *\/` e `-- ...` (podem citar `references lojas` ou ter `;`). */
function semComentarios(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
}

// `references lojas`, com ou sem `public.`, aspas e `(id)` (sem coluna, o
// Postgres usa a chave primária). O que vem depois, até a vírgula, diz se
// tem `on delete`.
const REF_LOJAS = /references\s+(?:"?public"?\.)?"?lojas"?(?!\w)\s*(?:\(\s*"?id"?\s*\))?([^,)]*)/gi;
const NOME = /^\s*(?:create\s+table|alter\s+table)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?(?:public\.)?(\w+)/i;
const DROP = /^\s*drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?(\w+)/i;

/**
 * Lê as migrations em ordem e devolve, pra cada tabela que aponta pra
 * `lojas`, se ela trava a exclusão (sem cascade/set null).
 *
 * Uma vez que trava, continua travando até um `drop table`: uma FK nova com
 * cascade não apaga a antiga sem cascade, e o leitor não sabe seguir
 * `drop constraint`. Se um dia uma migration trocar a FK por uma com
 * cascade de verdade, este teste reprova pedindo pra tabela ficar numa das
 * listas — aí ajuste o teste (reprovar à toa é melhor que deixar passar).
 */
function tabelasQueApontamPraLojas(): { travam: Set<string>; naoEntendi: string[] } {
  const estado = new Map<string, boolean>();
  const naoEntendi: string[] = [];
  const arquivos = readdirSync("supabase/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort();

  for (const arquivo of arquivos) {
    const sql = semComentarios(readFileSync(`supabase/migrations/${arquivo}`, "utf8"));
    for (const comando of sql.split(";")) {
      const drop = DROP.exec(comando);
      if (drop) {
        estado.delete(drop[1].toLowerCase());
        continue;
      }
      const refs = [...comando.matchAll(REF_LOJAS)];
      if (refs.length === 0) continue;
      const nome = NOME.exec(comando);
      if (!nome) {
        naoEntendi.push(`${arquivo}: ${comando.trim().slice(0, 80)}`);
        continue;
      }
      const trava = refs.some((r) => !/on\s+delete\s+(cascade|set\s+null)/i.test(r[1]));
      const tabela = nome[1].toLowerCase();
      estado.set(tabela, estado.get(tabela) === true || trava);
    }
  }

  const travam = new Set([...estado].filter(([, trava]) => trava).map(([t]) => t));
  return { travam, naoEntendi };
}

/** As tabelas que a última definição de `excluir_loja` apaga antes da loja. */
function tabelasQueExcluirLojaApaga(): string[] {
  const corpos = readdirSync("supabase/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort()
    .flatMap((arquivo) => {
      const sql = semComentarios(readFileSync(`supabase/migrations/${arquivo}`, "utf8"));
      const corpo = /function\s+excluir_loja\s*\([\s\S]*?\$\$([\s\S]*?)\$\$/i.exec(sql);
      return corpo ? [corpo[1]] : [];
    });
  const apagadas = [...(corpos.at(-1) ?? "").matchAll(/delete\s+from\s+(\w+)/gi)].map((m) => m[1]);
  return apagadas.filter((t) => t !== "lojas");
}

describe("tabelas que apontam pra lojas sem cascade", () => {
  const { travam, naoEntendi } = tabelasQueApontamPraLojas();
  const config = new Set<string>(tabelasQueExcluirLojaApaga());

  it("o leitor entendeu toda migration que cita `references lojas`", () => {
    expect(naoEntendi, "Comando com `references lojas` que o teste não soube ler").toEqual([]);
  });

  it("cada uma é configuração (apagada junto) ou dado de negócio (trava de propósito)", () => {
    const semDono = [...travam].filter((t) => !config.has(t) && !(t in TRAVAM_DE_PROPOSITO));
    expect(
      semDono,
      "Tabela nova com loja_id sem cascade. É configuração? Apague-a em excluir_loja " +
        "(migration nova que recria a função). É dado de negócio? Ponha em TRAVAM_DE_PROPOSITO neste teste, com o porquê.",
    ).toEqual([]);
  });

  it("nenhuma tabela está nas duas listas", () => {
    const nasDuas = [...config].filter((t) => t in TRAVAM_DE_PROPOSITO);
    expect(nasDuas).toEqual([]);
  });

  it("as listas não citam tabela que não existe mais (ou que já tem cascade)", () => {
    const sobrando = [...config, ...Object.keys(TRAVAM_DE_PROPOSITO)].filter((t) => !travam.has(t));
    expect(sobrando).toEqual([]);
  });
});
