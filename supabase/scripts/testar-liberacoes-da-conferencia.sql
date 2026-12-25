-- Sakura System — AutoCenter Edition
-- TESTE da migration 0101 (as conferências que bloqueiam o encerramento da
-- OS, e o "liberar mesmo assim", tarefa #1108). NÃO é migration, e NUNCA deve
-- ser rodado no Supabase de verdade — grava dado de teste (dentro de uma
-- transação que é desfeita no fim, então não sobra nada).
--
-- A promessa:
--   • encerrar (concluída ou faturada) uma OS sem km, sem veículo ou com item
--     de R$ 0,00 é recusado com "trava_conferencia:<ids>" e o código SK108,
--     nada gravado — vale pro admin também, e pela função de faturar (0086);
--   • com a liberação daquela regra, passa; liberar uma regra não libera a
--     outra;
--   • venda de balcão sem km fatura normal; OS JÁ encerrada (antiga, sem km)
--     continua igual e pode ser atualizada noutros campos;
--   • orçamento pulando pra concluída continua recusado pela trava de
--     transição de sempre (a ordem dos gatilhos);
--   • ao encerrar com km, o km_atual do veículo sobe — e não desce — mesmo
--     quando quem encerra só tem o módulo OS (não grava em veículos);
--   • a RLS de `liberacoes`: grava só quem tem `liberar_conferencia` (ou é
--     admin), na loja da OS, em nome próprio; a loja é sempre a da OS; lê quem
--     tem a permissão ou o módulo OS; ninguém altera nem apaga; quem só tem
--     OS lê a liberação e grava o pedido de liberação na OS;
--   • as travas do motivo e da regra, e a liberação repetida não duplica;
--   • os atalhos pela API (parecer de 14/12/2026): inserir a OS já
--     encerrada, concluir e depois apagar a km ou zerar item antes de
--     faturar, e trocar a OS pra venda de balcão, tudo recusado;
--   • item de R$ 0,00 no balcão (inclusive o orçamento de balcão da #888)
--     não prende a venda; na OS comum continua preso sem liberação;
--   • rodar a migration de novo não quebra nem duplica nada.
--
-- Como saber que cada checagem prova o que diz (docs/licoes.md, itens 73, 76
-- e 77): ao lado de cada uma, entre colchetes, a quebra de propósito que a
-- deixa vermelha.
--
-- A rodada usa o arquivo da migration DE VERDADE (\ir), não uma cópia.
-- Como rodar: `npm run test:sql -- testar-liberacoes-da-conferencia` (ver o
-- cabeçalho de scripts/testar-sql.mjs), depois da instalação completa.
-- Terminou imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

\set ON_ERROR_STOP 1

begin;

-- ===================================================================
-- Preparo (como dono do banco)
-- ===================================================================

-- Tenta um comando e devolve o código do erro (null se passou) e a mensagem,
-- sem derrubar o teste. O bloco com `exception` desfaz o que o comando gravou.
-- Fatura pelo caminho de hoje (`faturar_ordem`), com os argumentos que a função
-- antiga recebia: desde a 0116 (#1325) a antiga está fechada pra API.
create function public.t_fatura(p_ordem uuid, p_resumo text, p_parcelas integer, p_total numeric, p_operador uuid)
returns void language plpgsql as $$
begin
  perform faturar_ordem(p_ordem, jsonb_build_array(jsonb_build_object(
    'forma', case when p_parcelas > 1 then 'cartao_credito' when p_resumo = 'Dinheiro' then 'dinheiro' else 'pix' end,
    'valor', p_total, 'parcelas', p_parcelas)), null, p_total, current_date, p_resumo, p_operador);
end;
$$;

create function pg_temp.t1108_tentar(p_sql text, out codigo text, out mensagem text)
language plpgsql
as $$
begin
  execute p_sql;
  codigo := null;
  mensagem := null;
exception when others then
  codigo := sqlstate;
  mensagem := sqlerrm;
end;
$$;

do $$
declare
  loja_a  uuid := '11080000-0000-0000-0000-00000000000a';
  loja_b  uuid := '11080000-0000-0000-0000-00000000000b';
  o_adm   uuid := '11081111-0000-0000-0000-000000000001';  -- admin da loja A
  o_lib   uuid := '11081111-0000-0000-0000-000000000002';  -- OS + liberar_conferencia, loja A
  o_os    uuid := '11081111-0000-0000-0000-000000000003';  -- só OS, loja A
  o_cx    uuid := '11081111-0000-0000-0000-000000000004';  -- só Caixa, loja A
  o_ab    uuid := '11081111-0000-0000-0000-000000000005';  -- liberar_conferencia, lojas A e B, SEM OS
  cliente uuid := '11082222-0000-0000-0000-000000000001';
  v1      uuid := '11083333-0000-0000-0000-000000000001';  -- km_atual 10.000
  v2      uuid := '11083333-0000-0000-0000-000000000002';  -- sem km_atual
  os_velha uuid := '11084444-0000-0000-0000-0000000000f0';
begin
  insert into lojas (id, nome, cidade, uf) values
    (loja_a, 'Loja A (teste #1108)', 'Araraquara', 'SP'),
    (loja_b, 'Loja B (teste #1108)', 'Araraquara', 'SP')
    on conflict (id) do nothing;
  insert into auth.users (id) values (o_adm), (o_lib), (o_os), (o_cx), (o_ab) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_adm, 't1108_adm', 'Gerente (teste #1108)',         true,  array['painel'], true),
    (o_lib, 't1108_lib', 'Quem libera (teste #1108)',     false, array['painel', 'ordens_servico', 'os_faturar', 'liberar_conferencia'], true),
    (o_os,  't1108_os',  'Balconista só OS (teste #1108)', false, array['painel', 'ordens_servico', 'os_faturar'], true),
    (o_cx,  't1108_cx',  'Só Caixa (teste #1108)',        false, array['painel', 'caixa'], true),
    (o_ab,  't1108_ab',  'Libera nas duas (teste #1108)', false, array['painel', 'liberar_conferencia'], true)
    on conflict (id) do nothing;
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id) values
    (o_adm, loja_a), (o_lib, loja_a), (o_os, loja_a), (o_cx, loja_a), (o_ab, loja_a), (o_ab, loja_b)
    on conflict do nothing;
  insert into clientes (id, nome) values (cliente, 'Cliente (teste #1108)') on conflict (id) do nothing;
  insert into veiculos (id, cliente_id, placa, km_atual) values
    (v1, cliente, 'TST1A08', 10000),
    (v2, cliente, 'TST1B08', null)
    on conflict (id) do nothing;

  -- A OS "de antes da migration": faturada, sem veículo, sem km, com item de
  -- R$ 0,00. Nasce faturada pelo dono do banco (sem login: o insert não passa
  -- pela trava), como as antigas.
  insert into ordens_servico (id, loja_id, cliente_id, status, forma_pagamento, data_abertura, data_fechamento)
    values (os_velha, loja_a, cliente, 'faturada', 'Dinheiro', now() - interval '31 days', now() - interval '30 days');
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os_velha, 'servico', 'Calibragem (cortesia antiga)', 1, 0);
end $$;

-- A segunda rodada da migration, com dado dentro: idempotente, sem erro.
\ir ../migrations/0101_liberacoes_da_conferencia.sql

do $$
declare
  loja_a  uuid := '11080000-0000-0000-0000-00000000000a';
  loja_b  uuid := '11080000-0000-0000-0000-00000000000b';
  o_adm   uuid := '11081111-0000-0000-0000-000000000001';
  o_lib   uuid := '11081111-0000-0000-0000-000000000002';
  o_os    uuid := '11081111-0000-0000-0000-000000000003';
  o_cx    uuid := '11081111-0000-0000-0000-000000000004';
  o_ab    uuid := '11081111-0000-0000-0000-000000000005';
  cliente uuid := '11082222-0000-0000-0000-000000000001';
  consumidor uuid := '00000000-0000-0000-0000-00000000c000';
  v1      uuid := '11083333-0000-0000-0000-000000000001';
  v2      uuid := '11083333-0000-0000-0000-000000000002';
  os_velha uuid := '11084444-0000-0000-0000-0000000000f0';
  os_km    uuid;  -- com veículo, sem km
  os_semv  uuid;  -- sem veículo
  os_zero  uuid;  -- com veículo e km, item de R$ 0,00
  os_dois  uuid;  -- sem veículo E item zerado
  os_alta  uuid;  -- km 12.000 no v1
  os_baixa uuid;  -- km 5.000 no v1
  os_meio  uuid;  -- item de meio centavo
  os_b     uuid;  -- loja B, sem km
  orc      uuid;
  venda    uuid;
  os_ok    uuid;  -- L: concluída certa, depois apagam a km
  os_ok2   uuid;  -- L: concluída certa, depois entra item zerado
  os_troca uuid;  -- L: sem veículo, tentam virar venda de balcão
  bal_zero uuid;  -- M: venda de balcão com item de R$ 0,00
  bal_orc  uuid;  -- M: orçamento de balcão (#888) com item de R$ 0,00
  os_com   uuid;  -- M: OS comum com item zerado, pelo faturar
  t        record;
  n        int;
  linha    record;
begin
  -- -----------------------------------------------------------------
  -- 0. A estrutura
  -- -----------------------------------------------------------------
  if not exists (select 1 from schema_versao where versao = 101) then
    raise exception 'FALHOU (0a): a 0101 não gravou a versão 101';
  end if;
  select count(*) into n from pg_trigger
   where tgname in ('trigger_trava_conferencia_ao_encerrar', 'trigger_km_do_veiculo_ao_encerrar',
                    'trigger_liberacoes_loja_da_ordem', 'trigger_pedido_de_liberacao_no_relogio_do_banco')
     and not tgisinternal;
  if n <> 4 then
    raise exception 'FALHOU (0b): esperava os 4 gatilhos da 0101 uma vez cada, achei %', n;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.liberacoes'::regclass) then
    raise exception 'FALHOU (0c): liberacoes está sem RLS';  -- [tirar o enable row level security]
  end if;
  select count(*) into n from pg_policies where tablename = 'liberacoes';
  if n <> 2 then
    raise exception 'FALHOU (0d): esperava 2 policies em liberacoes (leitura e inserção), achei %', n;
  end if;
  -- As funções dos gatilhos não ficam chamáveis pela API (o revoke). [tirar
  -- o revoke de uma delas]
  if has_function_privilege('authenticated', 'trava_conferencia_ao_encerrar()', 'EXECUTE')
     or has_function_privilege('anon', 'trava_conferencia_ao_encerrar()', 'EXECUTE')
     or has_function_privilege('authenticated', 'km_do_veiculo_ao_encerrar()', 'EXECUTE')
     or has_function_privilege('anon', 'km_do_veiculo_ao_encerrar()', 'EXECUTE')
     or has_function_privilege('authenticated', 'liberacoes_loja_da_ordem()', 'EXECUTE')
     or has_function_privilege('anon', 'liberacoes_loja_da_ordem()', 'EXECUTE')
     or has_function_privilege('authenticated', 'pedido_de_liberacao_no_relogio_do_banco()', 'EXECUTE') then
    raise exception 'FALHOU (0e): uma função de gatilho da 0101 ficou com EXECUTE pra anon/authenticated';
  end if;

  -- As ordens. Itens de 100 em todas, menos onde o teste diz.
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v2, null, 'em_andamento') returning id into os_km;
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, null, null, 'em_andamento') returning id into os_semv;
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v1, 11000, 'em_andamento') returning id into os_zero;
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, null, null, 'em_andamento') returning id into os_dois;
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v1, 12000, 'em_andamento') returning id into os_alta;
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v1, 5000, 'em_andamento') returning id into os_baixa;
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v1, 9000, 'em_andamento') returning id into os_meio;
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_b, cliente, v2, null, 'em_andamento') returning id into os_b;
  insert into ordens_servico (loja_id, cliente_id, status)
    values (loja_a, cliente, 'orcamento') returning id into orc;
  insert into ordens_servico (loja_id, cliente_id, tipo, status)
    values (loja_a, consumidor, 'venda_balcao', 'concluida') returning id into venda;

  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto) values
    (os_km,    'servico', 'Alinhamento', 1, 100, 0),
    (os_semv,  'servico', 'Alinhamento', 1, 100, 0),
    (os_zero,  'servico', 'Alinhamento', 1, 100, 0),
    (os_zero,  'servico', 'Calibragem',  1, 0,   0),     -- R$ 0,00
    (os_dois,  'peca',    'Válvula',     2, 50,  100),   -- 2 × 50 − 100 = 0
    (os_alta,  'servico', 'Alinhamento', 1, 100, 0),
    (os_baixa, 'servico', 'Alinhamento', 1, 100, 0),
    (os_meio,  'servico', 'Bico',        0.5, 0.01, 0),  -- 0,005: meio centavo arredonda pra 1
    (os_b,     'servico', 'Alinhamento', 1, 100, 0),
    (orc,      'servico', 'Alinhamento', 1, 100, 0),
    (venda,    'peca',    'Palheta',     2, 35,  0);

  -- -----------------------------------------------------------------
  -- A. Sem km: recusa, com o id certo e o código SK108. Nada gravado.
  -- -----------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);

  -- [tirar a regra km_faltando do gatilho; ou trocar o errcode]
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_km));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:km_faltando' then
    raise exception 'FALHOU (A1): encerrar sem km devia dar SK108 trava_conferencia:km_faltando (veio %: %)', t.codigo, t.mensagem;
  end if;
  -- km zero conta como faltando. [trocar "<= 0" por "is null" no gatilho]
  update ordens_servico set km_entrada = 0 where id = os_km;
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'faturada', os_km));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:km_faltando' then
    raise exception 'FALHOU (A2): km zero devia contar como faltando, também ao faturar direto (veio %: %)', t.codigo, t.mensagem;
  end if;
  if (select status from ordens_servico where id = os_km) <> 'em_andamento' then
    raise exception 'FALHOU (A3): a recusa gravou o status';
  end if;

  -- O admin também passa pela trava (ele tem o botão de liberar, não um atalho).
  -- [pôr "or operador_atual_e_admin()" no começo do gatilho]
  perform set_config('request.jwt.claim.sub', o_adm::text, true);
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_km));
  if t.codigo is distinct from 'SK108' then
    raise exception 'FALHOU (A4): o admin encerrou sem km e sem liberação (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- -----------------------------------------------------------------
  -- B. Quem só tem OS: não libera, mas pede a liberação e lê a liberação
  -- -----------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  -- [tirar "operador_tem_permissao('liberar_conferencia')" da policy de inserção]
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, %L, %L)', os_km, 'km_faltando', 'odômetro quebrado'));
  if t.codigo is distinct from '42501' or t.mensagem not like '%row-level security%' then
    raise exception 'FALHOU (B1): quem só tem OS gravou uma liberação (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- O pedido: o update normal da OS. Sem `returning` (item 74).
  -- O computador manda a hora com o relógio 10 minutos adiantado.
  update ordens_servico set liberacao_pedida_em = now() + interval '10 minutes', liberacao_pedida_por = o_os
   where id = os_km;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU (B2): quem só tem OS não conseguiu pedir a liberação (% linhas)', n;
  end if;
  -- Vale a hora do banco. [tirar o trigger_pedido_de_liberacao_no_relogio_do_banco]
  if (select liberacao_pedida_em from ordens_servico where id = os_km) is distinct from now() then
    raise exception 'FALHOU (B2b): o pedido ficou com a hora do computador, não a do banco';
  end if;

  -- Quem só tem Caixa: nem grava, nem lê. [trocar a leitura por "true"]
  perform set_config('request.jwt.claim.sub', o_cx::text, true);
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, %L, %L)', os_km, 'km_faltando', 'odômetro quebrado'));
  if t.codigo is distinct from '42501' then
    raise exception 'FALHOU (B3): quem só tem Caixa gravou uma liberação (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- Sem login: nem grava. (O `sub` limpo antes: item 76.)
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo, operador_id) values (%L, %L, %L, %L)',
    os_km, 'km_faltando', 'odômetro quebrado', o_lib));
  if t.codigo is distinct from '42501' then
    raise exception 'FALHOU (B4): quem não está logado gravou uma liberação (veio %: %)', t.codigo, t.mensagem;
  end if;
  set local role authenticated;

  -- -----------------------------------------------------------------
  -- C. Quem tem a permissão libera; a loja vem da OS; em nome próprio
  -- -----------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', o_lib::text, true);

  -- Em nome de outro, não. [tirar "operador_id = (select auth.uid())" da policy]
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo, operador_id) values (%L, %L, %L, %L)',
    os_km, 'km_faltando', 'odômetro quebrado', o_adm));
  if t.codigo is distinct from '42501' then
    raise exception 'FALHOU (C1): liberou em nome de outro operador (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- OS da loja B, por quem só é da loja A: não, nem mandando a loja A
  -- escrita na linha. [tirar o gatilho liberacoes_loja_da_ordem: a loja A
  -- mentida passa; tirar operador_tem_acesso_loja da policy: os dois passam]
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, %L, %L)', os_b, 'km_faltando', 'odômetro quebrado'));
  if t.codigo is distinct from '42501' then
    raise exception 'FALHOU (C2): liberou OS de outra loja (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (loja_id, ordem_id, regra, motivo) values (%L, %L, %L, %L)',
    loja_a, os_b, 'km_faltando', 'odômetro quebrado'));
  if t.codigo is distinct from '42501' then
    raise exception 'FALHOU (C3): liberou OS da loja B escrevendo loja A na linha (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- As travas do motivo e da regra (com o nome que a tela traduz).
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, %L, %L)', os_km, 'km_faltando', '  ok  '));
  if t.codigo is distinct from '23514' or t.mensagem not like '%ck_liberacoes_motivo%' then
    raise exception 'FALHOU (C4): motivo de 2 letras (com espaço em volta) devia esbarrar em ck_liberacoes_motivo (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, %L, %L)', os_km, 'km_faltando', repeat('a', 201)));
  if t.codigo is distinct from '23514' or t.mensagem not like '%ck_liberacoes_motivo%' then
    raise exception 'FALHOU (C5): motivo de 201 letras devia esbarrar em ck_liberacoes_motivo (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, %L, %L)', os_km, 'garantia_sem_prazo', 'odômetro quebrado'));
  if t.codigo is distinct from '23514' or t.mensagem not like '%ck_liberacoes_regra%' then
    raise exception 'FALHOU (C6): regra que não bloqueia devia esbarrar em ck_liberacoes_regra (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- Agora a de verdade, mandando a loja B escrita: o gatilho troca pela loja
  -- da OS (A). Sem `returning` (item 74).
  insert into liberacoes (loja_id, ordem_id, regra, motivo) values (loja_b, os_km, 'km_faltando', 'odômetro quebrado');

  -- Liberar de novo não duplica: "on conflict do nothing" não dá erro, e a
  -- repetição sem ele esbarra na unique. [tirar a unique]
  insert into liberacoes (ordem_id, regra, motivo) values (os_km, 'km_faltando', 'carro guinchado')
    on conflict (ordem_id, regra) do nothing;
  t := pg_temp.t1108_tentar(format(
    'insert into liberacoes (ordem_id, regra, motivo) values (%L, %L, %L)', os_km, 'km_faltando', 'carro guinchado'));
  if t.codigo is distinct from '23505' then
    raise exception 'FALHOU (C7): a mesma regra liberada duas vezes na mesma OS devia esbarrar na unique (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- Quem tem a permissão SEM o módulo OS, nas duas lojas: libera a da loja
  -- B (a loja vem certa mesmo ele não lendo `ordens_servico`). [tirar o
  -- security definer do gatilho da loja: a loja fica nula e o insert cai]
  perform set_config('request.jwt.claim.sub', o_ab::text, true);
  insert into liberacoes (ordem_id, regra, motivo) values (os_b, 'km_faltando', 'carro guinchado');

  reset role;
  select * into linha from liberacoes where ordem_id = os_km;
  if linha.loja_id is distinct from loja_a or linha.operador_id is distinct from o_lib
     or linha.motivo is distinct from 'odômetro quebrado' or linha.criado_em is null then
    raise exception 'FALHOU (C8): a liberação gravou loja %, operador %, motivo % (esperava loja A, o de quem libera, "odômetro quebrado")',
      linha.loja_id, linha.operador_id, linha.motivo;
  end if;
  if (select loja_id from liberacoes where ordem_id = os_b) is distinct from loja_b then
    raise exception 'FALHOU (C9): a liberação da OS da loja B não ficou com a loja B';
  end if;
  select count(*) into n from liberacoes where ordem_id = os_km;
  if n <> 1 then
    raise exception 'FALHOU (C10): esperava 1 liberação na OS, achei %', n;
  end if;
  if (select liberacao_pedida_por from ordens_servico where id = os_km) is distinct from o_os
     or (select liberacao_pedida_em from ordens_servico where id = os_km) is null then
    raise exception 'FALHOU (C11): o pedido de liberação não ficou gravado na OS';
  end if;

  -- -----------------------------------------------------------------
  -- D. Quem lê: OS ou a permissão, na loja. Ninguém altera nem apaga.
  -- -----------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  -- [tirar "operador_tem_permissao('ordens_servico')" da leitura]
  select count(*) into n from liberacoes where motivo = 'odômetro quebrado';
  if n <> 1 then
    raise exception 'FALHOU (D1): quem só tem OS devia ler a liberação com o motivo (leu %)', n;
  end if;
  -- ...e só a da loja dele (a da loja B ele não vê). [tirar operador_tem_acesso_loja da leitura]
  select count(*) into n from liberacoes;
  if n <> 1 then
    raise exception 'FALHOU (D2): quem só tem OS na loja A leu % liberações (esperava só a da loja A)', n;
  end if;

  perform set_config('request.jwt.claim.sub', o_ab::text, true);
  select count(*) into n from liberacoes;
  if n <> 2 then
    raise exception 'FALHOU (D3): quem tem a permissão nas duas lojas (sem OS) devia ler as 2, leu %', n;
  end if;

  perform set_config('request.jwt.claim.sub', o_cx::text, true);
  select count(*) into n from liberacoes;
  if n <> 0 then
    raise exception 'FALHOU (D4): quem só tem Caixa leu % liberações', n;
  end if;

  -- Nem o admin altera ou apaga. Sem filtro, contando as linhas (item 74).
  perform set_config('request.jwt.claim.sub', o_adm::text, true);
  update liberacoes set motivo = 'mudei';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU (D5): o admin alterou % liberação(ões)', n;  -- [criar policy de update]
  end if;
  delete from liberacoes;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU (D6): o admin apagou % liberação(ões)', n;  -- [criar policy de delete]
  end if;

  -- -----------------------------------------------------------------
  -- E. Com a liberação, quem só tem OS encerra
  -- -----------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  -- [tirar o "where not exists (... liberacoes ...)" do gatilho]
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_km));
  if t.codigo is not null then
    raise exception 'FALHOU (E1): com a liberação de km_faltando devia encerrar (veio %: %)', t.codigo, t.mensagem;
  end if;
  reset role;
  if (select status from ordens_servico where id = os_km) <> 'concluida' then
    raise exception 'FALHOU (E2): a OS liberada não ficou concluída';
  end if;
  -- km zero não mexe no veículo (v2 continua sem km).
  if (select km_atual from veiculos where id = v2) is not null then
    raise exception 'FALHOU (E3): a OS liberada sem km mexeu na km do veículo';
  end if;
  set local role authenticated;

  -- -----------------------------------------------------------------
  -- F. Sem veículo: recusa; o admin libera; passa (pela função de faturar)
  -- -----------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  -- [tirar a regra os_sem_veiculo do gatilho]
  t := pg_temp.t1108_tentar(format(
    'select t_fatura(%L, %L, 1, 100, %L)', os_semv, 'Pix', o_os));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:os_sem_veiculo' then
    raise exception 'FALHOU (F1): faturar OS sem veículo devia dar SK108 trava_conferencia:os_sem_veiculo (veio %: %)', t.codigo, t.mensagem;
  end if;
  if (select status from ordens_servico where id = os_semv) <> 'em_andamento'
     or (select forma_pagamento from ordens_servico where id = os_semv) is not null then
    raise exception 'FALHOU (F2): a recusa pela função de faturar gravou alguma coisa';
  end if;

  perform set_config('request.jwt.claim.sub', o_adm::text, true);
  insert into liberacoes (ordem_id, regra, motivo) values (os_semv, 'os_sem_veiculo', 'carro guinchado');
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  perform t_fatura(os_semv, 'Pix', 1, 100, o_os);
  if (select status from ordens_servico where id = os_semv) <> 'faturada' then
    raise exception 'FALHOU (F3): com a liberação do admin, a OS sem veículo devia faturar';
  end if;

  -- -----------------------------------------------------------------
  -- G. Item de R$ 0,00: recusa; "cortesia" libera
  -- -----------------------------------------------------------------
  -- [tirar a regra item_zerado do gatilho; ou trocar "<= 0" por "< 0"]
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_zero));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:item_zerado' then
    raise exception 'FALHOU (G1): item de R$ 0,00 devia dar SK108 trava_conferencia:item_zerado (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- Os dois juntos, na ordem da tabela do programa; o desconto que zera o
  -- item também conta. [trocar a conta por "preco_unitario <= 0"]
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_dois));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:os_sem_veiculo,item_zerado' then
    raise exception 'FALHOU (G2): sem veículo e item zerado pelo desconto devia listar os dois (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- Meio centavo arredonda pra 1 centavo (como Math.round no programa): não é
  -- zero. [trocar round por trunc/floor]
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_meio));
  if t.codigo is not null then
    raise exception 'FALHOU (G3): item de 0,5 × 0,01 (meio centavo) não é zero e devia encerrar (veio %: %)', t.codigo, t.mensagem;
  end if;

  perform set_config('request.jwt.claim.sub', o_lib::text, true);
  insert into liberacoes (ordem_id, regra, motivo) values (os_zero, 'item_zerado', 'cortesia');
  -- Liberar uma regra não libera a outra.
  insert into liberacoes (ordem_id, regra, motivo) values (os_dois, 'item_zerado', 'cortesia');
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_dois));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:os_sem_veiculo' then
    raise exception 'FALHOU (G4): com só item_zerado liberado, devia faltar os_sem_veiculo (veio %: %)', t.codigo, t.mensagem;
  end if;

  perform set_config('request.jwt.claim.sub', o_os::text, true);
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', os_zero));
  if t.codigo is not null then
    raise exception 'FALHOU (G5): com "cortesia" liberada, o item de R$ 0,00 devia encerrar (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- -----------------------------------------------------------------
  -- H. A km do veículo: sobe ao encerrar, nunca desce — por quem só tem OS
  -- -----------------------------------------------------------------
  -- v1 tinha 10.000; a os_meio (9.000) já encerrou acima e não desceu; a
  -- os_zero (11.000) subiu.
  reset role;
  if (select km_atual from veiculos where id = v1) <> 11000 then
    raise exception 'FALHOU (H1): depois das OS de 9.000 e 11.000, o v1 devia estar em 11.000 (está em %)',
      (select km_atual from veiculos where id = v1);
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  -- Quem só tem OS não grava em veículos direto (0069)... [conferência do preparo]
  update veiculos set km_atual = 99999 where id = v1;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU (H2): quem só tem OS gravou em veículos direto (o preparo mudou?)';
  end if;
  -- ...mas o encerramento sobe a km. [tirar o security definer de km_do_veiculo_ao_encerrar]
  update ordens_servico set status = 'concluida' where id = os_alta;
  -- E uma OS com km menor não desce. [tirar o "km_atual < new.km_entrada"]
  -- pela função: desde a 0116 (#1325) a API não fatura por update direto
  perform t_fatura(os_baixa, 'Pix', 1, 100, o_os);
  reset role;
  if (select km_atual from veiculos where id = v1) <> 12000 then
    raise exception 'FALHOU (H3): o v1 devia estar em 12.000 (subiu com a OS de 12.000 e não desceu com a de 5.000), está em %',
      (select km_atual from veiculos where id = v1);
  end if;
  -- Mudar a km de OS já encerrada (concluída → faturada) não mexe no veículo:
  -- só a passagem pra encerrada conta. [tirar o "old.status not in" do gatilho da km]
  update ordens_servico set km_entrada = 15000 where id = os_alta;
  update ordens_servico set status = 'faturada' where id = os_alta;
  if (select km_atual from veiculos where id = v1) <> 12000 then
    raise exception 'FALHOU (H4): faturar uma OS que já estava concluída mexeu na km do veículo (está em %)',
      (select km_atual from veiculos where id = v1);
  end if;
  set local role authenticated;

  -- -----------------------------------------------------------------
  -- I. Venda de balcão sem km fatura normal
  -- -----------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  t := pg_temp.t1108_tentar(format('select t_fatura(%L, %L, 1, 70, %L)', venda, 'Dinheiro', o_os));
  if t.codigo is not null or (select status from ordens_servico where id = venda) <> 'faturada' then
    raise exception 'FALHOU (I1): a venda de balcão sem km devia faturar (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- -----------------------------------------------------------------
  -- J. A OS faturada de antes continua igual, e atualiza noutros campos
  -- -----------------------------------------------------------------
  -- [tirar o "new.status = old.status then return" do começo do gatilho]
  t := pg_temp.t1108_tentar(format(
    'update ordens_servico set descricao_problema = %L, status = %L where id = %L', 'Anotação nova', 'faturada', os_velha));
  if t.codigo is not null then
    raise exception 'FALHOU (J1): a OS faturada antiga (sem km, sem veículo, item zero) devia aceitar update (veio %: %)', t.codigo, t.mensagem;
  end if;
  reset role;
  select status, forma_pagamento, descricao_problema into linha from ordens_servico where id = os_velha;
  if linha.status <> 'faturada' or linha.forma_pagamento is distinct from 'Dinheiro'
     or linha.descricao_problema is distinct from 'Anotação nova' then
    raise exception 'FALHOU (J2): a OS faturada antiga não ficou como devia (%)', linha;
  end if;
  if exists (select 1 from liberacoes where ordem_id = os_velha) then
    raise exception 'FALHOU (J3): a migration inventou liberação pra OS antiga';
  end if;
  set local role authenticated;

  -- -----------------------------------------------------------------
  -- K. Orçamento pulando pra concluída: a trava de transição de sempre
  --    (o gatilho do número roda antes deste, pela ordem do nome)
  -- -----------------------------------------------------------------
  -- [renomear o gatilho da 0101 pra um nome que venha antes de
  -- "trigger_definir_numero_ordem_servico": vem SK108 em vez de 23514]
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', orc));
  if t.codigo is distinct from '23514' or t.mensagem not like '%ck_ordens_servico_transicao_orcamento%' then
    raise exception 'FALHOU (K1): orçamento pra concluída devia esbarrar na trava de transição (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- -----------------------------------------------------------------
  -- L. Os atalhos pela API (parecer da dona, 14/12/2026)
  -- -----------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', o_os::text, true);

  -- L1/L2. Atalho 1: inserir a OS JÁ encerrada, sem passar pelo update.
  -- [tirar "insert or" do create trigger]
  t := pg_temp.t1108_tentar(format(
    'insert into ordens_servico (loja_id, cliente_id, status) values (%L, %L, %L)', loja_a, cliente, 'concluida'));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:os_sem_veiculo' then
    raise exception 'FALHOU (L1): inserir OS já concluída sem veículo devia dar SK108 (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1108_tentar(format(
    'insert into ordens_servico (loja_id, cliente_id, veiculo_id, status) values (%L, %L, %L, %L)',
    loja_a, cliente, v2, 'faturada'));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:km_faltando' then
    raise exception 'FALHOU (L2): inserir OS já faturada sem km devia dar SK108 (veio %: %)', t.codigo, t.mensagem;
  end if;
  -- O admin também não. [pôr "or operador_atual_e_admin()" no teste do insert]
  perform set_config('request.jwt.claim.sub', o_adm::text, true);
  t := pg_temp.t1108_tentar(format(
    'insert into ordens_servico (loja_id, cliente_id, status) values (%L, %L, %L)', loja_a, cliente, 'faturada'));
  if t.codigo is distinct from 'SK108' then
    raise exception 'FALHOU (L3): o admin inseriu OS já faturada sem veículo (veio %: %)', t.codigo, t.mensagem;
  end if;
  perform set_config('request.jwt.claim.sub', o_os::text, true);

  -- L4/L5. Atalho 2: concluir certo, depois apagar a km e faturar.
  -- [voltar o "or old.status in ('concluida', 'faturada')" no começo do gatilho]
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v1, 13000, 'em_andamento') returning id into os_ok;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os_ok, 'servico', 'Alinhamento', 1, 100);
  update ordens_servico set status = 'concluida' where id = os_ok;
  update ordens_servico set km_entrada = null where id = os_ok;
  t := pg_temp.t1108_tentar(format('select t_fatura(%L, %L, 1, 100, %L)', os_ok, 'Pix', o_os));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:km_faltando' then
    raise exception 'FALHOU (L4): concluir, apagar a km e faturar devia dar SK108 km_faltando (veio %: %)', t.codigo, t.mensagem;
  end if;
  if (select status from ordens_servico where id = os_ok) <> 'concluida' then
    raise exception 'FALHOU (L5): a recusa ao faturar gravou o status';
  end if;
  -- Com a liberação registrada (motivo, quem, quando), fatura.
  perform set_config('request.jwt.claim.sub', o_lib::text, true);
  insert into liberacoes (ordem_id, regra, motivo) values (os_ok, 'km_faltando', 'odômetro quebrado');
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  t := pg_temp.t1108_tentar(format('select t_fatura(%L, %L, 1, 100, %L)', os_ok, 'Pix', o_os));
  if t.codigo is not null or (select status from ordens_servico where id = os_ok) <> 'faturada' then
    raise exception 'FALHOU (L6): com a liberação, a OS concluída sem km devia faturar (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- L7. O mesmo atalho com um item zerado entrando depois de concluir.
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v1, 13000, 'em_andamento') returning id into os_ok2;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os_ok2, 'servico', 'Alinhamento', 1, 100);
  update ordens_servico set status = 'concluida' where id = os_ok2;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os_ok2, 'servico', 'Calibragem', 1, 0);
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'faturada', os_ok2));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:item_zerado' then
    raise exception 'FALHOU (L7): item zerado entrando depois de concluir devia dar SK108 ao faturar (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- L8/L9. Trocar a OS pra venda de balcão (que fica fora da trava) não escapa.
  -- [tirar o bloco do ck_ordens_servico_tipo_balcao do gatilho]
  insert into ordens_servico (loja_id, cliente_id, status)
    values (loja_a, cliente, 'em_andamento') returning id into os_troca;
  t := pg_temp.t1108_tentar(format('update ordens_servico set tipo = %L where id = %L', 'venda_balcao', os_troca));
  if t.codigo is distinct from '23514' or t.mensagem not like '%ck_ordens_servico_tipo_balcao%' then
    raise exception 'FALHOU (L8): OS virando venda de balcão devia esbarrar em ck_ordens_servico_tipo_balcao (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1108_tentar(format(
    'update ordens_servico set tipo = %L, status = %L where id = %L', 'venda_balcao', 'concluida', os_troca));
  if t.codigo is distinct from '23514' then
    raise exception 'FALHOU (L9): trocar o tipo e encerrar de uma vez devia ser recusado (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- -----------------------------------------------------------------
  -- M. Item de R$ 0,00 no balcão não prende a venda (achado 3, com a #888);
  --    na OS comum continua preso sem liberação
  -- -----------------------------------------------------------------
  -- M1. A venda de balcão como o programa grava (insert concluída, por quem
  -- está logado, depois os itens), com um item de cortesia, fatura.
  -- [tirar o "if v_balcao then return new" do gatilho]
  insert into ordens_servico (loja_id, cliente_id, tipo, status)
    values (loja_a, consumidor, 'venda_balcao', 'concluida') returning id into bal_zero;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario) values
    (bal_zero, 'peca',    'Palheta',    1, 35),
    (bal_zero, 'servico', 'Calibragem', 1, 0);
  t := pg_temp.t1108_tentar(format('select t_fatura(%L, %L, 1, 35, %L)', bal_zero, 'Dinheiro', o_os));
  if t.codigo is not null or (select status from ordens_servico where id = bal_zero) <> 'faturada' then
    raise exception 'FALHOU (M1): venda de balcão com item de R$ 0,00 devia faturar (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- M2. O orçamento de balcão (#888) com item zerado: orçamento → aprovado
  -- (em andamento) → concluída → faturada, sem pedir liberação.
  insert into ordens_servico (loja_id, cliente_id, tipo, status)
    values (loja_a, consumidor, 'venda_balcao', 'orcamento') returning id into bal_orc;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario) values
    (bal_orc, 'peca',    'Palheta',    1, 35),
    (bal_orc, 'servico', 'Calibragem', 1, 0);
  update ordens_servico set status = 'em_andamento' where id = bal_orc;
  t := pg_temp.t1108_tentar(format('update ordens_servico set status = %L where id = %L', 'concluida', bal_orc));
  if t.codigo is not null then
    raise exception 'FALHOU (M2): orçamento de balcão com item de R$ 0,00 devia concluir (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1108_tentar(format('select t_fatura(%L, %L, 1, 35, %L)', bal_orc, 'Pix', o_os));
  if t.codigo is not null or (select status from ordens_servico where id = bal_orc) <> 'faturada' then
    raise exception 'FALHOU (M3): orçamento de balcão virado venda devia faturar (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- M4. Na OS comum, o item zerado continua preso sem liberação, também
  -- pelo faturar direto. [trocar o teste do balcão por "true"]
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values (loja_a, cliente, v1, 13000, 'em_andamento') returning id into os_com;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario) values
    (os_com, 'servico', 'Alinhamento', 1, 100),
    (os_com, 'servico', 'Calibragem',  1, 0);
  t := pg_temp.t1108_tentar(format('select t_fatura(%L, %L, 1, 100, %L)', os_com, 'Pix', o_os));
  if t.codigo is distinct from 'SK108' or t.mensagem is distinct from 'trava_conferencia:item_zerado' then
    raise exception 'FALHOU (M4): OS comum com item zerado devia continuar presa sem liberação (veio %: %)', t.codigo, t.mensagem;
  end if;

  reset role;
end $$;

rollback;

\echo TODAS AS CHECAGENS PASSARAM
