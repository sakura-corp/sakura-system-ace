// O cabeçalho que toda migration nova traz (regra permanente da dona, 25/12/2026):
//
//   -- classe: expandir | ponte | apertar
//   -- compativel-com: 0.9.68
//   -- degradacao-no-anterior: o que o programa anterior deixa de mostrar ou fazer
//   -- contrato-do-anterior: nome-de-um-contrato, nome-de-outro
//
//   expandir  só acrescenta: o programa anterior nem percebe.
//   ponte     muda algo que o anterior usa, e o banco faz a tradução pra ele.
//   apertar   passa a recusar algo; o anterior mostra a recusa em português e o
//             balcão continua.
//
// `compativel-com` é a versão MAIS ANTIGA do programa que funciona com o banco
// depois dela. Tem que alcançar a mais antiga da janela suportada
// (supabase/contratos/janela.json). `contrato-do-anterior` são os contratos que
// provam isso, em supabase/contratos/programa-anterior.contrato.ts.
//
// O CI reprova o que faltar (classe-da-migration.test.ts); quem roda os contratos
// é scripts/testar-contratos.mjs.

/** A última migration de antes da regra. */
export const ULTIMA_SEM_CLASSE = 107;
export const CLASSES = ["expandir", "ponte", "apertar"];
const VERSAO = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;

export function compararVersoes(a, b) {
  const [pa, pb] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/** Os nomes dos contratos que existem: `contrato("nome", ...)`. */
export function contratosQueExistem(codigo) {
  return [...String(codigo).matchAll(/^contrato\("([a-z0-9-]+)"/gm)].map((m) => m[1]);
}

/**
 * O que está errado no cabeçalho desta migration, em português. Vazio = certo.
 *
 * @param {string} arquivo  ex.: "0122_alguma_coisa.sql"
 * @param {string} conteudo
 * @param {{ maisAntigaSuportada: string, contratos: string[] }} regra
 * @returns {string[]}
 */
export function problemasDaDeclaracao(arquivo, conteudo, { maisAntigaSuportada, contratos }) {
  const problemas = [];
  // Só o cabeçalho: as linhas de comentário antes do primeiro comando.
  const cabecalho = String(conteudo).split(/\r?\n/).slice(0, 400);
  const fim = cabecalho.findIndex((l) => l.trim() && !l.startsWith("--"));
  const linhas = fim === -1 ? cabecalho : cabecalho.slice(0, fim);
  const campo = (nome) => {
    const achados = linhas.map((l) => new RegExp(`^--\\s*${nome}:\\s*(.*?)\\s*$`).exec(l)).filter(Boolean).map((m) => m[1]);
    if (achados.length !== 1 || !achados[0]) {
      problemas.push(`${arquivo}: ${achados.length > 1 ? "repete" : "falta"} a linha "-- ${nome}: ..." no cabeçalho.`);
      return null;
    }
    return achados[0];
  };

  if (/^--\s*versao-minima-do-programa:/m.test(conteudo)) {
    problemas.push(`${arquivo}: "versao-minima-do-programa" não existe mais: o banco não espera computador. Faça a migration servir pro programa anterior.`);
  }
  const classe = campo("classe");
  if (classe && !CLASSES.includes(classe)) problemas.push(`${arquivo}: a classe "${classe}" não existe (use ${CLASSES.join(", ")}).`);

  const compativel = campo("compativel-com");
  if (compativel && !VERSAO.test(compativel)) problemas.push(`${arquivo}: compativel-com "${compativel}" não é uma versão (ex.: 0.9.68).`);
  else if (compativel && compararVersoes(compativel, maisAntigaSuportada) > 0) {
    problemas.push(`${arquivo}: é compatível só da ${compativel} em diante, e a ${maisAntigaSuportada} ainda é suportada.`);
  }

  campo("degradacao-no-anterior");

  const citados = campo("contrato-do-anterior");
  const nomes = (citados ?? "").split(",").map((n) => n.trim()).filter(Boolean);
  if (citados && nomes.length === 0) problemas.push(`${arquivo}: contrato-do-anterior não cita contrato nenhum.`);
  for (const nome of nomes) {
    if (!contratos.includes(nome)) problemas.push(`${arquivo}: o contrato "${nome}" não existe em supabase/contratos/programa-anterior.contrato.ts.`);
  }
  return problemas;
}
