// Regras de validação da NFC-e (MOC 7.0, Anexo I) conferidas antes de enviar.

/**
 * B03-10 (897): oito dígitos iguais, sequência crescente dando a volta
 * (12345678 … 01234567) ou o próprio número da nota.
 */
export function cnfProibido(cnf: string, numeroNota: number): boolean {
  const digitos = [...cnf].map(Number);
  return (
    Number(cnf) === numeroNota ||
    digitos.every((d) => d === digitos[0]) ||
    digitos.every((d, i) => d === (digitos[0] + i) % 10)
  );
}

// N12a-20 (383). O 900 é "a critério da UF".
const CSOSN_DA_NFCE = ["102", "103", "300", "400", "500", "900"];
// I08-150 (725), sem o 5933 (serviço com ISSQN, que não sai nesta nota).
const CFOP_COM_ST = ["5405", "5656", "5667"]; // N12a-44
const CFOP_SEM_ST = ["5101", "5102", "5103", "5104", "5115"]; // N12a-40

/** O motivo pra não mandar a peça, ou `null`. */
export function problemaCfopCsosn(descricao: string, csosn: string, cfop: string): string | null {
  const peca = `A peça "${descricao}"`;
  const fim = " A nota não foi enviada: confira o cadastro da peça com a contabilidade.";
  if (!CSOSN_DA_NFCE.includes(csosn)) {
    return `${peca} usa o CSOSN/CST ${csosn || "(vazio)"}, que não é aceito na NFC-e de loja do Simples.${fim}`;
  }
  if (![...CFOP_COM_ST, ...CFOP_SEM_ST].includes(cfop)) {
    return `${peca} usa o CFOP ${cfop || "(vazio)"}, que não é aceito na NFC-e (venda no balcão usa 5102 ou 5405).${fim}`;
  }
  const comSt = csosn === "500";
  if (comSt !== CFOP_COM_ST.includes(cfop)) {
    const certos = (comSt ? CFOP_COM_ST : CFOP_SEM_ST).join(", ");
    return `${peca} usa o CSOSN ${csosn} com o CFOP ${cfop}; com esse CSOSN o CFOP tem que ser um destes: ${certos}.${fim}`;
  }
  return null;
}

// YA02-10 (857), YA02-40 (899) e YA02-50 (436).
const MEIOS_RECUSADOS = ["14", "90", "99"];
const centavos = (valor: string) => Math.round(Number(valor) * 100);
const reais = (total: number) => `R$ ${(total / 100).toFixed(2).replace(".", ",")}`;

/** O motivo pra não mandar os pagamentos, ou `null`. */
export function problemaPagamentosNfce(
  pagamentos: readonly { forma_pagamento: string; valor_pagamento: string }[],
  valorTotal: string,
): string | null {
  const indice = pagamentos.findIndex((p) => MEIOS_RECUSADOS.includes(p.forma_pagamento));
  if (indice >= 0) {
    return (
      `O ${indice + 1}º pagamento (${reais(centavos(pagamentos[indice].valor_pagamento))}) está sem uma forma ` +
      "que a SEFAZ aceite na NFC-e. Confira o recebimento dessa OS: precisa estar como Dinheiro, Pix, " +
      "Cartão de débito ou Cartão de crédito. Venda \"a receber depois\" ou recebida por transferência " +
      "ainda não sai por aqui. A nota não foi enviada."
    );
  }
  // YA03-10 e YA03-20 (865 e 866): o programa não informa troco.
  const soma = pagamentos.reduce((s, p) => s + centavos(p.valor_pagamento), 0);
  if (soma !== centavos(valorTotal)) {
    return (
      `Os pagamentos somam ${reais(soma)} e a nota é de ${reais(centavos(valorTotal))}. ` +
      "Confira o recebimento dessa OS. A nota não foi enviada."
    );
  }
  return null;
}
