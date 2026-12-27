// Confere no navegador as peças do celular (#1331), pela mostra
// (`pecas.html?celular`), com toque, em 360 e 412 px, nos dois temas e com o
// texto normal e "Maior". Leva menos de um minuto.
//
// Rodar da RAIZ do repositório (precisa do Playwright; ver site/ferramentas/playwright.mjs):
//   node src/galeria-de-pecas/conferir-celular.mjs [pasta-das-fotos]
//
// O contraste é a mesma medida do `npm run contraste:telas`, que hoje só
// percorre as telas do PC.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";
import { MEDIR_CONTRASTE } from "../../scripts/medir-contraste.mjs";
import { carregarChromium } from "../../site/ferramentas/playwright.mjs";

const PORTA = 5198;
const pastaDasFotos = process.argv[2];
if (pastaDasFotos) mkdirSync(pastaDasFotos, { recursive: true });

process.env.VITE_SUPABASE_URL = "https://demo.supabase.co";
process.env.VITE_SUPABASE_ANON_KEY = "chave-de-mentira";
const servidor = await createServer({
  configFile: "site/ferramentas/vite.telas.config.ts",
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
    await pagina.goto(`http://localhost:${PORTA}/docs/referencia/visual-novo/pecas.html?celular`);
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

const rodadas = [360, 412].flatMap((l) => ["escuro", "claro"].flatMap((t) => [false, true].map((m) => [l, t, m])));
try {
  // A primeira vai sozinha: é ela que faz o servidor montar a página.
  await rodar(...rodadas[0]);
  for (let i = 1; i < rodadas.length; i += 4) await Promise.all(rodadas.slice(i, i + 4).map((r) => rodar(...r)));
} finally {
  await navegador.close();
  await servidor.close();
}

const unicos = [...new Set(problemas)];
console.log(`${medidas} medidas em ${rodadas.length} combinações de largura, tema e texto.`);
console.log(unicos.length ? `REPROVADO (${unicos.length}):\n  ${unicos.join("\n  ")}` : "Nenhum problema.");
process.exit(unicos.length ? 1 : 0);
