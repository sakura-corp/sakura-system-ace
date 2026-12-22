import { z } from "zod";
import { ehPermissaoFina, permissoesFinasDe } from "@/types/operador";
import type {
  NovoOperador,
  Operador,
  PermissaoChave,
  PermissaoFinaChave,
} from "@/types/operador";

const USUARIO_VALIDO = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

// Operador sem loja fica trancado fora: some a lista de operadores e não
// cadastra cliente (#1244). A mesma frase vale no formulário e em `src/lib`.
export const MENSAGEM_OPERADOR_SEM_LOJA = "Marque pelo menos uma loja para o operador.";

// A senha só é obrigatória (e com tamanho mínimo) ao criar — ao editar, o
// campo nem aparece no formulário. Por isso o schema é uma função, não um
// objeto fixo: `editando` muda a regra de validação da senha.
export function criarOperadorFormSchema(editando: boolean) {
  return z.object({
    // O usuário vira o e-mail `<usuario>@sakura.local` (src/lib/auth.ts): espaço, acento
    // ou símbolo faria o cadastro falhar só na hora de salvar. Na edição o campo nem
    // é editável, então o usuário antigo fora da regra não trava nada.
    usuario: editando
      ? z.string().trim().min(1, "Usuário é obrigatório.")
      : z
          .string()
          .trim()
          .min(1, "Usuário é obrigatório.")
          .regex(
            USUARIO_VALIDO,
            "O usuário não pode ter espaço, acento nem símbolo: use só letras, números, ponto, hífen ou sublinhado (ex.: joao.silva).",
          ),
    nome: z.string().trim().min(1, "Nome é obrigatório."),
    senha: editando ? z.string() : z.string().min(6, "A senha precisa ter pelo menos 6 caracteres."),
    admin: z.boolean(),
    // Módulos + extras (a lista `operadores.permissoes`).
    permissoes: z.array(z.string()),
    // As 4 permissões finas, campo separado: moram na coluna
    // `operadores.permissoes_finas` (0105 compatível), fora da lista que o
    // programa velho reescreve ao salvar um operador.
    permissoesFinas: z.array(z.string()),
    ativo: z.boolean(),
    lojaIds: z.array(z.string()).min(1, MENSAGEM_OPERADOR_SEM_LOJA),
  });
}

export type OperadorFormValues = z.infer<ReturnType<typeof criarOperadorFormSchema>>;

export function paraValoresFormulario(
  operador?: Operador,
  lojaIdsExistente?: string[],
): OperadorFormValues {
  return {
    usuario: operador?.usuario ?? "",
    nome: operador?.nome ?? "",
    senha: "",
    admin: operador?.admin ?? false,
    // A lista do formulário é módulos + extras: a fina que ainda estiver na
    // lista (banco antigo, sem a 0105) sai daqui e entra no campo próprio,
    // pra ao salvar ela ir pra coluna nova em vez de voltar pra lista.
    permissoes: (operador?.permissoes ?? []).filter((chave) => !ehPermissaoFina(chave)),
    // Da coluna nova; em banco antigo, das finas ainda guardadas na lista.
    permissoesFinas: permissoesFinasDe(operador),
    ativo: operador?.ativo ?? true,
    lojaIds: lojaIdsExistente ?? [],
  };
}

export function paraNovoOperador(valores: OperadorFormValues): NovoOperador {
  // Separados até o fim: `permissoes` (módulos + extras) pra lista e
  // `permissoes_finas` pra coluna. Se uma fina vier misturada em
  // `valores.permissoes` (chamada antiga), ela muda de lugar em vez de
  // voltar pra lista ou sumir.
  const finas = new Set<string>(valores.permissoesFinas);
  const permissoes: string[] = [];
  for (const chave of valores.permissoes) {
    if (ehPermissaoFina(chave)) finas.add(chave);
    else if (!permissoes.includes(chave)) permissoes.push(chave);
  }
  return {
    usuario: valores.usuario.trim().toLowerCase(),
    nome: valores.nome.trim(),
    admin: valores.admin,
    permissoes: permissoes as PermissaoChave[],
    permissoes_finas: [...finas] as PermissaoFinaChave[],
    ativo: valores.ativo,
  };
}
