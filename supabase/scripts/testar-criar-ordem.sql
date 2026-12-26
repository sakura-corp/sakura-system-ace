-- Sakura System — AutoCenter Edition
-- TESTE da migration 0114 (número provisório; #1326): `criar_ordem` grava a
-- ordem, os itens e a baixa de estoque numa transação só. NÃO é migration, e
-- NUNCA deve ser rodado no Supabase de verdade (grava dado de teste e abre
-- ligações de volta pro próprio banco, via dblink).
--
-- Como rodar: `npm run test:sql -- testar-criar-ordem`.

create extension if not exists dblink;

-- ===================================================================
-- Preparo: loja, depósito, peças, operador com OS e operador só de Caixa
-- ===================================================================
do $$
declare
  loja    uuid := '13260000-0000-0000-0000-00000000000a';
  o_os    uuid := '13261111-0000-0000-0000-000000000001';
  o_caixa uuid := '13261111-0000-0000-0000-000000000002';
  cliente uuid := '13262222-0000-0000-0000-000000000001';
  carro   uuid := '13263333-0000-0000-0000-000000000001';
  dep     uuid := '13264444-0000-0000-0000-000000000001';
  p1      uuid := '13265555-0000-0000-0000-000000000001';
  p2      uuid := '13265555-0000-0000-0000-000000000002';
begin
  insert into lojas (id, nome, cidade, uf) values (loja, 'Loja Teste 1326', 'Araraquara', 'SP');
  insert into auth.users (id) values (o_os), (o_caixa);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_os,    't1326_os',    'Operadora Exemplo', false, array['painel','ordens_servico'], true),
    (o_caixa, 't1326_caixa', 'Só Caixa', false, array['painel','caixa'], true);
  -- Venda de balcão só nasce por quem tem "Faturar e receber" (0113).
  update operadores set permissoes_finas = array['os_faturar'] where id = o_os;
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id) values (o_os, loja), (o_caixa, loja);
  insert into clientes (id, nome, tipo_pessoa) values (cliente, 'Cliente de Teste', 'fisica');
  insert into veiculos (id, cliente_id, placa, km_atual) values (carro, cliente, 'TST1D26', 1000);
  insert into depositos (id, loja_id, nome, ativo) values (dep, loja, 'Depósito de teste', true);
  insert into pecas (id, descricao) values (p1, 'Peça um'), (p2, 'Peça dois');
  insert into estoque_movimentos (peca_id, deposito_id, tipo, quantidade, motivo, loja_id) values
    (p1, dep, 'entrada', 100, 'compra', loja), (p2, dep, 'entrada', 100, 'compra', loja);
end;
$$;

-- O cabeçalho que o programa manda. Só as chaves que ele preenche.
create function pg_temp.cab(p_status text default 'em_andamento', p_tipo text default 'os')
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'id', gen_random_uuid(), 'loja_id', '13260000-0000-0000-0000-00000000000a',
    'cliente_id', '13262222-0000-0000-0000-000000000001', 'status', p_status, 'tipo', p_tipo,
    'veiculo_id', case when p_tipo = 'os' then '13263333-0000-0000-0000-000000000001' end,
    'km_entrada', case when p_tipo = 'os' then 1100 end,
    'criado_por_id', '13261111-0000-0000-0000-000000000001',
    'atualizado_por_id', '13261111-0000-0000-0000-000000000001')
    || case when p_status = 'orcamento' then jsonb_build_object('validade', '2027-01-31') else '{}'::jsonb end;
$$;

-- Os itens: duas peças do cadastro, um serviço e uma peça digitada.
create function pg_temp.itens() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('tipo','peca','peca_id','13265555-0000-0000-0000-000000000001','servico_id',null,
      'tecnico_id',null,'descricao','Peça um','quantidade',2,'preco_unitario',50,'desconto',10,
      'desconto_motivo','cliente antigo'),
    jsonb_build_object('tipo','peca','peca_id','13265555-0000-0000-0000-000000000002','servico_id',null,
      'tecnico_id',null,'descricao','Peça dois','quantidade',1,'preco_unitario',30,'desconto',0),
    jsonb_build_object('tipo','servico','peca_id',null,'servico_id',null,
      'tecnico_id',null,'descricao','Serviço','quantidade',1,'preco_unitario',80,'desconto',0),
    jsonb_build_object('tipo','peca','peca_id',null,'servico_id',null,
      'tecnico_id',null,'descricao','Peça digitada','quantidade',1,'preco_unitario',15,'desconto',0,
      'custo_unitario',9));
$$;

-- Como a operadora, pela API (RLS e gatilhos valendo).
create function pg_temp.como(p_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  set local role authenticated;
end;
$$;

-- Quantas linhas a loja tem em cada lugar (pra provar que nada sobrou).
create function public.t1326_contagem() returns text language sql security definer as $$
  select (select count(*) from ordens_servico where loja_id = '13260000-0000-0000-0000-00000000000a')
    || '/' || (select count(*) from ordens_servico_itens i join ordens_servico o on o.id = i.ordem_servico_id
                where o.loja_id = '13260000-0000-0000-0000-00000000000a')
    || '/' || (select count(*) from estoque_movimentos
                where loja_id = '13260000-0000-0000-0000-00000000000a' and motivo <> 'compra');
$$;

-- ===================================================================
-- 1. Igual ao caminho antigo, item a item (cabeçalho, itens, movimento)
-- ===================================================================
do $$
declare
  o_os text := '13261111-0000-0000-0000-000000000001';
  loja uuid := '13260000-0000-0000-0000-00000000000a';
  c_antigo jsonb;
  c_novo jsonb;
  antigo uuid;
  novo uuid;
  v_ret jsonb;
  ref_antigo text;
  status text;
  tipo text;
  a jsonb;
  n jsonb;
begin
  if has_function_privilege('anon', 'criar_ordem(jsonb, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'criar_ordem(jsonb, jsonb)', 'execute') then
    raise exception 'FALHOU (P0): criar_ordem é só pra quem está logado';
  end if;

  foreach status in array array['em_andamento', 'orcamento', 'concluida'] loop
    tipo := case when status = 'concluida' then 'venda_balcao' else 'os' end;
    c_antigo := pg_temp.cab(status, tipo);
    c_novo := pg_temp.cab(status, tipo);
    perform pg_temp.como(o_os);

    -- O caminho antigo do programa: insere o cabeçalho, os itens e (se não é
    -- orçamento) a saída das peças do cadastro, cada um num pedido.
    insert into ordens_servico
      (id, loja_id, cliente_id, status, tipo, veiculo_id, km_entrada, validade, criado_por_id, atualizado_por_id)
    select r.id, r.loja_id, r.cliente_id, r.status, r.tipo, r.veiculo_id, r.km_entrada, r.validade,
           r.criado_por_id, r.atualizado_por_id
      from jsonb_populate_record(null::ordens_servico, c_antigo) r
    returning id into antigo;
    insert into ordens_servico_itens
      (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao, quantidade, preco_unitario,
       desconto, custo_unitario, desconto_motivo)
    select antigo, i.tipo, i.peca_id, i.servico_id, i.tecnico_id, i.descricao, i.quantidade,
           i.preco_unitario, i.desconto, i.custo_unitario, i.desconto_motivo
      from jsonb_populate_recordset(null::ordens_servico_itens, pg_temp.itens()) i;
    select nome_documento_ordem(o.status, o.numero, o.numero_orcamento, o.tipo)
      into ref_antigo from ordens_servico o where o.id = antigo;
    if status <> 'orcamento' then
      insert into estoque_movimentos (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
      select (j->>'peca_id')::uuid, '13264444-0000-0000-0000-000000000001', 'saida',
             (j->>'quantidade')::numeric, 'uso_em_os', ref_antigo, loja
        from jsonb_array_elements(pg_temp.itens()) j where j->>'peca_id' is not null;
    end if;

    v_ret := criar_ordem(c_novo, pg_temp.itens());
    novo := (v_ret->>'id')::uuid;
    reset role;

    if novo <> (c_novo->>'id')::uuid then
      raise exception 'FALHOU (P1) %: o id devolvido não é o que o programa mandou', status;
    end if;
    select to_jsonb(o) - array['id','numero','numero_orcamento','data_abertura'] into a
      from ordens_servico o where id = antigo;
    select to_jsonb(o) - array['id','numero','numero_orcamento','data_abertura'] into n
      from ordens_servico o where id = novo;
    if a is distinct from n then
      raise exception E'FALHOU (P2) %: cabeçalho diferente\n%\n%', status, a, n;
    end if;
    if (v_ret->>'numero') is distinct from (select numero::text from ordens_servico where id = novo)
       or (v_ret->>'numero_orcamento') is distinct from (select numero_orcamento::text from ordens_servico where id = novo)
       or (status = 'orcamento') <> ((v_ret->>'numero') is null) then
      raise exception 'FALHOU (P3) %: número devolvido errado: %', status, v_ret;
    end if;
    select jsonb_agg(to_jsonb(i) - array['id','ordem_servico_id'] order by i.descricao) into a
      from ordens_servico_itens i where ordem_servico_id = antigo;
    select jsonb_agg(to_jsonb(i) - array['id','ordem_servico_id'] order by i.descricao) into n
      from ordens_servico_itens i where ordem_servico_id = novo;
    if a is distinct from n then
      raise exception E'FALHOU (P4) %: itens diferentes\n%\n%', status, a, n;
    end if;
    -- Movimentos: mesmos motivo, referência (com o número de cada um), peça,
    -- quantidade, depósito e loja.
    select jsonb_agg(to_jsonb(m) - array['id','criado_em','referencia'] order by m.peca_id) into a
      from estoque_movimentos m where referencia = ref_antigo and loja_id = loja;
    select jsonb_agg(to_jsonb(m) - array['id','criado_em','referencia'] order by m.peca_id) into n
      from estoque_movimentos m
     where loja_id = loja
       and referencia = (select nome_documento_ordem(o.status, o.numero, o.numero_orcamento, o.tipo)
                           from ordens_servico o where o.id = novo);
    if a is distinct from n then
      raise exception E'FALHOU (P5) %: movimentos diferentes\n%\n%', status, a, n;
    end if;
    -- Auditoria: a ordem tem o "criar" e os itens também, com quem fez.
    if not exists (select 1 from auditoria where registro_id = novo and acao = 'criar' and operador_id = o_os::uuid)
       or (select count(*) from auditoria au join ordens_servico_itens i on i.id = au.registro_id
            where i.ordem_servico_id = novo and au.acao = 'criar'
              -- o custo à parte (0118) audita com o mesmo id do item
              and au.tabela = 'ordens_servico_itens') <> 4 then
      raise exception 'FALHOU (P6) %: auditoria incompleta', status;
    end if;
  end loop;
end;
$$;

-- ===================================================================
-- 2. Erro no meio: nem OS sem item nem baixa sem OS
-- ===================================================================
do $$
declare
  o_os text := '13261111-0000-0000-0000-000000000001';
  antes text := t1326_contagem();
  itens jsonb;
  caso text;
  v_codigo text;
  v_msg text;
begin
  -- A ordem em que as coisas quebram: no item (preço negativo, desconto com o
  -- motivo em branco) e na baixa (sem depósito ativo).
  foreach caso in array array['preco', 'desconto', 'deposito'] loop
    itens := pg_temp.itens();
    if caso = 'preco' then
      itens := jsonb_set(itens, '{3,preco_unitario}', '-1');
    elsif caso = 'desconto' then
      itens := jsonb_set(itens, '{1,desconto}', '5') #- '{1,desconto_motivo}';
      itens := jsonb_set(itens, '{1,desconto_motivo}', '""');
    else
      update depositos set ativo = false where id = '13264444-0000-0000-0000-000000000001';
    end if;
    v_codigo := null;
    begin
      perform pg_temp.como(o_os);
      perform criar_ordem(pg_temp.cab(), itens);
      reset role;
    exception when others then
      get stacked diagnostics v_codigo = returned_sqlstate, v_msg = message_text;
    end;
    if v_codigo is null then
      raise exception 'FALHOU (P7) %: passou quando devia falhar', caso;
    end if;
    if (caso = 'preco' and v_msg not like '%ck_ordens_servico_itens_preco%')
       or (caso = 'desconto' and v_codigo <> 'SKDES')
       or (caso = 'deposito' and v_msg not like 'Nenhum depósito ativo%') then
      raise exception 'FALHOU (P8) %: recusou pelo motivo errado: % %', caso, v_codigo, v_msg;
    end if;
    if t1326_contagem() <> antes then
      raise exception 'FALHOU (P9) %: sobrou coisa: % -> %', caso, antes, t1326_contagem();
    end if;
    update depositos set ativo = true where id = '13264444-0000-0000-0000-000000000001';
  end loop;

  -- Quem não tem o módulo OS não cria.
  v_codigo := null;
  begin
    perform pg_temp.como('13261111-0000-0000-0000-000000000002');
    perform criar_ordem(pg_temp.cab(), pg_temp.itens());
    reset role;
  exception when others then
    get stacked diagnostics v_codigo = returned_sqlstate, v_msg = message_text;
  end;
  if v_codigo is distinct from '42501' or t1326_contagem() <> antes then
    raise exception 'FALHOU (P10): só Caixa criou ou recusou errado: % %', v_codigo, v_msg;
  end if;
end;
$$;

-- ===================================================================
-- 3. Repetir depois de "sem resposta": a mesma chave não grava de novo
-- ===================================================================
do $$
declare
  o_os text := '13261111-0000-0000-0000-000000000001';
  c jsonb := pg_temp.cab();
  antes text;
  v_codigo text;
  v_msg text;
  v_doc text;
begin
  perform pg_temp.como(o_os);
  perform criar_ordem(c, pg_temp.itens());
  reset role;
  antes := t1326_contagem();
  select 'OS ' || numero into v_doc from ordens_servico where id = (c->>'id')::uuid;
  begin
    perform pg_temp.como(o_os);
    perform criar_ordem(c, pg_temp.itens());
    reset role;
  exception when others then
    get stacked diagnostics v_codigo = returned_sqlstate, v_msg = message_text;
  end;
  if v_codigo is distinct from 'SKJAG' or v_msg not like '%' || v_doc || '%' then
    raise exception 'FALHOU (P11): a repetição devia recusar dizendo a % (veio % %)', v_doc, v_codigo, v_msg;
  end if;
  if t1326_contagem() <> antes then
    raise exception 'FALHOU (P12): a repetição gravou: % -> %', antes, t1326_contagem();
  end if;
  -- Venda de balcão: a frase manda faturar pela lista.
  c := pg_temp.cab('concluida', 'venda_balcao');
  perform pg_temp.como(o_os);
  perform criar_ordem(c, pg_temp.itens());
  reset role;
  begin
    perform pg_temp.como(o_os);
    perform criar_ordem(c, pg_temp.itens());
    reset role;
  exception when others then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg not like 'A Venda %Vendas de balcão%fature por lá%' then
    raise exception 'FALHOU (P13): frase da venda repetida: %', v_msg;
  end if;
end;
$$;

-- Dois computadores (clique duplo que escapou) com a mesma chave, juntos.
do $$
declare
  o_os text := '13261111-0000-0000-0000-000000000001';
  c jsonb := pg_temp.cab();
  chamada text;
  url text := 'dbname=' || current_database() || ' host=127.0.0.1 port=5432 user=postgres password=postgres';
  antes int;
  erro text := '';
  passou int := 0;
begin
  chamada := format('select criar_ordem(%L::jsonb, %L::jsonb)::text', c, pg_temp.itens());
  perform dblink_connect('a', url);
  perform dblink_connect('b', url);
  perform dblink_exec('a', format('set request.jwt.claim.sub = %L', o_os));
  perform dblink_exec('b', format('set request.jwt.claim.sub = %L', o_os));
  perform dblink_exec('a', 'set role authenticated');
  perform dblink_exec('b', 'set role authenticated');
  perform dblink_exec('a', 'begin');
  select count(*) into antes from ordens_servico where loja_id = '13260000-0000-0000-0000-00000000000a';
  perform * from dblink('a', chamada) as t(x text);
  perform dblink_send_query('b', chamada);
  perform pg_sleep(0.5);
  if dblink_is_busy('b') <> 1 then
    raise exception 'FALHOU (P14): o segundo computador não esperou o primeiro';
  end if;
  perform dblink_exec('a', 'commit');
  begin
    perform * from dblink_get_result('b') as t(x text);
  exception when others then
    erro := sqlerrm;
  end;
  perform dblink_disconnect('a');
  perform dblink_disconnect('b');
  if erro not like '%já tinha sido gravad%' then
    raise exception 'FALHOU (P15): o segundo devia receber "já tinha sido gravada": %', erro;
  end if;
  if (select count(*) from ordens_servico where loja_id = '13260000-0000-0000-0000-00000000000a') <> antes + 1 then
    raise exception 'FALHOU (P16): devia ter gravado uma só';
  end if;
end;
$$;

-- ===================================================================
-- 4. 20 OS seguidas: saldo = soma dos movimentos
-- ===================================================================
do $$
declare
  o_os text := '13261111-0000-0000-0000-000000000001';
  p1 uuid := '13265555-0000-0000-0000-000000000001';
  antes numeric;
  depois numeric;
  soma numeric;
  n int;
begin
  -- A view de saldo só responde a quem está logado.
  perform set_config('request.jwt.claim.sub', o_os, false);
  select saldo into antes from estoque_saldos
   where peca_id = p1 and loja_id = '13260000-0000-0000-0000-00000000000a';
  for n in 1..20 loop
    perform pg_temp.como(o_os);
    perform criar_ordem(pg_temp.cab(), pg_temp.itens());
    reset role;
  end loop;
  select saldo into depois from estoque_saldos
   where peca_id = p1 and loja_id = '13260000-0000-0000-0000-00000000000a';
  select sum(case when tipo = 'saida' then -quantidade else quantidade end) into soma
    from estoque_movimentos where peca_id = p1 and loja_id = '13260000-0000-0000-0000-00000000000a';
  if depois <> soma or antes - depois <> 40 then
    raise exception 'FALHOU (P17): saldo % (antes %), soma dos movimentos %', depois, antes, soma;
  end if;
  if exists (
    select 1 from ordens_servico o
     where o.loja_id = '13260000-0000-0000-0000-00000000000a'
       and not exists (select 1 from ordens_servico_itens i where i.ordem_servico_id = o.id)
  ) then
    raise exception 'FALHOU (P18): há OS sem item';
  end if;
  if exists (select numero from ordens_servico where loja_id = '13260000-0000-0000-0000-00000000000a'
              and numero is not null group by numero having count(*) > 1) then
    raise exception 'FALHOU (P19): número repetido';
  end if;
end;
$$;

select 'TODAS AS CHECAGENS PASSARAM';
