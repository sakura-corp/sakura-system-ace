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

export interface PerfilDoChamador {
  admin: boolean;
  ativo: boolean;
}

/**
 * Pode redefinir a senha do alvo? Só admin ATIVO, e só de quem divide ao menos
 * uma loja com ele (a mesma regra de `operador_administra()` no banco).
 */
export function podeRedefinirSenha(
  chamador: PerfilDoChamador | null | undefined,
  lojasDoChamador: readonly string[],
  lojasDoAlvo: readonly string[],
): boolean {
  if (!chamador?.admin || !chamador.ativo) return false;
  const dele = new Set(lojasDoChamador);
  return lojasDoAlvo.some((loja) => dele.has(loja));
}
