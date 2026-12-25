-- Sakura System — AutoCenter Edition
-- TESTE da migration 0122 (#1329): "Só consulta" vê e não grava. NÃO é
-- migration e NUNCA deve ser rodado no Supabase de verdade: usa o cenário da
-- matriz de RLS, que começa apagando tudo.
--
-- A matriz prova o `consulta_a`, que tem três módulos. Aqui o mesmo operador
-- ganha TODOS os módulos e todas as outras permissões, e é medido com e sem a
-- chave `so_consulta`:
--   A. a estrutura: nenhuma policy de escrita pergunta só o módulo, nenhuma
--      tabela ficou sem o gatilho (vale pra tabela que ainda vai nascer);
--   B. com a chave: 0 linhas em toda escrita, e a leitura igual à de sem a chave;
--      sem a chave: a escrita volta;
--   C. os gatilhos ligados: a frase em toda tabela, e nas funções que passam por
--      cima da RLS;
--   D. tirar a chave devolve a escrita na mesma sessão; o admin com a chave passa;
--   E. a própria sessão e o registro do computador continuam funcionando;
--   F. nota fiscal: emitir e cancelar não; consultar e baixar sim; o bucket lê e
--      não grava.
-- Como rodar: `npm run test:sql -- testar-so-consulta`.

\ir ../testes-rls/cenario.sql
\ir ../testes-rls/sondas.sql

-- O estado antigo de uma policy, pra ver a migration consertar, e rodar de novo.
drop policy if exists "clientes_alteracao" on clientes;
create policy "clientes_alteracao" on clientes for update to authenticated
  using ((select operador_tem_permissao('clientes'))) with check ((select operador_tem_permissao('clientes')));
\ir ../migrations/0122_so_consulta_nao_grava.sql
\ir ../migrations/0122_so_consulta_nao_grava.sql

-- ---- A. a estrutura -----------------------------------------------------
do $$
declare
  quais text;
begin
  if not exists (select 1 from schema_versao where versao = 122) then
    raise exception 'FALHOU A1: a 0122 não gravou a versão';
  end if;

  select string_agg(tablename || '.' || policyname, ', ') into quais
    from pg_policies
   where schemaname = 'public' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     and (cmd = 'ALL' or concat(qual, with_check) like '%operador_tem_permissao(%');
  if quais is not null then
    raise exception 'FALHOU A2: policy de escrita que esquece o "só consulta" (use operador_pode_alterar, uma por comando): %', quais;
  end if;

  select string_agg(c.relname, ', ') into quais
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and c.relname not in ('auditoria', 'computadores', 'operadores', 'schema_versao')
     and not exists (select 1 from pg_trigger t
                      where t.tgrelid = c.oid and t.tgname = 'trigger_so_consulta_nao_grava'
                        and t.tgenabled = 'O'
                        and t.tgtype = 2 + 4 + 8 + 16); -- antes; insert, delete, update; por comando
  if quais is not null then
    raise exception 'FALHOU A3: tabela sem o gatilho trigger_so_consulta_nao_grava (crie na migration dela): %', quais;
  end if;
end;
$$;

-- ---- o operador de teste: todos os módulos, todas as finas ---------------
create function teste_rls.chave(p_ligada boolean) returns void language sql as $$
  update operadores
     set permissoes = array['painel','clientes','ordens_servico','estoque','fornecedores','servicos','caixa',
                            'contas_pagar','contas_receber','relatorios','garantias','notas_fiscais',
                            'funcionarios','liberar_conferencia'],
         permissoes_finas = array['os_faturar','ver_custo','os_comercial']
                            || case when p_ligada then array['so_consulta'] else '{}'::text[] end
   where id = 'aaaaaaaa-8888-8888-8888-888888888888';
$$;

create function teste_rls.entrar(p_uid text default 'aaaaaaaa-8888-8888-8888-888888888888') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'iat', extract(epoch from now())::bigint)::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Roda um comando como o operador e devolve as linhas (-1: a frase; -2: sem
-- grant). Tudo é desfeito. `p_gatilhos` desligados mede só a RLS, como a matriz.
create function teste_rls.medir(p_sql text, p_gatilhos boolean, p_uid text default 'aaaaaaaa-8888-8888-8888-888888888888')
returns int language plpgsql as $$
declare
  n int;
begin
  begin
    if not p_gatilhos then execute 'set local session_replication_role = replica'; end if;
    perform teste_rls.entrar(p_uid);
    execute p_sql into n;
    raise exception using errcode = 'ZZ001';
  exception
    when sqlstate 'ZZ001' then return coalesce(n, 0);
    when insufficient_privilege then
      if sqlerrm = 'Seu usuário é "Só consulta": pode ver, mas não grava.' then return -1; end if;
      if sqlerrm like '%row-level security%' then return 0; end if;
      if sqlerrm like 'permission denied%' then return -2; end if;
      raise;
    when object_not_in_prerequisite_state then return -2; -- view que não aceita escrita
  end;
end;
$$;

-- ---- B. só a RLS: com a chave × sem a chave ------------------------------
create table teste_rls.medida (tabela text, comando text, com int, sem int);
do $$
declare
  t record;
  v_sql text;
  v_cmd text;
  v_com int;
begin
  for t in
    select c.relname as nome, s.insercao,
           coalesce((select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                      where i.indrelid = c.oid and i.indisprimary),
                    (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum = 1)) as pk
      from pg_class c join teste_rls.sondas s on s.tabela = c.relname
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
  loop
    foreach v_cmd in array array['select', 'insert', 'update', 'delete'] loop
      v_sql := case v_cmd
        when 'select' then format('select count(*) from %I', t.nome)
        when 'insert' then format('with s as (%s returning 1) select count(*) from s', t.insercao)
        when 'update' then format('with s as (update %I set %I = %I returning 1) select count(*) from s', t.nome, t.pk, t.pk)
        else format('with s as (delete from %I returning 1) select count(*) from s', t.nome) end;
      perform teste_rls.chave(true);
      v_com := teste_rls.medir(v_sql, false);
      perform teste_rls.chave(false);
      insert into teste_rls.medida values (t.nome, v_cmd, v_com, teste_rls.medir(v_sql, false));
    end loop;
  end loop;
end;
$$;

do $$
declare
  quais text;
  n int;
begin
  select string_agg(tabela || '/' || comando || '=' || com, ', ') into quais
    from teste_rls.medida where comando <> 'select' and com > 0;
  if quais is not null then raise exception 'FALHOU B1: só consulta gravou: %', quais; end if;

  select string_agg(tabela || ' ' || com || '≠' || sem, ', ') into quais
    from teste_rls.medida where comando = 'select' and com <> sem;
  if quais is not null then raise exception 'FALHOU B2: a leitura mudou com a chave: %', quais; end if;

  -- Sem a chave ele grava em quase tudo: sem isto, B1 passaria com o operador
  -- sem permissão nenhuma. O que fica de fora é só do admin ou só do banco.
  select count(distinct tabela), string_agg(distinct tabela, ', ') into n, quais
    from teste_rls.medida where comando <> 'select' and sem > 0;
  if n < 29 then raise exception 'FALHOU B3: sem a chave ele só gravou em % tabelas: %', n, quais; end if;

  select count(*) into n from teste_rls.medida where comando = 'select' and com > 0;
  if n < 45 then raise exception 'FALHOU B4: só consulta só leu % tabelas e views', n; end if;
end;
$$;

-- ---- C. os gatilhos: a frase em toda tabela e nas funções ----------------
do $$
declare
  t record;
  f record;
  n int;
  v_frase int := 0;
begin
  perform teste_rls.chave(true);
  -- `where false`: a frase vem mesmo sem linha nenhuma pra mexer (inserir e
  -- apagar são o mesmo gatilho, conferido em A3)
  for t in
    select c.relname as nome, (select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                                where i.indrelid = c.oid and i.indisprimary) as pk
      from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and c.relname not in ('auditoria', 'computadores', 'operadores', 'schema_versao')
  loop
    n := teste_rls.medir(format('with s as (update %I set %I = %I where false returning 1) select count(*) from s', t.nome, t.pk, t.pk), true);
    if n not in (-1, -2) then raise exception 'FALHOU C1: alterar % não deu a frase (%)', t.nome, n; end if;
    if n = -1 then v_frase := v_frase + 1; end if;
  end loop;
  if v_frase < 40 then raise exception 'FALHOU C2: a frase só veio em % tabelas', v_frase; end if;

  for f in
    select * from (values
      ('cadastrar_cliente_rapido', $q$select count(*) from cadastrar_cliente_rapido('{"nome":"Cliente Exemplo"}')$q$),
      ('cadastrar_veiculo_rapido', $q$select count(*) from cadastrar_veiculo_rapido('cccccccc-0000-0000-0000-0000000000aa', '{"placa":"TST1A23"}')$q$),
      ('cadastrar_peca_rapida', $q$select count(*) from cadastrar_peca_rapida('{"descricao":"Peça Exemplo"}')$q$),
      ('confirmar_competencia_fiscal', $q$select count(*) from (select confirmar_competencia_fiscal('11111111-1111-1111-1111-1111111111aa', 'competencia_aliquota_confirmada', date_trunc('month', timezone('America/Sao_Paulo', now()))::date)) x$q$),
      ('limpar_custo_do_item', $q$select count(*) from (select limpar_custo_do_item((select id from ordens_servico_itens limit 1))) x$q$)
    ) as v (nome, sql)
  loop
    n := teste_rls.medir(f.sql, true);
    if n <> -1 then raise exception 'FALHOU C3: % gravou sendo só consulta (%)', f.nome, n; end if;
  end loop;
end;
$$;

-- ---- D. tirar a chave devolve na mesma transação; admin passa ------------
do $$
declare
  c constant text := $q$select count(*) from cadastrar_cliente_rapido('{"nome":"Cliente Exemplo"}')$q$;
  u constant text := 'with s as (update clientes set nome = nome returning 1) select count(*) from s';
begin
  perform teste_rls.chave(true);
  if teste_rls.medir(c, true) <> -1 or teste_rls.medir(u, true) <> -1 then raise exception 'FALHOU D1'; end if;
  perform teste_rls.chave(false);
  if teste_rls.medir(c, true) <> 1 or teste_rls.medir(u, true) <> 2 then
    raise exception 'FALHOU D2: tirar a chave não devolveu a escrita';
  end if;
  -- a chave na lista antiga (0.9.67) vale igual
  update operadores set permissoes = permissoes || array['so_consulta'] where id = 'aaaaaaaa-8888-8888-8888-888888888888';
  if teste_rls.medir(u, true) <> -1 or teste_rls.medir(u, false) <> 0 then
    raise exception 'FALHOU D3: a chave na lista antiga não travou';
  end if;
  update operadores set permissoes_finas = array['so_consulta'] where id = 'aaaaaaaa-2222-2222-2222-222222222222';
  if teste_rls.medir(u, true, 'aaaaaaaa-2222-2222-2222-222222222222') <> 2 then
    raise exception 'FALHOU D4: o administrador com a caixinha parou de gravar';
  end if;
  -- sem a chave E sem o módulo continua sem gravar. Em `categorias`, que o
  -- mecânico lê: numa que ele não lê, a policy de leitura daria zero sozinha.
  if teste_rls.medir('with s as (update categorias set nome = nome returning 1) select count(*) from s',
                     false, 'aaaaaaaa-5555-5555-5555-555555555555') <> 0 then
    raise exception 'FALHOU D5: quem não tem Estoque passou a gravar categoria';
  end if;
  -- a chave de serviço e o SQL direto não têm login: passam
  perform teste_rls.chave(true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  update clientes set nome = nome;
end;
$$;

-- ---- E. a própria sessão e o computador ----------------------------------
do $$
begin
  perform teste_rls.chave(true);
  if teste_rls.medir($q$select count(*) from (select registrar_computador('0e132900-0000-0000-0000-000000000001', 'PC Exemplo', '0.9.70', 'normal', 'Windows', '11111111-1111-1111-1111-1111111111aa')) x$q$, true) <> 1 then
    raise exception 'FALHOU E1: o computador do só consulta não se registra mais';
  end if;
  if teste_rls.medir('select count(*) from (select sair_de_todos_os_aparelhos()) x', true) <> 1
     or teste_rls.medir('select count(*) from (select encerrar_minhas_outras_sessoes()) x', true) <> 1 then
    raise exception 'FALHOU E2: o só consulta não consegue mais sair de todos os aparelhos';
  end if;
end;
$$;

-- ---- F. nota fiscal e o bucket -------------------------------------------
-- o stub não liga a RLS do bucket; o Supabase de verdade liga
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;
insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/exemplo-1329.xml');
do $$
declare
  loja constant text := '11111111-1111-1111-1111-1111111111aa';
  v record;
  n int;
  v_ligada boolean;
begin
  foreach v_ligada in array array[true, false] loop
    perform teste_rls.chave(v_ligada);
    for v in select * from (values ('emitir', true), ('cancelar', true), ('consultar', false), ('baixar', false)) as x (acao, grava) loop
      n := teste_rls.medir(format('select pode_usar_focus_nfe(%L, %L)::int', loja, v.acao), true);
      if n <> (case when v_ligada and v.grava then 0 else 1 end) then
        raise exception 'FALHOU F1: % com a chave=% deu %', v.acao, v_ligada, n;
      end if;
    end loop;
    for v in select * from (values
        ('ler', $q$select count(*) from storage.objects where name like '%exemplo-1329.xml'$q$, false),
        ('subir', $q$with s as (insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/exemplo-1329-b.xml') returning 1) select count(*) from s$q$, true),
        ('trocar', $q$with s as (update storage.objects set name = name returning 1) select count(*) from s$q$, true),
        ('apagar', $q$with s as (delete from storage.objects returning 1) select count(*) from s$q$, true)
      ) as x (acao, sql, grava) loop
      n := teste_rls.medir(v.sql, true);
      if (n > 0) <> not (v_ligada and v.grava) then
        raise exception 'FALHOU F2: % no bucket com a chave=% deu %', v.acao, v_ligada, n;
      end if;
    end loop;
  end loop;
end;
$$;

select 'TODAS AS CHECAGENS PASSARAM (so consulta: ' || count(*) filter (where comando <> 'select' and sem > 0)
       || ' escritas travadas, ' || count(*) filter (where comando = 'select') || ' leituras iguais)' as resultado
  from teste_rls.medida;
