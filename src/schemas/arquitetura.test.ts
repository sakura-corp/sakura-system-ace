import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Conta de dinheiro mora em `src/schemas/`, como função pura testada — nunca
 * dentro de um componente de tela.
 *
 * Este teste existe porque essa regra já estava escrita no PROJETO_STATUS.md e
 * **falhou cinco vezes de qualquer forma** (seção 6, itens 35, 38, 40 e 44):
 * o mesmo lucro calculado de três maneiras diferentes em três telas, o
 * desconto do item somindo da nota fiscal em três contas separadas, o ticket
 * médio dividindo por lançamento em vez de por ordem. Toda vez, a causa foi a
 * mesma: cada tela nova refez a conta por conta própria.
 *
 * As melhores regras deste projeto viraram mecanismo em vez de lembrete — o
 * teste que reprova quando o `instalacao-completa.sql` está desatualizado, o
 * `npm run contraste`, a regra de lint contra cortar o dia em UTC. Esta é a
 * mesma ideia.
 *
 * É tosco de propósito: erra para o lado de avisar demais. Isso é melhor que a
 * sexta divergência. Quando ele reclamar de algo legítimo, a saída certa é
 * mover a conta pra `src/schemas/` — e só se isso for de verdade impossível,
 * acrescentar uma exceção aqui embaixo, com o motivo escrito.
 */

/**
 * As pastas varridas. `src/lib/` entrou na #915: o documento de garantia
 * (`lib/garantiaDocumento.ts`) fazia o valor do item, os totais e as parcelas
 * à mão, e passou batido porque o teste só olhava `src/pages/`.
 *
 * Limite conhecido: o texto com crase é apagado antes de procurar, mas o que
 * está dentro de `${…}` fica (#979; ver `semComentarioNemTexto`). Ainda
 * escapam a template dentro de outra template (`${c ? `…` : a * b}`) e a
 * interpolação com chaves em dois níveis.
 */
const PASTAS_VARRIDAS = ["src/pages", "src/lib"];

/**
 * Casos que já estavam assim antes deste teste existir.
 *
 * Ficou vazia na #875 (a última, o valor do estoque da
 * `RelatoriosEstoqueSection`, foi pra `schemas/valorItem.ts`). Antes dela a
 * `LucratividadeSection` tinha saído na #379. A lista fica aqui, vazia, pra
 * que uma exceção futura precise vir com nome, sobrenome e motivo escrito —
 * nunca afrouxando o teste.
 */
// A chave é o caminho a partir da raiz (ex.: "src/pages/x/Y.tsx").
const DIVIDA_CONHECIDA: Record<string, string> = {};

function arquivosDeTela(pasta: string, prefixo = ""): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((entrada) => {
    const caminho = join(pasta, entrada.name);
    const relativo = prefixo ? `${prefixo}/${entrada.name}` : entrada.name;
    if (entrada.isDirectory()) return arquivosDeTela(caminho, relativo);
    if (!/\.tsx?$/.test(entrada.name)) return [];
    if (/\.test\.tsx?$/.test(entrada.name)) return [];
    return [relativo];
  });
}

/**
 * Tira comentário, texto entre aspas e fecha-tag de JSX antes de procurar.
 *
 * Sem isso o teste reclamaria de um comentário explicando o cuidado com o
 * lucro (o `PainelPage.tsx` tem um) ou de um rótulo de tela escrito
 * "Lucro do dia" — ruído que ensinaria a ignorar o teste.
 *
 * O fecha-tag entrou nessa lista depois de dois falsos positivos reais:
 * `{formatarPreco(peca.preco_custo)}</td>` foi acusado de fazer conta, porque
 * a barra de `</td>` parece uma divisão vindo logo depois do custo. Só o
 * fecha-tag (`</algo>` e `/>`) é apagado, de propósito — apagar tudo entre
 * `<` e `>` comeria comparação de verdade, tipo `if (dia < inicio || dia > fim)`.
 */
function semComentarioNemTexto(codigo: string): string {
  return codigo
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
    // O texto da template string some, mas o que está dentro de `${…}` fica:
    // a conta pode morar ali (#979: "3x de ${formatarMoeda(valor / parcelas)}"
    // passou batido porque a template inteira virava "``"). Aceita um nível
    // de chaves dentro da interpolação.
    .replace(
      /`(?:[^`\\]|\\.)*`/g,
      (template) =>
        "``" + (template.match(/\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g) ?? []).join(" "),
    )
    .replace(/<\/[A-Za-z][^>]*>/g, " ")
    .replace(/\/>/g, " ");
}

const PALAVRAS_DE_DINHEIRO = "lucro|ticket|margem|comissao|comissão";

const SUSPEITAS: { nome: string; padrao: RegExp }[] = [
  {
    nome: "lucro/ticket/margem/comissão entrando numa conta",
    // Um desses nomes de um lado de um operador de conta, ou de uma
    // atribuição que acumula (+=, -=).
    padrao: new RegExp(
      `(\\b[A-Za-z_$.]*(?:${PALAVRAS_DE_DINHEIRO})[A-Za-z_$]*\\s*(?:[-+*/]=|[-+*/](?!=))` +
        `|(?:[-+*/])\\s*[A-Za-z_$.]*(?:${PALAVRAS_DE_DINHEIRO})[A-Za-z_$]*\\b)`,
      "i",
    ),
  },
  {
    nome: "variável de lucro/ticket/margem/comissão recebendo uma conta",
    // A forma mais comum do bug, e a que passou batido na primeira versão
    // deste teste: `const lucro = vendas - custos`. Aqui o nome não está
    // colado num operador — ele está do lado esquerdo de um `=`, e a conta
    // acontece do lado direito. Era literalmente assim o item 40 da seção 6
    // ("lucrosMes = vendasMes - custosMes", que mostrava faturamento como
    // se fosse lucro).
    padrao: new RegExp(
      `\\b[A-Za-z_$.]*(?:${PALAVRAS_DE_DINHEIRO})[A-Za-z_$]*\\s*=\\s*[^;\\n=][^;\\n]*[-+*/](?!=)`,
      "i",
    ),
  },
  {
    nome: "preço de custo entrando numa conta",
    // `preco_custo` ou `.custo` multiplicado/somado — é como o custo real de
    // uma venda é levantado, e foi a origem dos itens 35, 38 e 40.
    padrao:
      /(preco_custo|\.custo)\b[^\n;]{0,40}?[-+*/](?!=)|[-+*/]\s*[A-Za-z_$.()?\s]{0,20}(preco_custo|\.custo)\b/,
  },
  {
    nome: "juros ou alíquota virando porcentagem",
    padrao: /\b[A-Za-z_$.]*(juros|aliquota|alíquota)[A-Za-z_$]*\s*\/\s*100|\*\s*1\.\d/i,
  },
  {
    nome: "valor do item (quantidade × preço) calculado na tela",
    // #875: o `arquitetura.test.ts` procurava só "lucro" e "preco_custo", e a
    // linha `quantidade * preco_unitario - desconto` passou batido em duas
    // telas da OS. Ela mora em `schemas/valorItem.ts` (`valorLiquidoDoItem`).
    // Aceita a conta embrulhada, como `paraNumero(item.quantidade) *
    // paraNumero(item.preco_unitario)` (revisão da #875).
    padrao:
      /\bquantidade\w*\)?\s*\*\s*[A-Za-z_$.(]*preco_unitario|preco_unitario\w*\)?\s*\*\s*[A-Za-z_$.(]*quantidade/,
  },
  {
    nome: "soma de valores em dinheiro feita na tela",
    // #875: `reduce((soma, m) => soma + m.valor, 0)` e o acumulador de mapa
    // `(mapa.get(x) ?? 0) + m.valor`, e o acumulador solto `total + m.valor`
    // (era assim no Diário do Caixa, que a primeira versão deixou passar). Soma de dinheiro usa o `somar` de
    // `schemas/dinheiro.ts` (fecha no centavo) ou uma função de `src/schemas/`.
    padrao:
      /reduce\(\s*\(\s*\w+\s*,\s*\w+\s*\)\s*=>\s*\w+\s*\+\s*\w+\.(?:valor|total)\b|\?\?\s*0\)\s*\+\s*\w+\.valor\b|\b(?:soma|total)\w*\s*\+\s*\w+\.valor\b/i,
  },
  {
    nome: "valor dividido pelas parcelas na tela",
    // #979: o faturamento mostrava "3x de R$ …" com `linha.valorCobrado /
    // linha.parcelas`, e R$100 em 3x aparecia como 3x de R$33,33 (R$99,99),
    // enquanto as parcelas de verdade somam R$100. O texto sai de
    // `textoDasParcelas` e a lista de `calcularListaParcelas`
    // (`schemas/faturamento.ts`).
    // Aceita a divisão embrulhada: `/ Number(linha.parcelas)`, `/ (n.parcelas || 1)`
    // e nomes como `numeroParcelas`.
    padrao: /\/\s*(?:Number\s*\(\s*|\(\s*)*(?:[A-Za-z_$][\w$]*\??\.)*\w*parcelas\b/i,
  },
];

const ONDE_A_CONTA_MORA =
  "conta de dinheiro vive em `src/schemas/` como função pura testada — " +
  "ver PROJETO_STATUS.md, seção 6, item 40";

describe("conta de dinheiro não mora na tela nem em src/lib", () => {
  const arquivos = PASTAS_VARRIDAS.flatMap((pasta) =>
    arquivosDeTela(pasta).map((relativo) => `${pasta}/${relativo}`),
  );

  it.each(PASTAS_VARRIDAS)("encontra arquivos pra varrer em %s", (pasta) => {
    // Se a pasta mudar de lugar e este teste passar a varrer o vazio, ele
    // ficaria verde sem checar nada — que é pior que estar vermelho.
    expect(arquivosDeTela(pasta).length).toBeGreaterThan(40);
  });

  it.each(arquivos)("%s", (relativo) => {
    const codigo = semComentarioNemTexto(readFileSync(relativo, "utf8"));

    const achados = SUSPEITAS.filter(({ padrao }) => padrao.test(codigo)).map(
      ({ nome }) => nome,
    );

    if (relativo in DIVIDA_CONHECIDA) {
      // Dívida anotada: o teste cobra que ela continue existindo. Se alguém
      // mover a conta pra src/schemas/, este teste reprova pedindo pra tirar a
      // linha da lista — é assim que a lista encolhe em vez de envelhecer.
      expect(
        achados,
        `${relativo} está na lista de dívida conhecida, mas não tem mais conta ` +
          `de dinheiro. Ótimo — apague a entrada dele em DIVIDA_CONHECIDA.`,
      ).not.toHaveLength(0);
      return;
    }

    expect(
      achados,
      `${relativo} parece fazer conta de dinheiro fora de src/schemas/ (${achados.join("; ")}). ` +
        `${ONDE_A_CONTA_MORA}.`,
    ).toHaveLength(0);
  });
});

/**
 * Dia de calendário (coluna `date`) mostrado com `new Date(...)` (#1005).
 *
 * `new Date("2026-11-15")` lê o dia como meia-noite em UTC; no horário de
 * Brasília isso cai às 21h do dia 14, e a tela mostra um dia antes. Foi assim
 * no vencimento das contas, na mensagem de cobrança do WhatsApp (que vai pro
 * cliente) e na data do pedido de compra. É o mesmo padrão dos itens 34, 42 e
 * 48 de `docs/licoes.md`.
 *
 * O jeito certo é o `diaBrasileiro()` de `src/lib/datas.ts`, que só reorganiza
 * o texto ("2026-11-15" → "15/11/2026"), sem fuso nenhum.
 *
 * Só as colunas `date` que já deram o defeito estão aqui. As colunas com hora
 * (`data_pagamento` das contas, `data_recebimento`, `data_fechamento`,
 * `data_abertura`) são `timestamptz` e com elas o `new Date` está certo.
 */
const PASTAS_DE_TELA = ["src/pages", "src/components"];
const COLUNAS_SO_DIA = ["vencimento", "data_pedido"];
const DIA_COM_NEW_DATE = new RegExp(
  `new Date\\(\\s*[A-Za-z_$][\\w$.?!]*\\.(?:${COLUNAS_SO_DIA.join("|")})\\b`,
);

/**
 * Aqui a varredura é linha a linha no texto cru, de propósito: o
 * `semComentarioNemTexto` apaga o que está entre crases, e a mensagem de
 * cobrança do WhatsApp (um dos lugares do defeito) é justamente um texto com
 * crase. Só a linha que é comentário fica de fora.
 */
function ehLinhaDeComentario(linha: string): boolean {
  return /^\s*(\/\/|\/\*|\*)/.test(linha);
}

describe("dia de calendário (coluna date) não passa por new Date na tela (#1005)", () => {
  const arquivos = PASTAS_DE_TELA.flatMap((pasta) =>
    arquivosDeTela(pasta).map((relativo) => `${pasta}/${relativo}`),
  );

  it.each(PASTAS_DE_TELA)("encontra arquivos pra varrer em %s", (pasta) => {
    expect(arquivosDeTela(pasta).length).toBeGreaterThan(5);
  });

  it("nenhuma tela faz new Date(<algo>.vencimento) nem new Date(<algo>.data_pedido)", () => {
    const achados = arquivos.flatMap((relativo) =>
      readFileSync(relativo, "utf8")
        .split("\n")
        .flatMap((linha, i) =>
          DIA_COM_NEW_DATE.test(linha) && !ehLinhaDeComentario(linha)
            ? [`${relativo}:${i + 1}`]
            : [],
        ),
    );

    expect(
      achados,
      `Dia de calendário passando por new Date (mostra um dia antes no horário de Brasília). ` +
        `Use diaBrasileiro() de src/lib/datas.ts. Lugares:\n${achados.join("\n")}`,
    ).toEqual([]);
  });
});

describe("custo do cadastro: ninguém pede a linha inteira de peças nem de serviços (#1328)", () => {
  // Desde a 0120 o banco recusa `select("*")` (e `select()`) nessas duas
  // tabelas, pra todo mundo. O `*` esquecido nos Retornos só apareceu na revisão.
  const LINHA_INTEIRA =
    /from\(\s*["'`](?:pecas|servicos)["'`]\s*\)(?:(?!from\()[^;])*?\.select\(\s*(?:["'`]\s*\*|\))/;

  it("nenhum arquivo do programa faz isso", () => {
    const culpados = arquivosDeTela("src").filter((relativo) =>
      LINHA_INTEIRA.test(readFileSync(join("src", relativo), "utf8")),
    );
    expect(culpados).toEqual([]);
  });

  it("a regra pega o que tem que pegar", () => {
    expect(LINHA_INTEIRA.test('supabase.from("servicos").select("*")')).toBe(true);
    expect(LINHA_INTEIRA.test('supabase\n.from("pecas")\n.insert(p)\n.select()\n.single()')).toBe(true);
    expect(LINHA_INTEIRA.test('supabase.from("pecas").select("id")')).toBe(false);
    expect(LINHA_INTEIRA.test('supabase.from("pecas_janela").select("*")')).toBe(false);
  });
});
