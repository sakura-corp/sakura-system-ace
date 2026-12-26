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
 * As permissões finas (Leva 9, onda 0, item 0.4): NÃO são módulo — não entram
 * no menu nem nas rotas. Por isso a lista é separada de `MODULOS`. O que cada
 * uma trava no banco vem nas issues seguintes: faturar e receber (0.6), ver
 * custo e lucro (0.12 e 0.13), preço/desconto/aprovar orçamento (0.9) e só
 * consulta (0.14). Quem é administrador passa em todas, como nos módulos.
 *
 * Onde moram (redesenho compatível da 0105): na coluna própria
 * `operadores.permissoes_finas`, que programa velho não enxerga — assim o
 * formulário até a 0.9.66, que apaga da lista `permissoes` as chaves sem
 * caixinha ao salvar um operador, não apaga as finas, e a migration não
 * precisa esperar os computadores atualizarem. A lista `permissoes` fica com
 * módulos + extras (`PERMISSOES_EXTRAS`). Leitura tolerante: em banco ainda
 * sem a 0105, a fina pode estar na lista (a 0.9.67 gravava lá), e quem lê
 * enxerga dos dois lugares (`temPermissao`, `permissoesFinasDe`).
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

/**
 * Tudo o que a tela pode perguntar ao `temPermissao`. Na lista
 * `operadores.permissoes` moram módulos + extras; a chave fina entra aqui
 * porque em banco antigo (sem a 0105) ela ainda pode estar na lista, e a
 * leitura enxerga dos dois lugares.
 */
export type PermissaoChave = ModuloChave | PermissaoFinaChave | PermissaoExtra;

export interface Operador {
  id: string;
  usuario: string;
  nome: string;
  admin: boolean;
  /** Módulos + extras. Em banco antigo, pode ainda conter chave fina. */
  permissoes: PermissaoChave[];
  /**
   * As 4 permissões finas (coluna da 0105). Opcional porque banco ainda sem
   * a migration não tem a coluna: a leitura (`select *`) simplesmente não a
   * traz, e aí a fina é procurada na lista `permissoes`.
   */
  permissoes_finas?: PermissaoFinaChave[];
  ativo: boolean;
  /**
   * O dono da empresa (0102): no máximo um, marcado só por SQL. Só ele exclui
   * loja (0109). Opcional: banco sem a 0102 não tem a coluna.
   */
  dono?: boolean;
  deve_trocar_senha: boolean;
  criado_em: string;
}

// `deve_trocar_senha` não é um campo de formulário — nasce `false` (default
// do banco) e só vira `true` via a Edge Function de redefinir senha.
// `permissoes_finas` é opcional só na leitura (banco antigo); quem salva
// manda sempre, nem que seja a lista vazia — é assim que desmarcar a última
// caixinha fina grava de verdade.
export type NovoOperador = Omit<
  Operador,
  "id" | "criado_em" | "deve_trocar_senha" | "permissoes_finas" | "dono"
> & { permissoes_finas: PermissaoFinaChave[] };

/** A chave é uma das 4 permissões finas? */
export function ehPermissaoFina(chave: string): chave is PermissaoFinaChave {
  return PERMISSOES_FINAS.some((permissao) => permissao.chave === chave);
}

/**
 * As permissões finas que o operador tem, venham da coluna nova ou da lista
 * antiga (banco sem a 0105), sem duplicar e na ordem de `PERMISSOES_FINAS`.
 */
export function permissoesFinasDe(
  operador: Pick<Operador, "permissoes" | "permissoes_finas"> | null | undefined,
): PermissaoFinaChave[] {
  if (!operador) return [];
  const guardadas = new Set<string>([
    ...(operador.permissoes_finas ?? []),
    ...operador.permissoes,
  ]);
  return PERMISSOES_FINAS.map((permissao) => permissao.chave).filter((chave) =>
    guardadas.has(chave),
  );
}

export function temPermissao(
  operador: Operador | null,
  modulo: PermissaoChave,
): boolean {
  if (!operador) return false;
  if (operador.admin) return true;
  // A fina mora na coluna nova; a lista é o lugar antigo (banco sem a 0105,
  // ou gravação da 0.9.67). Enxergar dos dois é o que deixa o programa novo
  // funcionar nos dois bancos.
  return (
    operador.permissoes.includes(modulo) ||
    (operador.permissoes_finas ?? []).includes(modulo as PermissaoFinaChave)
  );
}

/** A frase dos botões de gravar desligados e da faixa do topo (#1329). A mesma do banco. */
export const TEXTO_SO_CONSULTA = 'Seu usuário é "Só consulta": pode ver, mas não grava.';

/**
 * "Só consulta" (#1329): vê o que os módulos dele deixam e não grava nada.
 * Administrador nunca é só consulta, mesmo com a caixinha marcada. A mesma
 * regra de `operador_so_consulta()` no banco, que é quem decide.
 */
export function ehSoConsulta(operador: Operador | null): boolean {
  if (!operador || operador.admin) return false;
  // Roda na raiz do programa (AuthContext): perfil sem as listas não pode derrubar a entrada.
  const chaves: readonly string[] = [
    ...(operador.permissoes_finas ?? []),
    ...(operador.permissoes ?? []),
  ];
  return chaves.includes("so_consulta");
}

/** A frase dos lugares onde o custo, o ganho ou a sobra somem (#1327). */
export const TEXTO_SO_QUEM_VE_CUSTO = 'só com "Ver custo e lucro"';

/**
 * Custo, ganho e sobra: a chave "Ver custo e lucro", ou Relações e
 * Funcionários (os números deles são feitos de custo), ou admin. A mesma
 * regra de `operador_ve_custo()` no banco (0117), que é quem decide.
 */
export function podeVerCusto(operador: Operador | null): boolean {
  return (["ver_custo", "relatorios", "funcionarios"] as const).some((chave) =>
    temPermissao(operador, chave),
  );
}

/** O que o campo do custo diz a quem edita um cadastro sem ver o custo (#1328). */
export const TEXTO_CUSTO_ESCONDIDO = 'O custo aparece e muda só com "Ver custo e lucro". Fica o que já está gravado.';

/**
 * O que gravar de um cadastro editado: sem ver o custo, ele nem vai pro banco.
 * A 0120 garante o mesmo: custo já gravado só troca quem vê.
 */
export function semMexerNoCustoEscondido<T extends object>(
  dados: T,
  campo: keyof T,
  verCusto: boolean,
): Partial<T> {
  if (verCusto) return dados;
  const resto: Partial<T> = { ...dados };
  delete resto[campo];
  return resto;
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
