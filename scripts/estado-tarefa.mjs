// Montado no twin-office (scripts/montar-comando.mjs). Não edite aqui: mude lá e copie de novo.
/* eslint-disable */

// ferramentas/estado-tarefa.ts
import { execFileSync } from "node:child_process";

// src/equipe/estado/bloco.ts
var TIPOS = ["juntar", "publicar_versao", "aplicar_migration", "ensaio", "decidir", "outro", "condicao"];
var ESTADOS = ["livre", "andamento", "conferencia", "esperando_sofia", "travada", "feita"];
var ACOES = ["pegou", "travou", "largou", "retomou", "entregou"];
var RE_VERSAO = /^\d{1,2}\.\d{1,3}\.\d{1,3}$/;
var RE_MIG = /^0\d{3}$/;
var tiraComentario = (l) => {
  let dentro = null;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (dentro) {
      if (c === dentro) dentro = null;
      continue;
    }
    if (c === '"' || c === "'") dentro = c;
    else if (c === "#" && (i === 0 || /\s/.test(l[i - 1])) && (i + 1 === l.length || /\s/.test(l[i + 1]))) return l.slice(0, i);
  }
  return l;
};
var escalar = (v) => {
  const t = v.trim();
  if (t.startsWith('"') && t.endsWith('"') && t.length > 1 || t.startsWith("'") && t.endsWith("'") && t.length > 1) return t.slice(1, -1);
  return t;
};
function mapaEmLinha(v) {
  const t = v.trim();
  if (!t.startsWith("{") || !t.endsWith("}")) return null;
  const out = {};
  for (const par of t.slice(1, -1).split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    if (!par.trim()) continue;
    const i = par.indexOf(":");
    if (i < 0) return null;
    const k = par.slice(0, i).trim();
    if (k in out) return null;
    out[k] = par.slice(i + 1).trim();
  }
  return out;
}
function listaEmLinha(v) {
  const t = v.trim();
  if (!t.startsWith("[") || !t.endsWith("]")) return null;
  const dentro = t.slice(1, -1).trim();
  return dentro ? dentro.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(escalar) : [];
}
var ABRE = /^<!--\s*twin:estado\s+v1\s*-->\s*$/;
var FECHA = /^<!--\s*\/twin:estado\s*-->\s*$/;
var CERCA = /^\s*(`{3,}|~{3,})/;
function lerBloco(texto2) {
  if (!texto2) return { bloco: null, erros: [] };
  const linhas = texto2.split(/\r?\n/);
  const blocos = [];
  let cerca = null;
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    if (!cerca && ABRE.test(l)) {
      const fim = linhas.findIndex((x, j) => j > i && FECHA.test(x));
      if (fim < 0) return { bloco: null, erros: ["bloco twin:estado sem fechamento"] };
      blocos.push([i + 1, fim]);
      i = fim;
      continue;
    }
    const m = l.match(CERCA);
    if (m) {
      const marca = m[1];
      if (!cerca) cerca = marca;
      else if (marca[0] === cerca[0] && marca.length >= cerca.length && /^\s*(`{3,}|~{3,})\s*$/.test(l)) cerca = null;
    }
  }
  if (!blocos.length) {
    if (/<!--\s*twin:estado/.test(texto2)) return { bloco: null, erros: ["marcador twin:estado fora do lugar (recuado ou dentro de exemplo): não vale"] };
    return { bloco: null, erros: [] };
  }
  if (blocos.length > 1) return { bloco: null, erros: ["mais de um bloco twin:estado no mesmo texto"] };
  let corpo = linhas.slice(blocos[0][0], blocos[0][1]);
  if (corpo.length && /^\s*```ya?ml\s*$/i.test(corpo[0])) corpo = corpo.slice(1);
  if (corpo.length && /^\s*```\s*$/.test(corpo[corpo.length - 1])) corpo = corpo.slice(0, -1);
  return lerYamlDoBloco(corpo.join("\n"));
}
function lerYamlDoBloco(corpo) {
  const erros = [];
  const b = {};
  const vistos = /* @__PURE__ */ new Set();
  const linhas = corpo.split(/\r?\n/).map(tiraComentario);
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    if (!l.trim()) continue;
    if (/^\s/.test(l)) {
      erros.push(`linha ${i + 1}: recuo fora de lista`);
      continue;
    }
    const m = l.match(/^([a-z_]+)\s*:\s*(.*)$/);
    if (!m) {
      erros.push(`linha ${i + 1}: não entendi`);
      continue;
    }
    const [, chave, valorBruto] = m;
    if (vistos.has(chave)) {
      erros.push(`campo repetido: ${chave}`);
      if (chave === "esperando_sofia") b.esperando_sofia = void 0;
      continue;
    }
    vistos.add(chave);
    const valor = valorBruto.trim();
    switch (chave) {
      case "tarefa":
      case "pr": {
        if (/^\d+$/.test(valor) && Number(valor) > 0) b[chave] = Number(valor);
        else erros.push(`${chave}: número inválido`);
        break;
      }
      case "commit": {
        const v = escalar(valor);
        if (/^[0-9a-f]{7,40}$/i.test(v)) b.commit = v;
        else erros.push(`commit: use o código do commit (7 a 40 letras e números): ${valor}`);
        break;
      }
      case "branch":
      case "bola_com":
      case "proximo_passo":
      case "bloqueio":
      case "risco":
      case "destrava":
      case "falta":
      case "onde":
        b[chave] = escalar(valor);
        break;
      case "ia":
        if (["claude", "bibi"].includes(valor)) b.ia = valor;
        else erros.push(`ia desconhecida: ${valor}`);
        break;
      case "acao":
        if (ACOES.includes(valor)) b.acao = valor;
        else erros.push(`acao desconhecida: ${valor}`);
        break;
      case "estado":
        if (ESTADOS.includes(valor)) b.estado = valor;
        else erros.push(`estado desconhecido: ${valor}`);
        break;
      case "atualizado_em": {
        const v = escalar(valor);
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(Date.parse(v))) b.atualizado_em = v;
        else erros.push(`atualizado_em ilegível: ${valor}`);
        break;
      }
      case "testes":
      case "ci":
      case "migration":
      case "regras_versao": {
        const mapa = mapaEmLinha(valor);
        if (!mapa) {
          erros.push(`${chave}: esperado { chave: valor } sem chave repetida`);
          break;
        }
        if (chave === "testes") b.testes = Object.fromEntries(Object.entries(mapa).map(([k, v]) => [k, escalar(v)]));
        if (chave === "regras_versao") b.regras_versao = Object.fromEntries(Object.entries(mapa).map(([k, v]) => [k, escalar(v)]));
        if (chave === "ci") {
          const s = escalar(mapa.situacao ?? "");
          if (s && !["verde", "vermelho", "rodando", "nao_conferido"].includes(s)) erros.push(`ci.situacao desconhecida: ${s}`);
          else b.ci = { situacao: s || void 0, rodada: mapa.rodada ? escalar(mapa.rodada) : void 0 };
        }
        if (chave === "migration") {
          const n = mapa.numero != null ? escalar(mapa.numero) : void 0;
          if (n != null && !RE_MIG.test(n)) {
            erros.push(`migration.numero inválido: ${n}`);
            break;
          }
          const ap = mapa.aplicada;
          if (ap != null && ap !== "true" && ap !== "false") {
            erros.push(`migration.aplicada tem que ser true ou false (sem aspas): ${ap}`);
            break;
          }
          b.migration = { numero: n, ordem: mapa.ordem ? escalar(mapa.ordem) : void 0, aplicada: ap === "true" ? true : ap === "false" ? false : void 0 };
        }
        break;
      }
      case "fonte": {
        const lista2 = listaEmLinha(valor);
        if (lista2) b.fonte = lista2;
        else erros.push("fonte: esperado [ ... ]");
        break;
      }
      case "esperando_sofia": {
        const emLinha = listaEmLinha(valor);
        if (emLinha && emLinha.length === 0) {
          b.esperando_sofia = [];
          break;
        }
        if (valor) {
          erros.push("esperando_sofia: use a lista de atos (ou [] para nada agora)");
          break;
        }
        const atos = [];
        let invalida = false;
        while (i + 1 < linhas.length && (/^\s+\S/.test(linhas[i + 1]) || !linhas[i + 1].trim())) {
          i++;
          const it = linhas[i];
          if (!it.trim()) continue;
          const item = it.match(/^\s+-\s+([a-z_]+)\s*(?::\s*(.*))?$/);
          if (item) {
            const tipo = item[1];
            const v = item[2] != null ? escalar(item[2]) : "";
            const erro = validarAto(tipo, v);
            if (erro) {
              erros.push(erro);
              invalida = true;
              continue;
            }
            atos.push(v ? { tipo, valor: v } : { tipo });
            continue;
          }
          const dep = it.match(/^\s+depois_de\s*:\s*(.*)$/);
          if (dep && atos.length) {
            atos[atos.length - 1].depois_de = escalar(dep[1]);
            continue;
          }
          erros.push(`esperando_sofia: item não entendido: ${it.trim()}`);
          invalida = true;
        }
        if (!atos.length && !invalida) {
          erros.push('esperando_sofia vazio: use [] para "nada agora"');
          invalida = true;
        }
        for (const a of atos) {
          if (!a.depois_de) continue;
          const alvo = atos.findIndex((x) => x !== a && x.valor === a.depois_de);
          if (alvo < 0) {
            erros.push(`depois_de aponta para ato que não está na lista: ${a.depois_de}`);
            invalida = true;
          } else if (alvo > atos.indexOf(a)) {
            erros.push(`ordem contraditória: ${a.valor} vem antes de ${a.depois_de} na lista, mas diz que é depois`);
            invalida = true;
          }
        }
        if (!invalida) b.esperando_sofia = atos;
        break;
      }
      default:
        erros.push(`campo desconhecido: ${chave}`);
    }
  }
  return { bloco: b, erros };
}
var FALA_COM_A_DONA = /(?<![\p{L}])(sof[ií]a|sophia|dona|chefe|patroa|voc[êe]s?|vc|tu|ela|senhora)(?![\p{L}])|@[\w-]+/iu;
function validarAto(tipo, v) {
  if (!TIPOS.includes(tipo)) return `ato desconhecido: ${tipo}`;
  switch (tipo) {
    case "aplicar_migration":
      return RE_MIG.test(v) ? null : `aplicar_migration inválido: ${v}`;
    case "publicar_versao":
      return RE_VERSAO.test(v) || v === "nova" ? null : `publicar_versao inválido: ${v}`;
    case "juntar":
      return !v || /^#?\d+$/.test(v) ? null : `juntar: use só o número do PR: ${v}`;
    case "ensaio":
      if (v.length > 60) return "ensaio: texto longo demais";
      if (FALA_COM_A_DONA.test(v)) return `ensaio: o texto não pode se dirigir à dona (${v})`;
      return /\b0\d{3}\b|\b\d{1,2}\.\d{1,3}\.\d{1,3}\b/.test(v) ? `ensaio: versão ou atualização do banco têm ato próprio (${v})` : null;
    case "decidir":
    case "outro":
    case "condicao": {
      if (!v) return `${tipo} sem texto`;
      if (FALA_COM_A_DONA.test(v)) return `${tipo}: o texto não pode se dirigir à dona (${v})`;
      if (v.length > 120) return `${tipo}: texto longo demais`;
      if (/\b0\d{3}\b|\b\d{1,2}\.\d{1,3}\.\d{1,3}\b/.test(v)) return `${tipo}: versão ou atualização do banco têm ato próprio (${v})`;
      return null;
    }
  }
}

// src/equipe/contratos.ts
var LOGINS_DA_DONA = ["caranovavidanova"];

// src/equipe/estado/relatorioEmUso.ts
var idDoComentario = (url) => Number(/(\d+)$/.exec(url)?.[1] ?? 0);

// src/equipe/estado/posse.ts
var CONTA_DA_BIBI = "bibi-revisora-sakura";
var semRobo = (l) => l.toLowerCase().replace(/\[bot\]$/, "");
var daDona = (l) => LOGINS_DA_DONA.includes(l.toLowerCase());
function donoDe(conta, ia) {
  const c = semRobo(conta);
  if (ia === "bibi" || !ia && c === CONTA_DA_BIBI) return c === CONTA_DA_BIBI || daDona(c) ? "bibi" : null;
  if (ia && ia !== "claude" || c === CONTA_DA_BIBI) return null;
  return daDona(c) ? "claude-da-dona" : c;
}
var ms = (x) => x ? Date.parse(x) || 0 : 0;
function lerPosse(e) {
  const passos = [];
  const avisos = [];
  const recusados = [];
  for (const c of e.comentarios ?? []) {
    if (!/<!--\s*twin:estado/.test(c.corpo ?? "")) continue;
    const { bloco: b, erros } = lerBloco(c.corpo);
    const acao = b?.acao;
    if (!b || !acao || b.tarefa != null && b.tarefa !== e.issue.numero) continue;
    const nao = (texto2) => avisos.push({ texto: `o registro '${acao}' não vale: ${texto2}`, url: c.url });
    const quem = donoDe(c.autor, b.ia);
    const recusa = (texto2) => {
      nao(texto2);
      recusados.push({ url: c.url, quem: quem ?? (daDona(semRobo(c.autor)) ? "claude-da-dona" : semRobo(c.autor)) });
    };
    if (b.tarefa == null) {
      recusa("não diz de que tarefa é");
      continue;
    }
    if (erros.length) {
      recusa("está fora do formato combinado");
      continue;
    }
    if (!quem) {
      recusa("não dá para saber de quem é");
      continue;
    }
    if (c.editado_em && ms(c.editado_em) !== ms(c.criado_em)) {
      recusa("foi editado depois de postado");
      continue;
    }
    if (acao === "travou" && !(b.bloqueio && b.destrava)) {
      recusa("faltou o motivo ou o que destrava");
      continue;
    }
    if (acao === "largou" && !(b.falta && b.onde)) {
      recusa("faltou escrever o que falta ou onde parou");
      continue;
    }
    passos.push({ em: c.criado_em, url: c.url, quem, ia: quem === "bibi" ? "bibi" : "claude", acao, bloqueio: b.bloqueio, destrava: b.destrava, bola: b.bola_com, falta: b.falta, onde: b.onde, pede: b.esperando_sofia?.length });
  }
  const daTarefa = (quem, comRegistro2) => quem === "claude-da-dona" || quem === "bibi" || comRegistro2.has(quem) || e.issue.responsaveis.some((l) => l.toLowerCase() === quem) || Boolean(e.issue.responsaveis_historico?.some((l) => l.login.toLowerCase() === quem)) || e.prs.some((x) => x.autor?.toLowerCase() === quem);
  if (!passos.length) return avisos.length ? { quem: null, largada: false, avisos, valem: [], recusados: recusados.filter((x) => daTarefa(x.quem, /* @__PURE__ */ new Set())).map((x) => x.url) } : null;
  const linha = e.issue.responsaveis_historico ?? e.issue.responsaveis.map((login) => ({ login, posta: true, em: e.issue.responsaveis_desde?.[login] ?? "1970-01-01T00:00:00Z" }));
  for (const l of linha) passos.push({ em: l.em, url: e.issue.url, quem: daDona(l.login) ? "claude-da-dona" : l.login.toLowerCase(), acao: l.posta ? "posta" : "tirada" });
  passos.sort((a, b) => ms(a.em) - ms(b.em) || idDoComentario(a.url) - idDoComentario(b.url));
  const p = { quem: null, largada: false, avisos: [], valem: [], recusados: [] };
  const comRegistro = /* @__PURE__ */ new Set();
  const la = /* @__PURE__ */ new Set();
  const outraPessoa = (menos) => [...la].find((l) => l !== menos && l !== "claude-da-dona");
  let saiu = "";
  const disputas = /* @__PURE__ */ new Map();
  const assumir = (x) => {
    p.quem = x.quem;
    p.ia = x.ia;
    p.desde = x.em;
    p.url = x.url;
    p.travada = void 0;
    p.largada = false;
    disputas.delete(x.quem);
  };
  for (const x of passos) {
    if (x.acao === "posta") {
      la.add(x.quem);
      if (!p.quem && x.quem !== "claude-da-dona") assumir(x);
      continue;
    }
    if (x.acao === "tirada") {
      la.delete(x.quem);
      disputas.delete(x.quem);
      if (p.quem !== x.quem) continue;
      const outro = outraPessoa(x.quem);
      if (outro) assumir({ ...x, quem: outro, ia: void 0 });
      else {
        Object.assign(p, { quem: null, ia: void 0, travada: void 0, largada: true });
        saiu = x.quem;
      }
      continue;
    }
    if (!p.quem && !p.largada && (x.acao === "largou" || (x.acao === "travou" || x.acao === "entregou") && e.prs.some((y) => y.autor?.toLowerCase() === x.quem))) assumir(x);
    if (x.acao === "pegou" || x.acao === "retomou") {
      if (p.quem && p.quem !== x.quem && (p.ia || !la.has(x.quem))) {
        disputas.set(x.quem, { texto: `duas pessoas pegaram: vale quem pegou primeiro (${p.quem}); ${x.quem} registrou depois`, url: x.url });
        recusados.push({ url: x.url, quem: x.quem });
        continue;
      }
      const antes = p.quem === x.quem ? { desde: p.desde, url: p.url } : null;
      if (x.acao === "retomou" || p.largada) p.inacabado = x.em;
      assumir(x);
      if (antes?.desde) {
        p.desde = antes.desde;
        p.url = antes.url;
      }
    } else if (p.quem !== x.quem) {
      if (x.acao === "largou") disputas.delete(x.quem);
      if (x.acao !== "largou" || x.pede) avisos.push({ texto: `o registro '${x.acao}' não vale: a tarefa não está com quem escreveu`, url: x.url });
      if (x.acao !== "largou" || x.pede !== void 0) recusados.push({ url: x.url, quem: x.quem });
      continue;
    } else if (x.acao === "travou") p.travada = { motivo: x.bloqueio, destrava: x.destrava, bola: x.bola, em: x.em, url: x.url };
    else if (x.acao === "entregou") {
      p.travada = void 0;
      p.ia = x.ia;
      p.inacabado = void 0;
    } else {
      p.handoff = { de: x.quem, falta: x.falta, onde: x.onde, em: x.em, url: x.url };
      p.quem = null;
      p.ia = void 0;
      p.travada = void 0;
      p.largada = true;
      saiu = x.quem;
      const outro = outraPessoa(x.quem);
      if (outro) assumir({ ...x, quem: outro, ia: void 0 });
    }
    p.valem.push(x.url);
    comRegistro.add(x.quem);
    if (x.acao === "travou") {
      p.inacabado = x.em;
      p.ia = x.ia;
    }
    p.ultimo = x.em;
    p.mexendo = x.acao === "pegou" || x.acao === "retomou";
  }
  const dela = p.largada ? e.prs.find((x) => x.estado === "OPEN" && x.autor && !daDona(x.autor) && semRobo(x.autor) !== CONTA_DA_BIBI && x.autor.toLowerCase() !== saiu) : void 0;
  if (dela) Object.assign(p, { quem: dela.autor.toLowerCase(), largada: false, url: dela.url });
  p.avisos = [...avisos, ...disputas.values()];
  p.recusados = recusados.filter((x) => daTarefa(x.quem, comRegistro)).map((x) => x.url);
  return p;
}

// src/equipe/estado/textosGithub.ts
var semMarkdown = (t) => t.replace(/\*\*|__|`/g, "");
function lerDependeDe(texto2) {
  if (!texto2) return [];
  const m = semMarkdown(texto2).match(/^\s*Depende de\s*:\s*(.*)$/im);
  if (!m) return [];
  return [...m[1].matchAll(/#(\d+)/g)].map((x) => Number(x[1]));
}
function tarefasLigadas(titulo, corpo, repo = "sakura-corp/sakura-system-ace") {
  const texto2 = semMarkdown(`${titulo}
${corpo}`);
  const urlIssue = new RegExp(`https://github\\.com/${repo.replace("/", "\\/")}/issues/(\\d+)`, "g");
  const out = /* @__PURE__ */ new Set();
  const re = /(^|[^\p{L}])(fecha|closes?|fixes|fix|resolves?|resolve|parte de)\s*:?\s*/giu;
  for (const m of texto2.matchAll(re)) {
    const antes = texto2.slice(Math.max(0, (m.index ?? 0) - 12), (m.index ?? 0) + m[1].length).toLowerCase();
    if (/n[ãa]o(\s+(é|e|uso))?\s*["“]?\s*$/.test(antes)) continue;
    const resto = texto2.slice((m.index ?? 0) + m[0].length);
    const lista2 = resto.match(/^((?:\[?#\d+\]?(?:\([^)]*\))?|https:\/\/github\.com\/[^\s)]+\/issues\/\d+)(?:\s*(?:,|e|and|\/)\s*(?:\[?#\d+\]?(?:\([^)]*\))?|https:\/\/github\.com\/[^\s)]+\/issues\/\d+))*)/i);
    if (!lista2) continue;
    for (const r of lista2[1].matchAll(/#(\d+)/g)) out.add(Number(r[1]));
    for (const r of lista2[1].matchAll(urlIssue)) out.add(Number(r[1]));
  }
  return [...out];
}
function prLigaTarefa(titulo, corpo, numero, repo = "sakura-corp/sakura-system-ace") {
  return tarefasLigadas(titulo, corpo, repo).includes(numero);
}

// ferramentas/estado-tarefa.ts
var REPO = process.env.ESTADO_TAREFA_REPO ?? "sakura-corp/sakura-system-ace";
var USO = `Uso:
  node scripts/estado-tarefa.mjs ver 1324
  node scripts/estado-tarefa.mjs pegar 1324 [--passo "o que vai fazer primeiro"]
  node scripts/estado-tarefa.mjs travar 1324 --motivo "..." --destrava "..." [--bola <usuário do GitHub>|bibi-revisora-sakura|claude-da-dona|#1319] [--decidir "o que a dona precisa decidir"]
  node scripts/estado-tarefa.mjs retomar 1324 [--passo "..."]
  node scripts/estado-tarefa.mjs largar 1324 --falta "o que falta" --onde "branch, commit ou PR"
  node scripts/estado-tarefa.mjs entregar 1324 --pr 1441 [--ensaio "onde"] [--publicar 0.9.70] [--migration 0122] [--decidir "..."]
A conta logada no gh diz quem é. Só a Bibi acrescenta: --ia bibi
O repositório é público: nada de nome de pessoa, de cliente ou de loja, telefone, e-mail, documento ou chave nos textos.`;
var Recusa = class extends Error {
  codigo;
  constructor(m, codigo = 2) {
    super(m);
    this.codigo = codigo;
  }
};
var ghDeVerdade = (args, entrada) => {
  try {
    const s = execFileSync("gh", ["api", ...args, ...entrada === void 0 ? [] : ["--input", "-"]], { encoding: "utf8", maxBuffer: 3e7, input: entrada === void 0 ? void 0 : JSON.stringify(entrada), stdio: ["pipe", "pipe", "pipe"] });
    return s.trim() ? JSON.parse(s) : null;
  } catch (e) {
    throw new Recusa(`O GitHub recusou: ${String(e.stderr ?? e.message).split("\n")[0]}`, 4);
  }
};
var gh = ghDeVerdade;
var lista = (caminho) => {
  const out = [];
  for (let p = 1; ; p++) {
    const x = gh([`repos/${REPO}/${caminho}${caminho.includes("?") ? "&" : "?"}per_page=100&page=${p}`]);
    out.push(...x);
    if (x.length < 100) return out;
  }
};
var espera = (ms2) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms2);
function ler(n) {
  const i = gh([`repos/${REPO}/issues/${n}`]);
  if (i.pull_request) throw new Recusa(`#${n} é um PR, não uma tarefa.`);
  const prs = lista("pulls?state=open").filter((p) => prLigaTarefa(p.title ?? "", p.body ?? "", n, REPO));
  const crus = [n, ...prs.map((p) => p.number)].flatMap((x) => lista(`issues/${x}/comments`));
  const linha = lista(`issues/${n}/timeline`);
  const historico = linha.filter((x) => (x.event === "assigned" || x.event === "unassigned") && x.assignee?.login).map((x) => ({ login: x.assignee.login, posta: x.event === "assigned", em: x.created_at }));
  const e = {
    issue: { numero: n, titulo: i.title, url: i.html_url, estado: i.state === "closed" ? "CLOSED" : "OPEN", responsaveis: (i.assignees ?? []).map((a) => a.login), responsaveis_historico: historico, corpo: i.body ?? "", labels: [], atualizado_em: i.updated_at },
    prs: prs.map((p) => ({ numero: p.number, head_sha: p.head.sha, autor: p.user?.login })),
    dependencias: [],
    comentarios: crus.map((c) => ({ autor: c.user?.login ?? "?", corpo: c.body ?? "", criado_em: c.created_at, editado_em: c.updated_at === c.created_at ? null : c.updated_at, url: c.html_url })),
    decisoes: { versoes_publicadas: [], migrations_aplicadas: [], tarefas_conferidas: [] },
    agora: (/* @__PURE__ */ new Date()).toISOString()
  };
  return { e, posse: lerPosse(e) };
}
var comQuem = (e, p) => p?.quem ?? (p?.largada ? null : e.issue.responsaveis.map((l) => l.toLowerCase()).find((l) => l !== "caranovavidanova" && semRobo(l) === l) ?? null);
var texto = (v) => `"${v.replace(/\s+/g, " ").replace(/"/g, "'").trim()}"`;
function montarBloco(c) {
  const corpo = [
    "<!-- twin:estado v1 -->",
    "```yaml",
    `tarefa: ${c.tarefa}`,
    ...c.pr ? [`pr: ${c.pr}`] : [],
    ...c.commit ? [`commit: ${c.commit}`] : [],
    `acao: ${c.acao}`,
    `ia: ${c.ia}`,
    `estado: ${c.estado}`,
    `bola_com: ${texto(c.bola)}`,
    `proximo_passo: ${texto(c.passo)}`,
    ...["bloqueio", "destrava", "falta", "onde"].flatMap((k) => c[k] ? [`${k}: ${texto(c[k])}`] : []),
    // sem atos, o campo fica de fora: o registro não apaga o que já estava pedido
    ...c.atos?.length ? ["esperando_sofia:", ...c.atos.map((a) => `  - ${a}`)] : [],
    "```",
    "<!-- /twin:estado -->"
  ].join("\n");
  const { erros } = lerBloco(corpo);
  if (erros.length) throw new Recusa(`O registro não foi postado, porque o Twin não leria: ${erros.join("; ")}`);
  return corpo;
}
var PROIBIDO = [[/<!--|-->/, "marcador de comentário"], [/[\w.+-]+@[\w-]+\.\w/, "e-mail"], [/\b\d{3}\.\d{3}\.\d{3}-?\d{2}\b|\b\d{9}-\d{2}\b|\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/, "CPF ou CNPJ"], [/\b9?\d{4}[-\s]\d{4}\b|\+55|\(\d{2}\)\s?\d/, "telefone"], [/\b(?:sb_secret_|sb_publishable_|AKIA|gh[pousr]_|github_pat_|sk-|sbp_|eyJ)[\w-]{8,}/, "chave de acesso"]];
var ACEITA = { ver: [], pegar: ["passo"], retomar: ["passo"], travar: ["motivo", "destrava", "bola", "decidir"], largar: ["falta", "onde"], entregar: ["pr", "ensaio", "publicar", "migration", "decidir"] };
function principal(argv, api = ghDeVerdade) {
  gh = api;
  const [verbo, num, ...resto] = argv;
  const n = Number(num);
  const acoes = { pegar: "pegou", travar: "travou", retomar: "retomou", largar: "largou", entregar: "entregou" };
  if (!acoes[verbo] && verbo !== "ver" || !Number.isInteger(n) || n < 1) throw new Recusa(USO);
  const op = {};
  for (let i = 0; i < resto.length; i += 2) {
    const k = resto[i].replace(/^--/, "");
    if (!resto[i].startsWith("--") || !resto[i + 1]?.trim() || ![...ACEITA[verbo], "ia"].includes(k)) throw new Recusa(`Não entendi "${resto[i]}" em ${verbo}, ou veio vazio.
${USO}`);
    op[k] = resto[i + 1].trim();
    const achou = PROIBIDO.find(([re]) => re.test(op[k]));
    if (achou) throw new Recusa(`Nada foi postado: --${k} parece ter ${achou[1]}, e o repositório é público.`);
  }
  const { e, posse } = ler(n);
  const dono = comQuem(e, posse);
  if (verbo === "ver") {
    console.log(`#${n}: ${e.issue.estado === "CLOSED" ? "fechada" : dono ? `com ${dono}${posse?.travada ? `, travada: ${posse.travada.motivo}` : ""}` : "ninguém está com ela"}.${posse?.handoff && !posse.quem ? ` Falta: ${posse.handoff.falta} (${posse.handoff.onde}).` : ""}`);
    return;
  }
  const login = gh(["user"]).login;
  const eu = donoDe(login, op.ia);
  if (!eu) throw new Recusa(`A conta ${login} não pode registrar como ${op.ia ?? "claude"}.`);
  const ia = eu === "bibi" ? "bibi" : "claude";
  const acao = acoes[verbo];
  if (e.issue.estado === "CLOSED") throw new Recusa(`#${n} já está fechada.`, 3);
  const juntos = verbo === "pegar" && !posse?.ia && e.issue.responsaveis.some((l) => l.toLowerCase() === login.toLowerCase());
  if (dono && dono !== eu && !juntos) throw new Recusa(`#${n} já está com ${dono}. Nada foi postado. Escolha outra, ou peça para ${dono} largar.`, 3);
  if (!dono && verbo !== "pegar") throw new Recusa(`#${n} não está com você. Pegue antes: pegar ${n}`, 3);
  const noNome = (x) => x.issue.responsaveis.some((l) => l.toLowerCase() === login.toLowerCase());
  if (verbo === "pegar" && posse?.quem === eu) {
    if (eu !== "bibi" && !noNome(e)) gh(["-X", "POST", `repos/${REPO}/issues/${n}/assignees`], { assignees: [login] });
    console.log(`#${n} já está com você.`);
    return;
  }
  if (verbo === "pegar") {
    const abertas = lerDependeDe(e.issue.corpo).filter((d) => gh([`repos/${REPO}/issues/${d}`]).state !== "closed");
    if (abertas.length) throw new Recusa(`#${n} ainda espera ${abertas.map((d) => `#${d}`).join(", ")}. Nada foi postado.`, 3);
  }
  const falta = (k, o) => {
    if (!op[k]) throw new Recusa(`Falta --${k}: ${o}.`);
  };
  if (verbo === "travar") {
    falta("motivo", "o que travou");
    falta("destrava", "o que destrava");
    if (op.bola && !op.decidir) {
      if (/^(sofia|dona|caranovavidanova)$/i.test(op.bola)) throw new Recusa("Bola com a dona só com --decidir: o que ela precisa decidir.");
      if (op.bola === `#${n}`) throw new Recusa("A bola não pode ser a própria tarefa.");
      if (/^#\d+$/.test(op.bola)) gh([`repos/${REPO}/issues/${op.bola.slice(1)}`]);
      else if (!["claude-da-dona", "bibi", "bibi-revisora-sakura"].includes(op.bola)) gh([`repos/${REPO}/assignees/${encodeURIComponent(op.bola)}`]);
    }
  }
  if (verbo === "largar") {
    falta("falta", "o que falta fazer");
    falta("onde", "onde parou");
  }
  if (verbo === "entregar") falta("pr", "o número do PR");
  const pr = op.pr ? e.prs.find((p) => p.numero === Number(op.pr)) : verbo === "travar" && e.prs.length === 1 ? e.prs[0] : void 0;
  if (op.pr && !pr) throw new Recusa(`O PR #${op.pr} não está aberto ou não diz "Closes #${n}" nem "Parte de #${n}".`);
  const atos = [...op.decidir ? [`decidir: ${texto(op.decidir)}`] : [], ...verbo === "entregar" ? [...op.ensaio ? [`ensaio: ${texto(op.ensaio)}`] : [], `juntar: ${op.pr}`, ...op.publicar ? [`publicar_versao: ${op.publicar}`] : [], ...op.migration ? [`aplicar_migration: "${op.migration}"`] : []] : []];
  const minhaBola = eu === "claude-da-dona" ? "claude-da-dona" : eu;
  const porVerbo = {
    pegar: { estado: "andamento", bola: minhaBola, passo: op.passo ?? "começar a tarefa" },
    retomar: { estado: "andamento", bola: minhaBola, passo: op.passo ?? "seguir de onde parou" },
    travar: { estado: "travada", bola: op.decidir ? "dona" : op.bola ?? minhaBola, passo: `destravar: ${op.destrava}` },
    largar: { estado: "livre", bola: "quem_pegar", passo: op.falta },
    entregar: { estado: "conferencia", bola: "dona", passo: op.ensaio ? `ensaio (${op.ensaio}), revisão e junção` : "revisão e junção" }
  }[verbo];
  const postar = (c) => {
    const corpo = montarBloco({ tarefa: n, acao, ia, ...porVerbo, pr: pr?.numero, commit: pr?.head_sha ?? void 0, bloqueio: op.motivo, destrava: op.destrava, falta: op.falta, onde: op.onde, atos, ...c });
    const url = gh(["-X", "POST", `repos/${REPO}/issues/${n}/comments`], { body: corpo }).html_url;
    for (let k = 0; k < 6; k++) {
      const r = ler(n);
      if (r.e.comentarios.some((x) => x.url === url)) return { url, ...r };
      espera(1e3);
    }
    throw new Recusa(`Postei ${url}, mas não consegui ler de volta. Confira antes de seguir.`, 4);
  };
  const feito = postar({});
  if (verbo === "pegar" && comQuem(feito.e, feito.posse) !== eu) {
    postar({ acao: "largou", estado: "livre", bola: "quem_pegar", passo: "nada: outra pessoa pegou antes", falta: "nada foi começado", onde: "nenhum lugar", atos: [], bloqueio: void 0, destrava: void 0 });
    throw new Recusa(`#${n}: ${comQuem(feito.e, feito.posse)} pegou antes de você. Desfiz o seu registro. Escolha outra.`, 3);
  }
  if (eu !== "bibi" && verbo !== "travar" && verbo !== "entregar") {
    const tem = noNome(feito.e);
    if (verbo === "largar" ? tem : !tem) gh(["-X", verbo === "largar" ? "DELETE" : "POST", `repos/${REPO}/issues/${n}/assignees`], { assignees: [login] });
  }
  const volta = ler(n);
  const agora = comQuem(volta.e, volta.posse);
  if (!volta.posse?.valem.includes(feito.url) || (verbo === "largar" ? agora === eu : agora !== eu)) throw new Recusa(`Postei ${feito.url}, mas ao ler de volta o registro não valeu (a tarefa está com ${agora ?? "ninguém"}). Confira antes de seguir.`, 4);
  console.log(`#${n}: ${acao}, lido de volta no GitHub. ${verbo === "largar" ? agora ? `Segue com ${agora}, que também estava nela.` : "Ninguém está com ela agora." : `Está com ${login}${ia === "bibi" ? " (bibi)" : ""}.`}
${feito.url}`);
}

// ferramentas/entrada.ts
try {
  principal(process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exitCode = e.codigo ?? 1;
}
