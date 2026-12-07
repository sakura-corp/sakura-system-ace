// Varredura de LARGURA nas telas (#425).
//
// Roda com: npm run largura:telas
//
// Abre o app de verdade, visita todas as telas (as mesmas cenas do catálogo e
// da varredura de contraste) e, em cada uma, mede em cinco larguras de
// janela: 1024 (o mínimo que o Electron deixa a janela ficar), 1280, 1366
// (a tela de notebook mais comum, e a do computador do Balcão), 1536 e 1600. Reprova se
// algum conteúdo passar da janela sem dar pra rolar até ele. Cena com
// `semRolarAPartirDe: N` (em cenas.mjs) também reprova, a partir de N de
// largura, se precisar rolar de lado. O que a medição procura está explicado
// em scripts/medir-largura.mjs.
//
// Por que existe: a lista de OS passou meses com "Faturar" e "Fechamento"
// fora da tela em 1366 e ninguém viu, porque as telas sempre foram olhadas
// num monitor largo — inclusive as imagens do catálogo, que são tiradas em
// 1600. Só apareceu na loja (01/10/2026).

import { percorrerTelas } from "../site/ferramentas/percorrer-telas.mjs";
import { comServidorDeTelas } from "../site/ferramentas/servidor-telas.mjs";
import { MEDIR_LARGURA } from "./medir-largura.mjs";
import { MEDIR_JANELA_NO_ZOOM } from "./medir-janela-no-zoom.mjs";

// 1536 e 1600 entram por causa da lista de OS, que esconde duas colunas
// abaixo de 1600 (#425): é onde a folga é menor. 1536 é a largura de um
// notebook Full HD com o zoom de 125% do Windows.
const LARGURAS = [1024, 1280, 1366, 1536, 1600];
const ALTURA = 768;
// Os dias em que o Painel é medido com o relógio parado (#1250, explicado em
// varrer()): o dia 2 tem o aviso do pacote da contabilidade; o dia 16, não.
const PAINEL_EM_DIAS_FIXOS = [
  { rotulo: "dia 2, com o aviso da contabilidade", hora: new Date("2026-11-02T10:00:00-03:00"), comAviso: true },
  { rotulo: "dia 16, sem o aviso", hora: new Date("2026-11-16T10:00:00-03:00"), comAviso: false },
];
// A tela de 1366 x 768 com o zoom de 125% do Windows (#1125): 1366/1,25 de
// largura e, de altura, 768 menos a barra de tarefas (48), dividido por 1,25.
// Só as cenas que terminam com uma janela (modal) aberta são medidas nela:
// os botões de baixo da janela têm que aparecer sem rolar.
const TELA_NO_ZOOM_125 = { width: 1093, height: 576 };
const ROTULO_ZOOM_125 = "1366 com zoom 125%";
// Até quantas telas que falharam ganham a segunda chance (#911).
const MAXIMO_PRA_REPETIR = 5;

// O menu lateral tem dois tamanhos (visual novo, #990): aberto, que é o
// padrão e o que deixa MENOS largura pra tela, e encolhido. Sem nada, mede
// com ele aberto (é o que o CI roda); `npm run largura:telas -- encolhido`
// mede com ele encolhido, pra quando o próprio menu mudar.
const MENU = process.argv[2] === "encolhido" ? "encolhido" : "aberto";
if (process.argv[2] && process.argv[2] !== "encolhido" && process.argv[2] !== "aberto") {
  console.error('O menu é "aberto" ou "encolhido".');
  process.exit(1);
}
console.log(`Menu lateral: ${MENU}.`);

process.exit(await comServidorDeTelas(varrer));

async function varrer() {
  const achados = [];
  const janelasNoZoom = new Set();

  // A sessão de mentira às vezes cai (percorrer-telas.mjs explica), e o app
  // troca a tela pelo login sem navegar. Se cair depois do último clique, ou
  // entre uma largura e outra, medir o login no lugar da tela seria passar
  // sem ter medido. Por isso a conferência vem antes e depois de cada medida.
  async function conferirSessao(cena, pagina) {
    if (!cena.deslogado && !cena.trocarSenha && (await pagina.locator("aside").count()) === 0) {
      throw new Error("a sessão caiu durante a medição");
    }
  }

  async function aoChegar(cena, pagina) {
    await conferirSessao(cena, pagina);
    // Os achados só valem se a cena inteira foi medida: uma cena que falha no
    // meio e passa na segunda chance não pode contar duas vezes.
    const daCena = [];
    const tamanhoOriginal = pagina.viewportSize();
    try {
      for (const largura of LARGURAS) {
        await pagina.setViewportSize({ width: largura, height: ALTURA });
        // Dá tempo pros ResizeObserver da tela (a barra da AreaRolavel, os
        // gráficos) reagirem antes de medir.
        await pagina.waitForTimeout(250);
        const semRolar = cena.semRolarAPartirDe !== undefined && largura >= cena.semRolarAPartirDe;
        for (const achado of await pagina.evaluate(MEDIR_LARGURA, { semRolar })) {
          daCena.push({ tela: cena.titulo, largura, ...achado });
        }
        await conferirSessao(cena, pagina);
      }
      if ((await pagina.locator("[role='dialog']").count()) > 0) {
        await pagina.setViewportSize(TELA_NO_ZOOM_125);
        await pagina.waitForTimeout(250);
        for (const achado of await pagina.evaluate(MEDIR_JANELA_NO_ZOOM)) {
          daCena.push({ tela: cena.titulo, largura: ROTULO_ZOOM_125, ...achado });
        }
        janelasNoZoom.add(cena.titulo);
        await conferirSessao(cena, pagina);
      }
    } finally {
      // A próxima cena clica em botões que podem só existir na largura de
      // sempre; voltar evita uma falha que não tem nada a ver com largura.
      await pagina.setViewportSize(tamanhoOriginal);
    }
    achados.push(...daCena);
  }

  // `CENAS=10c-nfce-recusada-cnpj,25-servico-form npm run largura:telas` mede
  // só essas (pra conferir um conserto sem esperar as 100 telas). O CI roda
  // todas; com o filtro, o Painel em dias fixos não roda.
  const soEstas = (process.env.CENAS ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  if (soEstas.length) console.log(`Só as cenas: ${soEstas.join(", ")}.`);
  const incluir = soEstas.length ? (cena) => soEstas.includes(cena.arquivo) : () => true;

  const primeira = await percorrerTelas(aoChegar, incluir, { menu: MENU });
  const feitas = [...primeira.feitas];
  let falhas = primeira.falhas;

  // O Painel muda com o dia do mês (#1250): nos primeiros dias, a Central do
  // dia ganha o aviso do pacote da contabilidade, com dois botões a mais, e
  // foi só aí que ela passou 10 px a 1024. Com o relógio de verdade, a
  // varredura só via isso no comecinho do mês. Por isso o Painel é medido
  // também com o relógio parado num dia com o aviso e num dia sem. A data é
  // no passado de propósito: com o relógio na frente da hora de verdade, a
  // sessão de mentira vence e cai no login.
  // Cada um tem a sua segunda chance aqui mesmo, e o que falhar duas vezes
  // entra nas falhas só depois da segunda chance geral, lá embaixo (lá ele
  // seria repetido sem o relógio parado). Antes de medir, confere se o aviso
  // está mesmo lá (ou não): se os dados de mentira ou a regra do aviso
  // mudarem, a medida do "dia 2" passaria verde sem ter medido o aviso.
  // Com falha em massa, não roda: só atrasaria um resultado que já é vermelho.
  const falhasDoPainel = [];
  const painelMedidoEm = [];
  if (!soEstas.length && primeira.falhas.length <= MAXIMO_PRA_REPETIR) {
    for (const { rotulo, hora, comAviso } of PAINEL_EM_DIAS_FIXOS) {
      let erro;
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        const extra = await percorrerTelas(
          async (cena, pagina) => {
            const botoes = await pagina.getByRole("button", { name: "Gerar o pacote" }).count();
            if ((botoes > 0) !== comAviso) {
              throw new Error(`o aviso da contabilidade ${comAviso ? "não apareceu" : "apareceu"} no Painel`);
            }
            await aoChegar({ ...cena, titulo: `${cena.titulo} (${rotulo})` }, pagina);
          },
          (cena) => cena.arquivo === "04-inicio",
          { menu: MENU, horaFixa: hora },
        );
        erro = extra.falhas[0]?.[1];
        if (!erro) break;
      }
      if (erro) falhasDoPainel.push([`04-inicio (${rotulo})`, erro]);
      else painelMedidoEm.push(rotulo);
    }
  }

  // Uma segunda chance pras cenas que falharam, num navegador novo (#911),
  // como o comparar:electron já faz (lição 82). Com a máquina ocupada, a tela
  // pode navegar sozinha no meio da medição (o "entrar de novo" depois que a
  // sessão cai, o redirecionamento da tela de conexão) e o `evaluate` morre
  // com "Execution context was destroyed". Não afrouxa nada: a cena é medida
  // inteira de novo, e a que falhar duas vezes continua reprovando.
  //
  // Só pra poucas: muitas falhas juntas (o login não entrou, o servidor sem o
  // Supabase de mentira) não é tropeço, e repetir só dobraria a espera de um
  // resultado que já é vermelho.
  let recuperadas = [];
  if (falhas.length > 0 && falhas.length <= MAXIMO_PRA_REPETIR) {
    const repetir = falhas.map(([arquivo]) => arquivo);
    console.log(`\nrepetindo ${repetir.length} tela(s) que falharam: ${repetir.join(", ")}`);
    const segunda = await percorrerTelas(aoChegar, (cena) => repetir.includes(cena.arquivo), { menu: MENU });
    feitas.push(...segunda.feitas);
    const deNovo = new Set(segunda.falhas.map(([arquivo]) => arquivo));
    recuperadas = falhas.filter(([arquivo]) => !deNovo.has(arquivo));
    // O erro da primeira vez fica junto do da segunda: é ele que mostra o
    // tropeço que esta segunda chance existe pra cobrir.
    falhas = segunda.falhas.map(([arquivo, erro]) => [
      arquivo,
      `${erro} (na primeira vez: ${falhas.find(([a]) => a === arquivo)?.[1]})`,
    ]);
  } else if (falhas.length > MAXIMO_PRA_REPETIR) {
    console.log(`\n${falhas.length} telas falharam: falha em massa, sem segunda chance.`);
  }
  falhas.push(...falhasDoPainel);

  // A mesma caixa costuma reprovar em várias larguras, e a mesma linha de
  // tabela em várias telas. O que importa é quantos LUGARES estão errados.
  const grupos = new Map();
  for (const achado of achados) {
    const chave = `${achado.tipo}|${achado.caminho}`;
    const grupo = grupos.get(chave) ?? {
      tipo: achado.tipo,
      caminho: achado.caminho,
      telas: new Map(),
    };
    const larguras = grupo.telas.get(achado.tela) ?? [];
    larguras.push(`${achado.largura} (+${achado.excesso}px)`);
    grupo.telas.set(achado.tela, larguras);
    grupos.set(chave, grupo);
  }

  console.log(`\n${feitas.length} telas percorridas, cada uma em ${LARGURAS.join(", ")} de largura.`);
  console.log(`Janelas abertas medidas também em ${ROTULO_ZOOM_125}: ${janelasNoZoom.size}.`);
  if (painelMedidoEm.length) console.log(`Painel de início medido também com o relógio parado: ${painelMedidoEm.join("; ")}.`);
  // Tela que só passou na segunda chance aparece no resumo: se a mesma tela
  // tropeça em toda rodada, isso é sinal de tela instável, não de máquina lenta.
  for (const [arquivo, erro] of recuperadas) {
    console.log(`passou só na segunda chance: ${arquivo} (na primeira: ${erro})`);
  }
  for (const [arquivo, erro] of falhas) console.log(`tela que falhou: ${arquivo} — ${erro}`);

  // Tela que falhou é tela que não foi medida — inclusive a lista de OS,
  // que é a razão de esta varredura existir. Passar verde sem medir seria
  // pior que reprovar.
  if (grupos.size === 0) {
    console.log("\nNenhum conteúdo passando da janela.");
    return falhas.length ? 1 : 0;
  }

  console.log(`\nREPROVADO — conteúdo que passa da janela sem dar pra rolar (${grupos.size}):\n`);
  for (const grupo of grupos.values()) {
    console.log(`  ${grupo.tipo}`);
    console.log(`    ${grupo.caminho}`);
    for (const [tela, larguras] of grupo.telas) {
      console.log(`    ${tela}: ${larguras.join(", ")}`);
    }
    console.log("");
  }
  return 1;
}
