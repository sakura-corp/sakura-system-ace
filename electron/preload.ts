import { contextBridge, ipcRenderer } from "electron";

// `process.env.npm_package_version` só existe quando o processo é lançado
// via `npm run ...` (ex: `npm run dev`) — no app instalado (aberto direto
// pelo `.exe`, sem `npm` por trás), essa variável nunca existe, e a versão
// nunca aparecia na tela. `SAKURA_APP_VERSION` é setada por `electron/main.ts`
// a partir de `app.getVersion()`, que funciona nos dois casos.
// Altura da barra que o programa desenha no topo (0 = a janela tem a barra do
// sistema). Vem pelos argumentos do processo (`additionalArguments` em
// main.ts), que chegam antes da primeira pintura.
const barraDaJanela = Number(
  process.argv.find((a) => a.startsWith("--barra-da-janela="))?.split("=")[1] ?? 0,
);

contextBridge.exposeInMainWorld("sakuraApp", {
  barraDaJanela: Number.isFinite(barraDaJanela) ? barraDaJanela : 0,
  // Avisa a janela qual é o tema, pra faixa dos três botões acompanhar.
  definirTemaDaJanela: (tema: "escuro" | "claro") => ipcRenderer.send("janela:tema", tema),
  version: process.env.SAKURA_APP_VERSION,
  // Conexão com o Supabase escolhida neste computador (ver o bloco sobre
  // "conexao.json" em main.ts). Vem como valor pronto, não como função, porque
  // o cliente do Supabase precisa dela de imediato — IPC seria assíncrono
  // demais pra esse momento. `undefined` significa "ainda não configurado".
  conexao:
    process.env.SAKURA_SUPABASE_URL && process.env.SAKURA_SUPABASE_ANON_KEY
      ? {
          url: process.env.SAKURA_SUPABASE_URL,
          chave: process.env.SAKURA_SUPABASE_ANON_KEY,
        }
      : undefined,
  salvarConexao: (conexao: { url: string; chave: string }) =>
    ipcRenderer.invoke("conexao:salvar", conexao),
  // Abre uma conversa no WhatsApp no navegador padrão (item FN-03). O
  // processo principal confere que a URL é mesmo do wa.me antes de entregar
  // pro sistema operacional — ver o handler "whatsapp:abrir" em main.ts.
  // Devolve `false` quando a URL não passa na checagem.
  abrirWhatsapp: (url: string): Promise<boolean> => ipcRenderer.invoke("whatsapp:abrir", url),
  // O PDF da nota pro cliente (#1115): manda o HTML do recibo, já montado, e
  // recebe os bytes do PDF. O processo principal confere que é texto e gera
  // numa janela escondida, sem script e sem rede — ver "gerar-pdf-da-nota".
  gerarPdfDaNota: (html: string): Promise<Uint8Array> =>
    ipcRenderer.invoke("gerar-pdf-da-nota", html),
  // O POST mTLS do emissor próprio (09/12/2026): a tela já recebeu do
  // porteiro (`preparar`) o pacote pronto — URL, corpo, contentType e o
  // certificado/chave em PEM — e o processo principal faz o envio com o
  // `https` do Node.js, que é quem aceita certificado de cliente. O
  // processo principal confere que o host é de homologação da SEFAZ e
  // devolve o status e o corpo cru da resposta. O certificado e a chave
  // vivem só na memória desta chamada, nunca vão pra disco ou log.
  emissorMtlsEnviar: (pedido: {
    // GET só na consulta da NFS-e; sem ele, POST.
    metodo?: "GET" | "POST";
    url: string;
    corpo: string;
    contentType: string;
    certificadoPem: string;
    chavePem: string;
  }): Promise<{ status: number; corpoTexto: string }> =>
    ipcRenderer.invoke("emissor:mtls-enviar", pedido),
  // Manda um erro da tela pro processo principal gravar em "erros.log" (na
  // pasta de dados do app). É de mão única (`send`, não `invoke`): quem
  // reporta erro não precisa de resposta, e se o log falhar não faz sentido
  // atrapalhar quem está usando o sistema.
  registrarErro: (mensagem: string) => ipcRenderer.send("log:erroDaTela", mensagem),
  // O que só o processo principal enxerga: versões do Electron/Chromium, o
  // sistema operacional e onde ficam os arquivos do app. Usado pela tela de
  // Diagnóstico (item TR-08.1) — ver os handlers em main.ts.
  diagnostico: () => ipcRenderer.invoke("diagnostico:info"),
  // As últimas linhas de "erros.log" e "atualizacoes.log". Sem isto, socorrer
  // uma loja é pedir pra pessoa do balcão achar arquivo dentro de %APPDATA%.
  lerLogs: (linhas: number) => ipcRenderer.invoke("diagnostico:logs", linhas),
  // Por qual canal este computador recebe versão nova — "teste" (assim que
  // sai) ou "normal" (só depois de liberada). Item TR-09.1; a regra está em
  // src/schemas/canalAtualizacao.ts e os handlers em main.ts.
  canalAtualizacao: () => ipcRenderer.invoke("atualizacao:canal"),
  definirCanalAtualizacao: (canal: string) =>
    ipcRenderer.invoke("atualizacao:definirCanal", canal),
  // Quem é este computador, e em que versão ele está (migration 0063). A
  // tela manda isso ao banco a cada login — ver src/lib/computadores.ts.
  identidadeComputador: () => ipcRenderer.invoke("computador:identidade"),
});
