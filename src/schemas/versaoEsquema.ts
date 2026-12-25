// A conta do item TR-05.7: "o banco desta empresa está em dia com este
// programa?".
//
// Por que isso existe. O auto-update chega em todas as lojas no mesmo minuto;
// a migration é manual, um projeto Supabase por vez. Quando as duas coisas
// saem de sincronia, o app novo bate num `column ... does not exist` numa tela
// qualquer — erro que não diz nem o que aconteceu nem o que fazer. Aqui o app
// compara os dois números e responde em português.
//
// Regra que vale pro arquivo inteiro: isto vira AVISO, nunca tranca (item 33
// da seção 6 do PROJETO_STATUS — validação incerta que guarda a porta de
// entrada já deixou a usuária de fora do próprio sistema uma vez).

import { compararVersoes } from "./computadores";

/**
 * A maior migration que ESTA build do app espera encontrar no banco.
 *
 * Sobe junto com toda migration nova — `versaoEsquema.test.ts` reprova se
 * este número ficar pra trás da pasta `supabase/migrations/`.
 */
export const VERSAO_ESQUEMA_ESPERADA = 122;

/**
 * As migrations que declaram `-- versao-minima-do-programa: X`, com o X de
 * cada uma. Essas sobem DEPOIS da versão do programa, de propósito: o botão
 * "Atualizar o banco" espera todos os computadores chegarem em X (0062, 0065, 0069, 0070, 0074, 0076, 0077, 0101, 0108, 0113, 0116, 0118, 0120).
 * Então o programa novo passa dias num banco sem elas, e isso não é atraso:
 * a faixa amarela nessa espera viraria telefonema em toda loja (#757).
 *
 * `versaoEsquema.test.ts` reprova se esta lista não bater com a pasta
 * `supabase/migrations/`.
 */
export const MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES: Readonly<Record<number, string>> = {
  62: "0.9.43",
  65: "0.9.52",
  69: "0.9.54",
  70: "0.9.41",
  74: "0.9.55",
  // Nunca 0.9.55: a 0074 já espera a 0.9.55 e o botão segura a 0075 junto,
  // então o código que lê pelas janelas da 0075 só pode sair na 0.9.56
  // (cabeçalho da 0076).
  76: "0.9.56",
  // A 0077 (busca geral) não precisa de versão nenhuma, mas vem depois da
  // 0076 e o botão a segura junto: sem esta linha, um programa que já espera
  // a 0077 acenderia a faixa amarela nas lojas durante a espera (#757).
  77: "0.9.56",
  // A trava das conferências da OS (#1108): as versões até a 0.9.65 recebem a
  // recusa sem o botão de liberar (a 0.9.62 saiu SEM esta tela). Decisão da
  // dona (14/12/2026): a tela vai na próxima versão, a 0.9.66, que funciona
  // sem a 0101. Tem que bater com a linha da 0101 (teste em versaoEsquema.test.ts).
  101: "0.9.66",
  // A 0105 (as 4 permissões finas, #1319) NÃO está aqui de propósito: ela foi
  // redesenhada pra ser compatível — as finas moram na coluna nova
  // `operadores.permissoes_finas`, que o programa velho não enxerga, então o
  // formulário até a 0.9.66 não as apaga ao salvar um operador e a migration
  // aplica em todas as lojas sem esperar computador nenhum. O programa novo
  // lê a fina da coluna ou da lista antiga e, em banco ainda sem a coluna,
  // grava na lista (o jeito da 0.9.67). Banco atrás da 0105 é atraso de
  // verdade, e a faixa avisa como qualquer outra migration.
  //
  // Desconto só com motivo (#1323): a versão antiga não tem o campo, e com a
  // 0108 todo desconto dado nela seria recusado. A 0107 (as colunas) NÃO espera:
  // o programa novo precisa dela pra gravar o motivo.
  108: "0.9.69",
  // Faturar só com a permissão (#1321): vem depois da 0108 e o botão a segura junto,
  // como a 0077. Nada no programa depende dela.
  113: "0.9.69",
  // A trava de status da OS (#1325): vem depois da 0113, que já segura a fila até lá.
  116: "0.9.69",
  // Custo só com "Ver custo e lucro" (#1327): a versão antiga não pede o custo
  // pela função. A 0117 (as funções) NÃO espera; a 0118 tira o custo da linha
  // do item e espera.
  118: "0.9.70",
  // Custo do cadastro só com "Ver custo e lucro" (#1328): a versão antiga pede
  // `select *` de peças e serviços, que passa a falhar pra todo mundo. A 0119
  // (as funções) NÃO espera; a 0120 tira o custo da leitura e espera.
  120: "0.9.70",
  121: "0.9.70",
  // Preço e resposta do orçamento só com a permissão (#1324): vem depois da 0121, que já
  // segura a fila até lá. Sem ela, o programa recusa orçamento do jeito antigo.
  122: "0.9.70",
};

/**
 * A primeira migration que registra a própria versão (a que criou a tabela).
 *
 * Banco anterior a ela não tem `schema_versao` nenhuma, então não sabe dizer
 * onde está — o que dá pra afirmar é que falta desta pra frente. Por isso a
 * lista do aviso nunca começa antes deste número, em vez de despejar
 * "faltam 0001 a 0055", que assustaria sem informar.
 */
export const PRIMEIRA_VERSAO_REGISTRADA = 55;

export type EstadoDoEsquema =
  /** Banco e programa combinam. */
  | "em_dia"
  /** Falta rodar migration: é o caso que este item veio resolver. */
  | "banco_atrasado"
  /**
   * Só faltam migrations que esperam os computadores de propósito (#757).
   * Não é atraso: a faixa não aparece, só o Diagnóstico conta.
   */
  | "esperando_computadores"
  /** O banco já recebeu migration de uma versão do programa que este PC ainda não tem. */
  | "app_atrasado"
  /** Não deu pra perguntar (sem rede, sem sessão). Não se mostra nada. */
  | "desconhecido";

export interface SituacaoEsquema {
  estado: EstadoDoEsquema;
  versaoBanco: number | null;
  versaoApp: number;
  /** Os arquivos que faltam rodar, já no formato do nome ("0055"). */
  faltando: string[];
  /** Em "esperando_computadores": a versão que os computadores precisam ter. */
  versaoMinimaDosComputadores?: string;
}

/** 55 → "0055", que é como o arquivo se chama na pasta de migrations. */
export function numeroDaMigration(versao: number): string {
  return String(versao).padStart(4, "0");
}

export function situacaoDoEsquema(
  versaoBanco: number | null,
  versaoApp: number = VERSAO_ESQUEMA_ESPERADA,
  esperamOsComputadores: Readonly<Record<number, string>> = MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES,
): SituacaoEsquema {
  if (versaoBanco === null) {
    return { estado: "desconhecido", versaoBanco, versaoApp, faltando: [] };
  }

  if (versaoBanco > versaoApp) {
    return { estado: "app_atrasado", versaoBanco, versaoApp, faltando: [] };
  }

  if (versaoBanco === versaoApp) {
    return { estado: "em_dia", versaoBanco, versaoApp, faltando: [] };
  }

  const inicio = Math.max(versaoBanco + 1, PRIMEIRA_VERSAO_REGISTRADA);
  const faltando: string[] = [];
  for (let versao = inicio; versao <= versaoApp; versao += 1) {
    faltando.push(numeroDaMigration(versao));
  }

  const versoesDaEspera = faltando.map((arquivo) => esperamOsComputadores[Number(arquivo)]);
  if (versoesDaEspera.every((versao) => versao !== undefined)) {
    const versaoMinimaDosComputadores = versoesDaEspera.reduce((maior, versao) =>
      compararVersoes(versao, maior) > 0 ? versao : maior,
    );
    return { estado: "esperando_computadores", versaoBanco, versaoApp, faltando, versaoMinimaDosComputadores };
  }

  return { estado: "banco_atrasado", versaoBanco, versaoApp, faltando };
}

/**
 * O banco está ATRÁS do que este programa espera? Vale pro atraso de verdade e
 * pra espera dos computadores (#757): nos dois falta migration, então um
 * objeto que falta é o banco, não defeito do programa (#1000). Versão
 * desconhecida responde não: é aviso, nunca tranca.
 */
export function bancoEstaAtrasDoPrograma(situacao: SituacaoEsquema): boolean {
  return situacao.versaoBanco !== null && situacao.versaoBanco < situacao.versaoApp;
}
