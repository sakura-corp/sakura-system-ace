// As duas regras de segurança da função "redefinir-senha-operador", separadas
// do servidor pra poderem ser testadas sem Supabase.
//
// Auditoria de segurança (dez/2026) achou duas coisas aqui:
//  1. Qualquer admin ativo, de QUALQUER loja, podia redefinir a senha de
//     QUALQUER operador do banco — inclusive o dono, que é admin de outra loja.
//     Quem redefine a senha vira, na prática, aquela pessoa. A tabela
//     `operadores` já tem a regra certa (`operador_administra()`, migration
//     0031): admin só mexe em quem divide loja com ele. A função usa a service
//     role, que ignora RLS, então precisa repetir a regra aqui.
//  2. A senha temporária saía de `Math.random()`, que não é feito pra segredo.

// Sem caracteres ambíguos (0/O, 1/l/I) — só facilita quando o admin for
// ditar a senha temporária em voz alta ou por WhatsApp pro operador.
export const ALFABETO_SENHA = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

/**
 * Sorteia pelo gerador criptográfico do sistema. `sortear` existe só pro teste
 * (devolve bytes); em produção é `crypto.getRandomValues`. Descarta os bytes
 * que cairiam no "resto" da divisão, pra todo caractere ter a mesma chance.
 */
export function gerarSenhaTemporaria(
  sortear: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  const limite = 256 - (256 % ALFABETO_SENHA.length);
  let senha = "";
  while (senha.length < 10) {
    for (const byte of sortear(16)) {
      if (byte >= limite) continue;
      senha += ALFABETO_SENHA[byte % ALFABETO_SENHA.length];
      if (senha.length === 10) break;
    }
  }
  return senha;
}

export interface Operador {
  id: string;
  admin: boolean;
  ativo?: boolean;
}

/**
 * Pode redefinir a senha do alvo? Regras:
 *  - o chamador é admin ATIVO e não é o próprio alvo (a própria senha é pela
 *    troca de senha normal);
 *  - o alvo tem loja, e TODAS as lojas dele estão entre as do chamador (admin
 *    só da loja A não toca em quem também é da B: o dono, por exemplo);
 *  - se o alvo também é admin, o chamador precisa ter lojas a mais que ele
 *    (conjunto estritamente maior): dois admins da mesma loja não tomam a
 *    conta um do outro, e o dono continua redefinindo a de qualquer um.
 */
export function podeRedefinirSenha(
  chamador: Operador | null | undefined,
  alvo: Operador | null | undefined,
  lojasDoChamador: readonly string[],
  lojasDoAlvo: readonly string[],
): boolean {
  if (!chamador?.admin || !chamador.ativo || !alvo) return false;
  if (chamador.id === alvo.id) return false;
  const dele = new Set(lojasDoChamador);
  const doAlvo = new Set(lojasDoAlvo);
  if (doAlvo.size === 0) return false;
  for (const loja of doAlvo) if (!dele.has(loja)) return false;
  if (alvo.admin && dele.size <= doAlvo.size) return false;
  return true;
}
