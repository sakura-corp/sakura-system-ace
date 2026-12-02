/**
 * A ativação fiscal da loja nova (#376, TR-11.6): a lista dos passos pra uma
 * loja passar a emitir nota, a situação de cada um e os avisos que o programa
 * confere sozinho. A lista é fixa no código; o banco guarda só a situação.
 *
 * A tela só INFORMA: nenhum passo "não feito" trava cadastro, OS, caixa nem
 * a emissão. E nunca guarda segredo (CSC, token, senha): só a situação.
 */
import { z } from "zod";
import type { ConfiguracaoFiscalLoja } from "@/types/configuracao";

export type SituacaoPasso = "nao_comecado" | "em_andamento" | "feito" | "nao_se_aplica";
export type ResponsavelPasso = "loja" | "contabilidade" | "sakura";

export const SITUACOES_PASSO: readonly SituacaoPasso[] = ["nao_comecado", "em_andamento", "feito", "nao_se_aplica"];
export const RESPONSAVEIS_PASSO: readonly ResponsavelPasso[] = ["loja", "contabilidade", "sakura"];

export const ROTULO_SITUACAO: Record<SituacaoPasso, string> = {
  nao_comecado: "Não começado",
  em_andamento: "Em andamento",
  feito: "Feito",
  nao_se_aplica: "Não se aplica",
};

export const ROTULO_RESPONSAVEL: Record<ResponsavelPasso, string> = {
  loja: "A loja",
  contabilidade: "A contabilidade",
  sakura: "A Sakura",
};

export const TOTAL_PASSOS_NUMERADOS = 11;
export const LIMITE_OBSERVACAO = 500;

export interface DefinicaoPasso {
  chave: string;
  /** O número que aparece na tela (1 a 11; o 9 tem três partes). */
  numero: number;
  titulo: string;
  explicacao: string;
  responsavelSugerido: ResponsavelPasso;
  /** Nasce "não se aplica" (o passo 9, só pra município fora do Padrão Nacional). */
  nasceNaoSeAplica: boolean;
}

const SO_FORA_DO_NACIONAL = "Só se o município não usa o Padrão Nacional.";

export const PASSOS_ATIVACAO_FISCAL: readonly DefinicaoPasso[] = [
  {
    chave: "documentos_emissor",
    numero: 1,
    titulo: "Documentos habilitados no painel do emissor",
    explicacao: "NFC-e e NFS-e habilitadas no painel do emissor de notas (Focus NFe) da empresa.",
    responsavelSugerido: "sakura",
    nasceNaoSeAplica: false,
  },
  {
    chave: "certificado_digital",
    numero: 2,
    titulo: "Certificado digital emitido e vinculado",
    explicacao: "O certificado digital da empresa foi emitido e enviado ao painel do emissor.",
    responsavelSugerido: "contabilidade",
    nasceNaoSeAplica: false,
  },
  {
    chave: "sefaz_nfce_homologacao",
    numero: 3,
    titulo: "Credenciamento na SEFAZ pra NFC-e: homologação",
    explicacao: "A empresa está credenciada na SEFAZ pra emitir NFC-e de teste.",
    responsavelSugerido: "contabilidade",
    nasceNaoSeAplica: false,
  },
  {
    chave: "sefaz_nfce_producao",
    numero: 4,
    titulo: "Credenciamento na SEFAZ pra NFC-e: produção",
    explicacao: "A empresa está credenciada na SEFAZ pra emitir NFC-e de verdade.",
    responsavelSugerido: "contabilidade",
    nasceNaoSeAplica: false,
  },
  {
    chave: "csc_token",
    numero: 5,
    titulo: "CSC e ID do token informados",
    explicacao:
      "Um par de CSC e ID do token por ambiente. A tela nunca guarda o CSC nem o token: só diz se o passo está feito.",
    responsavelSugerido: "contabilidade",
    nasceNaoSeAplica: false,
  },
  {
    chave: "nfse_nacional",
    numero: 6,
    titulo: "NFS-e Nacional ligada",
    explicacao: "A NFS-e pelo Padrão Nacional está ligada nos dois ambientes: homologação e produção.",
    responsavelSugerido: "sakura",
    nasceNaoSeAplica: false,
  },
  {
    chave: "percentual_tributos",
    numero: 7,
    titulo: "Percentual aproximado dos tributos confirmado",
    explicacao: "A contabilidade confirmou o percentual aproximado dos tributos que sai na nota.",
    responsavelSugerido: "contabilidade",
    nasceNaoSeAplica: false,
  },
  {
    chave: "cst_cfop_pecas",
    numero: 8,
    titulo: "CST/CSOSN e CFOP das peças confirmados",
    explicacao: "A contabilidade confirmou o CST/CSOSN e o CFOP das peças que a loja vende.",
    responsavelSugerido: "contabilidade",
    nasceNaoSeAplica: false,
  },
  {
    chave: "prefeitura_portal",
    numero: 9,
    titulo: "Acesso ao portal da prefeitura",
    explicacao: `A loja tem o acesso ao portal da prefeitura. ${SO_FORA_DO_NACIONAL}`,
    responsavelSugerido: "loja",
    nasceNaoSeAplica: true,
  },
  {
    chave: "prefeitura_rps",
    numero: 9,
    titulo: "Numeração de RPS conferida",
    explicacao: `A numeração do RPS no portal bate com a do programa. ${SO_FORA_DO_NACIONAL}`,
    responsavelSugerido: "sakura",
    nasceNaoSeAplica: true,
  },
  {
    chave: "prefeitura_aliquota_mes",
    numero: 9,
    titulo: "Alíquota do mês cadastrada no portal",
    explicacao: `A alíquota do mês está cadastrada no portal da prefeitura. ${SO_FORA_DO_NACIONAL}`,
    responsavelSugerido: "loja",
    nasceNaoSeAplica: true,
  },
  {
    chave: "primeira_nota_homologacao",
    numero: 10,
    titulo: "Primeira nota de teste autorizada",
    explicacao: "Uma nota de teste (homologação) foi emitida e autorizada. A pessoa marca; o programa não marca sozinho.",
    responsavelSugerido: "sakura",
    nasceNaoSeAplica: false,
  },
  {
    chave: "primeira_nota_producao",
    numero: 11,
    titulo: "Primeira nota de verdade autorizada",
    explicacao: "Uma nota de verdade (produção) foi emitida e autorizada. A pessoa marca; o programa não marca sozinho.",
    responsavelSugerido: "loja",
    nasceNaoSeAplica: false,
  },
];

/** Uma linha de `ativacao_fiscal_passos`, já com o nome de quem mudou. */
export interface LinhaPassoAtivacao {
  passo: string;
  situacao: string;
  responsavel: string | null;
  observacao: string | null;
  mudado_em: string | null;
  mudadoPorNome: string | null;
}

export interface PassoAtivacao extends DefinicaoPasso {
  situacao: SituacaoPasso;
  responsavel: ResponsavelPasso | null;
  observacao: string | null;
  mudadoEm: string | null;
  mudadoPorNome: string | null;
}

const ehSituacao = (v: unknown): v is SituacaoPasso => SITUACOES_PASSO.includes(v as SituacaoPasso);
const ehResponsavel = (v: unknown): v is ResponsavelPasso => RESPONSAVEIS_PASSO.includes(v as ResponsavelPasso);

/** Os 13 passos na ordem, juntados com as linhas do banco (sem linha = situação inicial). */
export function montarPassos(linhas: readonly LinhaPassoAtivacao[]): PassoAtivacao[] {
  const porChave = new Map(linhas.map((l) => [l.passo, l]));
  return PASSOS_ATIVACAO_FISCAL.map((def) => {
    const l = porChave.get(def.chave);
    const situacaoInicial: SituacaoPasso = def.nasceNaoSeAplica ? "nao_se_aplica" : "nao_comecado";
    return {
      ...def,
      situacao: l && ehSituacao(l.situacao) ? l.situacao : situacaoInicial,
      responsavel: l && ehResponsavel(l.responsavel) ? l.responsavel : null,
      observacao: l?.observacao ?? null,
      mudadoEm: l?.mudado_em ?? null,
      mudadoPorNome: l?.mudadoPorNome ?? null,
    };
  });
}

export interface ResumoAtivacao {
  feitos: number;
  naoSeAplica: number;
  total: number;
  completo: boolean;
  texto: string;
}

/** A situação do grupo de três partes do passo 9. */
function situacaoDoGrupo(partes: readonly SituacaoPasso[]): SituacaoPasso {
  if (partes.every((s) => s === "nao_se_aplica")) return "nao_se_aplica";
  if (partes.every((s) => s === "feito" || s === "nao_se_aplica") && partes.includes("feito")) return "feito";
  if (partes.every((s) => s === "nao_comecado" || s === "nao_se_aplica")) return "nao_comecado";
  return "em_andamento";
}

/** A situação de cada um dos 11 números (o 9 é a do grupo). */
export function situacoesNumeradas(passos: readonly PassoAtivacao[]): Map<number, SituacaoPasso> {
  const grupos = new Map<number, SituacaoPasso[]>();
  for (const p of passos) grupos.set(p.numero, [...(grupos.get(p.numero) ?? []), p.situacao]);
  return new Map([...grupos].map(([n, s]) => [n, situacaoDoGrupo(s)]));
}

export function resumirAtivacao(passos: readonly PassoAtivacao[]): ResumoAtivacao {
  const situacoes = [...situacoesNumeradas(passos).values()];
  const feitos = situacoes.filter((s) => s === "feito").length;
  const naoSeAplica = situacoes.filter((s) => s === "nao_se_aplica").length;
  const total = TOTAL_PASSOS_NUMERADOS;
  const texto = `${feitos} de ${total} feitos` + (naoSeAplica > 0 ? ` · ${naoSeAplica} não se aplica` : "");
  return { feitos, naoSeAplica, total, completo: feitos + naoSeAplica === total, texto };
}

const vazio = (v: string | null | undefined) => v == null || v.trim() === "";

/** O que o programa confere sozinho: aviso no topo da tela, nunca passo marcado. */
export function avisosAutomaticos(entrada: {
  fiscal: ConfiguracaoFiscalLoja | null;
  temToken: boolean;
  pecasIncompletas: number;
}): string[] {
  const { fiscal, temToken, pecasIncompletas } = entrada;
  const avisos: string[] = [];
  if (!fiscal) {
    avisos.push("Os dados fiscais desta loja ainda não foram preenchidos.");
  } else {
    if (vazio(fiscal.cnpj)) avisos.push("Falta o CNPJ nos dados fiscais.");
    if (vazio(fiscal.inscricao_estadual)) avisos.push("Falta a inscrição estadual nos dados fiscais.");
    if (vazio(fiscal.inscricao_municipal)) avisos.push("Falta a inscrição municipal nos dados fiscais.");
    if (!fiscal.regime_tributario) avisos.push("Falta o regime tributário nos dados fiscais.");
    const faltaEndereco = (
      [
        ["CEP", fiscal.cep],
        ["rua", fiscal.rua],
        ["número", fiscal.numero],
        ["bairro", fiscal.bairro],
        ["cidade", fiscal.cidade],
        ["UF", fiscal.uf],
      ] as const
    )
      .filter(([, v]) => vazio(v))
      .map(([nome]) => nome);
    if (faltaEndereco.length > 0) {
      avisos.push(`Falta no endereço dos dados fiscais: ${faltaEndereco.join(", ")}.`);
    }
    if (vazio(fiscal.codigo_cnae)) avisos.push("Falta o CNAE nos dados fiscais.");
    if (vazio(fiscal.codigo_municipio)) avisos.push("Falta o código do município nos dados fiscais.");
    if (vazio(fiscal.item_lista_servico)) avisos.push("Falta o item de serviço nos dados fiscais.");
    if (fiscal.aliquota_iss == null) avisos.push("Falta a alíquota do ISS nos dados fiscais.");
  }
  if (!temToken) avisos.push("O token do emissor de notas ainda não foi informado.");
  if (pecasIncompletas > 0) {
    avisos.push(`${pecasIncompletas} ${pecasIncompletas === 1 ? "peça" : "peças"} sem NCM, CFOP ou CST/CSOSN.`);
  }
  return avisos;
}

/** O formulário de um passo (situação, de quem é, observação curta). */
export const passoAtivacaoSchema = z.object({
  situacao: z.enum(["nao_comecado", "em_andamento", "feito", "nao_se_aplica"]),
  responsavel: z
    .union([z.enum(["loja", "contabilidade", "sakura"]), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  observacao: z
    .string()
    .nullish()
    .transform((v) => (v == null || v.trim() === "" ? null : v.trim()))
    .refine((v) => v === null || v.length <= LIMITE_OBSERVACAO, {
      message: `A observação pode ter no máximo ${LIMITE_OBSERVACAO} letras.`,
    }),
});

export type PassoAtivacaoFormulario = z.output<typeof passoAtivacaoSchema>;

export function validarPassoAtivacao(entrada: unknown) {
  return passoAtivacaoSchema.safeParse(entrada);
}
