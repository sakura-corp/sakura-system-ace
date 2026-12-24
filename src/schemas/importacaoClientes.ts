/**
 * Importação de planilha (tarefa #457): sugerir as colunas e conferir cada
 * linha antes de gravar.
 *
 * Função pura: não fala com o banco (quem já está cadastrado chega pronto em
 * `CadastroExistente`) nem com a tela. Decisão da dona: só CSV, e "já existe"
 * só pula — nunca muda o cadastro de quem já está lá.
 *
 * Decisões desta parte (a gravação e a tela leem daqui):
 *  - Só o nome é obrigatório. Sem nome, a linha é "problema" e não entra.
 *  - O documento é lido como na tela do cliente (`lerDocumentoCliente`): a
 *    máscara sai, a letra fica (CNPJ com letras). Dígito errado, letra fora do
 *    lugar, notação científica ou tamanho estranho: "problema", a linha toda
 *    fica de fora (documento errado liga o cliente à pessoa errada). Célula sem
 *    número nenhum ("ISENTO") não é documento: entra sem, com aviso.
 *  - Placa em formato estranho: o cliente entra, o veículo não, com aviso. A
 *    linha só vira "problema" se não sobrar nada novo pra gravar.
 *  - Placa repetida na própria planilha, ou já no banco: se o cliente é novo, ele
 *    entra sem o veículo, com aviso. Se o cliente já existe, a linha fica inteira
 *    de fora ("ja_existe" pra placa do banco; "problema" pra repetida na planilha).
 *  - Documento sem o zero da frente (Excel): completa e aceita só se o dígito bater.
 *  - `cpf_cnpj` é gravado sem máscara, em maiúsculas (o formulário grava o que a
 *    pessoa digitou; sem máscara evita o mesmo CPF entrar duas vezes).
 *    Telefone é gravado como veio (igual o formulário); `telefoneParaWhatsapp`
 *    só serve pra avisar de número estranho. Textos vazios viram "" (como o
 *    formulário); data, ano e km vazios viram null.
 *  - O número da linha vem de `lerCsv` (`numerosDeLinha`, linha do arquivo);
 *    sem ele, vale a posição entre as linhas com conteúdo (+2).
 */

import type { NovoCliente, NovoVeiculo, TipoPessoa } from "@/types/cliente";
import { chaveDePlaca, parecePlaca, semAcento } from "./buscaGlobal";
import { lerDocumentoCliente, motivoDocumentoInvalido } from "./documentoCliente";
import { cnpjValido, cpfValido } from "./pix";
import { telefoneParaWhatsapp } from "./whatsapp";

export type CampoImportacao =
  | "ignorar"
  | "nome"
  | "cpf_cnpj"
  | "telefone"
  | "email"
  | "cep"
  | "rua"
  | "numero"
  | "bairro"
  | "cidade"
  | "uf"
  | "data_nascimento"
  | "placa"
  | "marca"
  | "modelo"
  | "ano"
  | "cor"
  | "km_atual";

export const CAMPOS_IMPORTACAO: {
  campo: CampoImportacao;
  rotulo: string;
  grupo: "cliente" | "veiculo" | "nenhum";
}[] = [
  { campo: "ignorar", rotulo: "Não importar esta coluna", grupo: "nenhum" },
  { campo: "nome", rotulo: "Nome", grupo: "cliente" },
  { campo: "cpf_cnpj", rotulo: "CPF ou CNPJ", grupo: "cliente" },
  { campo: "telefone", rotulo: "Telefone", grupo: "cliente" },
  { campo: "email", rotulo: "E-mail", grupo: "cliente" },
  { campo: "cep", rotulo: "CEP", grupo: "cliente" },
  { campo: "rua", rotulo: "Rua", grupo: "cliente" },
  { campo: "numero", rotulo: "Número", grupo: "cliente" },
  { campo: "bairro", rotulo: "Bairro", grupo: "cliente" },
  { campo: "cidade", rotulo: "Cidade", grupo: "cliente" },
  { campo: "uf", rotulo: "UF", grupo: "cliente" },
  { campo: "data_nascimento", rotulo: "Data de nascimento", grupo: "cliente" },
  { campo: "placa", rotulo: "Placa", grupo: "veiculo" },
  { campo: "marca", rotulo: "Marca", grupo: "veiculo" },
  { campo: "modelo", rotulo: "Modelo", grupo: "veiculo" },
  { campo: "ano", rotulo: "Ano", grupo: "veiculo" },
  { campo: "cor", rotulo: "Cor", grupo: "veiculo" },
  { campo: "km_atual", rotulo: "Km atual", grupo: "veiculo" },
];

/** Nomes que cada campo costuma ter, já sem acento, minúsculo e sem símbolo. */
const SINONIMOS: Record<Exclude<CampoImportacao, "ignorar">, string[]> = {
  nome: ["nome", "nome completo", "razao social", "cliente", "nome do cliente", "nome cliente"],
  cpf_cnpj: ["cpf", "cnpj", "cpf cnpj", "cpfcnpj", "documento", "doc", "cpf ou cnpj", "cnpj cpf"],
  telefone: ["fone", "telefone", "celular", "whatsapp", "whats", "tel", "contato", "fone celular"],
  email: ["email", "e mail", "correio eletronico"],
  cep: ["cep"],
  rua: ["rua", "endereco", "logradouro", "avenida"],
  numero: ["numero", "num", "nro", "n"],
  bairro: ["bairro"],
  cidade: ["cidade", "municipio"],
  uf: ["uf", "estado"],
  data_nascimento: ["data de nascimento", "data nascimento", "nascimento", "nasc", "data nasc", "aniversario"],
  placa: ["placa", "placa do veiculo", "placa veiculo"],
  marca: ["marca", "fabricante"],
  modelo: ["modelo", "veiculo", "carro"],
  ano: ["ano", "ano do veiculo", "ano modelo", "ano fabricacao"],
  cor: ["cor"],
  km_atual: ["km", "km atual", "quilometragem", "quilometragem atual", "odometro"],
};

function nomeDeColuna(texto: string): string {
  return semAcento(texto)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function sugerirMapeamento(cabecalho: string[]): CampoImportacao[] {
  const usados = new Set<CampoImportacao>();
  return cabecalho.map((coluna) => {
    const nome = nomeDeColuna(coluna);
    for (const [campo, nomes] of Object.entries(SINONIMOS) as [CampoImportacao, string[]][]) {
      if (nomes.includes(nome) && !usados.has(campo)) {
        usados.add(campo);
        return campo;
      }
    }
    return "ignorar";
  });
}

export interface CadastroExistente {
  clientes: { id: string; nome: string; cpf_cnpj: string | null }[];
  /** Como estão no banco; a conferência normaliza. */
  placas: string[];
}

export type SituacaoLinha = "entra" | "ja_existe" | "problema";

export interface LinhaConferida {
  /** Número da linha NA PLANILHA: cabeçalho = 1, primeira de dados = 2. */
  linha: number;
  situacao: SituacaoLinha;
  problemas: string[];
  avisos: string[];
  nome: string;
  documento: string | null;
  placa: string | null;
}

export interface ClienteParaImportar {
  /** Documento sem máscara (CNPJ com letras inteiro), ou "nome:" + nome normalizado. */
  chave: string;
  /** Diferente de null: o cliente já existe — grava só os veículos novos. */
  clienteExistenteId: string | null;
  cliente: NovoCliente;
  veiculos: NovoVeiculo[];
  linhas: number[];
}

export interface ResultadoConferencia {
  linhas: LinhaConferida[];
  /** Só o que vai ser gravado: clientes novos e existentes com veículo novo. */
  clientes: ClienteParaImportar[];
  resumo: {
    totalLinhas: number;
    entram: number;
    jaExistem: number;
    comProblema: number;
    clientesNovos: number;
    veiculosNovos: number;
  };
}

function nomeNormalizado(nome: string): string {
  return semAcento(nome).replace(/\s+/g, " ").trim();
}

/**
 * Tira o "CPF:" / "CNPJ nº" que algumas planilhas escrevem na própria célula:
 * sem isso, as letras do rótulo entrariam no documento. Pede espaço ou ":"
 * depois do rótulo, que a máscara de um CNPJ com letras não tem.
 */
function semRotulo(texto: string): string {
  return texto.replace(
    /^\s*(?:C\.?P\.?F\.?|C\.?N\.?P\.?J\.?)(?:\s*\/\s*(?:C\.?P\.?F\.?|C\.?N\.?P\.?J\.?))?(?=[\s:])[\s:]*(?:n\.?\s?[º°]\.?[\s:]*)?/i,
    "",
  );
}

/**
 * A chave de um documento JÁ cadastrado, pra comparar com a planilha. Com cara
 * de CNPJ com letras, vale inteiro. No resto (inclusive lixo antigo, como
 * "123.456.789-09 (esposa)") valem os números, pra continuar achando o cliente.
 */
function chaveDoCadastro(documento: string): string {
  const limpo = semRotulo(documento)
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");
  return /^[0-9A-Z]{12}\d{2}$/.test(limpo) ? limpo : limpo.replace(/\D/g, "");
}

/** O documento de uma célula: o que gravar, ou por que a linha não entra. */
function lerDocumentoDaPlanilha(celula: string): {
  numero: string;
  tipoPessoa: TipoPessoa;
  problema?: string;
  aviso?: string;
} {
  const texto = semRotulo(celula);
  const semDocumento = { numero: "", tipoPessoa: "fisica" as const };
  const recusado = (problema: string) => ({ numero: texto, tipoPessoa: "fisica" as const, problema });

  // Sem nenhum número não há documento (todo CPF/CNPJ termina em 2 números).
  if (!/\d/.test(texto)) {
    return /\p{L}/u.test(texto)
      ? { ...semDocumento, aviso: "a coluna do CPF/CNPJ não tem número nenhum: o cliente entra sem documento" }
      : semDocumento;
  }
  // "1,2345678901E+13": sem a máscara, o E viraria letra de CNPJ.
  if (/^\s*\d+([.,]\d+)?E\+\d+\s*$/i.test(texto)) {
    return recusado(
      "documento em notação científica (o Excel cortou os números): deixe a coluna como Texto e salve a planilha de novo",
    );
  }

  const lido = lerDocumentoCliente(texto);
  if (lido.tipo === "vazio") return semDocumento;
  if (lido.tipo === "cpf") return { numero: lido.numero, tipoPessoa: "fisica" };
  if (lido.tipo !== "invalido") return { numero: lido.numero, tipoPessoa: "juridica" };
  if (lido.motivo === "caractere") return recusado(`documento ${motivoDocumentoInvalido(lido)}`);
  if (lido.motivo === "digito") {
    // "DOC 258..." também dá 14 caracteres: a frase ajuda a achar a palavra sobrando.
    const dica = /\p{L}/u.test(texto) ? " (se há uma palavra junto do número, apague a palavra)" : "";
    return recusado(`${lido.numeros === 11 ? "CPF" : "CNPJ"} com dígito errado${dica}`);
  }

  // O Excel come o zero da frente de CPF/CNPJ (vira número). Completa e só
  // aceita se o dígito verificador bater. "tamanho" é sempre só de números.
  const digitos = texto.replace(/\D/g, "");
  const aviso = "documento sem o zero da frente (corrigido)";
  if (digitos.length === 9 || digitos.length === 10) {
    const completo = digitos.padStart(11, "0");
    if (cpfValido(completo)) return { numero: completo, tipoPessoa: "fisica", aviso };
  } else if (digitos.length === 12 || digitos.length === 13) {
    const completo = digitos.padStart(14, "0");
    if (cnpjValido(completo)) return { numero: completo, tipoPessoa: "juridica", aviso };
  }
  return recusado("documento com tamanho estranho (CPF tem 11 números, CNPJ tem 14)");
}

/** `dd/mm/aaaa` (ou `aaaa-mm-dd`) → `aaaa-mm-dd`, sem `Date`: sem fuso. */
function converterData(texto: string): string | null {
  let dia: number;
  let mes: number;
  let ano: number;
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(texto);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (br) [dia, mes, ano] = [Number(br[1]), Number(br[2]), Number(br[3])];
  else if (iso) [ano, mes, dia] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else return null;
  if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12 || dia < 1) return null;
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
  const diasDoMes = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];
  if (dia > diasDoMes) return null;
  const doisDigitos = (n: number) => String(n).padStart(2, "0");
  return `${ano}-${doisDigitos(mes)}-${doisDigitos(dia)}`;
}

/** Teto de km que aceitamos (a coluna é `int`; acima disso é erro de digitação). */
const KM_MAXIMO = 2_000_000;

function converterKm(texto: string): number | null {
  const limpo = texto.toLowerCase().replace(/km/g, "").replace(/[\s.]/g, "");
  // Só número inteiro (",0" do Excel é aceito); com casas decimais de verdade, não.
  if (!/^\d+(,0+)?$/.test(limpo)) return null;
  const km = Number(limpo.split(",")[0]);
  return Number.isSafeInteger(km) && km <= KM_MAXIMO ? km : null;
}

function textoDaLinha(
  linha: string[],
  mapeamento: CampoImportacao[],
): Partial<Record<CampoImportacao, string>> {
  const valores: Partial<Record<CampoImportacao, string>> = {};
  mapeamento.forEach((campo, i) => {
    if (campo === "ignorar" || valores[campo] !== undefined) return;
    valores[campo] = (linha[i] ?? "").trim();
  });
  return valores;
}

export function conferirLinhas(
  linhas: string[][],
  mapeamento: CampoImportacao[],
  existente: CadastroExistente,
  /** Linha DO ARQUIVO de cada registro (de `lerCsv`); sem isso, vale posição + 2. */
  numerosDeLinha?: number[],
): ResultadoConferencia {
  const clientesPorDoc = new Map<string, string>();
  const clientesPorNome = new Map<string, string>();
  // Nomes de quem tem CPF/CNPJ: uma linha sem documento com esse nome não se
  // liga a ele (pode ser um homônimo) e vira problema (revisão de 16/11, opção A).
  const nomesComDocumento = new Set<string>();
  for (const c of existente.clientes) {
    const doc = chaveDoCadastro(c.cpf_cnpj ?? "");
    if (doc !== "" && !clientesPorDoc.has(doc)) clientesPorDoc.set(doc, c.id);
    const nome = nomeNormalizado(c.nome);
    if (nome !== "" && !clientesPorNome.has(nome)) clientesPorNome.set(nome, c.id);
    if (nome !== "" && doc !== "") nomesComDocumento.add(nome);
  }
  const placasNoBanco = new Set(existente.placas.map(chaveDePlaca));
  const placasDaPlanilha = new Set<string>();

  const grupos = new Map<string, ClienteParaImportar>();
  const resultadoLinhas: LinhaConferida[] = [];

  linhas.forEach((bruta, indice) => {
    const v = textoDaLinha(bruta, mapeamento);
    const problemas: string[] = [];
    const avisos: string[] = [];
    const nome = (v.nome ?? "").replace(/\s+/g, " ");
    const documento = lerDocumentoDaPlanilha(v.cpf_cnpj ?? "");
    const { numero: doc, tipoPessoa } = documento;
    const numeroDaLinha = numerosDeLinha?.[indice] ?? indice + 2;
    const placaTexto = v.placa ?? "";

    const conferida = (situacao: SituacaoLinha): LinhaConferida => ({
      linha: numeroDaLinha,
      situacao,
      problemas,
      avisos,
      nome,
      documento: doc || null,
      placa: placaTexto === "" ? null : chaveDePlaca(placaTexto),
    });
    const terminar = (situacao: SituacaoLinha) => {
      resultadoLinhas.push(conferida(situacao));
    };

    if (nome === "") {
      problemas.push("sem nome");
      return terminar("problema");
    }

    if (documento.problema) problemas.push(documento.problema);
    if (documento.aviso) avisos.push(documento.aviso);
    if (problemas.length > 0) return terminar("problema");

    // Placa.
    let placa: string | null = null;
    let placaEstranha = false;
    if (placaTexto !== "") {
      if (parecePlaca(placaTexto)) placa = chaveDePlaca(placaTexto);
      else placaEstranha = true;
    }

    if (doc === "" && nomesComDocumento.has(nomeNormalizado(nome))) {
      problemas.push("mesmo nome de um cliente com CPF/CNPJ: preencha o documento pra ligar a ele");
      return terminar("problema");
    }

    // O cliente: já existe no banco, ou já apareceu antes na planilha, ou é novo.
    const chave = doc !== "" ? doc : `nome:${nomeNormalizado(nome)}`;
    const existenteId =
      doc !== "" ? (clientesPorDoc.get(doc) ?? null) : (clientesPorNome.get(nomeNormalizado(nome)) ?? null);
    let grupo = grupos.get(chave);
    const clienteJaNaPlanilha = grupo !== undefined;
    const clienteNovoNestaLinha = !clienteJaNaPlanilha && existenteId === null;

    // Placa que não pode entrar. Cliente novo: ele entra sem o veículo, com
    // aviso. Cliente que já existe: a linha é pulada (ou é problema, se a
    // placa repete dentro da própria planilha).
    let placaNaoEntra = false;
    if (placa !== null) {
      if (placasNoBanco.has(placa)) {
        if (!clienteNovoNestaLinha) {
          avisos.push("placa já cadastrada: a linha foi pulada");
          return terminar("ja_existe");
        }
        avisos.push("placa já cadastrada: o veículo não entra");
        placaNaoEntra = true;
      } else if (placasDaPlanilha.has(placa)) {
        if (!clienteNovoNestaLinha) {
          problemas.push("placa repetida na planilha");
          return terminar("problema");
        }
        avisos.push("placa repetida na planilha: o veículo não entra");
        placaNaoEntra = true;
      }
    }

    // Veículo.
    let veiculo: NovoVeiculo | null = null;
    if (placa !== null && !placaNaoEntra) {
      let ano: number | null = null;
      if ((v.ano ?? "") !== "") {
        if (/^\d{4}$/.test(v.ano!) && Number(v.ano) >= 1900 && Number(v.ano) <= 2100) ano = Number(v.ano);
        else avisos.push("ano em formato estranho: ficou em branco");
      }
      let km: number | null = null;
      if ((v.km_atual ?? "") !== "") {
        km = converterKm(v.km_atual!);
        if (km === null) avisos.push("km em formato estranho: ficou em branco");
      }
      veiculo = {
        placa,
        marca: v.marca ?? "",
        modelo: v.modelo ?? "",
        ano,
        cor: v.cor ?? "",
        tipo: null,
        km_atual: km,
      };
    } else if (placaEstranha) {
      avisos.push("placa em formato estranho: o veículo não entra");
    }
    const camposDoVeiculo: CampoImportacao[] = ["marca", "modelo", "ano", "cor", "km_atual"];
    if (placaTexto === "" && camposDoVeiculo.some((c) => (v[c] ?? "") !== "")) {
      avisos.push("veículo sem placa: não vai entrar");
    }

    const algoNovo = clienteNovoNestaLinha || veiculo !== null;
    if (!algoNovo) {
      if (placaEstranha) {
        problemas.push("placa em formato estranho");
        return terminar("problema");
      }
      avisos.push(
        existenteId !== null ? "cliente já existe: nada novo pra importar" : "cliente repetido na planilha",
      );
      return terminar("ja_existe");
    }

    // Campos do cliente (só montados se ele for novo).
    if (clienteNovoNestaLinha) {
      let telefone = v.telefone ?? "";
      if (telefone !== "" && telefoneParaWhatsapp(telefone) === null) {
        avisos.push("telefone em formato estranho");
      }
      const email = v.email ?? "";
      if (email !== "" && !/^[^\s@]+@[^\s@]+$/.test(email)) avisos.push("e-mail em formato estranho");
      let uf = (v.uf ?? "").toUpperCase();
      if (uf !== "" && !/^[A-Z]{2}$/.test(uf)) {
        avisos.push("UF em formato estranho: ficou em branco");
        uf = "";
      }
      let nascimento: string | null = null;
      if ((v.data_nascimento ?? "") !== "") {
        nascimento = converterData(v.data_nascimento!);
        if (nascimento === null) avisos.push("data em formato estranho: ficou em branco");
      }
      telefone = telefone.trim();
      grupo = {
        chave,
        clienteExistenteId: null,
        cliente: {
          nome,
          tipo_pessoa: tipoPessoa,
          cpf_cnpj: doc,
          telefone,
          email,
          cep: v.cep ?? "",
          rua: v.rua ?? "",
          numero: v.numero ?? "",
          bairro: v.bairro ?? "",
          cidade: v.cidade ?? "",
          uf,
          codigo_municipio: null,
          data_nascimento: nascimento,
        },
        veiculos: [],
        linhas: [],
      };
      grupos.set(chave, grupo);
    } else if (grupo === undefined && existenteId !== null && veiculo !== null) {
      // Cliente que já existe: só entra no resultado porque traz veículo novo.
      avisos.push("cliente já existe: só o veículo entra");
      grupo = {
        chave,
        clienteExistenteId: existenteId,
        cliente: {
          nome,
          tipo_pessoa: tipoPessoa,
          cpf_cnpj: doc,
          telefone: "",
          email: "",
          cep: "",
          rua: "",
          numero: "",
          bairro: "",
          cidade: "",
          uf: "",
          codigo_municipio: null,
          data_nascimento: null,
        },
        veiculos: [],
        linhas: [],
      };
      grupos.set(chave, grupo);
    } else if (grupo !== undefined && grupo.clienteExistenteId !== null) {
      avisos.push("cliente já existe: só o veículo entra");
    }

    if (grupo !== undefined) {
      grupo.linhas.push(numeroDaLinha);
      if (veiculo !== null && placa !== null) {
        grupo.veiculos.push(veiculo);
        placasDaPlanilha.add(placa);
      }
    }
    terminar("entra");
  });

  const clientes = [...grupos.values()];
  const contar = (s: SituacaoLinha) => resultadoLinhas.filter((l) => l.situacao === s).length;
  return {
    linhas: resultadoLinhas,
    clientes,
    resumo: {
      totalLinhas: linhas.length,
      entram: contar("entra"),
      jaExistem: contar("ja_existe"),
      comProblema: contar("problema"),
      clientesNovos: clientes.filter((c) => c.clienteExistenteId === null).length,
      veiculosNovos: clientes.reduce((soma, c) => soma + c.veiculos.length, 0),
    },
  };
}
