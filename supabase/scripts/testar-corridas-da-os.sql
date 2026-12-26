-- Sakura System — AutoCenter Edition
-- TESTE: dois computadores na mesma OS (0115 e 0116, #1326 e #1325). O que a policy responde é a
-- foto de antes de esperar o outro terminar; aqui se prova o que fica gravado.
-- NÃO é migration, e NUNCA deve ser rodado no Supabase de verdade: grava dado de
-- teste e abre ligações (dblink) de volta pro próprio banco descartável.
--
-- Como rodar: `npm run test:sql -- testar-corridas-da-os`.

create extension if not exists dblink;

do $$
declare
  loja uuid := '13270000-0000-0000-0000-00000000000a';
  o_dono uuid := '13271111-0000-0000-0000-000000000001';
  o_op uuid := '13271111-0000-0000-0000-000000000002';
begin
  insert into lojas (id, nome, cidade, uf) values (loja, 'Loja (teste corridas)', 'Cidade', 'SP');
  insert into depositos (loja_id, nome, ativo) values (loja, 'Principal', true);
  insert into auth.users (id) values (o_dono), (o_op);
  insert into operadores (id, usuario, nome, admin, permissoes, permissoes_finas, ativo) values
    (o_dono, 'tcor_dono', 'Dono Exemplo', true, array['painel'], '{}', true),
    (o_op, 'tcor_op', 'Operadora Exemplo', false, array['painel','ordens_servico'], array['os_faturar'], true);
  update operadores set dono = true where id = o_dono;
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id) values (o_dono, loja), (o_op, loja);
  insert into clientes (id, nome) values ('13272222-0000-0000-0000-000000000001', 'Cliente (teste corridas)');
  insert into veiculos (id, cliente_id, placa) values
    ('13273333-0000-0000-0000-000000000001', '13272222-0000-0000-0000-000000000001', 'TST2C70');
end $$;

-- OS concluída de R$ 100, gravada de verdade.
create function public.tcor_os() returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values ('13270000-0000-0000-0000-00000000000a', '13272222-0000-0000-0000-000000000001',
            '13273333-0000-0000-0000-000000000001', 1000, 'concluida') returning id into v;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (v, 'servico', 'Serviço', 1, 100);
  return v;
end $$;

create table public.tcor_casos (caso text primary key, os uuid);

create function pg_temp.abrir(p_nome text, p_quem uuid) returns int language plpgsql as $$
declare v_pid int;
begin
  perform dblink_connect(p_nome, format('host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres',
    coalesce(inet_server_port(), 5432), current_database()));
  select p into v_pid from dblink(p_nome, 'select pg_backend_pid()') as t(p int);
  perform dblink_exec(p_nome, 'begin');
  perform dblink_exec(p_nome, 'set local role authenticated');
  perform * from dblink(p_nome, format('select set_config(''request.jwt.claim.sub'', %L, true)', p_quem)) as t(x text);
  return v_pid;
end $$;

create function pg_temp.esperando(p_pid int) returns boolean language plpgsql as $$
begin
  for i in 1..100 loop
    if exists (select 1 from pg_locks where pid = p_pid and not granted) then return true; end if;
    perform pg_sleep(0.05);
  end loop;
  return false;
end $$;

-- "um" fatura e segura; "dois" roda p_sql e tem de esperar; "um" termina; devolve
-- o que "dois" respondeu ('DELETE 1', ou a recusa).
create function pg_temp.corrida(p_os uuid, p_receber date, p_quem uuid, p_sql text) returns text language plpgsql as $$
declare v_pid int; v_res text;
begin
  perform pg_temp.abrir('um', '13271111-0000-0000-0000-000000000002');
  v_pid := pg_temp.abrir('dois', p_quem);
  perform * from dblink('um', format('select faturar_ordem(%L, %L, %L, 100, current_date, ''Pix'', null)::text',
    p_os, '[{"forma":"pix","valor":100}]', p_receber)) as t(x text);
  perform dblink_send_query('dois', p_sql);
  if not pg_temp.esperando(v_pid) then
    raise exception 'FALHOU (espera): o segundo computador não esperou o faturamento (%)', p_sql;
  end if;
  perform dblink_exec('um', 'commit');
  begin
    select x into v_res from dblink_get_result('dois') as t(x text);
    perform * from dblink_get_result('dois') as t(x text);
    perform dblink_exec('dois', 'commit');
  exception when others then
    v_res := 'recusa: ' || sqlerrm;
  end;
  perform dblink_disconnect('um');
  perform dblink_disconnect('dois');
  return v_res;
end $$;

insert into tcor_casos select c, tcor_os() from unnest(array['apagar_receber', 'apagar_caixa', 'apagar_sozinho',
  'item_entra', 'item_muda', 'item_sai', 'item_funcao']) c;

-- ===================================================================
-- 1. O dono apaga a OS que outro computador está faturando
-- ===================================================================
do $$
declare
  o_dono uuid := '13271111-0000-0000-0000-000000000001';
  v uuid; r text; corrida_caso text; n int;
begin
  foreach corrida_caso in array array['apagar_receber', 'apagar_caixa'] loop
    select os into v from tcor_casos c where c.caso = corrida_caso;
    r := pg_temp.corrida(v, case when corrida_caso = 'apagar_receber' then current_date + 30 end, o_dono,
                         format('delete from ordens_servico where id = %L', v));
    if (select status from ordens_servico where id = v) is distinct from 'faturada'
       or not exists (select 1 from ordens_servico_itens where ordem_servico_id = v) then
      raise exception 'FALHOU (1a) %: o dono apagou a OS que estava sendo faturada (%)', corrida_caso, r;
    end if;
    select (select count(*) from contas_receber where ordem_servico_id = v)
         + (select count(*) from caixa_movimentos where ordem_servico_id = v) into n;
    if n <> 1 then
      raise exception 'FALHOU (1b) %: o lançamento ficou solto (% ligado)', corrida_caso, n;
    end if;
  end loop;
end $$;

-- ===================================================================
-- 2. Item mexido enquanto outro computador fatura: a OS fica como foi cobrada
-- ===================================================================
do $$
declare
  o_op uuid := '13271111-0000-0000-0000-000000000002';
  v uuid; r text; c record;
begin
  for c in select * from (values
    ('item_entra', $q$insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario) values (%L, 'servico', 'Extra', 1, 500)$q$),
    ('item_muda', 'update ordens_servico_itens set preco_unitario = 1 where ordem_servico_id = %L'),
    ('item_sai', 'delete from ordens_servico_itens where ordem_servico_id = %L'),
    ('item_funcao', $q$select adicionar_itens_ordem(%L, '[{"tipo":"servico","descricao":"Extra","quantidade":1,"preco_unitario":500}]', null)::text$q$)
  ) as t(nome, comando) loop
    select os into v from tcor_casos where caso = c.nome;
    r := pg_temp.corrida(v, null, o_op, format(c.comando, v));
    if r not like 'recusa:%faturada%' then
      raise exception 'FALHOU (2a) %: mexeu no item da OS que estava sendo faturada (%)', c.nome, r;
    end if;
    if (select sum(quantidade * preco_unitario) from ordens_servico_itens where ordem_servico_id = v) is distinct from 100
       or (select sum(valor) from caixa_movimentos where ordem_servico_id = v) is distinct from 100 then
      raise exception 'FALHOU (2b) %: itens e Caixa não batem', c.nome;
    end if;
  end loop;
end $$;

-- Sem disputa, o dono continua apagando.
do $$
declare v uuid; n int;
begin
  select os into v from tcor_casos where caso = 'apagar_sozinho';
  perform set_config('request.jwt.claim.sub', '13271111-0000-0000-0000-000000000001', true);
  set local role authenticated;
  delete from ordens_servico where id = v;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU (1c): o dono não apagou a OS livre';
  end if;
end $$;

select 'TODAS AS CHECAGENS PASSARAM';
