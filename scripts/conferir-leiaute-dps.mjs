// Confere o <infDPS> (árvore do lerXml) contra o leiaute derivado do XSD
// oficial (leiaute-dps-1.02.json): grupo, ordem, repetição, escolha e
// obrigatoriedade, em todos os níveis. Os campos da Release 4 (bloco à parte
// do JSON, fonte Anexo VI) são encaixados na posição deles.

import fs from "node:fs";

export const LEIAUTE_DPS = JSON.parse(
  fs.readFileSync(new URL("./leiaute-dps-1.02.json", import.meta.url), "utf8"),
);

/** Partículas do grupo; com `release4`, já com os campos futuros encaixados. */
export function particulasDoGrupo(grupo, { release4 = true } = {}) {
  const lista = [...LEIAUTE_DPS.grupos[grupo].particulas];
  if (!release4) return lista;
  for (const campo of LEIAUTE_DPS.release4.campos.filter((c) => c.grupo === grupo)) {
    const i = lista.findIndex((p) => p.nome === campo.depoisDe);
    if (i === -1) throw new Error(`Release 4: <${campo.depoisDe}> não existe em ${grupo}`);
    lista.splice(i + 1, 0, { nome: campo.nome, min: campo.min, max: campo.max });
  }
  return lista;
}

/** Os nomes aceitos no grupo, na ordem do esquema. */
export function ordemDoGrupo(grupo, opcoes) {
  return particulasDoGrupo(grupo, opcoes).flatMap((p) => (p.escolha ?? [p]).map((e) => e.nome));
}

/**
 * @param inf nó do infDPS (lerXml)
 * @param dispensados "grupo/nome" que o esquema exige mas quem chama aceita faltar
 * @returns {string[]} problemas
 */
export function conferirLeiaute(inf, { dispensados = [] } = {}) {
  const problemas = [];
  const conferir = (no, grupo) => {
    const particulas = particulasDoGrupo(grupo);
    const contagem = new Map();
    let ultimo = -1;
    for (const f of no.filhos) {
      const i = particulas.findIndex((p) => (p.escolha ?? [p]).some((e) => e.nome === f.nome));
      if (i === -1) {
        problemas.push(`${grupo}: elemento <${f.nome}> fora do leiaute`);
        continue;
      }
      if (i < ultimo) problemas.push(`${grupo}: <${f.nome}> fora de ordem`);
      ultimo = Math.max(ultimo, i);
      contagem.set(f.nome, (contagem.get(f.nome) ?? 0) + 1);
      const filho = grupo === "infDPS" ? f.nome : `${grupo}/${f.nome}`;
      if (LEIAUTE_DPS.grupos[filho]) conferir(f, filho);
    }
    for (const p of particulas) {
      const alternativas = p.escolha ?? [p];
      const presentes = alternativas.filter((e) => contagem.has(e.nome));
      const rotulo = alternativas.map((e) => `<${e.nome}>`).join(" ou ");
      if (presentes.length > 1) problemas.push(`${grupo}: só um entre ${rotulo}`);
      for (const e of presentes) {
        if (e.max !== null && contagem.get(e.nome) > e.max) problemas.push(`${grupo}: <${e.nome}> repetido`);
      }
      if (p.min > 0 && presentes.length === 0 && !alternativas.some((e) => dispensados.includes(`${grupo}/${e.nome}`))) {
        problemas.push(`${grupo}: falta ${rotulo}`);
      }
    }
  };
  conferir(inf, "infDPS");
  return problemas;
}
