// Cenários (dados inventados) dos casos de peça P1–P4 de
// casos-homologacao-emissor-proprio.json. O teste monta cada um com o MESMO
// montador do programa e confere que o XML do caso não se afastou dele.
import { montarCorpoNFCe, type DadosEmissaoNFCe } from "../src/lib/focusNfe";
import { montarNfceXml } from "../src/lib/emissorProprio";

const loja = {
  uf: "SP",
  cnpj: "12345678000195",
  razao_social: "Autocenter Exemplo (TESTE)",
  nome_fantasia: "Autocenter Exemplo (TESTE)",
  inscricao_estadual: "123456789012",
  codigo_municipio: "3503208",
  cidade: "Araraquara",
  rua: "Rua Exemplo",
  numero: "100",
  bairro: "Centro",
  cep: "14800000",
  regime_tributario: "simples_nacional",
} as unknown as DadosEmissaoNFCe["configuracaoFiscal"];

// Par CSOSN/CFOP que o sistema já aceita hoje (102+5102, 500+5405): o par
// certo de cada peça da loja ainda espera a contabilidade.
const peca = (codigo: string, csosn: "102" | "500") =>
  ({
    id: codigo,
    codigo_interno: codigo,
    descricao: `Peça de exemplo ${codigo}`,
    ncm: csosn === "500" ? "40111000" : "87089990",
    cfop_padrao: csosn === "500" ? "5405" : "5102",
    cst_ou_csosn: csosn,
    origem: "0",
    unidade: "UN",
    aliquota_icms: null,
  }) as unknown as DadosEmissaoNFCe["itens"][number]["peca"];

const item = (codigo: string, csosn: "102" | "500", quantidade: number, precoUnitario: number, desconto = 0) => ({
  peca: peca(codigo, csosn),
  quantidade,
  precoUnitario,
  desconto,
});

const consumidorComCpf = {
  id: "cliente-exemplo",
  nome: "Cliente Exemplo",
  tipo_pessoa: "fisica",
  cpf_cnpj: "123.456.789-09", // CPF inventado, de exemplo
} as unknown as DadosEmissaoNFCe["cliente"];

type Cenario = Pick<DadosEmissaoNFCe, "itens" | "cliente" | "pagamentos">;

export const CENARIOS_DE_PECA: Record<"P1" | "P2" | "P3" | "P4", Cenario> = {
  P1: {
    itens: [item("PEC-TESTE-102", "102", 2, 15), item("PEC-TESTE-500", "500", 1, 70)],
    cliente: null,
    pagamentos: [{ formaPagamento: "dinheiro", valor: 100 }],
  },
  P2: {
    itens: [item("PEC-TESTE-102", "102", 2, 50, 10)],
    cliente: null,
    pagamentos: [{ formaPagamento: "dinheiro", valor: 90 }],
  },
  P3: {
    itens: [item("PEC-TESTE-500", "500", 1, 100)],
    cliente: null,
    pagamentos: [
      { formaPagamento: "dinheiro", valor: 40 },
      { formaPagamento: "pix", valor: 60 },
    ],
  },
  P4: {
    itens: [item("PEC-TESTE-102", "102", 1, 25)],
    cliente: consumidorComCpf,
    pagamentos: [{ formaPagamento: "dinheiro", valor: 25 }],
  },
};

export function xmlDoPrograma(id: keyof typeof CENARIOS_DE_PECA): string {
  const corpo = montarCorpoNFCe({ ...CENARIOS_DE_PECA[id], configuracaoFiscal: loja, ordem: {} as DadosEmissaoNFCe["ordem"] });
  return montarNfceXml(corpo, loja, { serie: 1, numero: 123 });
}

// Grupo do Simples (NT 2026.005): valor 100,00 pra o imposto ser o próprio número
// da alíquota. S2 é a mesma venda sem o grupo IBSCBS, que só é cobrado de CRT 3.
export function xmlDoSimples(id: "S1" | "S2", aliquotas = { ibs: 1.2345, cbs: 2.5 }): string {
  const cenario = {
    itens: [item("PEC-TESTE-102", "102", 1, 100)],
    cliente: null,
    pagamentos: [{ formaPagamento: "dinheiro", valor: 100 }],
  };
  const corpo = montarCorpoNFCe({ ...cenario, configuracaoFiscal: loja, ordem: {} as DadosEmissaoNFCe["ordem"] });
  const opcoes = { serie: 1, numero: 123 };
  if (id === "S1") return montarNfceXml(corpo, loja, { ...opcoes, grupoSimples: true, aliquotasSimples: aliquotas });
  return montarNfceXml(corpo, loja, opcoes)
    .replace(/<IBSCBS>.*<\/IBSCBS>/, "")
    .replace(/<IBSCBSTot>.*<\/IBSCBSTot>/, "");
}

/** Troca o que muda a cada rodada pelos marcadores do arquivo de casos. */
export function comMarcadores(xml: string): string {
  return xml
    .replace(/Id="NFe\d{44}"/, 'Id="NFe{{CHAVE_NFCE}}"')
    .replace(/<cNF>\d+<\/cNF>/, "<cNF>{{CNF}}</cNF>")
    .replace(/<nNF>\d+<\/nNF>/, "<nNF>{{NNF}}</nNF>")
    .replace(/<dhEmi>[^<]+<\/dhEmi>/, "<dhEmi>{{DHEMI}}</dhEmi>")
    .replace(/<cDV>\d<\/cDV>/, "<cDV>{{CDV}}</cDV>")
    .replace("<CNPJ>12345678000195</CNPJ>", "<CNPJ>{{CNPJ_LOJA}}</CNPJ>")
    .replace("<IE>123456789012</IE>", "<IE>{{IE_LOJA}}</IE>")
    .replaceAll("<cMunFG>3503208</cMunFG>", "<cMunFG>{{CLOCEMI}}</cMunFG>")
    .replaceAll("<cMun>3503208</cMun>", "<cMun>{{CLOCEMI}}</cMun>");
}
