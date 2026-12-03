import type { NotaFiscalArquivo } from "@/types/notaFiscal";

/**
 * Como a pessoa chama a nota: "Nº 2202" (o que o cliente e o contador falam).
 * Nota sem número (enviada à mão, às vezes) fica com o nome do arquivo.
 */
export function nomeDaNota(arquivo: NotaFiscalArquivo): string {
  return arquivo.numero ? `Nº ${arquivo.numero}` : arquivo.nome_arquivo;
}

/** "Nº 2202 de Maria Souza", ou só "Nº 2202" quando a nota não tem cliente. */
export function notaComCliente(arquivo: NotaFiscalArquivo): string {
  const cliente = arquivo.ordem_servico?.cliente?.nome;
  return cliente ? `${nomeDaNota(arquivo)} de ${cliente}` : nomeDaNota(arquivo);
}
