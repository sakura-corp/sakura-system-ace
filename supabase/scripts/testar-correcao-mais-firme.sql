-- Sakura System — AutoCenter Edition
-- TESTE da migration 0099 (correção de valor mais firme, tarefa #1195). NÃO é
-- migration, e NUNCA deve ser rodado no Supabase de verdade: grava e apaga
-- dado de teste.
--
-- A promessa:
--   • `corrigir_os_faturada` só aceita as formas de pagamento que o programa
--     conhece (dinheiro, pix, cartao_debito, cartao_credito); outra é
--     recusada sem gravar nada;
--   • a Entrada e a Devolução da correção ficam ligadas à linha do histórico
--     (`caixa_movimentos.correcao_id`), e a conta nova da diferença também
--     (`contas_receber.correcao_id`);
--   • a linha do histórico guarda TODAS as contas que a correção mexeu
--     (`contas_receber_ids`), inclusive quando abate duas contas pendentes;
--   • `receber_conta_receber` recebe numa transação só, com a conta travada:
--     lança a Entrada (ligada à correção, se a conta veio de uma) e marca a
--     conta recebida; recusa, SEM LANÇAR NADA, a conta que uma correção mudou
--     (SKMUD), a que já foi recebida ou zerada, valor zero e quem não tem
--     Contas a Receber nem Caixa; sem login não chama;
--   • o passo 5 da migration preenche as ligações do que a 0092 já tinha
--     gravado (o histórico, a Entrada/Devolução, a conta da diferença e a
--     Entrada de quando ela foi recebida pela versão anterior), sem mexer no
--     que já está ligado nem marcar o que não é correção (G, rodando a
--     migration de novo por cima).
--
-- Como rodar: `npm run test:sql -- testar-correcao-mais-firme` (no CI, sozinho).
-- Terminou imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

create function pg_temp.t1195_corrigir(
  p_ordem uuid, p_itens jsonb, p_hoje date, p_total numeric,
  p_acerto text, p_forma text, p_venc date, p_chave uuid,
  out linha_id uuid, out codigo text, out mensagem text)
language plpgsql
as $$
begin
  linha_id := corrigir_os_faturada(p_ordem, p_itens, 'teste da #1195', p_hoje, p_total,
                                   p_acerto, p_forma, p_venc, p_chave, true, auth.uid());
  codigo := null;
  mensagem := null;
exception when others then
  linha_id := null;
  codigo := sqlstate;
  mensagem := sqlerrm;
end;
$$;

create function pg_temp.t1195_receber(
  p_conta uuid, p_esperado numeric, p_valor numeric, p_forma text,
  out movimento_id uuid, out codigo text, out mensagem text,
  p_diferenca text default null)
language plpgsql
as $$
begin
  movimento_id := receber_conta_receber(p_conta, p_esperado, p_valor, p_forma, p_diferenca);
  codigo := null;
  mensagem := null;
exception when others then
  movimento_id := null;
  codigo := sqlstate;
  mensagem := sqlerrm;
end;
$$;

do $$
declare
  assinatura text := 'receber_conta_receber(uuid, numeric, numeric, text, text)';
  loja_a   uuid := '11950000-0000-0000-0000-00000000000a';
  gerente  uuid := '11951111-0000-0000-0000-00000000000a';  -- admin da loja A
  receb    uuid := '11951111-0000-0000-0000-00000000000c';  -- só Contas a Receber
  estoq    uuid := '11951111-0000-0000-0000-00000000000d';  -- só Estoque
  cliente  uuid := '11952222-0000-0000-0000-000000000001';
  serv     uuid := '11955555-0000-0000-0000-000000000001';
  os_pago  uuid := '11956666-0000-0000-0000-000000000001';  -- sobe, paga agora
  os_duas  uuid := '11956666-0000-0000-0000-000000000002';  -- duas contas de correção
  os_dev   uuid := '11956666-0000-0000-0000-000000000003';  -- desce, devolve
  os_meio  uuid := '11956666-0000-0000-0000-000000000004';  -- correção no meio do receber
  os_fat   uuid := '11956666-0000-0000-0000-000000000005';  -- conta do faturamento
  i_pago   uuid := '11957777-0000-0000-0000-000000000001';
  i_duas   uuid := '11957777-0000-0000-0000-000000000002';
  i_dev    uuid := '11957777-0000-0000-0000-000000000003';
  i_meio   uuid := '11957777-0000-0000-0000-000000000004';
  i_fat    uuid := '11957777-0000-0000-0000-000000000005';
  conta_fat uuid := '11958888-0000-0000-0000-000000000005';
  k1 uuid := '11959999-0000-0000-0000-000000000001';
  k2 uuid := '11959999-0000-0000-0000-000000000002';
  k3 uuid := '11959999-0000-0000-0000-000000000003';
  k4 uuid := '11959999-0000-0000-0000-000000000004';
  k5 uuid := '11959999-0000-0000-0000-000000000005';
  k6 uuid := '11959999-0000-0000-0000-000000000006';
  k7 uuid := '11959999-0000-0000-0000-000000000007';
  kx uuid := '11959999-0000-0000-0000-0000000000ff';
  ontem    timestamptz := now() - interval '1 day';
  hoje     date := (now() at time zone 'UTC')::date;
  t        record;
  r        record;
  linha    record;
  l_pago   uuid;
  l_dif50  uuid;
  l_dif30  uuid;
  l_abate  uuid;
  l_dev    uuid;
  l_meio   uuid;
  conta50  uuid;
  conta30  uuid;
  conta_meio uuid;
  mov      record;
  n        int;
  n_antes  int;
begin
  -- -----------------------------------------------------------------
  -- A. Quem pode chamar o "Receber"
  -- -----------------------------------------------------------------
  if has_function_privilege('anon', assinatura, 'execute') then
    raise exception 'FALHOU (A1): quem não está logado (anon) pode chamar receber_conta_receber';
  end if;
  if not has_function_privilege('authenticated', assinatura, 'execute') then
    raise exception 'FALHOU (A2): quem está logado não pode chamar receber_conta_receber';
  end if;

  -- -----------------------------------------------------------------
  -- O preparo (como dono do banco)
  -- -----------------------------------------------------------------
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A (teste #1195)', 'Araraquara', 'SP');
  insert into auth.users (id) values (gerente), (receb), (estoq) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (gerente, 't1195_g', 'Gerente A (teste #1195)', true, array['painel'], true),
    (receb,   't1195_r', 'Recebedor A (teste #1195)', false, array['painel', 'contas_receber'], true),
    (estoq,   't1195_e', 'Estoquista A (teste #1195)', false, array['painel', 'estoque'], true);
  insert into operador_lojas (operador_id, loja_id) values (gerente, loja_a), (receb, loja_a), (estoq, loja_a);
  insert into clientes (id, nome) values (cliente, 'Cliente (teste #1195)');
  insert into servicos (id, descricao, preco_padrao) values (serv, 'Alinhamento (teste #1195)', 100);

  insert into ordens_servico (id, numero, loja_id, cliente_id, status, forma_pagamento, parcelas, data_fechamento) values
    (os_pago, 9501, loja_a, cliente, 'faturada', 'Pix', 1, ontem),
    (os_duas, 9502, loja_a, cliente, 'faturada', 'Pix', 1, ontem),
    (os_dev,  9503, loja_a, cliente, 'faturada', 'Pix', 1, ontem),
    (os_meio, 9504, loja_a, cliente, 'faturada', 'Pix', 1, ontem),
    (os_fat,  9505, loja_a, cliente, 'faturada', 'Pix', 1, ontem);
  insert into ordens_servico_itens (id, ordem_servico_id, tipo, servico_id, descricao, quantidade, preco_unitario) values
    (i_pago, os_pago, 'servico', serv, 'Alinhamento', 1, 100),
    (i_duas, os_duas, 'servico', serv, 'Alinhamento', 1, 100),
    (i_dev,  os_dev,  'servico', serv, 'Alinhamento', 1, 100),
    (i_meio, os_meio, 'servico', serv, 'Alinhamento', 1, 100),
    (i_fat,  os_fat,  'servico', serv, 'Alinhamento', 1, 100);
  insert into caixa_movimentos (loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao, data) values
    (loja_a, os_pago, 'entrada', 'pix', 100, 'Faturamento da OS 9501', ontem),
    (loja_a, os_duas, 'entrada', 'pix', 100, 'Faturamento da OS 9502', ontem),
    (loja_a, os_dev,  'entrada', 'pix', 100, 'Faturamento da OS 9503', ontem),
    (loja_a, os_meio, 'entrada', 'pix', 100, 'Faturamento da OS 9504', ontem);
  -- A os_fat foi faturada "a receber depois": a conta do faturamento, em aberto.
  insert into contas_receber (id, loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, status) values
    (conta_fat, loja_a, cliente, os_fat, 'Faturamento da OS 9505', 100, hoje + 10, 'pendente');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gerente::text, true);

  -- -----------------------------------------------------------------
  -- B. Forma de pagamento que o programa não conhece: recusada no banco
  -- -----------------------------------------------------------------
  t := pg_temp.t1195_corrigir(os_pago, jsonb_build_array(jsonb_build_object('id', i_pago, 'preco_unitario', 150)),
    hoje, 100, 'pago_agora', 'boleto', null, kx);
  if t.codigo is null or t.mensagem not like 'Forma de pagamento desconhecida%' then
    raise exception 'FALHOU (B1): a forma "boleto" passou ou levou outro erro: % %', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1195_corrigir(os_dev, jsonb_build_array(jsonb_build_object('id', i_dev, 'preco_unitario', 80)),
    hoje, 100, 'devolvido', 'cheque', null, kx);
  if t.codigo is null or t.mensagem not like 'Forma de pagamento desconhecida%' then
    raise exception 'FALHOU (B2): a forma "cheque" passou na devolução ou levou outro erro: % %', t.codigo, t.mensagem;
  end if;
  reset role;
  if exists (select 1 from caixa_movimentos where ordem_servico_id in (os_pago, os_dev) and data > ontem + interval '1 minute')
     or exists (select 1 from ordens_servico_trocas where ordem_servico_id in (os_pago, os_dev))
     or (select preco_unitario from ordens_servico_itens where id = i_pago) <> 100 then
    raise exception 'FALHOU (B3): a forma recusada deixou algo gravado';
  end if;

  -- -----------------------------------------------------------------
  -- C. A Entrada da correção fica ligada à linha do histórico
  -- -----------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  t := pg_temp.t1195_corrigir(os_pago, jsonb_build_array(jsonb_build_object('id', i_pago, 'preco_unitario', 150)),
    hoje, 100, 'pago_agora', 'cartao_credito', null, k1);
  if t.codigo is not null then
    raise exception 'FALHOU (C1): a correção paga agora no cartão foi recusada: % %', t.codigo, t.mensagem;
  end if;
  l_pago := t.linha_id;
  reset role;
  select * into linha from ordens_servico_trocas where id = l_pago;
  select * into mov from caixa_movimentos where id = linha.caixa_movimento_id;
  if mov.id is null or mov.correcao_id is distinct from l_pago or mov.valor <> 50 or mov.forma_pagamento <> 'cartao_credito' then
    raise exception 'FALHOU (C2): a Entrada da correção não ficou ligada à linha do histórico (correcao_id %, valor %)',
      mov.correcao_id, mov.valor;
  end if;
  if (select correcao_id from caixa_movimentos where ordem_servico_id = os_pago and data <= ontem + interval '1 minute') is not null then
    raise exception 'FALHOU (C3): o lançamento do faturamento ficou marcado como correção';
  end if;
  if coalesce(cardinality(linha.contas_receber_ids), 0) <> 0 then
    raise exception 'FALHOU (C4): "paga agora" guardou conta a receber no histórico: %', linha.contas_receber_ids;
  end if;

  -- -----------------------------------------------------------------
  -- D. Duas contas de correção pendentes, e uma correção que abate as duas
  -- -----------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  t := pg_temp.t1195_corrigir(os_duas, jsonb_build_array(jsonb_build_object('id', i_duas, 'preco_unitario', 150)),
    hoje, 100, 'a_receber', null, hoje + 10, k2);
  if t.codigo is not null then
    raise exception 'FALHOU (D1): a primeira diferença a receber foi recusada: % %', t.codigo, t.mensagem;
  end if;
  l_dif50 := t.linha_id;
  t := pg_temp.t1195_corrigir(os_duas, jsonb_build_array(jsonb_build_object('id', i_duas, 'preco_unitario', 180)),
    hoje, 150, 'a_receber', null, hoje + 10, k3);
  if t.codigo is not null then
    raise exception 'FALHOU (D2): a segunda diferença a receber foi recusada: % %', t.codigo, t.mensagem;
  end if;
  l_dif30 := t.linha_id;
  reset role;

  select id into conta50 from contas_receber where ordem_servico_id = os_duas and origem = 'correcao' and valor = 50;
  select id into conta30 from contas_receber where ordem_servico_id = os_duas and origem = 'correcao' and valor = 30;
  if conta50 is null or conta30 is null then
    raise exception 'FALHOU (D3): as duas contas de correção (50 e 30) não foram criadas';
  end if;
  if (select correcao_id from contas_receber where id = conta50) is distinct from l_dif50
     or (select correcao_id from contas_receber where id = conta30) is distinct from l_dif30 then
    raise exception 'FALHOU (D4): a conta da diferença não ficou ligada à correção que a criou';
  end if;
  if (select contas_receber_ids from ordens_servico_trocas where id = l_dif50) is distinct from array[conta50] then
    raise exception 'FALHOU (D5): o histórico da primeira diferença não guardou a conta dela';
  end if;

  -- Na loja, cada correção é uma transação, e a de 30 nasce depois. Aqui as
  -- duas nasceram na MESMA transação (o mesmo `now()`): sem isto, "a mais
  -- nova" seria decidida pelo id sorteado e o teste ficaria instável.
  update contas_receber set criado_em = criado_em + interval '1 minute' where id = conta30;

  -- Desce 70 (de 180 pra 110): a de 30 (a mais nova) zera e a de 50 fica 10.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  t := pg_temp.t1195_corrigir(os_duas, jsonb_build_array(jsonb_build_object('id', i_duas, 'preco_unitario', 110)),
    hoje, 180, 'conta_aberta', null, null, k4);
  if t.codigo is not null then
    raise exception 'FALHOU (D6): o abatimento das duas contas foi recusado: % %', t.codigo, t.mensagem;
  end if;
  l_abate := t.linha_id;
  reset role;
  select * into linha from ordens_servico_trocas where id = l_abate;
  if coalesce(cardinality(linha.contas_receber_ids), 0) <> 2
     or not (linha.contas_receber_ids @> array[conta50, conta30]) then
    raise exception 'FALHOU (D7): o histórico não guardou as duas contas abatidas: %', linha.contas_receber_ids;
  end if;
  if linha.conta_receber_id is distinct from conta30 then
    raise exception 'FALHOU (D8): conta_receber_id deixou de apontar a mais nova (a versão anterior lê ela)';
  end if;
  if (select valor from contas_receber where id = conta50) <> 10
     or (select status from contas_receber where id = conta30) <> 'recebido'
     or (select valor from contas_receber where id = conta30) <> 0 then
    raise exception 'FALHOU (D9): o abatimento não deixou 10 na de 50 e zero na de 30';
  end if;

  -- -----------------------------------------------------------------
  -- E. A Devolução fica ligada à linha do histórico
  -- -----------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  t := pg_temp.t1195_corrigir(os_dev, jsonb_build_array(jsonb_build_object('id', i_dev, 'preco_unitario', 80)),
    hoje, 100, 'devolvido', 'dinheiro', null, k5);
  if t.codigo is not null then
    raise exception 'FALHOU (E1): a devolução foi recusada: % %', t.codigo, t.mensagem;
  end if;
  l_dev := t.linha_id;
  reset role;
  select * into mov from caixa_movimentos where ordem_servico_id = os_dev and tipo = 'saida';
  if mov.id is null or mov.correcao_id is distinct from l_dev or mov.valor <> 20 then
    raise exception 'FALHOU (E2): a Devolução não ficou ligada à linha do histórico (correcao_id %)', mov.correcao_id;
  end if;

  -- -----------------------------------------------------------------
  -- F. O "Receber", numa transação só
  -- -----------------------------------------------------------------
  -- F1. Quem só tem Contas a Receber recebe a conta de 10: a Entrada nasce
  -- ligada à correção que criou a conta, e a conta fica recebida.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', receb::text, true);
  r := pg_temp.t1195_receber(conta50, 10, 10, 'pix');
  if r.codigo is not null or r.movimento_id is null then
    raise exception 'FALHOU (F1): receber a conta de 10 foi recusado: % %', r.codigo, r.mensagem;
  end if;
  reset role;
  select * into mov from caixa_movimentos where id = r.movimento_id;
  if mov.tipo <> 'entrada' or mov.valor <> 10 or mov.forma_pagamento <> 'pix'
     or mov.ordem_servico_id is distinct from os_duas or mov.correcao_id is distinct from l_dif50
     or mov.loja_id <> loja_a then
    raise exception 'FALHOU (F2): a Entrada do recebimento veio errada (valor %, correcao_id %)', mov.valor, mov.correcao_id;
  end if;
  if (select status from contas_receber where id = conta50) <> 'recebido'
     or (select caixa_movimento_id from contas_receber where id = conta50) is distinct from r.movimento_id
     or (select operador_id from contas_receber where id = conta50) is distinct from receb
     or (select data_recebimento from contas_receber where id = conta50) is null then
    raise exception 'FALHOU (F3): a conta não ficou recebida e ligada à Entrada';
  end if;

  -- F4. A mesma conta de novo: recusa, sem lançar.
  select count(*) into n_antes from caixa_movimentos where loja_id = loja_a;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', receb::text, true);
  r := pg_temp.t1195_receber(conta50, 10, 10, 'pix');
  if r.codigo is distinct from 'SKMUD' or r.mensagem not like '%já foi recebida%' then
    raise exception 'FALHOU (F4): receber de novo não recusou com SKMUD: % %', r.codigo, r.mensagem;
  end if;
  -- F5. A conta zerada pela correção: recusa, sem lançar.
  r := pg_temp.t1195_receber(conta30, 30, 30, 'pix');
  if r.codigo is distinct from 'SKMUD' then
    raise exception 'FALHOU (F5): receber a conta zerada pela correção não recusou: % %', r.codigo, r.mensagem;
  end if;
  reset role;
  select count(*) into n from caixa_movimentos where loja_id = loja_a;
  if n <> n_antes then
    raise exception 'FALHOU (F6): uma recusa do Receber lançou no Caixa';
  end if;

  -- F7. A correção muda a conta NO MEIO: a tela mostrou 20, a correção
  -- abateu 5 (a conta tem 15). Receber "20" é recusado, sem lançar nada.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  t := pg_temp.t1195_corrigir(os_meio, jsonb_build_array(jsonb_build_object('id', i_meio, 'preco_unitario', 120)),
    hoje, 100, 'a_receber', null, hoje + 10, k6);
  if t.codigo is not null then
    raise exception 'FALHOU (F7): a diferença de 20 a receber foi recusada: % %', t.codigo, t.mensagem;
  end if;
  l_meio := t.linha_id;
  reset role;
  select id into conta_meio from contas_receber where ordem_servico_id = os_meio and origem = 'correcao';
  -- (a tela abre aqui, mostrando 20) e, em outro computador, a correção:
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  t := pg_temp.t1195_corrigir(os_meio, jsonb_build_array(jsonb_build_object('id', i_meio, 'preco_unitario', 115)),
    hoje, 120, 'conta_aberta', null, null, k7);
  if t.codigo is not null then
    raise exception 'FALHOU (F8): a correção que abate 5 foi recusada: % %', t.codigo, t.mensagem;
  end if;
  reset role;
  select count(*) into n_antes from caixa_movimentos where loja_id = loja_a;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', receb::text, true);
  r := pg_temp.t1195_receber(conta_meio, 20, 20, 'pix');
  if r.codigo is distinct from 'SKMUD' or r.mensagem not like '%Atualize%' then
    raise exception 'FALHOU (F9): receber a conta que a correção mudou não recusou com SKMUD: % %', r.codigo, r.mensagem;
  end if;
  reset role;
  select count(*) into n from caixa_movimentos where loja_id = loja_a;
  if n <> n_antes
     or (select status from contas_receber where id = conta_meio) <> 'pendente'
     or (select valor from contas_receber where id = conta_meio) <> 15
     or (select caixa_movimento_id from contas_receber where id = conta_meio) is not null then
    raise exception 'FALHOU (F10): a recusa do Receber deixou algo gravado';
  end if;

  -- F11. Valor zero: recusa.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', receb::text, true);
  r := pg_temp.t1195_receber(conta_meio, 15, 0, 'pix');
  if r.codigo is null then
    raise exception 'FALHOU (F11): receber zero passou';
  end if;
  -- F12. Quem não tem Contas a Receber nem Caixa: recusa.
  perform set_config('request.jwt.claim.sub', estoq::text, true);
  r := pg_temp.t1195_receber(conta_meio, 15, 15, 'pix');
  if r.codigo is null then
    raise exception 'FALHOU (F12): quem só tem Estoque recebeu a conta';
  end if;
  reset role;
  if (select status from contas_receber where id = conta_meio) <> 'pendente' then
    raise exception 'FALHOU (F13): uma recusa marcou a conta como recebida';
  end if;

  -- F14. Com o valor que a conta tem agora, passa (e a Entrada aponta a
  -- correção que criou a conta).
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', receb::text, true);
  r := pg_temp.t1195_receber(conta_meio, 15, 15, 'dinheiro');
  if r.codigo is not null then
    raise exception 'FALHOU (F14): receber com o valor atual foi recusado: % %', r.codigo, r.mensagem;
  end if;
  reset role;
  if (select correcao_id from caixa_movimentos where id = r.movimento_id) is distinct from l_meio then
    raise exception 'FALHOU (F15): a Entrada do recebimento não apontou a correção que criou a conta';
  end if;

  -- F16. A conta do faturamento (não veio de correção): a Entrada não é
  -- marcada como correção.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', receb::text, true);
  r := pg_temp.t1195_receber(conta_fat, 100, 100, 'pix');
  if r.codigo is not null then
    raise exception 'FALHOU (F16): receber a conta do faturamento foi recusado: % %', r.codigo, r.mensagem;
  end if;
  reset role;
  if (select correcao_id from caixa_movimentos where id = r.movimento_id) is not null
     or (select valor from caixa_movimentos where id = r.movimento_id) <> 100
     or (select descricao from caixa_movimentos where id = r.movimento_id) <> 'Faturamento da OS 9505' then
    raise exception 'FALHOU (F17): a Entrada da conta do faturamento veio errada';
  end if;

  -- -----------------------------------------------------------------
  -- H. Parecer de 14/12: recebimento a menos, a mais, abatimento, forma,
  --    taxa do cartão por quem só tem Contas a Receber, e o operador
  --    que vem do login (nunca da tela)
  -- -----------------------------------------------------------------
  declare
    c_menos   uuid := '11958888-0000-0000-0000-0000000000a1';  -- 100, recebe 30 sem escolher, depois 30 com saldo
    c_vizinho uuid := '11958888-0000-0000-0000-0000000000a2';  -- 100, recebe 99,99
    c_centavo uuid := '11958888-0000-0000-0000-0000000000a3';  -- 100, recebe 0,01
    c_mais    uuid := '11958888-0000-0000-0000-0000000000a4';  -- 100, recebe 110
    c_abate   uuid := '11958888-0000-0000-0000-0000000000a5';  -- 100, recebe 30 e abate 70
    c_forma   uuid := '11958888-0000-0000-0000-0000000000a6';  -- formas
    c_cartao  uuid := '11958888-0000-0000-0000-0000000000a7';  -- débito, com taxa
    c_credito uuid := '11958888-0000-0000-0000-0000000000a8';  -- crédito, com taxa
    c_fat_par uuid := '11958888-0000-0000-0000-0000000000a9';  -- do faturamento, recebida em parte
    os_par    uuid := '11956666-0000-0000-0000-000000000009';
    i_par     uuid := '11957777-0000-0000-0000-000000000009';
    parte     record;
    conta     record;
  begin
    -- A OS já nasce faturada, como as antigas: monta-se como o dono do banco,
    -- sem o login que ficou da checagem anterior (o set_config local dura a
    -- transação inteira, e o `reset role` não o apaga). Com o login, a trava
    -- de conferências da 0101 (#1108) recusaria a OS sem veículo.
    perform set_config('request.jwt.claim.sub', '', true);
    insert into ordens_servico (id, numero, loja_id, cliente_id, status, forma_pagamento, parcelas, data_fechamento) values
      (os_par, 9509, loja_a, cliente, 'faturada', 'A receber', 1, ontem);
    insert into ordens_servico_itens (id, ordem_servico_id, tipo, servico_id, descricao, quantidade, preco_unitario) values
      (i_par, os_par, 'servico', serv, 'Alinhamento', 1, 100);
    insert into contas_receber (id, loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, status) values
      (c_menos,   loja_a, cliente, null, 'Avulsa H1 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_vizinho, loja_a, cliente, null, 'Avulsa H2 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_centavo, loja_a, cliente, null, 'Avulsa H3 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_mais,    loja_a, cliente, null, 'Avulsa H4 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_abate,   loja_a, cliente, null, 'Avulsa H5 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_forma,   loja_a, cliente, null, 'Avulsa H6 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_cartao,  loja_a, cliente, null, 'Avulsa H7 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_credito, loja_a, cliente, null, 'Avulsa H8 (teste #1195)', 100, hoje + 5, 'pendente'),
      (c_fat_par, loja_a, cliente, os_par, 'Faturamento da OS 9509', 100, hoje + 5, 'pendente');
    insert into configuracoes_taxas_maquininha (loja_id, forma, parcelas, taxa_percentual, prazo_dias) values
      (loja_a, 'cartao_debito', 1, 2.00, 1)
    on conflict do nothing;

    -- H1. Recebe 30 de 100 sem dizer o que fazer com o restante: recusa,
    -- sem lançar nada (antes: a conta virava "recebida" e os 70 sumiam).
    select count(*) into n_antes from caixa_movimentos where loja_id = loja_a;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_menos, 100, 30, 'pix');
    reset role;
    if r.codigo is null then
      raise exception 'FALHOU (H1): receber 30 de uma conta de 100, sem escolher o restante, passou (a conta encerrou em silêncio)';
    end if;
    select count(*) into n from caixa_movimentos where loja_id = loja_a;
    if n <> n_antes or (select status from contas_receber where id = c_menos) <> 'pendente'
       or (select valor from contas_receber where id = c_menos) <> 100 then
      raise exception 'FALHOU (H2): a recusa do recebimento a menos deixou algo gravado';
    end if;

    -- H3. Recebe 30 de 100 e o restante fica pendente: Entrada de 30; a
    -- própria conta continua pendente com 70; a parte recebida vira uma
    -- linha recebida de 30, ligada à Entrada e à conta de origem.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_menos, 100, 30, 'pix', 'fica_pendente');
    reset role;
    if r.codigo is not null then
      raise exception 'FALHOU (H3): receber 30 deixando 70 pendente foi recusado: % %', r.codigo, r.mensagem;
    end if;
    if (select valor from caixa_movimentos where id = r.movimento_id) <> 30 then
      raise exception 'FALHOU (H4): a Entrada do recebimento parcial não é de 30';
    end if;
    select * into conta from contas_receber where id = c_menos;
    if conta.status <> 'pendente' or conta.valor <> 70 or conta.caixa_movimento_id is not null then
      raise exception 'FALHOU (H5): o restante não ficou pendente na conta (status %, valor %)', conta.status, conta.valor;
    end if;
    select * into parte from contas_receber where parcial_de_id = c_menos;
    if parte.id is null or parte.status <> 'recebido' or parte.valor <> 30
       or parte.caixa_movimento_id is distinct from r.movimento_id
       or parte.origem <> 'recebimento_parcial' or parte.operador_id is distinct from receb
       or parte.cliente_id <> cliente or parte.loja_id <> loja_a or parte.data_recebimento is null then
      raise exception 'FALHOU (H6): a parte recebida não ficou registrada como recebida e ligada (%)', row_to_json(parte);
    end if;

    -- H7. Depois, os 70: a conta fecha com 70.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_menos, 70, 70, 'dinheiro');
    reset role;
    if r.codigo is not null or (select status from contas_receber where id = c_menos) <> 'recebido'
       or (select valor from contas_receber where id = c_menos) <> 70 then
      raise exception 'FALHOU (H7): receber o restante de 70 não fechou a conta: % %', r.codigo, r.mensagem;
    end if;

    -- H8. Vizinhos: 99,99 de 100 deixa 0,01; 0,01 de 100 deixa 99,99.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_vizinho, 100, 99.99, 'pix', 'fica_pendente');
    if r.codigo is not null then
      raise exception 'FALHOU (H8): receber 99,99 de 100 foi recusado: % %', r.codigo, r.mensagem;
    end if;
    r := pg_temp.t1195_receber(c_centavo, 100, 0.01, 'pix', 'fica_pendente');
    if r.codigo is not null then
      raise exception 'FALHOU (H9): receber 0,01 de 100 foi recusado: % %', r.codigo, r.mensagem;
    end if;
    reset role;
    if (select valor from contas_receber where id = c_vizinho) <> 0.01
       or (select status from contas_receber where id = c_vizinho) <> 'pendente'
       or (select valor from contas_receber where parcial_de_id = c_vizinho) <> 99.99
       or (select valor from contas_receber where id = c_centavo) <> 99.99
       or (select valor from contas_receber where parcial_de_id = c_centavo) <> 0.01 then
      raise exception 'FALHOU (H10): os vizinhos 99,99 e 0,01 não deixaram o saldo certo';
    end if;

    -- H11. Recebe 110 de 100 sem confirmar o excedente: recusa. A escolha
    -- errada pro caso (restante pendente quando veio a mais) também.
    select count(*) into n_antes from caixa_movimentos where loja_id = loja_a;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_mais, 100, 110, 'pix');
    if r.codigo is null then
      raise exception 'FALHOU (H11): receber 110 de 100 sem confirmar o excedente passou';
    end if;
    r := pg_temp.t1195_receber(c_mais, 100, 110, 'pix', 'fica_pendente');
    if r.codigo is null then
      raise exception 'FALHOU (H12): receber 110 de 100 com "restante pendente" passou';
    end if;
    r := pg_temp.t1195_receber(c_menos, 70, 30, 'pix', 'excedente');
    reset role;
    select count(*) into n from caixa_movimentos where loja_id = loja_a;
    if n <> n_antes then
      raise exception 'FALHOU (H13): uma recusa do excedente lançou no Caixa';
    end if;

    -- H14. Com o excedente confirmado: Entrada de 110, a conta recebida e o
    -- excedente de 10 registrado nela.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_mais, 100, 110, 'pix', 'excedente');
    reset role;
    select * into conta from contas_receber where id = c_mais;
    if r.codigo is not null or (select valor from caixa_movimentos where id = r.movimento_id) <> 110
       or conta.status <> 'recebido' or conta.valor_excedente is distinct from 10.00 then
      raise exception 'FALHOU (H14): o excedente confirmado não ficou registrado: % % (%)', r.codigo, r.mensagem, row_to_json(conta);
    end if;

    -- H15. Abatimento confirmado: Entrada de 30, a conta recebida, e o
    -- abatimento de 70 registrado com quem e quando.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_abate, 100, 30, 'pix', 'abater');
    reset role;
    select * into conta from contas_receber where id = c_abate;
    if r.codigo is not null or (select valor from caixa_movimentos where id = r.movimento_id) <> 30
       or conta.status <> 'recebido' or conta.valor_abatido is distinct from 70.00
       or conta.abatido_por_id is distinct from receb or conta.abatido_em is null
       or exists (select 1 from contas_receber where parcial_de_id = c_abate) then
      raise exception 'FALHOU (H15): o abatimento não ficou registrado (quanto, quem, quando): % % (%)', r.codigo, r.mensagem, row_to_json(conta);
    end if;

    -- H16. Forma desconhecida e forma vazia: recusa. Transferência (que a
    -- tela oferece): passa.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_forma, 100, 100, 'boleto');
    if r.codigo is null or r.mensagem not like 'Forma de pagamento desconhecida%' then
      raise exception 'FALHOU (H16): a forma "boleto" passou no Receber ou levou outro erro: % %', r.codigo, r.mensagem;
    end if;
    r := pg_temp.t1195_receber(c_forma, 100, 100, null);
    if r.codigo is null or r.mensagem not like 'Escolha a forma de pagamento%' then
      raise exception 'FALHOU (H17): receber sem forma de pagamento passou ou levou outro erro: % %', r.codigo, r.mensagem;
    end if;
    r := pg_temp.t1195_receber(c_forma, 100, 100, 'transferencia');
    reset role;
    if r.codigo is not null then
      raise exception 'FALHOU (H18): receber por transferência foi recusado: % %', r.codigo, r.mensagem;
    end if;

    -- H19. Quem só tem Contas a Receber lê a tabela de taxas e grava a taxa
    -- do cartão da Entrada que acabou de receber.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    if not exists (select 1 from configuracoes_taxas_maquininha where loja_id = loja_a and forma = 'cartao_debito') then
      raise exception 'FALHOU (H19): quem só tem Contas a Receber não lê a taxa da maquininha';
    end if;
    r := pg_temp.t1195_receber(c_cartao, 100, 100, 'cartao_debito');
    if r.codigo is not null then
      raise exception 'FALHOU (H20): receber no débito foi recusado: % %', r.codigo, r.mensagem;
    end if;
    begin
      perform registrar_taxa_do_cartao(r.movimento_id, 'cartao_debito', 1, 2.00, 1, true, 100, 2, 98,
        jsonb_build_array(jsonb_build_object('numero', 1, 'data_prevista', hoje + 1, 'valor', 98)));
    exception when others then
      raise exception 'FALHOU (H21): quem só tem Contas a Receber não gravou a taxa do débito: %', sqlerrm;
    end;
    reset role;
    if (select valor_taxa from caixa_taxas_cartao where movimento_id = r.movimento_id) is distinct from 2.00
       or (select count(*) from caixa_cartao_a_receber where movimento_id = r.movimento_id) <> 1 then
      raise exception 'FALHOU (H22): a taxa do débito do Receber não ficou gravada';
    end if;

    -- H23. Quem não tem Contas a Receber (nem Caixa, nem OS) continua sem
    -- conseguir gravar taxa: nem pela função, nem direto na tabela.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_credito, 100, 100, 'cartao_credito');
    perform set_config('request.jwt.claim.sub', estoq::text, true);
    begin
      perform registrar_taxa_do_cartao(r.movimento_id, 'cartao_credito', 1, 3.00, 30, true, 100, 3, 97,
        jsonb_build_array(jsonb_build_object('numero', 1, 'data_prevista', hoje + 30, 'valor', 97)));
      raise exception 'FALHOU (H23): quem só tem Estoque gravou a taxa do cartão';
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
    end;
    begin
      insert into caixa_taxas_cartao (movimento_id, loja_id, forma, parcelas, taxa_percentual, prazo_dias, valor_bruto, valor_taxa, valor_liquido)
      values (r.movimento_id, loja_a, 'cartao_credito', 1, 3.00, 30, 100, 3, 97);
      raise exception 'FALHOU (H24): quem só tem Estoque gravou direto na tabela de taxas';
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
    end;
    reset role;
    -- H25. Quem só tem Contas a Receber não grava taxa num lançamento que
    -- não é de uma conta a receber (o do faturamento da os_pago).
    select id into mov from caixa_movimentos where ordem_servico_id = os_pago and data <= ontem + interval '1 minute';
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    begin
      insert into caixa_taxas_cartao (movimento_id, loja_id, forma, parcelas, taxa_percentual, prazo_dias, valor_bruto, valor_taxa, valor_liquido)
      values (mov.id, loja_a, 'pix', 1, 0, 0, 100, 0, 100);
      raise exception 'FALHOU (H25): quem só tem Contas a Receber gravou taxa num lançamento que não é de conta a receber';
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
    end;
    reset role;

    -- H26. A conta do faturamento recebida em parte continua sendo A conta
    -- do faturamento (uma só por OS), pendente com o saldo: a correção que
    -- desce depois mexe nela ("conta em aberto").
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', receb::text, true);
    r := pg_temp.t1195_receber(c_fat_par, 100, 40, 'pix', 'fica_pendente');
    if r.codigo is not null then
      raise exception 'FALHOU (H26): receber 40 da conta do faturamento foi recusado: % %', r.codigo, r.mensagem;
    end if;
    perform set_config('request.jwt.claim.sub', gerente::text, true);
    t := pg_temp.t1195_corrigir(os_par, jsonb_build_array(jsonb_build_object('id', i_par, 'preco_unitario', 90)),
      hoje, 100, 'conta_aberta', null, null, '11959999-0000-0000-0000-0000000000a9');
    reset role;
    if t.codigo is not null or (select valor from contas_receber where id = c_fat_par) <> 50
       or (select status from contas_receber where id = c_fat_par) <> 'pendente' then
      raise exception 'FALHOU (H27): a correção não mexeu no saldo da conta do faturamento: % % (valor %)',
        t.codigo, t.mensagem, (select valor from contas_receber where id = c_fat_par);
    end if;

    -- H28. O operador vem do login: o gerente corrige mandando o id de outra
    -- pessoa, e quem fica gravado é o gerente.
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', gerente::text, true);
    perform corrigir_os_faturada(os_par, jsonb_build_array(jsonb_build_object('id', i_par, 'preco_unitario', 85)),
      'teste da #1195', hoje, 90, 'conta_aberta', null, null, '11959999-0000-0000-0000-0000000000aa', true, receb);
    reset role;
    if (select atualizado_por_id from ordens_servico where id = os_par) is distinct from gerente then
      raise exception 'FALHOU (H28): a correção gravou o operador que veio da tela, não o do login';
    end if;
  end;

end $$;

-- -----------------------------------------------------------------
-- G. O passo 5: o que a 0092 já gravou ganha as ligações
-- -----------------------------------------------------------------
-- A instalação já tem a 0099, então aqui o "antigo" é gravado à mão do jeito
-- que a 0092 gravava (sem correcao_id e sem contas_receber_ids), e a
-- migration roda de novo por cima, como na loja. O que A-F ligou é guardado
-- antes, pra conferir que rodar de novo não muda nada.
create temp table t1195_antes as
  select 'caixa' as tabela, id, correcao_id from caixa_movimentos where correcao_id is not null
  union all
  select 'conta', id, correcao_id from contas_receber where correcao_id is not null;

do $$
declare
  loja_a   uuid := '11950000-0000-0000-0000-00000000000a';
  cliente  uuid := '11952222-0000-0000-0000-000000000001';
  os_velha uuid := '11956666-0000-0000-0000-000000000006';
  ontem    timestamptz := now() - interval '1 day';
  hoje     date := (now() at time zone 'UTC')::date;
begin
  insert into ordens_servico (id, numero, loja_id, cliente_id, status, forma_pagamento, parcelas, data_fechamento) values
    (os_velha, 9506, loja_a, cliente, 'faturada', 'Pix', 1, ontem);

  -- Os lançamentos, todos sem ligação (como a 0092 deixava).
  insert into caixa_movimentos (id, loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao, data) values
    ('1195aaaa-0000-0000-0000-000000000001', loja_a, os_velha, 'entrada', 'pix', 100, 'Faturamento da OS 9506', ontem),
    ('1195aaaa-0000-0000-0000-000000000002', loja_a, os_velha, 'entrada', 'pix', 40, 'Correção da OS 9506 (paga agora)', ontem),
    ('1195aaaa-0000-0000-0000-000000000003', loja_a, os_velha, 'entrada', 'pix', 25, 'Recebimento da diferença da OS 9506', ontem),
    ('1195aaaa-0000-0000-0000-000000000004', loja_a, os_velha, 'entrada', 'pix', 60, 'Recebimento do faturamento da OS 9506', ontem),
    ('1195aaaa-0000-0000-0000-000000000005', loja_a, os_velha, 'saida', 'dinheiro', 10, 'Devolução da OS 9506', ontem);

  -- A conta da diferença (origem correcao), recebida pela versão anterior; e
  -- a conta do faturamento (origem faturamento), também recebida.
  insert into contas_receber (id, loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento,
                              status, data_recebimento, caixa_movimento_id, origem) values
    ('1195bbbb-0000-0000-0000-000000000001', loja_a, cliente, os_velha, 'Diferença da correção da OS 9506', 25,
     hoje, 'recebido', ontem, '1195aaaa-0000-0000-0000-000000000003', 'correcao'),
    ('1195bbbb-0000-0000-0000-000000000002', loja_a, cliente, os_velha, 'Faturamento da OS 9506', 60,
     hoje, 'recebido', ontem, '1195aaaa-0000-0000-0000-000000000004', 'faturamento');

  insert into ordens_servico_trocas (id, ordem_servico_id, loja_id, operador_id, motivo, total, tipo,
                                     total_antes, total_depois, acerto, caixa_movimento_id, conta_receber_id,
                                     contas_receber_ids) values
    -- paga agora: aponta a Entrada; nenhuma conta.
    ('1195cccc-0000-0000-0000-000000000001', os_velha, loja_a, null, 'velha paga agora', 140, 'correcao_valor',
     100, 140, 'pago_agora', '1195aaaa-0000-0000-0000-000000000002', null, '{}'),
    -- fica a receber: aponta a conta nova da diferença.
    ('1195cccc-0000-0000-0000-000000000002', os_velha, loja_a, null, 'velha a receber', 165, 'correcao_valor',
     140, 165, 'a_receber', null, '1195bbbb-0000-0000-0000-000000000001', '{}'),
    -- conta em aberto: aponta a conta do FATURAMENTO (que não vira correção).
    ('1195cccc-0000-0000-0000-000000000003', os_velha, loja_a, null, 'velha conta aberta', 160, 'correcao_valor',
     165, 160, 'conta_aberta', null, '1195bbbb-0000-0000-0000-000000000002', '{}'),
    -- já com a lista preenchida: não pode ser trocada pela de uma conta só.
    ('1195cccc-0000-0000-0000-000000000004', os_velha, loja_a, null, 'velha já com lista', 150, 'correcao_valor',
     160, 150, 'conta_aberta', null, '1195bbbb-0000-0000-0000-000000000002',
     array['1195bbbb-0000-0000-0000-000000000001', '1195bbbb-0000-0000-0000-000000000002']::uuid[]),
    -- devolução cuja Saída já está ligada a OUTRA linha: não pode mudar.
    ('1195cccc-0000-0000-0000-000000000005', os_velha, loja_a, null, 'velha devolução', 150, 'correcao_valor',
     160, 150, 'devolvido', '1195aaaa-0000-0000-0000-000000000005', null, '{}');
  update caixa_movimentos set correcao_id = '1195cccc-0000-0000-0000-000000000004'
   where id = '1195aaaa-0000-0000-0000-000000000005';
end $$;

-- Numa transação só, como o SQL Editor e o botão de atualizar os bancos
-- aplicam: é assim que o erro 55006 aparecia (o passo 5 da migration grava
-- nas chaves conferidas só no fim da transação e o passo 6 faz alter table
-- na mesma transação). Sem transação aqui, o psql confirma cada comando e
-- o erro não aparece — foi por isso que ele passou no CI e só quebrou ao
-- aplicar de verdade no banco de teste em 17/12/2026.
begin;
\ir ../migrations/0099_correcao_mais_firme.sql
commit;

do $$
declare
  v uuid[];
  n int;
begin
  -- G1. paga agora: a Entrada ganhou a ligação.
  if (select correcao_id from caixa_movimentos where id = '1195aaaa-0000-0000-0000-000000000002')
     is distinct from '1195cccc-0000-0000-0000-000000000001' then
    raise exception 'FALHOU (G1): a Entrada da correção "paga agora" antiga não ganhou a ligação';
  end if;
  if (select contas_receber_ids from ordens_servico_trocas where id = '1195cccc-0000-0000-0000-000000000001') <> '{}' then
    raise exception 'FALHOU (G2): a correção "paga agora" antiga ganhou conta no histórico';
  end if;

  -- G3. fica a receber: a conta da diferença ganhou a ligação, o histórico
  -- ganhou a lista, e a Entrada do recebimento (versão anterior) também.
  if (select correcao_id from contas_receber where id = '1195bbbb-0000-0000-0000-000000000001')
     is distinct from '1195cccc-0000-0000-0000-000000000002' then
    raise exception 'FALHOU (G3): a conta da diferença antiga não ganhou a ligação com a correção';
  end if;
  if (select contas_receber_ids from ordens_servico_trocas where id = '1195cccc-0000-0000-0000-000000000002')
     is distinct from array['1195bbbb-0000-0000-0000-000000000001']::uuid[] then
    raise exception 'FALHOU (G4): o histórico antigo "a receber" não ganhou a lista com a conta dele';
  end if;
  if (select correcao_id from caixa_movimentos where id = '1195aaaa-0000-0000-0000-000000000003')
     is distinct from '1195cccc-0000-0000-0000-000000000002' then
    raise exception 'FALHOU (G5): a Entrada do recebimento antigo da diferença não ganhou a ligação';
  end if;

  -- G6. conta em aberto: o histórico ganhou a lista, mas a conta do
  -- faturamento e o recebimento dela NÃO viram correção.
  if (select contas_receber_ids from ordens_servico_trocas where id = '1195cccc-0000-0000-0000-000000000003')
     is distinct from array['1195bbbb-0000-0000-0000-000000000002']::uuid[] then
    raise exception 'FALHOU (G6): o histórico antigo "conta em aberto" não ganhou a lista com a conta dele';
  end if;
  if (select correcao_id from contas_receber where id = '1195bbbb-0000-0000-0000-000000000002') is not null
     or (select correcao_id from caixa_movimentos where id = '1195aaaa-0000-0000-0000-000000000004') is not null then
    raise exception 'FALHOU (G7): a conta do faturamento (ou o recebimento dela) ficou marcada como correção';
  end if;
  if (select correcao_id from caixa_movimentos where id = '1195aaaa-0000-0000-0000-000000000001') is not null then
    raise exception 'FALHOU (G8): o lançamento do faturamento ficou marcado como correção';
  end if;

  -- G9. O que já estava preenchido não muda.
  select contas_receber_ids into v from ordens_servico_trocas where id = '1195cccc-0000-0000-0000-000000000004';
  if coalesce(cardinality(v), 0) <> 2 then
    raise exception 'FALHOU (G9): a lista já preenchida foi trocada: %', v;
  end if;
  if (select correcao_id from caixa_movimentos where id = '1195aaaa-0000-0000-0000-000000000005')
     is distinct from '1195cccc-0000-0000-0000-000000000004' then
    raise exception 'FALHOU (G10): a ligação que já existia na Saída foi trocada';
  end if;

  -- G11. O que A-F ligou continua igual depois de rodar a migration de novo.
  select count(*) into n
    from t1195_antes a
   where (a.tabela = 'caixa' and (select correcao_id from caixa_movimentos where id = a.id) is distinct from a.correcao_id)
      or (a.tabela = 'conta' and (select correcao_id from contas_receber where id = a.id) is distinct from a.correcao_id);
  if n > 0 then
    raise exception 'FALHOU (G11): rodar a migration de novo mudou % ligação(ões) que já existiam', n;
  end if;
  if (select count(*) from t1195_antes) = 0 then
    raise exception 'FALHOU (G12): nada de A-F foi guardado pra comparar (o teste perdeu o preparo)';
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end $$;
