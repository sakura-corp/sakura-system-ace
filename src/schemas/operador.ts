import { z } from "zod";
import type { NovoOperador, Operador, PermissaoChave } from "@/types/operador";

// Operador sem loja fica trancado fora: some a lista de operadores e não
// cadastra cliente (#1244). A mesma frase vale no formulário e em `src/lib`.
export const MENSAGEM_OPERADOR_SEM_LOJA = "Marque pelo menos uma loja para o operador.";

// A senha só é obrigatória (e com tamanho mínimo) ao criar — ao editar, o
// campo nem aparece no formulário. Por isso o schema é uma função, não um
// objeto fixo: `editando` muda a regra de validação da senha.
export function criarOperadorFormSchema(editando: boolean) {
  return z.object({
    usuario: z.string().trim().min(1, "Usuário é obrigatório."),
    nome: z.string().trim().min(1, "Nome é obrigatório."),
    senha: editando ? z.string() : z.string().min(6, "A senha precisa ter pelo menos 6 caracteres."),
    admin: z.boolean(),
    permissoes: z.array(z.string()),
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
    permissoes: operador?.permissoes ?? [],
    ativo: operador?.ativo ?? true,
    lojaIds: lojaIdsExistente ?? [],
  };
}

export function paraNovoOperador(valores: OperadorFormValues): NovoOperador {
  return {
    usuario: valores.usuario.trim().toLowerCase(),
    nome: valores.nome.trim(),
    admin: valores.admin,
    permissoes: valores.permissoes as PermissaoChave[],
    ativo: valores.ativo,
  };
}
