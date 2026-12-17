-- Sakura System — AutoCenter Edition
-- TESTE da migration 0105 (Leva 9 · onda 0 · 0.6, #1321): faturar e receber só
-- com a permissão `os_faturar` ("Faturar e receber"), pelas DUAS funções e pelo
-- `update` direto. NÃO é migration, e NUNCA deve ser rodado no Supabase de
-- verdade.
--
-- A promessa:
--   • quem tem OS mas NÃO tem `os_faturar` (o mecânico) recebe erro ao faturar
--     por `faturar_ordem` (0104), por `marcar_ordem_faturada` (0086, a função
--     antiga que ainda existe) e por `update ordens_servico set status =
--     'faturada'`; nada é gravado; não lança Caixa nem conta a receber pela OS;
--   • quem tem `os_faturar` (o atendimento) e o administrador faturam;
--   • o vizinho: quem só tem Caixa lança Entrada no Caixa e quem só tem Contas
--     a Receber lança conta e Caixa como sempre; o mecânico ainda encerra a OS
--     (concluída) e edita; operador inativo, mesmo com a chave, não fatura;
--   • SQL direto (sem ser conta de API) não é barrado.
--
-- Como rodar: `npm run test:sql -- testar-faturar-permissao`.

do $$
declare
  loja_a   uuid := '10500000-0000-0000-0000-00000000000a';
  mec      uuid := '10501111-0000-0000-0000-000000000001';  -- OS, SEM a chave
  atend    uuid := '10501111-0000-0000-0000-000000000002';  -- OS + os_faturar
  cx       uuid := '10501111-0000-0000-0000-000000000003';  -- só Caixa
  rec      uuid := '10501111-0000-0000-0000-000000000004';  -- só Contas a Receber
  adm      uuid := '10501111-0000-0000-0000-000000000005';  -- admin
  inat     uuid := '10501111-0000-0000-0000-000000000006';  -- OS + os_faturar, INATIVO
  cliente  uuid := '10502222-0000-0000-0000-000000000001';
  os       uuid;
  qtd      int;
  v_msg    text;

  linhas_pix constant jsonb := '[{"forma":"pix","valor":100}]';
begin
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A (teste 0.6)', 'Araraquara', 'SP');
  insert into clientes (id, nome, tipo_pessoa) values (cliente, 'Cliente Teste Pipa', 'fisica');
  insert into auth.users (id) values (mec),(atend),(cx),(rec),(adm),(inat);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (mec,   't105_mec',   'Mecânico',   false, array['painel','ordens_servico'], true),
    (atend, 't105_atend', 'Atendimento',false, array['painel','ordens_servico','os_faturar'], true),
    (cx,    't105_cx',    'Só Caixa',   false, array['painel','caixa'], true),
    (rec,   't105_rec',   'Só Receber', false, array['painel','contas_receber'], true),
    (adm,   't105_adm',   'Admin',      true,  array['painel'], true),
    (inat,  't105_inat',  'Inativo',    false, array['painel','ordens_servico','os_faturar'], false);
  insert into operador_lojas (operador_id, loja_id)
    select o, loja_a from unnest(array[mec,atend,cx,rec,adm,inat]) o;

  -- ---- 1. o mecânico (sem a chave): as três portas recusam ------------------------
  insert into ordens_servico (loja_id, cliente_id, status) values (loja_a, cliente, 'em_andamento') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', mec::text, true);

  begin
    perform faturar_ordem(os, linhas_pix, null, 100, '2026-12-16', 'Pix', mec);
    raise exception 'FALHOU (A1): o mecânico faturou por faturar_ordem';
  exception when insufficient_privilege then
    if sqlerrm not like '%Faturar e receber%' then raise; end if;
  end;
  begin
    perform marcar_ordem_faturada(os, 'Pix', 1, 100, mec);
    raise exception 'FALHOU (A2): o mecânico faturou pela função antiga marcar_ordem_faturada';
  exception when insufficient_privilege then
    if sqlerrm not like '%Faturar e receber%' then raise; end if;
  end;
  begin
    update ordens_servico set status = 'faturada' where id = os;
    raise exception 'FALHOU (A3): o mecânico faturou por update direto';
  exception when insufficient_privilege then
    if sqlerrm not like '%Faturar e receber%' then raise; end if;
  end;
  -- as portas da OS no Caixa e em Contas a Receber também fecham
  begin
    insert into caixa_movimentos (loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao)
      values (loja_a, os, 'entrada', 'pix', 100, 'x');
    raise exception 'FALHOU (A4): o mecânico lançou no Caixa pela OS';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  begin
    insert into contas_receber (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento)
      values (loja_a, cliente, os, 'x', 100, '2027-01-10');
    raise exception 'FALHOU (A5): o mecânico criou conta a receber pela OS';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  if (select status from ordens_servico where id = os) <> 'em_andamento'
     or exists (select 1 from caixa_movimentos where ordem_servico_id = os)
     or exists (select 1 from contas_receber where ordem_servico_id = os) then
    raise exception 'FALHOU (A6): sobrou algo gravado depois das recusas do mecânico';
  end if;

  -- o vizinho: o mecânico ainda encerra a OS e edita o resto
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', mec::text, true);
  update ordens_servico set status = 'concluida' where id = os;
  get diagnostics qtd = row_count;
  if qtd <> 1 then raise exception 'FALHOU (B1): o mecânico não conseguiu encerrar a OS'; end if;
  update ordens_servico set descricao_problema = 'ajuste' where id = os;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ---- 2. quem tem a chave e o admin faturam --------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', atend::text, true);
  perform faturar_ordem(os, linhas_pix, null, 100, '2026-12-16', 'Pix', atend);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'faturada'
     or (select count(*) from caixa_movimentos where ordem_servico_id = os) <> 1 then
    raise exception 'FALHOU (C1): o atendimento (com a chave) não faturou por faturar_ordem';
  end if;

  insert into ordens_servico (loja_id, cliente_id, status) values (loja_a, cliente, 'em_andamento') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform marcar_ordem_faturada(os, 'Pix', 1, 100, adm);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'faturada' then
    raise exception 'FALHOU (C2): o admin não faturou pela função antiga';
  end if;

  -- ---- 2b. aprovar o orçamento de BALCÃO também exige a chave ------------------------
  insert into ordens_servico (loja_id, cliente_id, status, tipo) values (loja_a, cliente, 'orcamento', 'venda_balcao') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', mec::text, true);
  begin
    perform aprovar_orcamento(os, 'Cliente', mec, '[]'::jsonb);
    raise exception 'FALHOU (F1): o mecânico (sem a chave) aprovou o orçamento de balcão';
  exception when insufficient_privilege then
    if sqlerrm not like '%Faturar e receber%' then raise; end if;
  end;
  begin
    update ordens_servico set status = 'em_andamento' where id = os;
    raise exception 'FALHOU (F2): o mecânico aprovou o orçamento de balcão por update direto';
  exception when insufficient_privilege then
    if sqlerrm not like '%Faturar e receber%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'orcamento' then
    raise exception 'FALHOU (F3): o orçamento de balcão saiu de orçamento';
  end if;
  -- o orçamento de OS comum o mecânico ainda aprova (aprovar OS não cobra)
  insert into ordens_servico (loja_id, cliente_id, status) values (loja_a, cliente, 'orcamento') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', mec::text, true);
  perform aprovar_orcamento(os, 'Cliente', mec, '[]'::jsonb);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'em_andamento' then
    raise exception 'FALHOU (F4): o mecânico não conseguiu aprovar o orçamento de OS comum';
  end if;
  -- e quem tem a chave aprova o de balcão
  insert into ordens_servico (loja_id, cliente_id, status, tipo) values (loja_a, cliente, 'orcamento', 'venda_balcao') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', atend::text, true);
  perform aprovar_orcamento(os, 'Cliente', atend, '[]'::jsonb);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'em_andamento' then
    raise exception 'FALHOU (F5): quem tem a chave não aprovou o orçamento de balcão';
  end if;

  -- ---- 3. o inativo, mesmo com a chave, não fatura -----------------------------------
  insert into ordens_servico (loja_id, cliente_id, status) values (loja_a, cliente, 'em_andamento') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', inat::text, true);
  begin
    perform faturar_ordem(os, linhas_pix, null, 100, '2026-12-16', 'Pix', inat);
    raise exception 'FALHOU (D1): o operador inativo faturou';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'em_andamento' then
    raise exception 'FALHOU (D2): a OS foi faturada pelo inativo';
  end if;

  -- ---- 4. os vizinhos: Caixa e Contas a Receber continuam como sempre -----------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', cx::text, true);
  insert into caixa_movimentos (loja_id, tipo, forma_pagamento, valor, descricao)
    values (loja_a, 'entrada', 'dinheiro', 10, 'Entrada avulsa');
  perform set_config('request.jwt.claim.sub', rec::text, true);
  insert into contas_receber (loja_id, cliente_id, descricao, valor, vencimento)
    values (loja_a, cliente, 'Conta avulsa', 50, '2027-01-10');
  insert into caixa_movimentos (loja_id, tipo, forma_pagamento, valor, descricao)
    values (loja_a, 'entrada', 'pix', 50, 'Recebimento de conta');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ---- 5. SQL direto (não é conta de API) não é barrado --------------------------------
  update ordens_servico set status = 'faturada' where id = os;
  get diagnostics qtd = row_count;
  if qtd <> 1 then raise exception 'FALHOU (E1): o SQL direto foi barrado'; end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
