-- Sakura System — AutoCenter Edition
-- TESTE do CONJUNTO das travas da OS (0101, 0107, 0108, 0113 a 0120): cada uma
-- passa sozinha; aqui é o que acontece com todas ligadas, pelos caminhos do
-- programa, como conta de API. NÃO é migration e nunca roda no Supabase de
-- verdade: grava dado de teste numa transação desfeita no fim.
--
-- Como rodar: `npm run test:sql -- testar-conjunto-da-os`.

\set ON_ERROR_STOP 1
begin;

-- Roda um comando como conta de API e FICA gravado se passar. 'ok', 'nada'
-- (zero linha: recusa calada da RLS) ou a recusa.
create function pg_temp.tenta(p_quem uuid, p_sql text) returns text language plpgsql as $$
declare v_linhas bigint; v_res text;
begin
  begin
    perform set_config('request.jwt.claim.sub', p_quem::text, true);
    set local role authenticated;
    execute p_sql;
    get diagnostics v_linhas = row_count;
    v_res := case when v_linhas = 0 then 'nada' else 'ok' end;
  exception when others then
    v_res := 'recusa: ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return v_res;
end $$;

create function pg_temp.espera(p_caso text, p_obtido text, p_padrao text default 'ok') returns void language plpgsql as $$
begin
  if p_obtido is null or p_obtido not like p_padrao then
    raise exception 'FALHOU (%): esperava "%", veio "%"', p_caso, p_padrao, p_obtido;
  end if;
end $$;

-- Os operadores: admin (o dono); comum (só OS); caixa (OS + faturar); custo (OS +
-- faturar + ver custo + liberar).
create function pg_temp.quem(p text) returns uuid language sql as $$
  select ('1c001111-0000-0000-0000-00000000000' ||
          case p when 'adm' then 1 when 'comum' then 2 when 'fatura' then 3 else 4 end)::uuid
$$;

-- A ordem como o programa manda pro criar_ordem.
create function pg_temp.criar(p_quem text, p_status text, p_tipo text, p_itens jsonb, p_id uuid) returns text
language plpgsql as $$
begin
  return pg_temp.tenta(pg_temp.quem(p_quem), format('select criar_ordem(%L, %L)',
    jsonb_build_object('id', p_id, 'loja_id', '1c000000-0000-0000-0000-00000000000a',
      'cliente_id', '1c002222-0000-0000-0000-000000000001', 'status', p_status, 'tipo', p_tipo,
      'veiculo_id', case when p_tipo = 'os' then '1c003333-0000-0000-0000-000000000001' end,
      'km_entrada', case when p_tipo = 'os' then 1100 end,
      'validade', case when p_status = 'orcamento' then '2027-01-31' end,
      'criado_por_id', pg_temp.quem(p_quem), 'atualizado_por_id', pg_temp.quem(p_quem)),
    p_itens));
end $$;

create function pg_temp.avulsa(p_desc text, p_preco numeric, p_custo numeric default null) returns jsonb
language sql as $$
  select jsonb_build_object('tipo', 'peca', 'peca_id', null, 'servico_id', null, 'tecnico_id', null,
    'descricao', p_desc, 'quantidade', 1, 'preco_unitario', p_preco, 'desconto', 0, 'custo_unitario', p_custo)
$$;

create function pg_temp.brinde(p_desc text) returns jsonb language sql as $$
  select pg_temp.avulsa(p_desc, 0) || '{"tipo": "servico"}'
$$;

create function pg_temp.cadastrada(p_preco numeric) returns jsonb language sql as $$
  select jsonb_build_object('tipo', 'peca', 'peca_id', '1c005555-0000-0000-0000-000000000001',
    'descricao', 'Peça do cadastro', 'quantidade', 1, 'preco_unitario', p_preco, 'desconto', 0)
$$;

create function pg_temp.total(p_os uuid) returns numeric language sql as
  $$ select coalesce(sum(quantidade * preco_unitario - desconto), 0) from ordens_servico_itens where ordem_servico_id = p_os $$;

create function pg_temp.faturar(p_quem text, p_os uuid, p_receber date default null) returns text language sql as $$
  select pg_temp.tenta(pg_temp.quem(p_quem), format(
    'select faturar_ordem(%L, %L, %L, %s, current_date, ''Pix'', null)', p_os,
    jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', pg_temp.total(p_os))), p_receber, pg_temp.total(p_os)))
$$;

create function pg_temp.marcar(p_quem text, p_os uuid) returns text language sql as $$
  select pg_temp.tenta(pg_temp.quem(p_quem), format(
    'select marcar_ordem_faturada(%L, ''Pix'', 1, %s, %L)', p_os, pg_temp.total(p_os), pg_temp.quem(p_quem)))
$$;

create function pg_temp.status(p_os uuid) returns text language sql as
  $$ select coalesce((select status from ordens_servico where id = p_os), 'não existe') $$;
create function pg_temp.status_set(p_quem text, p_os uuid, p_status text) returns text language sql as $$
  select pg_temp.tenta(pg_temp.quem(p_quem),
    format('update ordens_servico set status = %L where id = %L', p_status, p_os))
$$;
create function pg_temp.liberar(p_quem text, p_os uuid) returns text language sql as $$
  select pg_temp.tenta(pg_temp.quem(p_quem), format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, ''item_zerado'', ''cortesia'') on conflict (ordem_id, regra) do nothing', p_os))
$$;
create function pg_temp.item(p_os uuid, p_desc text) returns uuid language sql as
  $$ select id from ordens_servico_itens where ordem_servico_id = p_os and descricao = p_desc $$;
create function pg_temp.custo(p_item uuid) returns numeric language sql as
  $$ select custo_unitario from ordens_servico_itens_custos where item_id = p_item $$;
create function pg_temp.custos_soltos() returns bigint language sql as
  $$ select count(*) from ordens_servico_itens_custos c where not exists (select 1 from ordens_servico_itens i where i.id = c.item_id) $$;
create function pg_temp.lancamentos(p_os uuid) returns bigint language sql as
  $$ select (select count(*) from caixa_movimentos where ordem_servico_id = p_os)
          + (select count(*) from contas_receber where ordem_servico_id = p_os) $$;
create function pg_temp.saidas() returns bigint language sql as
  $$ select count(*) from estoque_movimentos where loja_id = '1c000000-0000-0000-0000-00000000000a' and tipo = 'saida' $$;

do $$
declare
  loja uuid := '1c000000-0000-0000-0000-00000000000a';
  peca uuid := '1c005555-0000-0000-0000-000000000001';
begin
  insert into lojas (id, nome, cidade, uf) values (loja, 'Loja (teste conjunto)', 'Cidade', 'SP');
  insert into auth.users (id) select pg_temp.quem(q) from unnest(array['adm','comum','fatura','custo']) q;
  insert into operadores (id, usuario, nome, admin, permissoes, permissoes_finas, ativo)
    select pg_temp.quem(q), 't_conj_' || q, 'Operador ' || q, q = 'adm', array['painel','ordens_servico','estoque'],
           case q when 'fatura' then array['os_faturar']
                  when 'custo' then array['os_faturar','ver_custo','liberar_conferencia']
                  else '{}'::text[] end, true
      from unnest(array['adm','comum','fatura','custo']) q;
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id)
    select pg_temp.quem(q), loja from unnest(array['adm','comum','fatura','custo']) q;
  update operadores set dono = true where id = pg_temp.quem('adm');  -- só o dono apaga OS (0115)
  insert into clientes (id, nome, tipo_pessoa) values ('1c002222-0000-0000-0000-000000000001', 'Cliente de Teste', 'fisica');
  insert into veiculos (id, cliente_id, placa, km_atual)
    values ('1c003333-0000-0000-0000-000000000001', '1c002222-0000-0000-0000-000000000001', 'TST1C00', 1000);
  insert into depositos (id, loja_id, nome, ativo) values ('1c004444-0000-0000-0000-000000000001', loja, 'Depósito de teste', true);
  insert into pecas (id, descricao) values (peca, 'Peça do cadastro');
  insert into estoque_movimentos (peca_id, deposito_id, tipo, quantidade, motivo, loja_id)
    values (peca, '1c004444-0000-0000-0000-000000000001', 'entrada', 100, 'compra', loja);
end $$;

-- ===================================================================
-- 1. criar_ordem (0114) + custo à parte (0118)
-- ===================================================================
do $$
declare
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid();
begin
  perform pg_temp.espera('1a quem vê cria com custo',
    pg_temp.criar('custo', 'em_andamento', 'os', jsonb_build_array(pg_temp.avulsa('A', 20, 9)), o1));
  perform pg_temp.espera('1b o custo foi pra tabela à parte', pg_temp.custo(pg_temp.item(o1, 'A'))::text, '9.00');
  perform pg_temp.espera('1c a linha ficou vazia',
    (select coalesce(custo_unitario::text, 'vazio') from ordens_servico_itens where ordem_servico_id = o1), 'vazio');
  perform pg_temp.espera('1d quem não vê não lê',
    pg_temp.tenta(pg_temp.quem('comum'), format('select custo_dos_itens(array[%L]::uuid[])', o1)), 'recusa:%');
  perform pg_temp.espera('1e quem vê lê',
    pg_temp.tenta(pg_temp.quem('custo'), format('select custo_dos_itens(array[%L]::uuid[])', o1)));
  perform pg_temp.espera('1f quem não vê cria avulsa (custo vazio)',
    pg_temp.criar('comum', 'em_andamento', 'os', jsonb_build_array(pg_temp.avulsa('B', 20)), o2));
  perform pg_temp.espera('1g sem custo não grava linha', coalesce(pg_temp.custo(pg_temp.item(o2, 'B'))::text, 'vazio'), 'vazio');
  -- pela API dá pra digitar o custo sem poder ler (é só entrada)
  perform pg_temp.espera('1h', pg_temp.criar('comum', 'orcamento', 'os', jsonb_build_array(pg_temp.avulsa('C', 20, 7)), o3));
  perform pg_temp.espera('1i', pg_temp.custo(pg_temp.item(o3, 'C'))::text, '7.00');
  -- 0115: o desfazer do programa 0.9.69 leva o custo junto, sem erro
  perform pg_temp.espera('1j0 criada pela função nova não se desfaz',
    pg_temp.tenta(pg_temp.quem('comum'), format('delete from ordens_servico where id = %L', o3)), 'nada');
  o3 := gen_random_uuid();
  perform pg_temp.espera('1j1 cabeçalho do programa antigo', pg_temp.tenta(pg_temp.quem('comum'), format(
    'insert into ordens_servico (id, loja_id, cliente_id, status, tipo, validade, criado_por_id, atualizado_por_id)
     values (%L, ''1c000000-0000-0000-0000-00000000000a'', ''1c002222-0000-0000-0000-000000000001'', ''orcamento'', ''os'', ''2027-01-31'', %L, %L)',
    o3, pg_temp.quem('comum'), pg_temp.quem('comum'))));
  perform pg_temp.espera('1j2 itens do programa antigo', pg_temp.tenta(pg_temp.quem('comum'), format(
    'insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, custo_unitario)
     values (%L, ''peca'', ''C'', 1, 20, 7)', o3)));
  perform pg_temp.espera('1j desfazer orçamento com custo',
    pg_temp.tenta(pg_temp.quem('comum'), format('delete from ordens_servico where id = %L', o3)));
  perform pg_temp.espera('1k sem custo solto', pg_temp.custos_soltos()::text, '0');
  -- o dono apaga OS aberta com custo à parte (cascata x gatilhos x chave adiada)
  perform pg_temp.espera('1l o dono apaga OS com custo',
    pg_temp.tenta(pg_temp.quem('adm'), format('delete from ordens_servico where id = %L', o1)));
  set constraints all immediate;
  perform pg_temp.espera('1m custos e itens foram', (pg_temp.custos_soltos() || '/' ||
    (select count(*) from ordens_servico_itens where ordem_servico_id = o1))::text, '0/0');
  set constraints all deferred;
  perform pg_temp.espera('1n a auditoria do custo registrou a saída',
    (select count(*)::text from auditoria where tabela = 'ordens_servico_itens_custos' and acao = 'excluir'), '2');
end $$;

-- ===================================================================
-- 2. Venda de balcão: faturar e receber (0113), com e sem faturar
-- ===================================================================
do $$
declare
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid();
  o4 uuid := gen_random_uuid(); o5 uuid; n bigint := pg_temp.saidas();
  itens jsonb := jsonb_build_array(pg_temp.cadastrada(50));
begin
  perform pg_temp.espera('2a sem a permissão não nasce venda',
    pg_temp.criar('comum', 'concluida', 'venda_balcao', itens, o1), 'recusa: %Faturar e receber%');
  perform pg_temp.espera('2b não sobrou nada', (pg_temp.status(o1) || '/' || (pg_temp.saidas() - n)), 'não existe/0');
  perform pg_temp.espera('2c sem a permissão guarda orçamento de balcão',
    pg_temp.criar('comum', 'orcamento', 'venda_balcao', itens, o2));
  perform pg_temp.espera('2d sem a permissão não aprova o de balcão',
    pg_temp.tenta(pg_temp.quem('comum'), format('select aprovar_orcamento(%L, ''x'', %L)', o2, pg_temp.quem('comum'))),
    'recusa: %Faturar e receber%');
  -- virar venda pelo programa: aprova, conclui, fatura
  perform pg_temp.espera('2e com a permissão aprova',
    pg_temp.tenta(pg_temp.quem('fatura'), format('select aprovar_orcamento(%L, ''Venda de balcão'', %L)', o2, pg_temp.quem('fatura'))));
  perform pg_temp.espera('2f conclui', pg_temp.status_set('fatura', o2, 'concluida'));
  perform pg_temp.espera('2g fatura', pg_temp.faturar('fatura', o2));
  perform pg_temp.espera('2h', pg_temp.status(o2) || '/' || pg_temp.lancamentos(o2), 'faturada/1');
  -- nasce sem faturar (caixinha desmarcada); quem não tem a permissão não fatura
  perform pg_temp.espera('2i venda sem faturar', pg_temp.criar('fatura', 'concluida', 'venda_balcao', itens, o3));
  perform pg_temp.espera('2j', pg_temp.faturar('comum', o3), 'recusa: %Faturar e receber%');
  perform pg_temp.espera('2k', pg_temp.status(o3) || '/' || pg_temp.lancamentos(o3), 'concluida/0');
  perform pg_temp.espera('2l receber depois', pg_temp.faturar('fatura', o3, current_date + 30));
  perform pg_temp.espera('2m', pg_temp.status(o3) || '/' || pg_temp.lancamentos(o3), 'faturada/1');
  -- o 0.9.69: cabeçalho, itens e baixa soltos; o desfazer apaga enquanto não houve baixa
  perform pg_temp.espera('2n cabeçalho do programa antigo', pg_temp.tenta(pg_temp.quem('fatura'), format(
    'insert into ordens_servico (id, loja_id, cliente_id, status, tipo, criado_por_id, atualizado_por_id)
     values (%L, ''1c000000-0000-0000-0000-00000000000a'', ''1c002222-0000-0000-0000-000000000001'', ''concluida'', ''venda_balcao'', %L, %L)',
    o4, pg_temp.quem('fatura'), pg_temp.quem('fatura'))));
  perform pg_temp.espera('2o itens do programa antigo', pg_temp.tenta(pg_temp.quem('fatura'), format(
    'insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, custo_unitario)
     values (%L, ''peca'', ''D'', 1, 10, 4)', o4)));
  perform pg_temp.espera('2p desfazer', pg_temp.tenta(pg_temp.quem('fatura'), format('delete from ordens_servico where id = %L', o4)));
  perform pg_temp.espera('2q sumiu tudo', pg_temp.status(o4) || '/' || pg_temp.custos_soltos(), 'não existe/0');
  -- com a baixa feita, o desfazer não apaga
  o5 := gen_random_uuid();
  perform pg_temp.criar('fatura', 'concluida', 'venda_balcao', itens, o5);
  perform pg_temp.espera('2r com baixa não apaga',
    pg_temp.tenta(pg_temp.quem('fatura'), format('delete from ordens_servico where id = %L', o5)), 'nada');
end $$;

-- ===================================================================
-- 3. Item a R$ 0 e liberação (0101, 0108, 0121) + faturar (0113, 0116)
-- ===================================================================
do $$
declare
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid();
  trava constant text := 'recusa: trava_conferencia:item_zerado';
begin
  perform pg_temp.criar('comum', 'em_andamento', 'os', jsonb_build_array(pg_temp.brinde('Z'), pg_temp.avulsa('P', 40, 5)), o1);
  perform pg_temp.espera('3a conclui com zero', pg_temp.status_set('comum', o1, 'concluida'), trava);
  perform pg_temp.espera('3b libera', pg_temp.liberar('custo', o1));
  perform pg_temp.espera('3c conclui', pg_temp.status_set('comum', o1, 'concluida'));
  perform pg_temp.espera('3d update direto', pg_temp.status_set('adm', o1, 'faturada'), 'recusa: %Faturar e receber%');
  perform pg_temp.espera('3e zero novo', pg_temp.tenta(pg_temp.quem('comum'), format(
    'select adicionar_itens_ordem(%L, %L, %L)', o1, jsonb_build_array(pg_temp.brinde('Z2')), pg_temp.quem('comum'))));
  perform pg_temp.espera('3f faturar_ordem com zero novo', pg_temp.faturar('fatura', o1), trava);
  perform pg_temp.espera('3g marcar com zero novo', pg_temp.marcar('fatura', o1), 'recusa: permission denied%');
  perform pg_temp.espera('3h libera de novo', pg_temp.liberar('custo', o1));
  perform pg_temp.espera('3i sem a permissão', pg_temp.faturar('comum', o1), 'recusa: %Faturar e receber%');
  perform pg_temp.espera('3j marcar sem a permissão', pg_temp.marcar('comum', o1), 'recusa: permission denied%');
  perform pg_temp.espera('3k nada lançado', pg_temp.status(o1) || '/' || pg_temp.lancamentos(o1), 'concluida/0');
  perform pg_temp.espera('3l faturar_ordem', pg_temp.faturar('fatura', o1));
  perform pg_temp.espera('3m', pg_temp.status(o1) || '/' || pg_temp.lancamentos(o1), 'faturada/1');
  perform pg_temp.espera('3n admin não desfatura', pg_temp.status_set('adm', o1, 'concluida'), 'recusa: %já foi faturada%');
  perform pg_temp.espera('3o nem o dono apaga faturada',
    pg_temp.tenta(pg_temp.quem('adm'), format('delete from ordens_servico where id = %L', o1)), 'nada');
  perform pg_temp.criar('comum', 'em_andamento', 'os', jsonb_build_array(pg_temp.avulsa('Q', 30)), o2);
  perform pg_temp.status_set('comum', o2, 'concluida');
  -- a função antiga não fatura mais pela API (0116): nada lançado, e a de hoje sim
  perform pg_temp.espera('3p marcar_ordem_faturada', pg_temp.marcar('fatura', o2), 'recusa: permission denied%');
  perform pg_temp.espera('3q', pg_temp.status(o2) || '/' || pg_temp.lancamentos(o2), 'concluida/0');
  perform pg_temp.espera('3q2', pg_temp.faturar('fatura', o2));
  -- criar já concluída com item zero: nasce, mas não fatura
  perform pg_temp.espera('3r nasce concluída', pg_temp.criar('fatura', 'concluida', 'os', jsonb_build_array(pg_temp.brinde('Z')), o3));
  perform pg_temp.espera('3s', pg_temp.faturar('fatura', o3), trava);
end $$;

-- ===================================================================
-- 4. OS faturada: corrigir e trocar mantêm o custo (0118) e passam na 0116
-- ===================================================================
create function pg_temp.lista(p_os uuid, p_extra jsonb default '[]') returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id,
    'tecnico_id', tecnico_id, 'descricao', descricao, 'quantidade', quantidade,
    'preco_unitario', preco_unitario, 'desconto', desconto, 'custo_unitario', null) order by descricao) || p_extra
    from ordens_servico_itens where ordem_servico_id = p_os
$$;
do $$
declare
  o1 uuid := gen_random_uuid(); a uuid; l jsonb;
begin
  perform pg_temp.criar('custo', 'em_andamento', 'os', jsonb_build_array(pg_temp.avulsa('A', 100, 9)), o1);
  perform pg_temp.status_set('adm', o1, 'concluida');
  perform pg_temp.espera('4a', pg_temp.faturar('fatura', o1));
  a := pg_temp.item(o1, 'A');
  perform pg_temp.espera('4b custo por update direto na faturada', pg_temp.tenta(pg_temp.quem('adm'),
    format('update ordens_servico_itens set custo_unitario = 1 where id = %L', a)), 'recusa: %já foi faturada%');
  perform pg_temp.espera('4c o custo não mudou', pg_temp.custo(a)::text, '9.00');
  perform pg_temp.tenta(pg_temp.quem('custo'), format('select limpar_custo_do_item(%L)', a));
  perform pg_temp.espera('4d limpar na faturada não apaga', coalesce(pg_temp.custo(a)::text, 'vazio'), '9.00');
  perform pg_temp.espera('4e corrigir (total sobe 10)', pg_temp.tenta(pg_temp.quem('adm'), format(
    'select corrigir_os_faturada(%L, %L, ''faltou um item'', current_date, 100, ''pago_agora'', ''pix'', null, gen_random_uuid(), false, %L)',
    o1, pg_temp.lista(o1, jsonb_build_array(pg_temp.avulsa('Extra', 10, 2) - 'custo_unitario' || '{"tipo":"servico","custo_unitario":null}')),
    pg_temp.quem('adm'))));
  perform pg_temp.espera('4f custo mantido na correção', pg_temp.custo(a)::text, '9.00');
  perform pg_temp.espera('4g trocar', pg_temp.tenta(pg_temp.quem('adm'), format(
    'select trocar_itens_os_faturada(%L, %L, ''troca'', current_date, false, %L)', o1, pg_temp.lista(o1), pg_temp.quem('adm'))));
  perform pg_temp.espera('4h custo mantido na troca', pg_temp.custo(a)::text, '9.00');
  select jsonb_agg(case when e->>'descricao' = 'A' then e || '{"custo_unitario": 11}' else e end)
    into l from jsonb_array_elements(pg_temp.lista(o1)) e;
  perform pg_temp.espera('4i', pg_temp.tenta(pg_temp.quem('adm'), format(
    'select trocar_itens_os_faturada(%L, %L, ''troca'', current_date, false, %L)', o1, l, pg_temp.quem('adm'))));
  perform pg_temp.espera('4j custo novo na troca', pg_temp.custo(a)::text, '11.00');
end $$;

-- ===================================================================
-- 5. Orçamento: aprovar, recusar, reabrir (0116 x 0118)
-- ===================================================================
do $$
declare
  o1 uuid := gen_random_uuid(); a uuid;
begin
  perform pg_temp.criar('custo', 'orcamento', 'os', jsonb_build_array(pg_temp.avulsa('A', 60, 9)), o1);
  a := pg_temp.item(o1, 'A');
  perform pg_temp.espera('5a recusa', pg_temp.status_set('comum', o1, 'recusado'));
  perform pg_temp.espera('5b custo por update no recusado', pg_temp.tenta(pg_temp.quem('adm'),
    format('update ordens_servico_itens set custo_unitario = 1 where id = %L', a)), 'recusa: %recusado%');
  perform pg_temp.tenta(pg_temp.quem('custo'), format('select limpar_custo_do_item(%L)', a));
  perform pg_temp.espera('5c limpar no recusado não apaga', coalesce(pg_temp.custo(a)::text, 'vazio'), '9.00');
  perform pg_temp.espera('5d reabre', pg_temp.tenta(pg_temp.quem('comum'), format(
    'select reabrir_orcamento(%L, ''voltou'', current_date + 10, %L)', o1, pg_temp.quem('comum'))));
  perform pg_temp.espera('5e aprova', pg_temp.tenta(pg_temp.quem('comum'), format(
    'select aprovar_orcamento(%L, ''cliente'', %L)', o1, pg_temp.quem('comum'))));
  perform pg_temp.espera('5f', pg_temp.status(o1) || '/' || pg_temp.custo(a), 'em_andamento/9.00');
  perform pg_temp.espera('5g não volta a orçamento', pg_temp.status_set('adm', o1, 'orcamento'), 'recusa:%');
  -- com nota emitida o custo também não se apaga
  insert into notas_fiscais_arquivos (loja_id, ordem_servico_id, tipo, competencia, nome_arquivo, storage_path, status)
    values ('1c000000-0000-0000-0000-00000000000a', o1, 'nfse', date_trunc('month', current_date), 'n.xml', 'teste/n.xml', 'autorizado');
  perform pg_temp.tenta(pg_temp.quem('custo'), format('select limpar_custo_do_item(%L)', a));
  perform pg_temp.espera('5h limpar com nota não apaga', coalesce(pg_temp.custo(a)::text, 'vazio'), '9.00');
  delete from notas_fiscais_arquivos where ordem_servico_id = o1;
  perform pg_temp.espera('5i sem nota, quem vê apaga', pg_temp.tenta(pg_temp.quem('custo'), format('select limpar_custo_do_item(%L)', a)));
  perform pg_temp.espera('5j', coalesce(pg_temp.custo(a)::text, 'vazio'), 'vazio');
end $$;

-- ===================================================================
-- 6. Ligar a peça avulsa ao cadastro e juntar peças
-- ===================================================================
do $$
declare
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid(); a uuid; nova uuid; b uuid;
begin
  perform pg_temp.criar('comum', 'em_andamento', 'os', jsonb_build_array(pg_temp.avulsa('Ligar', 0, 6)), o1);
  a := pg_temp.item(o1, 'Ligar');
  insert into pecas (descricao) values ('Ligar') returning id into nova;
  perform pg_temp.espera('6b liga a avulsa ao cadastro', pg_temp.tenta(pg_temp.quem('comum'), format(
    'select cadastrar_peca_do_item(%L, %L, %L)', a, nova, pg_temp.quem('comum'))));
  perform pg_temp.espera('6c o custo foi pro cadastro novo (quem não vê)',
    coalesce((select preco_custo::text from pecas_custos where peca_id = nova), 'vazio'), '6%');
  -- juntar duas fichas da mesma peça não é trocar a peça: a liberação fica
  perform pg_temp.espera('6a libera já ligada', pg_temp.liberar('custo', o1));
  insert into pecas (descricao) values ('Ligar (repetida)') returning id into b;
  perform pg_temp.espera('6d juntar', pg_temp.tenta(pg_temp.quem('adm'), format('select juntar_pecas(%L, %L)', b, nova)));
  perform pg_temp.espera('6e conclui com a liberação de antes', pg_temp.status_set('comum', o1, 'concluida'));
  perform pg_temp.espera('6f e fatura', pg_temp.faturar('fatura', o1));
  perform pg_temp.espera('6g custo do item continua', pg_temp.custo(a)::text, '6.00');
  -- trocar por outra peça que existe continua vencendo a liberação
  insert into pecas (descricao) values ('Outra') returning id into nova;
  perform pg_temp.criar('comum', 'em_andamento', 'os', jsonb_build_array(pg_temp.cadastrada(0)), o3);
  perform pg_temp.liberar('custo', o3);
  update ordens_servico_itens set peca_id = nova where ordem_servico_id = o3;
  perform pg_temp.espera('6x outra peça vence',
    pg_temp.status_set('comum', o3, 'concluida'), 'recusa: trava_conferencia:item_zerado');
  -- já faturada: juntar passa pela 0116
  insert into pecas (descricao) values ('Terceira') returning id into nova;
  perform pg_temp.espera('6h juntar com item faturado',
    pg_temp.tenta(pg_temp.quem('adm'), format('select juntar_pecas(%L, %L)', nova, b)));
  -- o dono apaga OS com liberação e itens com custo
  perform pg_temp.criar('comum', 'em_andamento', 'os', jsonb_build_array(pg_temp.brinde('Z')), o2);
  perform pg_temp.liberar('custo', o2);
  perform pg_temp.espera('6i apaga com liberação',
    pg_temp.tenta(pg_temp.quem('adm'), format('delete from ordens_servico where id = %L', o2)));
  set constraints all immediate;
  perform pg_temp.espera('6j', pg_temp.custos_soltos()::text, '0');
end $$;

-- ===================================================================
-- 7. Custo do cadastro (0120) com as outras: lançar, ligar e a conta do lucro
-- ===================================================================
do $$
declare
  o1 uuid := gen_random_uuid(); a uuid; peca uuid := '1c005555-0000-0000-0000-000000000001'; velha uuid;
begin
  set constraints all deferred;  -- a parte 6 deixou imediato; no programa é adiado
  update pecas set preco_custo = 30 where id = peca;
  perform pg_temp.espera('7a quem não vê não lê o custo do cadastro',
    pg_temp.tenta(pg_temp.quem('comum'), 'select 1 / count(preco_custo) from pecas'), 'recusa: division by zero%');
  perform pg_temp.espera('7a2 cria', pg_temp.criar('comum', 'em_andamento', 'os',
    jsonb_build_array(pg_temp.cadastrada(100), pg_temp.avulsa('Ligar 7', 50, 8)), o1));
  a := pg_temp.item(o1, 'Ligar 7');
  -- ligar a avulsa a uma ficha que JÁ tem custo não troca o custo da ficha
  insert into pecas (descricao, preco_custo) values ('Ficha com custo', 40) returning id into velha;
  perform pg_temp.espera('7b liga', pg_temp.tenta(pg_temp.quem('comum'), format(
    'select cadastrar_peca_do_item(%L, %L, %L)', a, velha, pg_temp.quem('comum'))));
  perform pg_temp.espera('7c', (select preco_custo::text from pecas_custos where peca_id = velha), '40%');
  perform pg_temp.espera('7d edição cega não troca', pg_temp.tenta(pg_temp.quem('comum'),
    format('update pecas set preco_custo = 1 where id = %L', peca)));
  perform pg_temp.espera('7e', (select preco_custo::text from pecas_custos where peca_id = peca), '30%');
  perform set_config('request.jwt.claim.sub', pg_temp.quem('custo')::text, true);
  set local role authenticated;
  perform pg_temp.espera('7f o custo da OS soma as duas fichas',
    (select custo::numeric::int::text from custo_das_ordens(array[o1])), '70');
  reset role;
end $$;

-- ===================================================================
-- 8. Falta preço (0121): a oficina lança, o balcão põe o preço, fatura
-- ===================================================================
do $$
declare
  o1 uuid := gen_random_uuid(); a uuid;
begin
  perform pg_temp.espera('8a cria', pg_temp.criar('comum', 'em_andamento', 'os',
    jsonb_build_array(pg_temp.avulsa('Da oficina', 0), pg_temp.avulsa('Outra', 40)), o1));
  a := pg_temp.item(o1, 'Da oficina');
  perform pg_temp.espera('8b não conclui', pg_temp.status_set('comum', o1, 'concluida'), 'recusa: trava_conferencia:falta_preco');
  perform pg_temp.espera('8c não libera', pg_temp.liberar('custo', o1), 'recusa: %não se libera%');
  perform pg_temp.espera('8d nem o dono', pg_temp.liberar('adm', o1), 'recusa: %não se libera%');
  perform pg_temp.espera('8e nem fatura', pg_temp.faturar('fatura', o1), 'recusa: trava_conferencia:falta_preco');
  perform pg_temp.espera('8f põe o preço', pg_temp.tenta(pg_temp.quem('comum'),
    format('select editar_item_ordem(%L, ''{"preco_unitario": 15}'', %L)', a, pg_temp.quem('comum'))));
  perform pg_temp.espera('8g fatura', pg_temp.faturar('fatura', o1));
  perform pg_temp.espera('8h', pg_temp.status(o1) || '/' || pg_temp.lancamentos(o1), 'faturada/1');
end $$;

rollback;
\echo TODAS AS CHECAGENS PASSARAM
