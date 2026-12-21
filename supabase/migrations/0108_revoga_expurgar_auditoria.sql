-- Migration 0108 (PROVISÓRIA): fecha a expurgar_auditoria pra quem não é
-- backend (#1396).
--
-- Número provisório: renumerar na vez da fila, nos três lugares ao mesmo
-- tempo (nome deste arquivo, schema_versao abaixo e
-- src/schemas/versaoEsquema.ts), seguido de `npm run gerar-instalacao`.
-- A fila depois da 0103 é #1379 -> #1381 -> #1383 -> #1382; esta entra
-- depois dela, salvo decisão da dona de furar a fila por segurança.
--
-- O PROBLEMA. expurgar_auditoria(meses) é security definer: apaga a
-- auditoria mais velha que N meses com o poder do dono da função. A 0053
-- só fez `revoke all ... from public`, mas no Supabase as funções novas do
-- schema public ganham EXECUTE direto pra anon e authenticated
-- (privilégio padrão), e o revoke de public não tira esse.
--
-- A PROVA. Conferência de leitura no ssace-teste em 21/12/2026 (só
-- catálogo, a função não foi chamada):
--   expurgar_auditoria(integer), security_definer = true,
--   EXECUTE para postgres, anon, authenticated e service_role.
-- Ou seja: sem login e qualquer logado podiam chamar pela API e apagar o
-- histórico com mais de 6 meses. Auditoria que o auditado apaga não é
-- auditoria.
--
-- O QUE ESTA MIGRATION FAZ. Revoga tudo de public, anon e authenticated e
-- garante EXECUTE pra service_role (backend/suporte). O dono (postgres,
-- SQL Editor) continua podendo rodar o expurgo manual documentado. Não
-- chama a função e não apaga dado nenhum. Idempotente: rodar de novo não
-- quebra nem muda nada.
--
-- Quem chama hoje: ninguém no programa — a busca no repo só acha a
-- definição, o teste de auditoria e a documentação do expurgo manual no
-- SQL Editor. Revogar não quebra caminho da tela.
--
-- AVISO pra quem mexer depois: se um dia a função for apagada e recriada
-- (drop + create), os privilégios padrão devolvem EXECUTE pra anon e
-- authenticated e este revoke se perde. Recriar expurgar_auditoria exige
-- repetir os revokes na mesma migration. (create or replace mantém as
-- permissões; esse é seguro.)

revoke all on function public.expurgar_auditoria(int) from public, anon, authenticated;
grant execute on function public.expurgar_auditoria(int) to service_role;

insert into schema_versao (versao) values (108) on conflict do nothing;
