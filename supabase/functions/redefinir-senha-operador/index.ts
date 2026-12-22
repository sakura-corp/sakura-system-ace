// Edge Function do Supabase — redefine a senha de um operador que esqueceu
// a dela. Como o login usa só "usuário" (o e-mail é inventado por baixo dos
// panos, ver src/lib/auth.ts), o fluxo padrão de "esqueci minha senha" por
// e-mail do Supabase Auth não funciona aqui. Em vez disso, um admin gera uma
// senha temporária pra outro operador — e isso exige a service role key
// (única chave com permissão de mudar a senha de outra pessoa), que por isso
// só pode existir aqui, nunca no app Electron instalado.
//
// Duas ações, no corpo da requisição (`{ acao: "..." }`):
// - "redefinir" (só admin): gera uma senha temporária pro operador indicado
//   e marca que ele precisa trocá-la no próximo login.
// - "confirmar-troca" (qualquer operador logado): limpa essa marca pra si
//   mesmo, depois de já ter trocado a senha de verdade (ver TrocarSenhaPage).
// Desde a migration 0103 (#1318), as duas também gravam a hora a partir da
// qual o login vale (`operadores.sessoes_validas_desde`): quem estava logado
// em outro aparelho perde o acesso na hora. A migration precisa estar no
// banco ANTES de publicar esta versão da função.
//
// SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm
// prontos como variáveis de ambiente em toda Edge Function do Supabase —
// diferente da ANTHROPIC_API_KEY (de ler-notas-fiscais), não precisa
// configurar nenhum secret novo pra publicar esta função.
import { createClient } from "npm:@supabase/supabase-js@2";
import { comCors } from "../_shared/cors.ts";
import { gerarSenhaTemporaria, podeRedefinirSenha } from "./regras.ts";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function tratar(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error("Configuração do Supabase incompleta nesta função.");
    }

    const authHeader = req.headers.get("Authorization") ?? "";

    // Cliente "como o operador que está chamando" — só serve pra descobrir
    // quem é, nunca é usado pra alterar senha ou tabela de ninguém.
    const clienteChamador = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: dadosUsuario, error: erroUsuario } = await clienteChamador.auth.getUser();
    if (erroUsuario || !dadosUsuario.user) {
      throw new Error("Sessão inválida — faça login de novo.");
    }
    const chamadorId = dadosUsuario.user.id;

    // Cliente com a service role — a única com permissão de mudar a senha
    // de outro usuário ou gravar em `operadores` ignorando RLS.
    const admin = createClient(supabaseUrl, serviceRoleKey);

    const corpo = await req.json();

    if (corpo.acao === "confirmar-troca") {
      // Escolha documentada (auditoria de segurança, dez/2026): esta ação só
      // limpa a marca "deve trocar a senha" do PRÓPRIO chamador, e não há como
      // provar daqui que a senha foi mesmo trocada (a troca é feita pelo
      // cliente no Supabase Auth, e a função não guarda quando a temporária foi
      // gerada). O risco é só do próprio operador, que já está logado com a
      // senha temporária; a marca é um lembrete de conduta, não uma barreira
      // de acesso. Se um dia virar barreira, é preciso uma coluna com a data
      // da senha temporária (migration) para comparar com `updated_at` do
      // usuário.
      //
      // Leva 9 · 0.3 (#1318, migration 0103): a senha mudou, então os logins
      // MAIS VELHOS que o deste aparelho deixam de valer na hora. Roda COMO O
      // OPERADOR (clienteChamador), porque a hora gravada é a do crachá dele:
      // este aparelho continua, os outros caem. Antes da marca, pra que uma
      // falha aqui deixe a marca ligada e a pessoa tente de novo.
      const { error: erroSessoes } = await clienteChamador.rpc("encerrar_minhas_outras_sessoes");
      if (erroSessoes) throw erroSessoes;

      const { error } = await admin
        .from("operadores")
        .update({ deve_trocar_senha: false })
        .eq("id", chamadorId);
      if (error) throw error;

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (corpo.acao === "redefinir") {
      const operadorId = corpo.operadorId;
      if (!operadorId || typeof operadorId !== "string") {
        throw new Error("Informe o operador cuja senha vai ser redefinida.");
      }

      const { data: chamador, error: erroChamador } = await admin
        .from("operadores")
        .select("admin, ativo, dono")
        .eq("id", chamadorId)
        .maybeSingle();
      if (erroChamador) throw erroChamador;
      if (!chamador?.admin || !chamador.ativo) {
        throw new Error("Só administradores podem redefinir a senha de outro operador.");
      }

      // Mesma regra de `operador_administra()` no banco, e mais estrita (ver
      // regras.ts): esta função usa a service role, que ignora RLS, então a
      // regra precisa estar aqui — senão o admin de uma loja redefine a senha
      // do dono e entra na outra loja.
      const { data: vinculos, error: erroVinculos } = await admin
        .from("operador_lojas")
        .select("operador_id, loja_id")
        .in("operador_id", [chamadorId, operadorId]);
      if (erroVinculos) throw erroVinculos;
      const { data: alvo, error: erroAlvo } = await admin
        .from("operadores")
        .select("id, admin, dono")
        .eq("id", operadorId)
        .maybeSingle();
      if (erroAlvo) throw erroAlvo;
      const lojasDe = (id: string) =>
        (vinculos ?? []).filter((v) => v.operador_id === id).map((v) => v.loja_id as string);
      if (
        !podeRedefinirSenha(
          { id: chamadorId, admin: chamador.admin, ativo: chamador.ativo, dono: !!chamador.dono },
          alvo ? { id: alvo.id as string, admin: !!alvo.admin, dono: !!alvo.dono } : null,
          lojasDe(chamadorId),
          lojasDe(operadorId),
        )
      ) {
        throw new Error(
          "Você só pode redefinir a senha de operadores das suas lojas que não são administradores (e não a sua própria). Senha de administrador, só o dono redefine.",
        );
      }

      // Leva 9 · 0.3 (#1318, migration 0103): todo login do operador deixa de
      // valer na hora (hora do banco, now()). ANTES de trocar a senha: se isto
      // falhar, nada mudou; se fosse depois, a senha já teria mudado e o admin
      // ficaria sem ver a temporária.
      const { error: erroSessoes } = await admin.rpc("encerrar_sessoes_do_operador", {
        p_operador_id: operadorId,
      });
      if (erroSessoes) throw erroSessoes;

      const senhaTemporaria = gerarSenhaTemporaria();
      const { error: erroSenha } = await admin.auth.admin.updateUserById(operadorId, {
        password: senhaTemporaria,
      });
      if (erroSenha) throw erroSenha;

      // De novo, depois da troca: um aparelho que renovou o crachá entre a
      // primeira chamada e a troca (milissegundos) ganhou hora nova; esta o
      // derruba. Se falhar, segue: a senha já mudou, o admin precisa ver a
      // temporária, e a primeira chamada já derrubou o resto.
      await admin.rpc("encerrar_sessoes_do_operador", { p_operador_id: operadorId });

      const { error: erroFlag } = await admin
        .from("operadores")
        .update({ deve_trocar_senha: true })
        .eq("id", operadorId);
      if (erroFlag) throw erroFlag;

      return new Response(JSON.stringify({ senhaTemporaria }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error("Ação inválida.");
  } catch (err) {
    const mensagem = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: mensagem }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}

Deno.serve(async (req) => comCors(req, await tratar(req)));

