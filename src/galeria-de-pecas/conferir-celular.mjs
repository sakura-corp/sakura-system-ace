// Confere no navegador as peças do celular (#1331), pela mostra
// (`pecas.html?celular`), com toque, em 360 e 412 px, nos dois temas e com o
// texto normal e "Maior". Depois confere o movimento (#1333): cada um ligado, e
// nenhum com "reduzir movimento"; a placa viajando, uma cópia só; e os quadros
// perdidos numa CPU 4x mais lenta. Leva perto de um minuto.
//
// Rodar da RAIZ do repositório (precisa do Playwright; ver site/ferramentas/playwright.mjs):
//   node src/galeria-de-pecas/conferir-celular.mjs [pasta-das-fotos]
//   node src/galeria-de-pecas/conferir-celular.mjs --movimento   (só o movimento)
//
// O contraste é a mesma medida do `npm run contraste:telas`, que hoje só
// percorre as telas do PC.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, createServer, preview } from "vite";
import { MEDIR_CONTRASTE } from "../../scripts/medir-contraste.mjs";
import { carregarChromium } from "../../site/ferramentas/playwright.mjs";

const PORTA = 5198;
const CONFIG = "site/ferramentas/vite.telas.config.ts";
const MOSTRA = "docs/referencia/visual-novo/pecas.html";
const soMovimento = process.argv.includes("--movimento");
const pastaDasFotos = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (pastaDasFotos) mkdirSync(pastaDasFotos, { recursive: true });

process.env.VITE_SUPABASE_URL = "https://demo.supabase.co";
process.env.VITE_SUPABASE_ANON_KEY = "chave-de-mentira";
const servidor = await createServer({
  configFile: CONFIG,
  cacheDir: "node_modules/.vite-mostra",
  logLevel: "warn",
  server: { port: PORTA, strictPort: true },
});
await servidor.listen();

const chromium = await carregarChromium();
const navegador = await chromium.launch();
const problemas = [];
let medidas = 0;

/** Roda DENTRO da página: tudo que não é contraste. */
const MEDIR_TOQUE = () => {
  const achados = [];
  const folha = document.querySelector("dialog[open]");
  // Com a folha aberta, o que está atrás não se toca: só ela conta.
  const raiz = folha ?? document;
  const nome = (e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 40);

  for (const e of raiz.querySelectorAll("a, button, input, select, textarea")) {
    const { width, height } = e.getBoundingClientRect();
    if (width === 0) continue;
    if (width < 43.9 || height < 43.9) achados.push(`alvo de ${width.toFixed(0)}x${height.toFixed(0)}: ${nome(e)}`);
  }
  const laranjas = [...raiz.querySelectorAll("button, a")].filter((e) => e.classList.contains("bg-acao"));
  if (laranjas.length > 1) achados.push(`${laranjas.length} botões laranja: ${laranjas.map(nome).join(", ")}`);
  if (document.querySelectorAll("[data-faixa-de-aviso]").length > 1) achados.push("mais de um aviso em faixa");

  const largura = document.documentElement.clientWidth;
  for (const e of raiz.querySelectorAll("*")) {
    if (e.closest(".sr-only")) continue;
    const caixa = e.getBoundingClientRect();
    if (caixa.width && (caixa.right > largura + 1 || caixa.left < -1)) achados.push(`sai da tela: ${nome(e)}`);
    else if (e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !e.classList.contains("truncate") && e.tagName !== "INPUT")
      achados.push(`conteúdo mais largo que a caixa: ${nome(e)}`);
  }
  for (const e of raiz.querySelectorAll("[data-selo], [data-placa-grande]")) {
    if (e.scrollHeight > e.clientHeight + 1) achados.push(`texto cortado: ${nome(e)}`);
  }
  for (const e of raiz.querySelectorAll("[data-selo]")) {
    if (e.getBoundingClientRect().height < 29.9) achados.push(`selo com menos de 30 px: ${nome(e)}`);
  }
  const aviso = document.querySelector("[data-aviso-no-topo] [role=status]");
  if (aviso) {
    if (aviso.getBoundingClientRect().width < 130) achados.push("a frase do aviso do topo ficou espremida");
    const a = aviso.parentElement.getBoundingClientRect();
    for (const e of document.querySelectorAll("header, h1, [data-placa-grande]")) {
      const b = e.getBoundingClientRect();
      if (a.top < b.bottom - 1 && a.bottom > b.top + 1) achados.push(`o aviso do topo cobre: ${nome(e)}`);
    }
  }
  for (const e of raiz.querySelectorAll("[data-numero]")) {
    const letra = parseFloat(getComputedStyle(e).fontSize);
    if (letra < 14) achados.push(`número menor que o texto comum (${letra.toFixed(1)} px): ${nome(e)}`);
  }
  if (!document.documentElement.dataset.tema || document.documentElement.dataset.tema === "escuro") {
    const cor = getComputedStyle(document.documentElement).getPropertyValue("--color-texto-2").trim();
    if (cor !== "#d4d4d8") achados.push(`texto secundário ${cor}, e não #d4d4d8`);
  }
  return achados;
};

/** O que cada cena precisa ter na tela, pra medida não passar por falta do que medir. */
const TEM_QUE_TER = {
  inicio: { "a faixa": "[data-faixa-de-aviso]", "o número": "[data-numero]", "o selo": "[data-selo]" },
  lista: { "a placa": "[data-placa-grande]", "o selo": "[data-selo]", "a barra": "[data-barra-de-acao]" },
  detalhe: { "a placa": "[data-placa-grande]", "a barra": "[data-barra-de-acao]" },
  pecas: { "o esqueleto": "[data-esqueleto]", "o selo": "[data-selo]" },
  folha: { "a folha": "dialog[open]" },
  aviso: { "o aviso": "[data-aviso-no-topo]" },
};

/** O sinal de "mais embaixo" e o último cartão acima da barra. */
async function conferirRolagem(pagina) {
  const achados = [];
  const sinal = pagina.locator("[data-tem-mais]");
  const estado = () =>
    pagina.evaluate(() => {
      const rolagem = document.querySelector("[data-rolagem]");
      const ultimo = rolagem.firstElementChild.lastElementChild.getBoundingClientRect();
      const pe = (document.querySelector("[data-barra-de-acao]") ?? document.querySelector("nav")).getBoundingClientRect().top;
      return { sobra: rolagem.scrollHeight - rolagem.clientHeight, folga: pe - ultimo.bottom };
    });
  const { sobra } = await estado();
  if (sobra > 20 && !(await sinal.isVisible())) achados.push("há mais embaixo e nada avisa");
  await pagina.evaluate(() => {
    const rolagem = document.querySelector("[data-rolagem]");
    rolagem.scrollTop = rolagem.scrollHeight;
  });
  await pagina.waitForTimeout(150);
  const { folga } = await estado();
  if (folga < 12) achados.push(`o último cartão fica a ${folga.toFixed(0)} px da barra (mínimo 12)`);
  if (await sinal.isVisible()) achados.push("o sinal continua no fim da lista");
  return achados;
}

async function rodar(largura, tema, maior) {
  const contexto = await navegador.newContext({
    viewport: { width: largura, height: largura === 360 ? 640 : 915 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: "pt-BR",
    reducedMotion: "reduce", // aqui se mede a tela parada; o movimento é medido no fim
  });
  await contexto.addInitScript((t) => window.localStorage.setItem("sakura.tema", t), tema);
  const pagina = await contexto.newPage();
  const onde = `${largura} ${tema}${maior ? " maior" : ""}`;
  pagina.on("console", (m) => m.type() === "error" && problemas.push(`${onde}: console: ${m.text().slice(0, 200)}`));
  pagina.on("pageerror", (e) => problemas.push(`${onde}: ${e}`));

  async function medir(cena) {
    medidas++;
    // Sem isto, uma rodada "claro" ou "maior" que não pegou mediria a mesma coisa duas vezes.
    const [temaNaTela, letra] = await pagina.evaluate(() => [
      document.documentElement.dataset.tema ?? "escuro",
      getComputedStyle(document.documentElement).fontSize,
    ]);
    if (temaNaTela !== tema && cena !== "aparencia") problemas.push(`${onde}, ${cena}: a tela está no tema ${temaNaTela}`);
    if (letra !== (maior ? "20px" : "16px")) problemas.push(`${onde}, ${cena}: a letra da página é ${letra}`);
    for (const [peca, seletor] of Object.entries(TEM_QUE_TER[cena] ?? {}))
      if ((await pagina.locator(seletor).count()) === 0) problemas.push(`${onde}, ${cena}: não achei ${peca} pra medir`);
    for (const a of await pagina.evaluate(MEDIR_TOQUE)) problemas.push(`${onde}, ${cena}: ${a}`);
    for (const a of await pagina.evaluate(MEDIR_CONTRASTE))
      problemas.push(`${onde}, ${cena}: contraste ${a.medido}:1 (mínimo ${a.minimo}) em "${a.amostra}"`);
    if (pastaDasFotos && largura === 360)
      await pagina.screenshot({ path: join(pastaDasFotos, `${cena}-${tema}${maior ? "-maior" : ""}.jpg`), type: "jpeg", quality: 80 });
  }

  try {
    await pagina.goto(`http://localhost:${PORTA}/${MOSTRA}?celular`);
    await pagina.getByRole("heading", { level: 1 }).waitFor();
    await pagina.evaluate(() => document.fonts.ready);
    if (maior) {
      await pagina.getByRole("link", { name: "Sua conta" }).tap();
      await pagina.getByRole("button", { name: "Texto maior" }).tap();
      await medir("aparencia");
    }

    for (const [cena, lugar] of [["inicio", "Início"], ["lista", "OS"], ["detalhe", "Detalhe"], ["pecas", "Peças"]]) {
      await pagina.getByRole("link", { name: lugar, exact: true }).tap();
      await pagina.waitForTimeout(150);
      await medir(cena);
      for (const a of await conferirRolagem(pagina)) problemas.push(`${onde}, ${cena}: ${a}`);
      await medir(`${cena}-fim`);
    }

    // A folha: abre pelo toque, fecha no fundo, no X e no Esc, e devolve o foco.
    await pagina.getByRole("link", { name: "Detalhe" }).tap();
    const abrir = pagina.getByRole("button", { name: "Pôr peça" });
    const folha = pagina.getByRole("dialog");
    for (const [jeito, fechar] of [
      ["fundo", () => pagina.touchscreen.tap(largura / 2, 20)],
      ["X", () => pagina.getByRole("button", { name: "Fechar", exact: true }).tap()],
      ["Esc", () => pagina.keyboard.press("Escape")],
    ]) {
      await abrir.tap();
      await folha.waitFor();
      if (jeito === "fundo") {
        await medir("folha");
        const pe = await folha.evaluate((e) => Math.abs(window.innerHeight - e.getBoundingClientRect().bottom));
        if (pe > 1) problemas.push(`${onde}: a folha não encosta embaixo (${pe} px)`);
      }
      await fechar();
      await folha.waitFor({ state: "detached", timeout: 2000 }).catch(() => problemas.push(`${onde}: a folha não fechou (${jeito})`));
      if (!(await abrir.evaluate((e) => e === document.activeElement))) problemas.push(`${onde}: o foco não voltou (${jeito})`);
    }

    // Enviar pela barra da folha, e o aviso no topo com Desfazer.
    await abrir.tap();
    await pagina.getByRole("button", { name: "Pôr na OS" }).tap();
    await folha.waitFor({ state: "detached" });
    await pagina.locator("[data-aviso-no-topo]").waitFor();
    await medir("aviso");
    await pagina.getByRole("button", { name: "Desfazer" }).tap();
    await pagina.locator("[data-aviso-no-topo]").waitFor({ state: "detached" });
  } catch (erro) {
    problemas.push(`${onde}: parou no meio: ${String(erro).slice(0, 300)}`);
  }
  await contexto.close();
}

/** Uma página da mostra, em 360 px, já aberta. */
async function abrirMostra(porta, reducedMotion = "no-preference") {
  const contexto = await navegador.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    isMobile: true,
    locale: "pt-BR",
    reducedMotion,
  });
  const pagina = await contexto.newPage();
  pagina.on("console", (m) => m.type() === "error" && !m.location().url.endsWith("sakura-icon.svg") && problemas.push(`movimento: console: ${m.text().slice(0, 200)}`));
  pagina.on("pageerror", (e) => problemas.push(`movimento: ${e}`));
  await pagina.goto(`http://localhost:${porta}/${MOSTRA}?celular`);
  await pagina.getByRole("heading", { level: 1 }).waitFor();
  await pagina.evaluate(() => document.fonts.ready);
  return pagina;
}

const tocar = (pagina, papel, nome) => pagina.getByRole(papel, { name: nome, exact: true }).tap();
const abrirOS = (pagina) => pagina.locator("[data-cartao]").first().tap();

/**
 * O que cada gesto anima. `anotar` guarda, a cada quadro, o que o navegador diz
 * que está rodando: é a prova de que o movimento aconteceu, e não só de que a
 * regra existe.
 */
async function movimentos(pagina) {
  await pagina.evaluate(() => {
    const vistos = (window.vistos = new Set());
    window.placasRepetidas = 0;
    const anotar = () => {
      for (const a of document.getAnimations()) vistos.add(a.animationName ?? `transição de ${a.transitionProperty}`);
      // Duas cópias da placa, ou um nome de transição repetido, seriam o defeito do preview.
      const nomes = [...document.querySelectorAll("[data-viaja], main, header, nav")].map((e) => getComputedStyle(e).viewTransitionName).filter((n) => n !== "none");
      if (document.querySelectorAll("[data-placa-no-caminho]").length > 1 || new Set(nomes).size !== nomes.length) window.placasRepetidas++;
      requestAnimationFrame(anotar);
    };
    anotar();
  });
  const passo = async (gesto) => {
    await pagina.evaluate(() => window.vistos.clear());
    await gesto();
    await pagina.waitForTimeout(450);
    return pagina.evaluate(() => [...window.vistos]);
  };
  const vistos = {
    "trocar de lugar": await passo(() => tocar(pagina, "link", "OS")),
    "abrir a OS": await passo(() => abrirOS(pagina)),
    "abrir a folha": await passo(() => tocar(pagina, "button", "Pôr peça")),
    "fechar a folha": await passo(() => tocar(pagina, "button", "Fechar")),
    "trocar o selo": await passo(() => tocar(pagina, "button", "Serviço pronto")),
    "o aviso": await passo(async () => {
      await tocar(pagina, "button", "Pôr peça");
      await tocar(pagina, "button", "Pôr na OS");
    }),
    "voltar pra lista": await passo(() => tocar(pagina, "button", "Voltar pra lista")),
    "abrir de novo": await passo(() => abrirOS(pagina)),
    "o voltar do aparelho": await passo(() => pagina.goBack()),
  };
  if (await pagina.evaluate(() => window.placasRepetidas)) problemas.push("movimento: a placa viajou repetida");
  if (await pagina.locator("[data-folha-saindo], [data-placa-no-caminho], [data-esperando-a-copia]").count()) problemas.push("movimento: sobrou na página o que só existe no movimento");
  if ((await pagina.getByRole("heading", { level: 1 }).textContent()) !== "Ordens de Serviço") problemas.push("movimento: não voltou pra lista");
  await pagina.context().close(); // aberta, ela roubaria CPU da medida dos quadros
  return vistos;
}

const ESPERADO = {
  "trocar de lugar": ["sakura-sobe", "transição de transform"],
  "abrir a OS": ["celular-placa-viaja", "celular-vem-da-direita"],
  "abrir a folha": ["celular-folha-sobe", "sakura-fundo-aparece"],
  "fechar a folha": ["celular-folha-desce", "celular-some"],
  "trocar o selo": ["celular-anel"],
  "o aviso": ["celular-aviso-desce"],
  "voltar pra lista": ["celular-placa-viaja", "celular-vem-da-esquerda"],
  "abrir de novo": ["celular-placa-viaja"],
  "o voltar do aparelho": ["celular-placa-viaja", "celular-vem-da-esquerda"],
};

async function conferirMovimento() {
  const ligado = await movimentos(await abrirMostra(PORTA));
  for (const [gesto, nomes] of Object.entries(ESPERADO))
    for (const nome of nomes) if (!ligado[gesto].includes(nome)) problemas.push(`movimento, ${gesto}: faltou "${nome}" (rodou: ${ligado[gesto]})`);
}

/** O do sistema (`reduce`) ou a chave dos Ajustes: nada roda, em gesto nenhum. */
async function conferirSemMovimento(jeito) {
  const pagina = await abrirMostra(PORTA, jeito === "sistema" ? "reduce" : "no-preference");
  if (jeito === "ajustes") await pagina.evaluate(() => (document.documentElement.dataset.movimento = "reduzido"));
  for (const [gesto, nomes] of Object.entries(await movimentos(pagina)))
    if (nomes.length) problemas.push(`reduzir movimento (${jeito}), ${gesto}: rodou ${nomes}`);
}

const pasta = mkdtempSync(join(tmpdir(), "mostra-celular-"));
/** O servidor de cima deixa `NODE_ENV` em "development", e aí o React montado seria o lento. */
const montar = () => {
  process.env.NODE_ENV = "production";
  return build({ configFile: CONFIG, logLevel: "error", build: { outDir: pasta, emptyOutDir: true, rollupOptions: { input: MOSTRA } } });
};

/** Quadros perdidos numa CPU 4x mais lenta, na mostra montada como o app vai pra loja. */
async function conferirQuadros() {
  const montada = await preview({ configFile: CONFIG, logLevel: "error", build: { outDir: pasta }, preview: { port: PORTA + 1, strictPort: true } });
  try {
    const pagina = await abrirMostra(PORTA + 1);
    const controle = await pagina.context().newCDPSession(pagina);
    await controle.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const medir = async (gesto) => {
      await pagina.evaluate(() => {
        window.quadros = [];
        let antes = performance.now();
        const passo = (agora) => {
          window.quadros.push(agora - antes);
          antes = agora;
          window.relogio = requestAnimationFrame(passo);
        };
        window.relogio = requestAnimationFrame(passo);
      });
      await gesto();
      await pagina.waitForTimeout(700);
      return pagina.evaluate(() => {
        cancelAnimationFrame(window.relogio);
        return window.quadros.slice(1).reduce((soma, d) => soma + Math.max(0, Math.round(d / (1000 / 60)) - 1), 0);
      });
    };
    const gestos = {
      "trocar de lugar": () => tocar(pagina, "link", "OS"),
      "abrir a OS": () => abrirOS(pagina),
      "voltar pra lista": () => tocar(pagina, "button", "Voltar pra lista"),
      "ir pro Início": () => tocar(pagina, "link", "Início"),
    };
    const perdidos = Object.fromEntries(Object.keys(gestos).map((g) => [g, []]));
    for (let volta = 0; volta < 6; volta++) for (const [nome, gesto] of Object.entries(gestos)) perdidos[nome].push(await medir(gesto));
    for (const [nome, lista] of Object.entries(perdidos)) {
      console.log(`Quadros perdidos com a CPU 4x mais lenta, ${nome}: ${lista.join(", ")}`);
      const pior = Math.max(...lista.slice(1)); // a primeira volta é o aquecimento: o navegador ainda compila a tela
      if (pior > 1) problemas.push(`${nome}: perde ${pior} quadros na CPU 4x mais lenta (máximo 1)`);
    }
  } finally {
    await montada.close();
  }
}

const rodadas = soMovimento ? [] : [360, 412].flatMap((l) => ["escuro", "claro"].flatMap((t) => [false, true].map((m) => [l, t, m])));
try {
  // A primeira vai sozinha: é ela que faz o servidor montar a página.
  if (rodadas.length) await rodar(...rodadas[0]);
  for (let i = 1; i < rodadas.length; i += 4) await Promise.all(rodadas.slice(i, i + 4).map((r) => rodar(...r)));
  await Promise.all([montar(), conferirMovimento(), conferirSemMovimento("sistema"), conferirSemMovimento("ajustes")]);
  await conferirQuadros(); // sozinho: outra página aberta roubaria CPU da medida
} finally {
  rmSync(pasta, { recursive: true, force: true });
  await navegador.close();
  await servidor.close();
}

const unicos = [...new Set(problemas)];
console.log(`${medidas} medidas em ${rodadas.length} combinações de largura, tema e texto.`);
console.log(unicos.length ? `REPROVADO (${unicos.length}):\n  ${unicos.join("\n  ")}` : "Nenhum problema.");
process.exit(unicos.length ? 1 : 0);
