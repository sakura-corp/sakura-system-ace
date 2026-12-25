-- Sakura System — AutoCenter Edition
-- TESTE das policies que eram abertas a qualquer logado (#1366; o conserto é a
-- migration 0102). NÃO é migration, e NUNCA deve ser rodado no Supabase de
-- verdade — grava e apaga dado de teste.
--
-- A promessa, nas 7 tabelas da tarefa (categorias, categorias_servicos,
-- categorias_caixa, servicos, lojas, operadores e operador_lojas):
--   • desligado, ninguém lê nem grava, NEM o dono nem quem tinha todos os
--     módulos. Sobra só a PRÓPRIA linha de operadores e operador_lojas, e só pra
--     ler: o programa precisa dela pra explicar o bloqueio;
--   • religado, volta na hora a ler e gravar o mesmo de antes;
--   • o operador ativo comum lê o que o menu e a troca de loja precisam.
-- E a trava pro futuro: nenhuma policy nova pode liberar "qualquer logado". Toda
-- condição tem que passar por uma função operador_*(), que confere o ativo.
--
-- Quem lê e grava o quê estando ativo, módulo por módulo, é o
-- testar-quem-administra-quem e a matriz de RLS.
--
-- Como rodar: `npm run test:sql -- testar-policies-abertas`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

-- Roda um comando como a pessoa, pela API, e desfaz. Devolve quantas linhas
-- alcançou; recusa de permissão vale 0. Outro erro qualquer derruba o teste.
create function pg_temp.alcanca(p_quem uuid, p_sql text) returns bigint
language plpgsql as $$
declare
  n bigint;
begin
  begin
    perform set_config('request.jwt.claim.sub', p_quem::text, true);
    set local role authenticated;
    execute p_sql;
    get diagnostics n = row_count;
    raise exception using errcode = 'T1366', message = n::text;
  exception
    when sqlstate 'T1366' then n := sqlerrm::bigint;
    when insufficient_privilege then n := 0;
  end;
  return n;   -- o bloco desfeito já devolveu o papel e o crachá de antes
end;
$$;

do $$
declare
  loja_a   uuid := '13660000-0000-0000-0000-00000000000a';
  loja_b   uuid := '13660000-0000-0000-0000-00000000000b';   -- vazia, pra poder ser excluída
  o_dono   uuid := '13661111-0000-0000-0000-000000000001';
  o_admin  uuid := '13661111-0000-0000-0000-000000000002';   -- cobre as lojas quando o dono é desligado
  o_tudo   uuid := '13661111-0000-0000-0000-000000000003';   -- todos os módulos, sem ser admin
  o_comum  uuid := '13661111-0000-0000-0000-000000000004';   -- só OS
  o_solto  uuid := '13661111-0000-0000-0000-000000000005';   -- sem loja, pra receber vínculo
  quem     uuid;
  r        record;
  total    bigint;
  n        bigint;
  proprias bigint;
  achado   text;
begin
  -- ---- preparo -------------------------------------------------------
  insert into lojas (id, nome, cidade, uf) values
    (loja_a, 'Loja A (#1366)', 'Araraquara', 'SP'), (loja_b, 'Loja B (#1366)', 'Araraquara', 'SP');
  insert into auth.users (id) values (o_dono), (o_admin), (o_tudo), (o_comum), (o_solto);
  insert into operadores (id, usuario, nome, admin, dono, permissoes, ativo) values
    (o_dono,  't1366_dono',  'Dono',        true,  true,  array['painel'], true),
    (o_admin, 't1366_admin', 'Admin',       true,  false, array['painel'], true),
    (o_tudo,  't1366_tudo',  'Tudo',        false, false, array['painel','estoque','servicos','caixa'], true),
    (o_comum, 't1366_comum', 'Atendimento', false, false, array['painel','ordens_servico'], true),
    (o_solto, 't1366_solto', 'Sem loja',    false, false, array['painel'], true);
  insert into operador_lojas (operador_id, loja_id) values
    (o_dono, loja_a), (o_dono, loja_b), (o_admin, loja_a), (o_admin, loja_b), (o_tudo, loja_a), (o_comum, loja_a);
  insert into categorias (nome) values ('T1366');
  insert into categorias_servicos (nome) values ('T1366');
  insert into categorias_caixa (nome, tipo) values ('T1366', 'entrada');
  insert into servicos (descricao, ativo) values ('T1366', true);

  -- O que cada um consegue GRAVAR enquanto está ativo. É a linha de base: sem
  -- ela, um 0 do desligado podia ser só um comando que não funciona pra ninguém.
  create temp table t_escritas (tabela text, comando text, texto text, so_dono boolean) on commit drop;
  insert into t_escritas values
    ('categorias',          'insert', 'insert into categorias (nome) values (''T1366 novo'')', false),
    ('categorias',          'update', 'update categorias set nome = ''T1366 b'' where nome = ''T1366''', false),
    ('categorias',          'delete', 'delete from categorias where nome = ''T1366''', false),
    ('categorias_servicos', 'insert', 'insert into categorias_servicos (nome) values (''T1366 novo'')', false),
    ('categorias_servicos', 'update', 'update categorias_servicos set nome = ''T1366 b'' where nome = ''T1366''', false),
    ('categorias_servicos', 'delete', 'delete from categorias_servicos where nome = ''T1366''', false),
    ('categorias_caixa',    'insert', 'insert into categorias_caixa (nome, tipo) values (''T1366 novo'', ''entrada'')', false),
    ('categorias_caixa',    'update', 'update categorias_caixa set nome = ''T1366 b'' where nome = ''T1366''', false),
    ('categorias_caixa',    'delete', 'delete from categorias_caixa where nome = ''T1366''', false),
    ('servicos',            'insert', 'insert into servicos (descricao, ativo) values (''T1366 novo'', true)', false),
    ('servicos',            'update', 'update servicos set descricao = ''T1366 b'' where descricao = ''T1366''', false),
    ('servicos',            'delete', 'delete from servicos where descricao = ''T1366''', false),
    ('lojas',               'insert', 'insert into lojas (nome, cidade, uf) values (''T1366 nova'', ''Araraquara'', ''SP'')', true),
    ('lojas',               'update', format('update lojas set nome = ''T1366 b'' where id = %L', loja_a), true),
    ('lojas',               'delete', format('delete from lojas where id = %L', loja_b), true),
    ('operadores',          'insert', format('insert into operadores (id, usuario, nome, admin, permissoes, ativo) values (%L, ''t1366_novo'', ''Novo'', false, array[''painel''], true)', gen_random_uuid()), true),
    ('operadores',          'update', format('update operadores set nome = ''T1366 b'' where id = %L', o_comum), true),
    ('operadores',          'update', format('update operadores set nome = ''T1366 eu'' where id = %L', o_dono), true),
    ('operadores',          'delete', format('delete from operadores where id = %L', o_comum), true),
    ('operador_lojas',      'insert', format('insert into operador_lojas (operador_id, loja_id) values (%L, %L)', o_solto, loja_a), true),
    ('operador_lojas',      'delete', format('delete from operador_lojas where operador_id = %L', o_comum), true);
  -- o operador novo precisa de login; fica pronto pra todos os papéis
  insert into auth.users (id) select substring(texto from 'values \(''([0-9a-f-]{36})''')::uuid from t_escritas
    where tabela = 'operadores' and comando = 'insert';

  -- ---- 1 a 3. ativo, desligado, religado ---------------------------------
  foreach quem in array array[o_dono, o_tudo] loop
    for r in select * from (values (1, 'ativo', true), (2, 'desligado', false), (3, 'religado', true)) f(ordem, fase, liga) order by ordem loop
      update operadores set ativo = r.liga where id = quem;
      declare
        t record;
      begin
        -- leitura das 7 tabelas
        for t in select unnest(array['categorias','categorias_servicos','categorias_caixa','servicos','lojas','operadores','operador_lojas']) as tabela loop
          execute format('select count(*) from %I', t.tabela) into total;
          proprias := case t.tabela when 'operadores' then 1
                                    when 'operador_lojas' then (select count(*) from operador_lojas where operador_id = quem)
                                    else 0 end;
          n := pg_temp.alcanca(quem, format('select 1 from %I', t.tabela));
          if n <> (case when r.liga then total else proprias end) then
            raise exception 'FALHOU (A) %, %: leu % de % em %', case when quem = o_dono then 'dono' else 'todos os módulos' end, r.fase, n, total, t.tabela;
          end if;
        end loop;
        -- o que sobra de leitura pro desligado é a PRÓPRIA linha, não uma qualquer
        if not r.liga and (
             pg_temp.alcanca(quem, format('select 1 from operadores where id <> %L', quem)) <> 0
          or pg_temp.alcanca(quem, format('select 1 from operador_lojas where operador_id <> %L', quem)) <> 0) then
          raise exception 'FALHOU (B): o desligado leu a linha de outra pessoa';
        end if;
        -- escrita
        for t in select * from t_escritas loop
          n := pg_temp.alcanca(quem, t.texto);
          if n <> (case when r.liga and (quem = o_dono or not t.so_dono) then 1 else 0 end) then
            raise exception 'FALHOU (C) %, %: % em % alcançou % linha(s)', case when quem = o_dono then 'dono' else 'todos os módulos' end, r.fase, t.comando, t.tabela, n;
          end if;
        end loop;
      end;
    end loop;
  end loop;

  -- ---- 4. o operador ativo comum vê o que a tela precisa --------------------
  -- menu (a própria linha), troca de loja (lojas + vínculos), listas de nomes
  for r in select unnest(array['categorias','categorias_servicos','categorias_caixa','servicos','lojas','operadores','operador_lojas']) as tabela loop
    execute format('select count(*) from %I', r.tabela) into total;
    n := pg_temp.alcanca(o_comum, format('select 1 from %I', r.tabela));
    if total = 0 or n <> total then
      raise exception 'FALHOU (D): o operador ativo leu % de % em %', n, total, r.tabela;
    end if;
  end loop;

  -- ---- 5. a trava pro futuro: nenhuma policy aberta a qualquer logado --------
  -- Cada condição (leitura e escrita, separadas) tem que chamar uma função
  -- operador_*(), e não pode ter "auth.uid() is not null" em lugar nenhum.
  -- schema_versao é a única aberta de propósito: é só o número da versão.
  select string_agg(format('%s.%s (%s)', p.tablename, p.policyname, p.cmd), ', ' order by p.tablename, p.policyname) into achado
    from pg_policies p
    cross join lateral (values (p.qual), (p.with_check)) c(condicao)
   where p.schemaname in ('public', 'storage')
     and p.permissive = 'PERMISSIVE'
     and c.condicao is not null
     and not (p.tablename = 'schema_versao' and p.cmd = 'SELECT')
     and (c.condicao !~* '\moperador_[a-z_]+\(' or c.condicao ~* 'auth\.uid\(\)[^)]{0,20}\)* is not null');
  if achado is not null then
    raise exception 'FALHOU (E): policy aberta a qualquer logado (o desligado entraria): %. Use operador_ativo_com_loja() ou outra função operador_*().', achado;
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
