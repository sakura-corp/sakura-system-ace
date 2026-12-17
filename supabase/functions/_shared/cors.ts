// CORS das Edge Functions, num lugar só.
//
// Decisão (coordenadora, 17/12/2026, revisão do achado de CORS da auditoria):
// `Access-Control-Allow-Origin: *` FICA, de propósito. O programa instalado é
// uma página `file://` e o pré-voo sai com `Origin: null`; uma lista fechada
// derrubaria emissão de nota, leitura de nota e redefinição de senha, e aceitar
// `null` equivale a `*` (qualquer iframe com sandbox manda `null`).
// A proteção real não é o CORS: é o login no cabeçalho `Authorization` (sem
// cookie, então outra página não consegue usar a sessão do operador) mais o
// porteiro que confere o operador pelo banco dentro de cada função.
// Não "fechar" isto de novo sem testar o programa instalado de verdade.

export const ORIGEM_PERMITIDA = "*";

/** O cabeçalho de CORS de qualquer resposta das funções. */
export function cabecalhoDeOrigem(_origem: string | null): Record<string, string> {
  return { "Access-Control-Allow-Origin": ORIGEM_PERMITIDA };
}

/** Devolve a mesma resposta, com o CORS certo. */
export function comCors(req: Request, resposta: Response): Response {
  const nova = new Response(resposta.body, resposta);
  for (const [nome, valor] of Object.entries(cabecalhoDeOrigem(req.headers.get("Origin")))) {
    nova.headers.set(nome, valor);
  }
  return nova;
}
