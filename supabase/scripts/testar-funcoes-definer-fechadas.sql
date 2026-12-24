-- Sakura System — AutoCenter Edition
-- TESTE da migration 0111 (higiene da #1396) e TRAVA pro futuro: função
-- security definer não nasce aberta pra quem não fez login. NÃO é migration
-- e NUNCA deve ser rodado no Supabase de verdade (mexe em permissão e grava
-- dado de teste).
--
-- O stub local imita o privilégio padrão do Supabase (função nova nasce com
-- EXECUTE direto pra anon, authenticated e service_role). Sem isso a trava
-- passaria verde com a função aberta na loja.
--
-- Como rodar: `npm run test:sql -- testar-funcoes-definer-fechadas`.

-- ---- 0. o banco de teste imita mesmo o Supabase? -----------------------
create function public.t111_sonda() returns int language sql security definer as 'select 1';
revoke all on function public.t111_sonda() from public;
do $$
begin
  if not has_function_privilege('anon', 'public.t111_sonda()', 'execute') then
    raise exception 'FALHOU (0): sem o EXECUTE de public, anon ficou sem EXECUTE; o stub não imita o Supabase e a trava abaixo não vale';
  end if;
end;
$$;
drop function public.t111_sonda();

-- ---- 1. a trava: nenhuma definer aberta pra anon fora da lista ---------
-- Função nova que cair aqui: revogue na própria migration dela
-- (revoke all ... from public, anon[, authenticated]). Só entra na lista o
-- que as policies `to public` chamam E que responde false sem login.
do $$
declare
  excecoes regprocedure[] := array[
    'public.operador_atual_e_admin()',
    'public.operador_atual_e_admin_de_alguma_loja()',
    'public.operador_tem_acesso_loja(uuid)',
    'public.operador_e_admin_da_loja(uuid)',
    'public.operador_administra(uuid)',
    'public.operador_tem_permissao(text)'
  ]::regprocedure[];
  abertas text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by p.proname) into abertas
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.prosecdef
     and has_function_privilege('anon', p.oid, 'execute')
     and p.oid <> all (excecoes::oid[]);
  if abertas is not null then
    raise exception 'FALHOU (1): security definer aberta pra quem não fez login: %', abertas;
  end if;
end;
$$;

-- ---- preparo: uma loja e um admin de verdade ---------------------------
insert into lojas (id, nome, cidade, uf)
  values ('11100000-0000-0000-0000-00000000000a', 'Loja de Teste (0111)', 'Cidade', 'SP');
insert into auth.users (id) values
  ('11100000-0000-0000-0000-000000000001'), ('11100000-0000-0000-0000-000000000002');
insert into operadores (id, usuario, nome, admin, permissoes, ativo)
  values ('11100000-0000-0000-0000-000000000001', 't111_admin', 'Admin Exemplo', true, array['painel'], true);
insert into operador_lojas (operador_id, loja_id)
  values ('11100000-0000-0000-0000-000000000001', '11100000-0000-0000-0000-00000000000a');

-- ---- 2. a justificativa das exceções: sem login, tudo false ------------
set role anon;
do $$
declare
  loja uuid := '11100000-0000-0000-0000-00000000000a';
  alvo uuid := '11100000-0000-0000-0000-000000000001';
begin
  if operador_atual_e_admin() or operador_atual_e_admin_de_alguma_loja()
     or operador_tem_acesso_loja(loja) or operador_e_admin_da_loja(loja)
     or operador_administra(alvo) or operador_tem_permissao('painel') then
    raise exception 'FALHOU (2): uma função da lista de exceções respondeu true sem login';
  end if;
end;
$$;
reset role;

-- ---- 3. a migration de verdade, partindo do estado antigo --------------
grant execute on function public.sincroniza_funcionario_operador() to anon, authenticated;
grant execute on function public.registrar_auditoria() to anon, authenticated;

\ir ../migrations/0111_fecha_funcoes_de_gatilho.sql

do $$
declare
  f text;
begin
  if not exists (select 1 from schema_versao where versao = 111) then
    raise exception 'FALHOU (3): a 0111 não gravou a versão 111';
  end if;
  foreach f in array array['public.sincroniza_funcionario_operador()', 'public.registrar_auditoria()'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FALHOU (3): % continua aberta', f;
    end if;
    if not has_function_privilege('service_role', f, 'execute') then
      raise exception 'FALHOU (3): service_role perdeu %', f;
    end if;
  end loop;
end;
$$;

-- ---- 4. os gatilhos continuam disparando pra quem está logado ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '11100000-0000-0000-0000-000000000001', false);
insert into operadores (id, usuario, nome, admin, permissoes, ativo)
  values ('11100000-0000-0000-0000-000000000002', 't111_novo', 'Operadora Exemplo', false, array['painel'], true);
insert into operador_lojas (operador_id, loja_id)
  values ('11100000-0000-0000-0000-000000000002', '11100000-0000-0000-0000-00000000000a');
update operadores set nome = 'Operadora Renomeada' where id = '11100000-0000-0000-0000-000000000002';
reset role;

do $$
declare
  quantas int;
begin
  if not exists (select 1 from funcionarios
                  where operador_id = '11100000-0000-0000-0000-000000000002' and nome = 'Operadora Renomeada') then
    raise exception 'FALHOU (4): sincroniza_funcionario_operador não disparou';
  end if;
  select count(*) into quantas from auditoria
   where tabela = 'operadores' and registro_id = '11100000-0000-0000-0000-000000000002'
     and operador_id = '11100000-0000-0000-0000-000000000001';
  if quantas <> 2 then
    raise exception 'FALHOU (4): registrar_auditoria devia ter 2 linhas (criar e atualizar), tem %', quantas;
  end if;
  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
