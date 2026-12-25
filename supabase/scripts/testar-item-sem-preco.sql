-- Sakura System — AutoCenter Edition
-- TESTE da migration 0121 (#1322, item sem preço não fatura). NÃO é migration e
-- nunca roda no Supabase de verdade: grava dado de teste numa transação
-- desfeita no fim.
--
-- A promessa: peça sem cadastro e sem preço não fatura nem se libera, e com o
-- preço fatura (decisão da dona, 24/12); item a R$ 0,00 trava (OS aberta); R$ 0,01 passa; liberação vale só
-- pro que ela cobriu; pôr o preço faz voltar a valer; liberar de novo (o mesmo
-- "on conflict do nothing" do programa) funciona e guarda a anterior; OS
-- faturada e balcão ficam como estão; a migration não muda item nenhum.
--
-- Como rodar: `npm run test:sql -- testar-item-sem-preco`.

\set ON_ERROR_STOP 1

begin;

create function pg_temp.t1322_faturar(p_os uuid) returns text language plpgsql as $$
begin
  update ordens_servico set status = 'faturada', forma_pagamento = 'Pix' where id = p_os;
  return 'passou';
exception when others then
  return sqlerrm;
end;
$$;

-- Como o programa fatura (o update direto é recusado desde a 0116, #1325).
create function pg_temp.t1322_faturar_pelo_programa(p_os uuid) returns text language plpgsql as $$
declare v_total numeric;
begin
  select coalesce(sum(quantidade * preco_unitario - desconto), 0) into v_total
    from ordens_servico_itens where ordem_servico_id = p_os;
  perform faturar_ordem(p_os, jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', v_total)),
                        null, v_total, current_date, 'Pix', auth.uid());
  return 'passou';
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.t1322_espera(p_rotulo text, p_veio text, p_esperado text) returns void language plpgsql as $$
begin
  if p_veio is distinct from p_esperado then
    raise exception 'FALHOU (%): veio "%", esperava "%"', p_rotulo, p_veio, p_esperado;
  end if;
end;
$$;

-- A mesma gravação do programa (upsert com ignoreDuplicates).
create function pg_temp.t1322_liberar(p_os uuid, p_motivo text) returns void language sql as $$
  insert into liberacoes (ordem_id, regra, motivo) values (p_os, 'item_zerado', p_motivo)
  on conflict (ordem_id, regra) do nothing;
$$;

create function pg_temp.t1322_item(p_os uuid, p_desc text, p_preco numeric, p_qtd numeric default 1, p_desconto numeric default 0)
returns uuid language sql as $$
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto, desconto_motivo)
  values (p_os, 'servico', p_desc, p_qtd, p_preco, p_desconto, case when p_desconto > 0 then 'combinado' end)
  returning id;
$$;

do $$
declare
  loja uuid := '13220000-0000-0000-0000-00000000000a';
  op   uuid := '13221111-0000-0000-0000-000000000001';
  cli  uuid := '13222222-0000-0000-0000-000000000001';
  v    uuid := '13223333-0000-0000-0000-000000000001';
  n int;
begin
  insert into lojas (id, nome, cidade, uf) values (loja, 'Loja (teste #1322)', 'Cidade', 'SP');
  insert into auth.users (id) values (op);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo)
    values (op, 't1322', 'Gerente (teste #1322)', true, array['painel'], true);
  insert into operador_lojas (operador_id, loja_id) values (op, loja);
  insert into clientes (id, nome) values (cli, 'Cliente (teste #1322)');
  insert into veiculos (id, cliente_id, placa) values (v, cli, 'TST3B22');
  insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status)
    select ('13224444-0000-0000-0000-00000000000' || k)::uuid, loja, cli, v, 100, 'em_andamento'
      from generate_series(1, 9) k;
  -- 9: a OS que já tinha liberação gravada antes desta migration.
  perform pg_temp.t1322_item('13224444-0000-0000-0000-000000000009', 'Cortesia antiga', 0);
  perform set_config('request.jwt.claim.sub', op::text, true);
  perform pg_temp.t1322_liberar('13224444-0000-0000-0000-000000000009', 'cortesia');
  if exists (select 1 from information_schema.columns where table_name = 'liberacoes' and column_name = 'cobre') then
    update liberacoes set cobre = null;
  end if;
  perform set_config('t1322.itens', (select md5(string_agg(i::text, ',' order by i.id)) from ordens_servico_itens i), true);
end $$;

-- A segunda rodada, com dado dentro: idempotente.
\ir ../migrations/0121_liberacao_cobre_os_itens.sql

do $$
declare
  op   uuid := '13221111-0000-0000-0000-000000000001';
  loja uuid := '13220000-0000-0000-0000-00000000000a';
  os1 uuid := '13224444-0000-0000-0000-000000000001';  -- zero / centavo
  os2 uuid := '13224444-0000-0000-0000-000000000002';  -- o furo
  os3 uuid := '13224444-0000-0000-0000-000000000003';  -- zerado depois
  os4 uuid := '13224444-0000-0000-0000-000000000004';  -- mais quantidade / outra coisa
  os5 uuid := '13224444-0000-0000-0000-000000000005';  -- desconto de 100%
  os6 uuid := '13224444-0000-0000-0000-000000000006';  -- faturada
  os7 uuid := '13224444-0000-0000-0000-000000000007';  -- fichas juntadas
  os9 uuid := '13224444-0000-0000-0000-000000000009';
  recusa constant text := 'trava_conferencia:item_zerado';
  a uuid; b uuid; venda uuid; n int; l record;
begin
  perform pg_temp.t1322_espera('0 não muda item',
    (select md5(string_agg(i::text, ',' order by i.id)) from ordens_servico_itens i),
    current_setting('t1322.itens'));
  perform set_config('request.jwt.claim.sub', op::text, true);

  -- Liberação de antes da migration: continua valendo pro que já estava zerado.
  perform pg_temp.t1322_espera('9 antiga', pg_temp.t1322_faturar(os9), 'passou');

  -- Item a zero trava; um centavo passa.
  a := pg_temp.t1322_item(os1, 'Peça sem preço', 0);
  perform pg_temp.t1322_espera('1a zero', pg_temp.t1322_faturar(os1), recusa);
  update ordens_servico_itens set preco_unitario = 0.01 where id = a;
  perform pg_temp.t1322_espera('1b um centavo', pg_temp.t1322_faturar(os1), 'passou');

  -- O furo: cortesia liberada, peça sem preço lançada depois.
  perform pg_temp.t1322_item(os2, 'Cortesia', 0);
  perform pg_temp.t1322_liberar(os2, 'cortesia');
  update ordens_servico set status = 'concluida' where id = os2;
  b := pg_temp.t1322_item(os2, 'Peça esquecida', 0);
  perform pg_temp.t1322_espera('2a o furo', pg_temp.t1322_faturar(os2), recusa);
  -- Pôr o preço devolve a liberação antiga, sem liberar de novo.
  update ordens_servico_itens set preco_unitario = 50 where id = b;
  if not liberacao_vale('item_zerado', os2, (select cobre from liberacoes where ordem_id = os2)) then
    raise exception 'FALHOU (2b): pôr o preço não devolveu a liberação';
  end if;
  -- Segunda cortesia de verdade: liberar de novo troca a linha e guarda a anterior.
  update ordens_servico_itens set preco_unitario = 0 where id = b;
  perform pg_temp.t1322_liberar(os2, 'segunda cortesia');
  select * into l from liberacoes where ordem_id = os2;
  if l.motivo <> 'segunda cortesia' or l.anteriores->0->>'motivo' is distinct from 'cortesia' then
    raise exception 'FALHOU (2c): liberar de novo não trocou a linha (% / %)', l.motivo, l.anteriores;
  end if;
  perform pg_temp.t1322_espera('2d liberada de novo', pg_temp.t1322_faturar(os2), 'passou');

  -- Item que tinha preço e foi zerado depois da liberação (o id é o mesmo).
  perform pg_temp.t1322_item(os3, 'Cortesia', 0);
  a := pg_temp.t1322_item(os3, 'Tinha preço', 100);
  perform pg_temp.t1322_liberar(os3, 'cortesia');
  update ordens_servico_itens set preco_unitario = 0 where id = a;
  perform pg_temp.t1322_espera('3 zerado depois', pg_temp.t1322_faturar(os3), recusa);

  -- O item liberado muda: mais quantidade, ou vira outra coisa. Mesma coisa, passa.
  a := pg_temp.t1322_item(os4, 'Calibragem', 0);
  perform pg_temp.t1322_liberar(os4, 'cortesia');
  update ordens_servico_itens set quantidade = 4 where id = a;
  perform pg_temp.t1322_espera('4a mais quantidade', pg_temp.t1322_faturar(os4), recusa);
  update ordens_servico_itens set quantidade = 1, descricao = 'Pneu' where id = a;
  perform pg_temp.t1322_espera('4b outra coisa', pg_temp.t1322_faturar(os4), recusa);
  update ordens_servico_itens set descricao = 'Calibragem', tecnico_id = null where id = a;
  perform pg_temp.t1322_espera('4c como foi liberado', pg_temp.t1322_faturar(os4), 'passou');

  -- Desconto de 100% com motivo também é item a zero; e sobre valor maior vence.
  a := pg_temp.t1322_item(os5, 'Alinhamento', 80, 1, 80);
  perform pg_temp.t1322_espera('5a desconto 100%', pg_temp.t1322_faturar(os5), recusa);
  perform pg_temp.t1322_liberar(os5, 'cortesia');
  update ordens_servico_itens set preco_unitario = 800, desconto = 800 where id = a;
  perform pg_temp.t1322_espera('5b desconto maior', pg_temp.t1322_faturar(os5), recusa);

  -- OS faturada fica como está: a liberação continua visível.
  perform pg_temp.t1322_item(os6, 'Cortesia', 0);
  perform pg_temp.t1322_liberar(os6, 'cortesia');
  perform pg_temp.t1322_espera('6a', pg_temp.t1322_faturar(os6), 'passou');
  perform pg_temp.t1322_item(os6, 'Entrou por fora', 0);
  update ordens_servico set descricao_problema = 'anotação', status = 'faturada' where id = os6;
  if not liberacao_vale('item_zerado', os6, '{}') then
    raise exception 'FALHOU (6b): OS faturada perdeu a liberação';
  end if;

  -- Balcão fora da trava (decisão da dona, 14/12): nasce concluído e fatura.
  insert into ordens_servico (loja_id, cliente_id, tipo, status)
    values (loja, '00000000-0000-0000-0000-00000000c000', 'venda_balcao', 'concluida')
    returning id into venda;
  perform pg_temp.t1322_item(venda, 'Brinde no balcão', 0);
  perform pg_temp.t1322_espera('7 balcão', pg_temp.t1322_faturar(venda), 'passou');

  -- Juntar fichas repetidas não é trocar a peça; trocar por outra que existe é.
  insert into pecas (id, descricao) values
    ('13225555-0000-0000-0000-000000000001', 'Ficha repetida'),
    ('13225555-0000-0000-0000-000000000002', 'Ficha que fica'),
    ('13225555-0000-0000-0000-000000000003', 'Outra peça');
  insert into ordens_servico_itens (ordem_servico_id, tipo, peca_id, descricao, quantidade, preco_unitario)
    values (os7, 'peca', '13225555-0000-0000-0000-000000000001', 'Brinde', 1, 0);
  perform pg_temp.t1322_liberar(os7, 'cortesia');
  perform juntar_pecas('13225555-0000-0000-0000-000000000002', '13225555-0000-0000-0000-000000000001');
  update ordens_servico_itens set peca_id = '13225555-0000-0000-0000-000000000003' where ordem_servico_id = os7;
  perform pg_temp.t1322_espera('7b outra peça', pg_temp.t1322_faturar(os7), recusa);
  update ordens_servico_itens set peca_id = '13225555-0000-0000-0000-000000000002' where ordem_servico_id = os7;
  perform pg_temp.t1322_espera('7c depois de juntar', pg_temp.t1322_faturar(os7), 'passou');
end $$;

-- ===================================================================
-- Falta preço: peça sem cadastro a R$ 0,00 (decisão da dona, 24/12/2026)
-- ===================================================================
create function pg_temp.t1322_peca(p_os uuid, p_desc text, p_preco numeric, p_qtd numeric default 1, p_peca uuid default null, p_desconto numeric default 0)
returns uuid language sql as $$
  insert into ordens_servico_itens (ordem_servico_id, tipo, peca_id, descricao, quantidade, preco_unitario, desconto, desconto_motivo)
  values (p_os, 'peca', p_peca, p_desc, p_qtd, p_preco, p_desconto, case when p_desconto > 0 then 'combinado' end) returning id;
$$;
create function pg_temp.t1322_tenta_liberar(p_os uuid, p_regra text default 'item_zerado') returns text language plpgsql as $$
begin
  insert into liberacoes (ordem_id, regra, motivo) values (p_os, p_regra, 'cortesia') on conflict (ordem_id, regra) do nothing;
  return 'liberou';
exception when others then
  return sqlerrm;
end;
$$;
insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status)
  select ('13224444-0000-0000-0000-0000000000a' || k)::uuid, '13220000-0000-0000-0000-00000000000a',
         '13222222-0000-0000-0000-000000000001', '13223333-0000-0000-0000-000000000001', 100, 'em_andamento'
    from generate_series(1, 6) k;

-- Tudo como conta de API de um administrador: o que ele não libera, ninguém libera.
set local role authenticated;
do $$
declare
  a1 uuid := '13224444-0000-0000-0000-0000000000a1';
  a2 uuid := '13224444-0000-0000-0000-0000000000a2';
  a3 uuid := '13224444-0000-0000-0000-0000000000a3';
  a4 uuid := '13224444-0000-0000-0000-0000000000a4';
  a5 uuid := '13224444-0000-0000-0000-0000000000a5';
  a6 uuid := '13224444-0000-0000-0000-0000000000a6';
  falta constant text := 'trava_conferencia:falta_preco';
  frase constant text := 'Peça sem cadastro e sem preço não se libera: ponha o preço dela, ou ligue ao cadastro.';
  i uuid; n int;
begin
  -- não fatura, não conclui, não se libera por nenhuma das duas regras
  i := pg_temp.t1322_peca(a1, 'Peça da oficina', 0);
  perform pg_temp.t1322_espera('P1 não fatura', pg_temp.t1322_faturar_pelo_programa(a1), falta);
  perform pg_temp.t1322_espera('P2 não libera como cortesia', pg_temp.t1322_tenta_liberar(a1), frase);
  if pg_temp.t1322_tenta_liberar(a1, 'falta_preco') not like '%ck_liberacoes_regra%' then
    raise exception 'FALHOU (P3): liberou a própria regra falta_preco';
  end if;
  select count(*) into n from liberacoes where ordem_id = a1;
  perform pg_temp.t1322_espera('P4 nada gravado', n::text, '0');
  perform pg_temp.t1322_espera('P5 continua sem faturar', pg_temp.t1322_faturar_pelo_programa(a1), falta);
  if exists (select 1 from caixa_movimentos where ordem_servico_id = a1) then
    raise exception 'FALHOU (P6): a recusa lançou no Caixa';
  end if;
  -- pondo o preço, fatura, sem liberação nenhuma; 1 centavo já é preço
  update ordens_servico_itens set preco_unitario = 0.01 where id = i;
  perform pg_temp.t1322_espera('P7 com preço fatura', pg_temp.t1322_faturar_pelo_programa(a1), 'passou');

  -- ao lado de uma cortesia de verdade: a liberação vale pra cortesia, não pra peça
  perform pg_temp.t1322_item(a2, 'Calibragem', 0);
  i := pg_temp.t1322_peca(a2, 'Peça da oficina', 0);
  perform pg_temp.t1322_espera('P8 as duas pendências', pg_temp.t1322_faturar_pelo_programa(a2), falta || ',item_zerado');
  perform pg_temp.t1322_espera('P9 libera a cortesia', pg_temp.t1322_tenta_liberar(a2), 'liberou');
  perform pg_temp.t1322_espera('P10 a peça continua presa', pg_temp.t1322_faturar_pelo_programa(a2), falta);
  update ordens_servico_itens set preco_unitario = 50 where id = i;
  perform pg_temp.t1322_espera('P11 com preço fatura', pg_temp.t1322_faturar_pelo_programa(a2), 'passou');

  -- cortesia liberada antes, peça sem preço lançada depois
  perform pg_temp.t1322_item(a3, 'Calibragem', 0);
  perform pg_temp.t1322_espera('P12a', pg_temp.t1322_tenta_liberar(a3), 'liberou');
  perform pg_temp.t1322_peca(a3, 'Peça da oficina', 0);
  perform pg_temp.t1322_espera('P12b lançada depois', pg_temp.t1322_faturar_pelo_programa(a3), falta);

  -- vizinhos: peça DO CADASTRO a zero segue a liberação...
  perform pg_temp.t1322_peca(a4, 'Brinde do cadastro', 0, 1, '13225555-0000-0000-0000-000000000003');
  perform pg_temp.t1322_espera('P13a', pg_temp.t1322_faturar_pelo_programa(a4), 'trava_conferencia:item_zerado');
  perform pg_temp.t1322_espera('P13b', pg_temp.t1322_tenta_liberar(a4), 'liberou');
  perform pg_temp.t1322_espera('P13c', pg_temp.t1322_faturar_pelo_programa(a4), 'passou');
  -- ...e a sem cadastro COM preço e 100% de desconto também (o preço está posto)
  i := pg_temp.t1322_peca(a5, 'Peça da oficina', 50, 1, null, 50);
  perform pg_temp.t1322_espera('P14a', pg_temp.t1322_faturar_pelo_programa(a5), 'trava_conferencia:item_zerado');
  perform pg_temp.t1322_espera('P14b', pg_temp.t1322_tenta_liberar(a5), 'liberou');
  -- liberada assim, tirar o preço depois prende de novo
  update ordens_servico_itens set preco_unitario = 0, desconto = 0 where id = i;
  perform pg_temp.t1322_espera('P14c', pg_temp.t1322_faturar_pelo_programa(a5), falta);

  -- quantidade quebrada que arredonda pra zero não é preço
  perform pg_temp.t1322_peca(a6, 'Peça da oficina', 0.01, 0.10);
  perform pg_temp.t1322_espera('P15', pg_temp.t1322_faturar_pelo_programa(a6), falta);
end $$;
reset role;

-- Meio centavo que sobra arredonda pra cima, como na tela: tem valor.
do $$
declare i uuid;
begin
  i := pg_temp.t1322_peca('13224444-0000-0000-0000-0000000000a5', 'Meio centavo', 10.01, 0.5, null, 5);
  if item_sem_preco('peca', null, 0.5, 10.01)
     or itens_zerados_da_ordem('13224444-0000-0000-0000-0000000000a5') ? i::text then
    raise exception 'FALHOU (P16): meio centavo contou como item a zero';
  end if;
end $$;

-- A leitura, como o programa: a vencida some (e o "Liberar" volta), a válida aparece.
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from liberacoes where ordem_id = '13224444-0000-0000-0000-000000000003';
  perform pg_temp.t1322_espera('8a vencida some da leitura', n::text, '0');
  select count(*) into n from liberacoes where ordem_id = '13224444-0000-0000-0000-000000000002';
  perform pg_temp.t1322_espera('8b a válida aparece', n::text, '1');
  -- O programa liberando de novo, com a RLS ligada e sem policy de delete.
  perform pg_temp.t1322_liberar('13224444-0000-0000-0000-000000000003', 'agora os dois');
  select count(*) into n from liberacoes
   where ordem_id = '13224444-0000-0000-0000-000000000003' and motivo = 'agora os dois';
  perform pg_temp.t1322_espera('8c liberar de novo com RLS', n::text, '1');
  perform pg_temp.t1322_espera('8d faturar depois',
    pg_temp.t1322_faturar_pelo_programa('13224444-0000-0000-0000-000000000003'), 'passou');
end $$;
-- Quem não é da loja não descobre nada chamando a função direto.
select set_config('request.jwt.claim.sub', '13221111-0000-0000-0000-0000000000ff', true);
select pg_temp.t1322_espera('8e de fora da loja',
  liberacao_vale('item_zerado', '13224444-0000-0000-0000-000000000001', '{}')::text, 'false');
reset role;

-- 9. A lista do fim da migration (decisão da dona, 25/12/2026): além da
-- contagem, os IDs da OS e do item a R$ 0,00, sem nome de cliente.
do $$
declare
  os9 uuid := '13224444-0000-0000-0000-00000000000a';
  item9 uuid; n int;
begin
  insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (os9, '13220000-0000-0000-0000-00000000000a',
            '13222222-0000-0000-0000-000000000001',
            '13223333-0000-0000-0000-000000000001', 100, 'em_andamento');
  item9 := pg_temp.t1322_item(os9, 'Cortesia da lista', 0);
  select count(*) into n
    from ordens_servico_itens i
    join ordens_servico o on o.id = i.ordem_servico_id
   where o.id = os9 and i.id = item9
     and o.status not in ('faturada', 'recusado')
     and coalesce(o.tipo, 'os') <> 'venda_balcao'
     and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0;
  perform pg_temp.t1322_espera('9 lista traz os IDs', n::text, '1');
end $$;

rollback;

\echo TODAS AS CHECAGENS PASSARAM
