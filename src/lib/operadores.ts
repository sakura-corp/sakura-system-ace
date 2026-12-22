import { createClient } from "@supabase/supabase-js";
import { emailInterno } from "./auth";
import { fetchDemo } from "@/demo/fetchDemo";
import { conexaoAtual, modoDemonstracao } from "./conexao";
import { definirLojasDoOperador } from "./lojas";
import { supabase } from "./supabase";
import { MENSAGEM_OPERADOR_SEM_LOJA } from "@/schemas/operador";
import { ehPermissaoFina } from "@/types/operador";
import type { NovoOperador, Operador } from "@/types/operador";

/**
 * O erro é "o banco ainda não tem a coluna `permissoes_finas`" (0105 não
 * aplicada nesta loja)? O PostgREST responde PGRST204 ("Could not find the
 * 'permissoes_finas' column of 'operadores' in the schema cache"); o Postgres
 * direto responderia 42703. Outro erro que só cita a coluna (ex.: uma trava
 * recusando o valor) NÃO entra aqui: repetir sem a coluna esconderia a recusa.
 */
function colunaPermissoesFinasAusente(erro: unknown): boolean {
  if (!erro || typeof erro !== "object") return false;
  const { code, message, details, hint } = erro as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const texto = [message, details, hint]
    .filter((parte): parte is string => typeof parte === "string")
    .join(" ");
  if (!texto.includes("permissoes_finas")) return false;
  return (
    code === "PGRST204" ||
    code === "42703" ||
    /could not find|does not exist|schema cache/i.test(texto)
  );
}

/**
 * Como gravar as finas num banco ainda sem a coluna: juntas na lista
 * `permissoes`, que é onde a 0.9.67 gravava. As finas antigas da lista saem
 * antes, pra desmarcar uma caixinha valer também no banco atrasado; módulo,
 * extra e chave futura ficam.
 */
function listaComFinas(permissoes: readonly string[], finas: readonly string[]): string[] {
  return [...new Set([...permissoes.filter((chave) => !ehPermissaoFina(chave)), ...finas])];
}

export async function listarOperadores(): Promise<Operador[]> {
  const { data, error } = await supabase
    .from("operadores")
    .select("*")
    .order("nome", { ascending: true });

  if (error) throw error;
  return data as Operador[];
}

// Um client isolado (sem persistir sessão) evita que criar um operador novo
// troque a sessão de quem está logado agora (o supabase-js loga
// automaticamente como o usuário recém-criado ao chamar signUp). Usa a mesma
// conexão do resto do programa: no app instalado o `.env` é ignorado, então
// ler `import.meta.env` aqui mandava o cadastro pra um endereço de mentira.
export function criarClienteTemporario() {
  const conexao = conexaoAtual();
  if (!conexao) {
    throw new Error(
      "Este computador ainda não está ligado a nenhuma empresa. Configure a conexão antes de cadastrar operadores.",
    );
  }
  const auth = { persistSession: false, autoRefreshToken: false };
  // Na demonstração (#384) o cadastro também responde da memória: nada sai
  // do computador, e o operador novo some ao fechar o programa.
  if (modoDemonstracao()) {
    return createClient(conexao.url, conexao.chave, { auth, global: { fetch: fetchDemo } });
  }
  return createClient(conexao.url, conexao.chave, { auth });
}

export const MENSAGEM_OPERADOR_NAO_ALTERAVEL =
  "Você não pode alterar este operador: só o dono altera outro administrador, e ninguém altera quem trabalha em loja que não administra.";

export async function criarOperador(
  operador: NovoOperador,
  senha: string,
  lojaIds: string[],
): Promise<void> {
  // Sem loja o operador fica trancado fora (#1244); e, depois do login criado,
  // cadastrar de novo já não dá ("o usuário já existe"). Por isso a trava vem antes.
  if (lojaIds.length === 0) throw new Error(MENSAGEM_OPERADOR_SEM_LOJA);
  const clienteTemporario = criarClienteTemporario();

  const { data, error } = await clienteTemporario.auth.signUp({
    email: emailInterno(operador.usuario),
    password: senha,
  });
  if (error) throw error;
  if (!data.user) throw new Error("Não foi possível criar o login do operador.");

  const perfil = {
    id: data.user.id,
    usuario: operador.usuario,
    nome: operador.nome,
    admin: operador.admin,
    permissoes: operador.permissoes,
    permissoes_finas: operador.permissoes_finas ?? [],
    ativo: operador.ativo,
  };
  let { error: erroPerfil } = await supabase.from("operadores").insert(perfil);
  if (erroPerfil && colunaPermissoesFinasAusente(erroPerfil)) {
    // Banco ainda sem a 0105: repete uma vez sem a coluna, com as finas na
    // lista (o jeito da 0.9.67). Programa novo em banco atrasado salva em vez
    // de quebrar — e quando a migration chegar, ela leva as finas da lista
    // pra coluna.
    const { permissoes_finas: finas, ...semColuna } = perfil;
    ({ error: erroPerfil } = await supabase.from("operadores").insert({
      ...semColuna,
      permissoes: listaComFinas(perfil.permissoes, finas),
    }));
  }
  if (erroPerfil) throw erroPerfil;

  await definirLojasDoOperador(data.user.id, lojaIds);

  // O gatilho que espelha o operador em `funcionarios` (migration 0019)
  // roda no INSERT acima, antes de operador_lojas existir — por isso ainda
  // não sabe a loja. Preenche agora que já temos o vínculo.
  const { error: erroFuncionario } = await supabase
    .from("funcionarios")
    .update({ loja_id: lojaIds[0] })
    .eq("operador_id", data.user.id);
  if (erroFuncionario) throw erroFuncionario;
}

export async function atualizarOperador(
  id: string,
  patch: Partial<Pick<Operador, "nome" | "admin" | "permissoes" | "permissoes_finas" | "ativo">>,
): Promise<void> {
  const gravar = (mudanca: typeof patch) =>
    supabase.from("operadores").update(mudanca).eq("id", id).select("id");

  let { data, error } = await gravar(patch);
  if (error && patch.permissoes_finas !== undefined && colunaPermissoesFinasAusente(error)) {
    // Banco ainda sem a 0105: repete uma vez sem a coluna, com as finas na
    // lista (o jeito da 0.9.67), em vez de quebrar o salvar. A conferência de
    // linhas abaixo vale pra repetição também: a RLS barra calada nos dois.
    const { permissoes_finas: finas, ...semColuna } = patch;
    let listaAtual = patch.permissoes;
    if (listaAtual === undefined) {
      // O patch só mexe nas finas: sem ler a lista atual, gravar só as finas
      // nela apagaria os módulos do operador.
      const leitura = await supabase
        .from("operadores")
        .select("permissoes")
        .eq("id", id)
        .maybeSingle();
      if (leitura.error || !leitura.data) throw error;
      listaAtual = (leitura.data as { permissoes: Operador["permissoes"] }).permissoes ?? [];
    }
    ({ data, error } = await gravar({
      ...semColuna,
      permissoes: listaComFinas(listaAtual, finas ?? []) as Operador["permissoes"],
    }));
  }
  if (error) throw error;
  // Confere quantas linhas mudaram: a RLS (`operador_administra`, 0102) não dá erro
  // quando barra, filtra a zero linhas, e a tela diria "salvo" sem ter salvo
  // (docs/licoes.md, item 15). O dono só alcança as lojas às quais está ligado.
  if ((data?.length ?? 0) === 0) throw new Error(MENSAGEM_OPERADOR_NAO_ALTERAVEL);
}

// Só admin consegue de verdade — a Edge Function confere isso de novo do
// lado do servidor antes de mudar qualquer coisa (ver
// supabase/functions/redefinir-senha-operador). Devolve a senha temporária
// gerada, pra admin repassar ao operador (por WhatsApp, pessoalmente etc.) —
// ela só aparece essa vez, o app não guarda em lugar nenhum.
export async function redefinirSenhaOperador(operadorId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke("redefinir-senha-operador", {
    body: { acao: "redefinir", operadorId },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  if (!data?.senhaTemporaria) throw new Error("Não foi possível redefinir a senha.");
  return data.senhaTemporaria as string;
}

// Leva 9 · 0.3 (#1318). Derruba o login do operador em TODO aparelho, este
// incluído. Três passos, nesta ordem (a ordem fecha a corrida de um aparelho
// que renova o crachá no meio):
// 1. signOut "others": apaga a renovação dos OUTROS aparelhos. Sem isto, o
//    supabase-js de lá renovaria o crachá dentro de 1 hora, com hora nova, e o
//    aparelho voltaria a entrar;
// 2. o banco grava a hora (`sair_de_todos_os_aparelhos`, migration 0103): todo
//    crachá que já está na mão, até um renovado durante o passo 1, deixa de
//    valer NA HORA, em toda policy;
// 3. sai deste aparelho (o crachá daqui também já não vale).
// Falhou o 1 ou o 2: o erro sobe e este aparelho continua logado, pra tentar
// de novo.
export async function sairDeTodosOsAparelhos(): Promise<void> {
  const { error: erroOutros } = await supabase.auth.signOut({ scope: "others" });
  if (erroOutros) throw erroOutros;

  const { error } = await supabase.rpc("sair_de_todos_os_aparelhos");
  if (error) throw error;

  await supabase.auth.signOut({ scope: "local" });
}

// Chamado depois que o próprio operador já trocou a senha de verdade (ver
// trocarSenhaPropria em lib/auth.ts) — limpa a marca de troca obrigatória e,
// desde a 0103 (#1318), derruba todo login emitido antes da troca.
export async function confirmarTrocaSenha(): Promise<void> {
  // Renova o crachá ANTES: a Edge Function grava a hora do crachá de quem chama
  // (`encerrar_minhas_outras_sessoes`, 0103). Com o crachá de antes da troca, um
  // outro PC que entrou depois com a senha temporária continuaria valendo.
  const { error: erroRenovar } = await supabase.auth.refreshSession();
  if (erroRenovar) throw erroRenovar;

  const { data, error } = await supabase.functions.invoke("redefinir-senha-operador", {
    body: { acao: "confirmar-troca" },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
}
