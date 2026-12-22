/**
 * Os grupos do menu (visual novo, #990; regras, seção 7), na ordem em que
 * aparecem. A ordem é provisória: a dona avisou que vai repensar.
 */
export const GRUPOS_DO_MENU = [
  { chave: "atendimento", label: "Atendimento" },
  { chave: "estoque", label: "Estoque" },
  { chave: "financeiro", label: "Financeiro" },
  { chave: "gestao", label: "Gestão" },
] as const;

export type GrupoDoMenu = (typeof GRUPOS_DO_MENU)[number]["chave"];

// `chave` e `rota` NÃO mudam: as permissões guardadas no banco e os atalhos
// dependem delas. `grupo` é só do menu (o ícone de cada um está no Sidebar.tsx: este
// arquivo é lido também por código que não desenha nada, e fica sem React). Dentro de um grupo, o
// menu mostra os itens na ordem desta lista.
export const MODULOS = [
  { chave: "painel", label: "Início", rota: "/", grupo: "atendimento" },
  { chave: "clientes", label: "Clientes", rota: "/clientes", grupo: "atendimento" },
  { chave: "ordens_servico", label: "Ordens de Serviço", rota: "/ordens-servico", grupo: "atendimento" },
  { chave: "estoque", label: "Estoque", rota: "/estoque", grupo: "estoque" },
  { chave: "fornecedores", label: "Fornecedores", rota: "/fornecedores", grupo: "estoque" },
  { chave: "servicos", label: "Serviços", rota: "/servicos", grupo: "estoque" },
  { chave: "caixa", label: "Caixa Diário", rota: "/caixa", grupo: "financeiro" },
  { chave: "contas_pagar", label: "Contas a Pagar", rota: "/contas-pagar", grupo: "financeiro" },
  { chave: "contas_receber", label: "Contas a Receber", rota: "/contas-receber", grupo: "financeiro" },
  { chave: "relatorios", label: "Relações", rota: "/relatorios", grupo: "gestao" },
  { chave: "garantias", label: "Garantias", rota: "/garantias", grupo: "atendimento" },
  { chave: "notas_fiscais", label: "Notas Fiscais", rota: "/notas-fiscais", grupo: "financeiro" },
  { chave: "funcionarios", label: "Funcionários", rota: "/funcionarios", grupo: "gestao" },
] as const satisfies readonly {
  chave: string;
  label: string;
  rota: string;
  grupo: GrupoDoMenu;
}[];

export type ModuloChave = (typeof MODULOS)[number]["chave"];

/**
 * As permissões finas (Leva 9, onda 0, item 0.4): vivem na MESMA lista
 * `operadores.permissoes` dos módulos, mas NÃO são módulo — não entram no menu
 * nem nas rotas. Por isso a lista é separada de `MODULOS`. O que cada uma
 * trava no banco vem nas issues seguintes: faturar e receber (0.6), ver custo
 * e lucro (0.12 e 0.13), preço/desconto/aprovar orçamento (0.9) e só consulta
 * (0.14). Quem é administrador passa em todas, como nos módulos.
 */
export const PERMISSOES_FINAS = [
  { chave: "os_faturar", label: "Faturar e receber" },
  { chave: "ver_custo", label: "Ver custo e lucro" },
  { chave: "os_comercial", label: "Preço, desconto e aprovar orçamento" },
  { chave: "so_consulta", label: "Só consulta" },
] as const satisfies readonly { chave: string; label: string }[];

export type PermissaoFinaChave = (typeof PERMISSOES_FINAS)[number]["chave"];

/**
 * Permissões que NÃO são módulo do menu (#1108): moram na mesma lista
 * `operadores.permissoes` do banco, mas ficam fora de `MODULOS`, que é o menu
 * (e a página inicial, e o formulário de operador). O banco lê cada uma com
 * `operador_tem_permissao('<chave>')` (migration 0054), e o admin sempre passa.
 *
 * `liberar_conferencia`: liberar uma conferência que bloqueia o encerramento
 * da OS ("Liberar mesmo assim", migration 0101). Por padrão, só o admin.
 */
export const PERMISSOES_EXTRAS = [
  { chave: "liberar_conferencia", label: "Liberar conferência da OS" },
] as const;

export type PermissaoExtra = (typeof PERMISSOES_EXTRAS)[number]["chave"];

/** Tudo o que pode estar guardado em `operadores.permissoes`. */
export type PermissaoChave = ModuloChave | PermissaoFinaChave | PermissaoExtra;

export interface Operador {
  id: string;
  usuario: string;
  nome: string;
  admin: boolean;
  permissoes: PermissaoChave[];
  ativo: boolean;
  deve_trocar_senha: boolean;
  criado_em: string;
}

// `deve_trocar_senha` não é um campo de formulário — nasce `false` (default
// do banco) e só vira `true` via a Edge Function de redefinir senha.
export type NovoOperador = Omit<Operador, "id" | "criado_em" | "deve_trocar_senha">;

export function temPermissao(
  operador: Operador | null,
  modulo: PermissaoChave,
): boolean {
  if (!operador) return false;
  if (operador.admin) return true;
  return operador.permissoes.includes(modulo);
}

/**
 * Quem está logado pode "Liberar mesmo assim"? Admin, ou quem tem a chave na
 * lista. Quem não pode vê "Pedir liberação". A mesma regra da policy de
 * `liberacoes` no banco (0101), que é quem decide de verdade.
 */
export function podeLiberarConferencia(
  operador: Pick<Operador, "admin" | "permissoes"> | null,
): boolean {
  if (!operador) return false;
  if (operador.admin) return true;
  // `permissoes` é tipada só com os módulos, mas vem do banco como texto livre.
  return (operador.permissoes as readonly string[]).includes("liberar_conferencia");
}
