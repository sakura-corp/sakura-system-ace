import { supabase } from "./supabase";
import { CARTOES_INICIO_PADRAO } from "@/types/configuracao";
import type {
  CartaoMetrica,
  ConfiguracaoAtendimento,
  ConfiguracaoFiscalLoja,
  ConfiguracaoGarantia,
  ConfiguracaoPix,
  ConfiguracaoPainelInicio,
  JurosParcela,
} from "@/types/configuracao";

export async function listarJurosParcelas(lojaId: string): Promise<JurosParcela[]> {
  const { data, error } = await supabase
    .from("configuracoes_juros_parcelas")
    .select("*")
    .eq("loja_id", lojaId)
    .order("numero_parcelas", { ascending: true });

  if (error) throw error;
  return data as JurosParcela[];
}

export async function salvarJurosParcelas(
  lojaId: string,
  lista: Omit<JurosParcela, "loja_id">[],
): Promise<void> {
  const { error } = await supabase
    .from("configuracoes_juros_parcelas")
    .upsert(
      lista.map((item) => ({ ...item, loja_id: lojaId })),
      { onConflict: "loja_id,numero_parcelas" },
    );

  if (error) throw error;
}

export async function buscarTextoGarantia(lojaId: string): Promise<string> {
  const { data, error } = await supabase
    .from("configuracoes_garantia")
    .select("texto")
    .eq("loja_id", lojaId)
    .maybeSingle();

  if (error) throw error;
  return (data as ConfiguracaoGarantia | null)?.texto ?? "";
}

export async function salvarTextoGarantia(lojaId: string, texto: string): Promise<void> {
  const { error } = await supabase
    .from("configuracoes_garantia")
    .upsert({ loja_id: lojaId, texto }, { onConflict: "loja_id" });

  if (error) throw error;
}

// O Pix da loja (#456). Se a leitura falhar (banco ainda sem a migration 0081,
// ou sem rede), a resposta é "sem Pix": a cobrança e o faturamento não podem
// quebrar por causa disso — mesmo jeito do `lojaTemTokenFocusNfe`.
export async function buscarConfiguracaoPix(lojaId: string): Promise<ConfiguracaoPix | null> {
  const { data, error } = await supabase
    .from("configuracoes_pix")
    .select("loja_id, chave, nome_recebedor, cidade_recebedor")
    .eq("loja_id", lojaId)
    .maybeSingle();
  if (error) {
    console.error("Não deu pra ler o Pix da loja:", error);
    return null;
  }
  return (data as ConfiguracaoPix | null) ?? null;
}

export async function salvarConfiguracaoPix(
  lojaId: string,
  dados: Pick<ConfiguracaoPix, "chave" | "nome_recebedor" | "cidade_recebedor">,
): Promise<void> {
  const { error } = await supabase
    .from("configuracoes_pix")
    .upsert(
      { loja_id: lojaId, ...dados, atualizado_em: new Date().toISOString() },
      { onConflict: "loja_id" },
    );
  if (error) throw error;
}

// "Tirar o Pix": apaga a linha da loja. Só admin da loja (a RLS recusa o resto).
export async function apagarConfiguracaoPix(lojaId: string): Promise<void> {
  const { error } = await supabase.from("configuracoes_pix").delete().eq("loja_id", lojaId);
  if (error) throw error;
}

/** O link de avaliação no Google da loja (migration 0082); `null` = sem link. */
export async function buscarLinkAvaliacao(lojaId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("configuracoes_avaliacao")
    .select("link_google")
    .eq("loja_id", lojaId)
    .maybeSingle();

  if (error) throw error;
  return (data as { link_google: string } | null)?.link_google || null;
}

/** Salva o link; vazio ou `null` apaga a linha (sem link = sem linha). */
export async function salvarLinkAvaliacao(lojaId: string, link: string | null): Promise<void> {
  const limpo = link?.trim() ?? "";
  if (limpo === "") {
    const { error } = await supabase.from("configuracoes_avaliacao").delete().eq("loja_id", lojaId);
    if (error) throw error;
    return;
  }
  const { error } = await supabase
    .from("configuracoes_avaliacao")
    .upsert(
      { loja_id: lojaId, link_google: limpo, atualizado_em: new Date().toISOString() },
      { onConflict: "loja_id" },
    );
  if (error) throw error;
}

/**
 * O atendimento e a garantia dos serviços da loja (migration 0094, #1033);
 * `null` = a loja não informou nada. Lança o erro: quem chama decide (a tela
 * avisa; o recibo segue sem a linha).
 */
export async function buscarConfiguracaoAtendimento(lojaId: string): Promise<ConfiguracaoAtendimento | null> {
  const { data, error } = await supabase
    .from("configuracoes_atendimento")
    .select("loja_id, whatsapp, horario_funcionamento, garantia_servico_dias")
    .eq("loja_id", lojaId)
    .maybeSingle();
  if (error) throw error;
  return (data as ConfiguracaoAtendimento | null) ?? null;
}

/** Tudo vazio apaga a linha da loja (sem dado = sem linha); senão grava por loja. */
export async function salvarConfiguracaoAtendimento(
  lojaId: string,
  dados: { whatsapp: string | null; horario_funcionamento: string | null; garantia_servico_dias: number | null },
): Promise<void> {
  if (dados.whatsapp === null && dados.horario_funcionamento === null && dados.garantia_servico_dias === null) {
    const { error } = await supabase.from("configuracoes_atendimento").delete().eq("loja_id", lojaId);
    if (error) throw error;
    return;
  }
  const { error } = await supabase
    .from("configuracoes_atendimento")
    .upsert(
      {
        loja_id: lojaId,
        whatsapp: dados.whatsapp,
        horario_funcionamento: dados.horario_funcionamento,
        garantia_servico_dias: dados.garantia_servico_dias,
        atualizado_em: new Date().toISOString(),
      },
      { onConflict: "loja_id" },
    );
  if (error) throw error;
}

// As colunas que a tela lê, uma por uma — e NUNCA `select("*")`: a tabela
// ainda tem a coluna antiga do token da Focus NFe (`focus_nfe_token`). A
// migration 0070 (parte 2 do TR-04.2) a deixa vazia, mas num banco que ainda
// não a recebeu ela carrega o token, e um `*` o traria de volta pra memória
// do computador, que é exatamente o que o item existe pra acabar.
const COLUNAS_FISCAIS = [
  "loja_id",
  "cnpj",
  "razao_social",
  "nome_fantasia",
  "inscricao_estadual",
  "inscricao_municipal",
  "regime_tributario",
  "cep",
  "rua",
  "numero",
  "bairro",
  "cidade",
  "uf",
  "telefone",
  "email",
  "focus_nfe_ambiente",
  "codigo_municipio",
  "item_lista_servico",
  "aliquota_iss",
  "codigo_tributario_municipio",
  "codigo_cnae",
  "competencia_aliquota_confirmada",
  "aliquota_passo_a_passo",
  "percentual_tributos_simples",
  "percentual_tributos_pecas",
  "percentual_estimativa_icms_st",
  "competencia_tributos_confirmada",
  "atualizado_em",
].join(",");

export async function buscarConfiguracaoFiscal(
  lojaId: string,
): Promise<ConfiguracaoFiscalLoja | null> {
  const [{ data, error }, configurado] = await Promise.all([
    supabase
      .from("configuracoes_fiscais_loja")
      .select(COLUNAS_FISCAIS)
      .eq("loja_id", lojaId)
      .maybeSingle(),
    lojaTemTokenFocusNfe(lojaId),
  ]);

  if (error) throw error;
  if (!data) return null;
  const linha = data as unknown as Omit<ConfiguracaoFiscalLoja, "focus_nfe_configurado">;
  return { ...linha, focus_nfe_configurado: configurado };
}

// "Esta loja tem token da Focus NFe?" — sem ver o token. Se a pergunta
// falhar (banco ainda sem a migration 0057, ou sem rede), a resposta é
// "não": quem cuida de avisar do banco atrasado é a faixa de versão do
// esquema, e esta leitura alimenta telas que não podem quebrar por causa
// disso (a garantia usa o cabeçalho fiscal da loja).
export async function lojaTemTokenFocusNfe(lojaId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("loja_tem_token_focus_nfe", { p_loja_id: lojaId });
  if (error) {
    console.error("Não deu pra saber se a loja tem token da Focus NFe:", error);
    return false;
  }
  return data === true;
}

// "Esta loja está liberada para o teste do emissor próprio?" — sem quebrar
// nada se a coluna ainda não existir. A coluna
// `emissor_proprio_teste_habilitado` ainda NÃO EXISTE no banco: o select
// falha e a resposta é "não" (mesmo padrão do `lojaTemTokenFocusNfe`).
// Quem cuida de avisar do banco atrasado é a faixa de versão do esquema.
export async function lojaTemEmissorProprioTesteHabilitado(lojaId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("configuracoes_fiscais_loja")
    .select("emissor_proprio_teste_habilitado")
    .eq("loja_id", lojaId)
    .maybeSingle();
  if (error) {
    console.error("Não deu pra saber se a loja está liberada para o teste do emissor próprio:", error);
    return false;
  }
  return (data as { emissor_proprio_teste_habilitado?: boolean } | null)?.emissor_proprio_teste_habilitado === true;
}

// Grava (ou troca) o token da Focus NFe no cofre. Só admin da loja — quem
// confere é o banco, não esta tela. Não existe o caminho de volta: nenhuma
// função devolve o token pra cá.
export async function definirTokenFocusNfe(lojaId: string, token: string): Promise<void> {
  const { error } = await supabase.rpc("definir_token_focus_nfe", {
    p_loja_id: lojaId,
    p_token: token,
  });
  if (error) throw error;
}

export async function buscarConfiguracaoPainelInicio(
  lojaId: string,
): Promise<CartaoMetrica[]> {
  const { data, error } = await supabase
    .from("configuracoes_painel_inicio")
    .select("cartoes")
    .eq("loja_id", lojaId)
    .maybeSingle();

  if (error) throw error;
  return (data as ConfiguracaoPainelInicio | null)?.cartoes ?? CARTOES_INICIO_PADRAO;
}

export async function salvarConfiguracaoPainelInicio(
  lojaId: string,
  cartoes: CartaoMetrica[],
): Promise<void> {
  const { error } = await supabase
    .from("configuracoes_painel_inicio")
    .upsert({ loja_id: lojaId, cartoes }, { onConflict: "loja_id" });

  if (error) throw error;
}

// A competência confirmada fica DE FORA do que a tela de Configurações
// grava, de propósito: quem escreve nela é o botão "Já cadastrei" (e a
// emissão de NFS-e autorizada), não o formulário de dados fiscais — senão
// salvar um telefone novo poderia apagar, sem querer, a confirmação feita no
// computador do lado.
//
// O percentual dos tributos do Simples (#866) é opcional pelo mesmo motivo:
// fora do Simples a tela não o manda, e o banco guarda o que já tem.
export type DadosFiscaisEditaveis = Omit<
  ConfiguracaoFiscalLoja,
  | "loja_id"
  | "atualizado_em"
  | "competencia_aliquota_confirmada"
  | "focus_nfe_configurado"
  | "competencia_tributos_confirmada"
  | "percentual_tributos_simples"
  | "percentual_tributos_pecas"
  | "percentual_estimativa_icms_st"
> &
  Partial<
    Pick<
      ConfiguracaoFiscalLoja,
      "percentual_tributos_simples" | "percentual_tributos_pecas" | "percentual_estimativa_icms_st"
    >
  >;

export async function salvarConfiguracaoFiscal(
  lojaId: string,
  config: DadosFiscaisEditaveis,
): Promise<void> {
  const { error } = await supabase.from("configuracoes_fiscais_loja").upsert(
    { loja_id: lojaId, ...config, atualizado_em: new Date().toISOString() },
    { onConflict: "loja_id" },
  );

  if (error) throw error;
}

// Marca a alíquota daquele mês como já cadastrada no portal da prefeitura.
// Vem de dois lugares: do botão "Já cadastrei" no aviso do Início e, sozinho,
// de toda NFS-e que a prefeitura autoriza no mês — se ela autorizou, a
// alíquota está lá, e continuar avisando seria só barulho.
//
// A função do banco faz "insere ou altera" porque uma loja pode ainda não ter
// linha de configuração fiscal nenhuma: um `update` que não encontra linha não
// dá erro, só não faz nada (PROJETO_STATUS.md, seção 6, item 15), e o aviso
// voltaria na próxima abertura como se o clique não tivesse acontecido.
export async function confirmarAliquotaCompetencia(
  lojaId: string,
  competencia: string,
): Promise<void> {
  await confirmarCompetenciaFiscal(lojaId, "competencia_aliquota_confirmada", competencia);
}

// A configuração fiscal da loja é só do admin da loja (migration 0110). O
// "confirmei o mês" é a única gravação que o operador comum ainda faz nela, e
// passa por esta função do banco, que grava só essa coluna.
async function confirmarCompetenciaFiscal(
  lojaId: string,
  campo: "competencia_aliquota_confirmada" | "competencia_tributos_confirmada",
  competencia: string,
): Promise<void> {
  const { error } = await supabase.rpc("confirmar_competencia_fiscal", {
    p_loja_id: lojaId,
    p_campo: campo,
    p_competencia: competencia,
  });

  if (error) throw error;
}

// "Confirmei a alíquota deste mês" dos tributos aproximados (#1040): o mesmo
// jeito do confirmarAliquotaCompetencia acima (fora do formulário),
// pra salvar os dados fiscais num computador não apagar a confirmação feita
// no outro. Grava pela função do banco (ver acima).
export async function confirmarTributosDoMes(lojaId: string, competencia: string): Promise<void> {
  await confirmarCompetenciaFiscal(lojaId, "competencia_tributos_confirmada", competencia);
}
