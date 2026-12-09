import { z } from "zod";
import type {
  Cliente,
  NovoCliente,
  TipoVeiculo,
  VeiculoFormulario,
} from "@/types/cliente";
import { erroDocumentoNoCadastro, lerDocumentoCliente } from "./documentoCliente";
import { origemParaGravar } from "./origemCliente";

// Mesma ideia do schema de funcionário: formulário trabalha só com strings
// (inclusive ano/km_atual, que no banco são number | null) — a conversão pra
// NovoCliente/VeiculoFormulario acontece só na borda, em paraNovoCliente() e
// paraVeiculosPreenchidos().
export const veiculoFormSchema = z.object({
  id: z.string().optional(),
  placa: z.string(),
  marca: z.string(),
  modelo: z.string(),
  ano: z.string(),
  cor: z.string(),
  tipo: z.string(),
  km_atual: z.string(),
});

const clienteFormObjeto = z.object({
  nome: z.string().min(1, "Nome é obrigatório"),
  tipo_pessoa: z.enum(["fisica", "juridica"]),
  cpf_cnpj: z.string(),
  telefone: z.string(),
  email: z.string(),
  cep: z.string(),
  rua: z.string(),
  numero: z.string(),
  bairro: z.string(),
  cidade: z.string(),
  uf: z.string(),
  codigo_municipio: z.string(),
  data_nascimento: z.string(),
  nao_avisar: z.boolean(),
  // "De onde veio" (#1021): opcional, "" = Não informado. O `catch` completa
  // com "" o que vier sem o campo (o formulário de antes).
  origem: z.string().catch(""),
  origem_detalhe: z.string().catch(""),
  veiculos: z.array(veiculoFormSchema),
});

/**
 * O esquema do formulário de cliente. O CPF/CNPJ é o que vai na nota
 * (#1296): vazio pode, mas o que for digitado precisa ter o tamanho e o
 * dígito certos e bater com o tipo marcado.
 *
 * `salvo` é o que já estava gravado no cliente que se edita: se o documento
 * e o tipo não mudaram, não trava o salvar (cliente antigo com CPF de mentira,
 * tipo "123.456.789-00", ainda pode ganhar um carro ou trocar o telefone). A
 * tela mostra o aviso (`avisoDocumentoSalvo`), e a nota fiscal é que para,
 * com o motivo.
 */
export function criarClienteFormSchema(salvo?: Pick<Cliente, "cpf_cnpj" | "tipo_pessoa">) {
  return clienteFormObjeto.superRefine((valores, ctx) => {
    if (salvo && documentoNaoMudou(valores, salvo)) return;
    const erro = erroDocumentoNoCadastro(valores.cpf_cnpj, valores.tipo_pessoa);
    if (erro) ctx.addIssue({ code: "custom", path: ["cpf_cnpj"], message: erro });
  });
}

function documentoNaoMudou(
  valores: Pick<ClienteFormValues, "cpf_cnpj" | "tipo_pessoa">,
  salvo: Pick<Cliente, "cpf_cnpj" | "tipo_pessoa">,
): boolean {
  return valores.cpf_cnpj.trim() === (salvo.cpf_cnpj ?? "").trim() && valores.tipo_pessoa === salvo.tipo_pessoa;
}

/**
 * O aviso (sem travar) do documento que já veio do banco e não foi mexido:
 * `null` quando não há o que avisar. Diz que a nota não sai só quando a NFS-e
 * de fato para (`documentoDoTomadorNFSe`, em `src/lib/focusNfe.ts`).
 */
export function avisoDocumentoSalvo(
  valores: Pick<ClienteFormValues, "cpf_cnpj" | "tipo_pessoa">,
  salvo: Pick<Cliente, "cpf_cnpj" | "tipo_pessoa"> | undefined,
): string | null {
  if (!salvo || !documentoNaoMudou(valores, salvo)) return null;
  const documento = lerDocumentoCliente(valores.cpf_cnpj);
  if (documento.tipo === "cnpj_alfanumerico") {
    return "CNPJ do formato novo, com letras: a NFS-e com ele ainda não sai pelo programa.";
  }
  const erro = erroDocumentoNoCadastro(valores.cpf_cnpj, valores.tipo_pessoa);
  if (!erro) return null;
  return documento.tipo === "invalido"
    ? `${erro} A nota fiscal deste cliente não sai enquanto não corrigir.`
    : erro;
}

/** O esquema do cliente novo (nada gravado ainda). */
export const clienteFormSchema = criarClienteFormSchema();

export type ClienteFormValues = z.infer<typeof clienteFormSchema>;
export type VeiculoFormValues = ClienteFormValues["veiculos"][number];

export const veiculoFormVazio: VeiculoFormValues = {
  placa: "",
  marca: "",
  modelo: "",
  ano: "",
  cor: "",
  tipo: "",
  km_atual: "",
};

export function paraValoresFormulario(cliente?: Cliente): ClienteFormValues {
  return {
    nome: cliente?.nome ?? "",
    tipo_pessoa: cliente?.tipo_pessoa ?? "fisica",
    cpf_cnpj: cliente?.cpf_cnpj ?? "",
    telefone: cliente?.telefone ?? "",
    email: cliente?.email ?? "",
    cep: cliente?.cep ?? "",
    rua: cliente?.rua ?? "",
    numero: cliente?.numero ?? "",
    bairro: cliente?.bairro ?? "",
    cidade: cliente?.cidade ?? "",
    uf: cliente?.uf ?? "",
    codigo_municipio: cliente?.codigo_municipio ?? "",
    data_nascimento: cliente?.data_nascimento ?? "",
    nao_avisar: cliente?.nao_avisar ?? false,
    origem: cliente?.origem ?? "",
    origem_detalhe: cliente?.origem_detalhe ?? "",
    veiculos: cliente?.veiculos?.length
      ? cliente.veiculos.map((veiculo) => ({
          id: veiculo.id,
          placa: veiculo.placa,
          marca: veiculo.marca ?? "",
          modelo: veiculo.modelo ?? "",
          ano: veiculo.ano?.toString() ?? "",
          cor: veiculo.cor ?? "",
          tipo: veiculo.tipo ?? "",
          km_atual: veiculo.km_atual?.toString() ?? "",
        }))
      : [veiculoFormVazio],
  };
}

export function paraNovoCliente(valores: ClienteFormValues): NovoCliente {
  return {
    nome: valores.nome,
    tipo_pessoa: valores.tipo_pessoa,
    cpf_cnpj: valores.cpf_cnpj,
    telefone: valores.telefone,
    email: valores.email,
    cep: valores.cep,
    rua: valores.rua,
    numero: valores.numero,
    bairro: valores.bairro,
    cidade: valores.cidade,
    uf: valores.uf,
    codigo_municipio: valores.codigo_municipio || null,
    data_nascimento: valores.data_nascimento || null,
    nao_avisar: valores.nao_avisar,
    ...origemParaGravar(valores.origem, valores.origem_detalhe),
  };
}

const paraNumeroOuNulo = (valor: string) => (valor.trim() === "" ? null : Number(valor));

// Um veículo entra no salvamento se tiver qualquer campo preenchido (não só a
// placa) — evita descartar em silêncio um carro que o operador já começou a
// cadastrar mas ainda não sabe a placa. Só a linha 100% vazia (o veículo em
// branco que todo formulário nasce com, ver veiculoFormVazio) é ignorada.
function veiculoTemAlgumDadoPreenchido(veiculo: ClienteFormValues["veiculos"][number]): boolean {
  return Boolean(
    veiculo.placa.trim() ||
      veiculo.marca.trim() ||
      veiculo.modelo.trim() ||
      veiculo.ano.trim() ||
      veiculo.cor.trim() ||
      veiculo.tipo.trim() ||
      veiculo.km_atual.trim(),
  );
}

export function paraVeiculosPreenchidos(
  veiculos: ClienteFormValues["veiculos"],
): VeiculoFormulario[] {
  return veiculos
    .filter(veiculoTemAlgumDadoPreenchido)
    .map((veiculo) => ({
      id: veiculo.id,
      placa: veiculo.placa,
      marca: veiculo.marca,
      modelo: veiculo.modelo,
      ano: paraNumeroOuNulo(veiculo.ano),
      cor: veiculo.cor,
      tipo: (veiculo.tipo || null) as TipoVeiculo | null,
      km_atual: paraNumeroOuNulo(veiculo.km_atual),
    }));
}
