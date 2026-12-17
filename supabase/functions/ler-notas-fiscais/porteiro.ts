// O porteiro da função "ler-notas-fiscais": confere QUEM chama antes de gastar
// um centavo da chave da Anthropic.
//
// O buraco que isto fecha (auditoria de segurança, dez/2026): a função só
// dependia do portão do Supabase (`verify_jwt`), e esse portão aceita
// QUALQUER JWT válido do projeto — inclusive a chave `anon`, que é pública
// por desenho e vai dentro de todo computador instalado. Quem pegasse a chave
// `anon` podia chamar a função em laço e queimar o crédito da Anthropic.
//
// A regra agora: só passa quem está logado como operador ATIVO com a
// permissão do módulo de Estoque (é a tela que importa nota). A conferência
// é feita pelo próprio banco, COMO o operador, com `operador_tem_permissao()`
// (migration 0054): ela devolve falso pra chave `anon` (sem `auth.uid()`), pra
// operador inativo e pra quem não tem o módulo. Nenhuma migration nova.

export interface Ambiente {
  env: (nome: string) => string | undefined;
  fetch: typeof fetch;
}

export const MODULO_QUE_PODE_LER_NOTAS = "estoque";

function recusa(status: number, erro: string): Response {
  return new Response(JSON.stringify({ error: erro }), {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Content-Type": "application/json",
    },
  });
}

/** Devolve `null` quando quem chama pode; senão, a resposta de recusa. */
export async function conferirQuemChama(req: Request, amb: Ambiente): Promise<Response | null> {
  const supabaseUrl = amb.env("SUPABASE_URL");
  const anonKey = amb.env("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return recusa(500, "Configuração do Supabase incompleta nesta função.");

  const autorizacao = req.headers.get("Authorization") ?? "";
  if (!autorizacao.startsWith("Bearer ")) return recusa(401, "Sessão inválida — faça login de novo.");

  let resposta: Response;
  try {
    resposta = await amb.fetch(`${supabaseUrl}/rest/v1/rpc/operador_tem_permissao`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: autorizacao, "Content-Type": "application/json" },
      body: JSON.stringify({ modulo: MODULO_QUE_PODE_LER_NOTAS }),
    });
  } catch {
    // Na dúvida, não deixa passar (e não gasta a chave).
    return recusa(502, "Não consegui conferir o seu acesso agora. Tente de novo em instantes.");
  }
  if (resposta.status === 401) return recusa(401, "Sessão inválida — faça login de novo.");
  if (!resposta.ok || (await resposta.json()) !== true) {
    return recusa(403, "Você não tem permissão para ler nota fiscal (precisa do módulo Estoque).");
  }
  return null;
}
