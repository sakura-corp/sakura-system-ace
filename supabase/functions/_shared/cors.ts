// CORS das Edge Functions, num lugar só.
//
// Antes cada função respondia `Access-Control-Allow-Origin: *`. O programa
// instalado NÃO precisa disso: ele abre a tela por arquivo (`file://`) e o
// Electron manda a chamada sem cabeçalho `Origin`, então o navegador embutido
// nem aplica a regra (conferido no Electron do projeto: a chamada passa sem
// nenhum cabeçalho de CORS na resposta). Quem precisa é só o servidor de
// desenvolvimento (`npm run dev`), que é uma página de verdade em localhost.
// Por isso a regra agora é uma lista fechada: a origem do pedido só volta no
// cabeçalho se estiver na lista; qualquer outra página não ganha permissão.

export const ORIGENS_PERMITIDAS: readonly string[] = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

/** O cabeçalho de CORS para este pedido: a própria origem se permitida, nada se não. */
export function cabecalhoDeOrigem(origem: string | null): Record<string, string> {
  const base: Record<string, string> = { Vary: "Origin" };
  if (origem && ORIGENS_PERMITIDAS.includes(origem)) {
    base["Access-Control-Allow-Origin"] = origem;
  }
  return base;
}

/** Devolve a mesma resposta, com o CORS certo para quem pediu. */
export function comCors(req: Request, resposta: Response): Response {
  const nova = new Response(resposta.body, resposta);
  for (const [nome, valor] of Object.entries(cabecalhoDeOrigem(req.headers.get("Origin")))) {
    nova.headers.set(nome, valor);
  }
  return nova;
}
