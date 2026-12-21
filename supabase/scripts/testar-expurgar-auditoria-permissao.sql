-- Sakura System — AutoCenter Edition
-- TESTE da migration 0108 (PROVISÓRIA, #1396): expurgar_auditoria fechada
-- pra anon e authenticated, aberta só pro backend (service_role) e pro
-- dono do banco. NÃO é migration e NUNCA deve ser rodado no Supabase de
-- verdade — ele mexe em permissão pra reproduzir o estado antigo.
--
-- Por que reproduzir o estado antigo: no Postgres local a função nasce só
-- com o revoke de public da 0053 e anon/authenticated já não executam —
-- diferente do Supabase, onde o privilégio padrão concede EXECUTE direto
-- aos dois (provado no ssace-teste em 21/12/2026). Sem conceder aqui
-- antes, o teste passaria mesmo sem a migration: prova que não sabe
-- ficar vermelha não prova nada.
--
-- Como rodar: `npm run test:sql -- testar-expurgar-auditoria-permissao`.
-- Terminou imprimindo "TODAS AS CHECAGENS PASSARAM", passou.
--
-- A instalação completa JÁ rodou a 0108; a rodada do arquivo real abaixo
-- (\ir) é a que tem que fechar o buraco reproduzido e, de quebra, prova
-- que rodar a migration de novo não quebra (idempotente).

-- ---- 0. reproduz o Supabase de verdade: EXECUTE direto pros dois -------
grant execute on function public.expurgar_auditoria(int) to anon, authenticated;

do $$
begin
  if not has_function_privilege('anon', 'public.expurgar_auditoria(int)', 'execute') then
    raise exception 'FALHOU (0): o estado antigo não foi reproduzido (anon sem EXECUTE)';
  end if;
  if not has_function_privilege('authenticated', 'public.expurgar_auditoria(int)', 'execute') then
    raise exception 'FALHOU (0): o estado antigo não foi reproduzido (authenticated sem EXECUTE)';
  end if;
end;
$$;

-- ---- a migration de verdade --------------------------------------------
\ir ../migrations/0108_revoga_expurgar_auditoria.sql

do $$
begin
  -- ---- 1. a versão ficou registrada ------------------------------------
  if not exists (select 1 from schema_versao where versao = 108) then
    raise exception 'FALHOU (1): a 0108 não gravou a versão 108';
  end if;

  -- ---- 2. catálogo: fora anon e authenticated, dentro service_role -----
  if has_function_privilege('anon', 'public.expurgar_auditoria(int)', 'execute') then
    raise exception 'FALHOU (2): anon continua podendo executar expurgar_auditoria';
  end if;
  if has_function_privilege('authenticated', 'public.expurgar_auditoria(int)', 'execute') then
    raise exception 'FALHOU (2): authenticated continua podendo executar expurgar_auditoria';
  end if;
  if not has_function_privilege('service_role', 'public.expurgar_auditoria(int)', 'execute') then
    raise exception 'FALHOU (2): service_role perdeu o EXECUTE que devia manter';
  end if;

  -- ---- 3. comportamento: a chamada de verdade é barrada -----------------
  -- O raise de falha fica fora do alcance do exception de propósito:
  -- insufficient_privilege é o único erro aceito aqui.
  set local role anon;
  begin
    perform public.expurgar_auditoria(12000);
    raise exception 'FALHOU (3): anon conseguiu chamar expurgar_auditoria';
  exception when insufficient_privilege then null;
  end;
  reset role;

  set local role authenticated;
  begin
    perform public.expurgar_auditoria(12000);
    raise exception 'FALHOU (3): authenticated conseguiu chamar expurgar_auditoria';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- ---- 4. vizinho que tem que continuar funcionando --------------------
  -- Backend chama com retenção absurda (12000 meses): não apaga nada e
  -- prova que o caminho legítimo não quebrou junto.
  set local role service_role;
  perform public.expurgar_auditoria(12000);
  reset role;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
