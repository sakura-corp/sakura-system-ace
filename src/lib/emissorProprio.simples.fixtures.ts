// Dados inventados, só para os testes do grupo do Simples.

import { montarCorpoNFCe, type DadosEmissaoNFCe } from "./focusNfe";

export const lojaSimples = () =>
  ({
    uf: "SP",
    cnpj: "12345678000195",
    razao_social: "Autocenter Exemplo (TESTE)",
    inscricao_estadual: "123456789012",
    codigo_municipio: "3503208",
    cidade: "Araraquara",
    rua: "Rua Exemplo",
    numero: "100",
    bairro: "Centro",
    cep: "14800-000",
    regime_tributario: "simples_nacional",
  }) as unknown as DadosEmissaoNFCe["configuracaoFiscal"];

export function corpoSimples() {
  const itens = [
    { preco: 30, ncm: "87089990" },
    { preco: 70.5, ncm: "40111000" },
  ];
  const corpo = montarCorpoNFCe({
    ordem: {} as never,
    cliente: null,
    configuracaoFiscal: lojaSimples(),
    itens: itens.map((i, n) => ({
      peca: {
        id: `p${n}`,
        codigo_interno: `P${n}`,
        descricao: "Peça de exemplo",
        ncm: i.ncm,
        cfop_padrao: "5102",
        cst_ou_csosn: "102",
        origem: "0",
        unidade: "UN",
        aliquota_icms: null,
      } as unknown as DadosEmissaoNFCe["itens"][number]["peca"],
      quantidade: 1,
      precoUnitario: i.preco,
      desconto: 0,
    })),
    pagamentos: [{ formaPagamento: "dinheiro", valor: 100.5 }],
  });
  return { ...corpo, data_emissao: "2026-12-24T15:30:00.000Z" };
}
