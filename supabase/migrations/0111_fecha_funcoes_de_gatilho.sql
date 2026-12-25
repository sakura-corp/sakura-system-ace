-- Migration 0111: higiene da #1396 nas funções security definer.
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: só funções de gatilho, que ninguém chama
-- contrato-do-anterior: os-nova
--
-- Sobravam 8 com EXECUTE pra quem não fez login. Só as 2 DE GATILHO são
-- fechadas aqui: ninguém as chama pela mão, e o gatilho não confere EXECUTE
-- na hora de disparar.
--
-- As outras 6 (operador_atual_e_admin, operador_atual_e_admin_de_alguma_loja,
-- operador_tem_acesso_loja, operador_e_admin_da_loja, operador_administra,
-- operador_tem_permissao) FICAM abertas de propósito: policies `to public`
-- chamam essas funções, e revogar de anon trocaria "zero linhas" por erro
-- 42501 nas leituras sem login, sem ganho (sem login elas respondem false).
-- A lista e a prova estão em scripts/testar-funcoes-definer-fechadas.sql.

revoke all on function public.sincroniza_funcionario_operador() from public, anon, authenticated;
revoke all on function public.registrar_auditoria() from public, anon, authenticated;
grant execute on function public.sincroniza_funcionario_operador() to service_role;
grant execute on function public.registrar_auditoria() to service_role;

insert into schema_versao (versao) values (111) on conflict do nothing;
