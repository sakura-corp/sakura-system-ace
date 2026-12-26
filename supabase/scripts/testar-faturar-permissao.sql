-- Sakura System — AutoCenter Edition
-- TESTE da migration 0113 (Leva 9 · onda 0 · 0.6, #1321): faturar e receber só
-- com a permissão `os_faturar` ("Faturar e receber"), pelas DUAS funções e pelo
-- `update` direto. NÃO é migration, e NUNCA deve ser rodado no Supabase de
-- verdade.
--
-- A promessa:
--   • quem tem OS mas NÃO tem `os_faturar` (o mecânico) recebe erro ao faturar
--     por `faturar_ordem` (0106), por `marcar_ordem_faturada` (0086, a função
--     antiga que ainda existe) e por `update ordens_servico set status =
--     'faturada'`; nada é gravado; não lança Caixa nem conta a receber pela OS;
--   • quem tem `os_faturar` (o atendimento) e o administrador faturam;
--   • o vizinho: quem só tem Caixa lança Entrada no Caixa e quem só tem Contas
--     a Receber lança conta e Caixa como sempre; o mecânico ainda encerra a OS
--     (concluída) e edita; operador inativo, mesmo com a chave, não fatura;
--   • a venda de balcão (aprovar o orçamento ou gravar direto) também exige a
--     chave: ela baixa o estoque e só termina cobrando;
--   • OS faturada não volta por nenhuma conta de API (nem admin): refaturar
--     lançaria o Caixa em dobro;
--   • SQL direto (sem ser conta de API) não é barrado;
--   • rodar a migration de novo não muda nada, e ela não mexe em operador.
--
-- Como rodar: `npm run test:sql -- testar-faturar-permissao`.

-- Idempotente: de novo por cima da instalação, antes das checagens.
\ir ../migrations/0113_faturar_so_com_a_permissao.sql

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
  carro    uuid := '10503333-0000-0000-0000-000000000001';
  os       uuid;
  os2      uuid;
  mov      uuid;
  qtd      int;
  v_msg    text;

  linhas_pix constant jsonb := '[{"forma":"pix","valor":100}]';
begin
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A (teste 0.6)', 'Araraquara', 'SP');
  insert into clientes (id, nome, tipo_pessoa) values (cliente, 'Cliente Teste Pipa', 'fisica');
  -- Toda OS daqui tem veículo e km: sem eles quem recusa é a conferência (0101).
  insert into veiculos (id, cliente_id, placa, km_atual) values (carro, cliente, 'TST1D21', 1000);
  insert into auth.users (id) values (mec),(atend),(cx),(rec),(adm),(inat);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (mec,   't113_mec',   'Mecânico',   false, array['painel','ordens_servico'], true),
    (atend, 't113_atend', 'Atendimento',false, array['painel','ordens_servico'], true),
    (cx,    't113_cx',    'Só Caixa',   false, array['painel','caixa'], true),
    (rec,   't113_rec',   'Só Receber', false, array['painel','contas_receber'], true),
    (adm,   't113_adm',   'Admin',      true,  array['painel'], true),
    (inat,  't113_inat',  'Inativo',    false, array['painel','ordens_servico'], false);
  -- A chave no lugar de verdade: a coluna das permissões finas (0105).
  update operadores set permissoes_finas = array['os_faturar'] where id in (atend, inat);
  -- O backfill da 0105 deu a chave também a quem só tem Caixa ou Contas a Receber.
  update operadores set permissoes_finas = array['os_faturar'] where id in (cx, rec);
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id)
    select o, loja_a from unnest(array[mec,atend,cx,rec,adm,inat]) o;

  -- ---- 1. o mecânico (sem a chave): as três portas recusam ------------------------
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'em_andamento') returning id into os;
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
  exception when insufficient_privilege then null;  -- fechada pra API desde a 0116 (#1325)
  end;
  begin
    update ordens_servico set status = 'faturada' where id = os;
    raise exception 'FALHOU (A3): o mecânico faturou por update direto';
  exception when insufficient_privilege then
    if sqlerrm not like '%Faturar e receber%' then raise; end if;
  end;
  begin
    insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'faturada');
    raise exception 'FALHOU (A3b): o mecânico gravou uma OS que já nasce faturada';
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

  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'em_andamento') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  begin
    perform marcar_ordem_faturada(os, 'Pix', 1, 100, adm);
    raise exception 'FALHOU (C2a): a função antiga, fechada na 0116, ainda faturou';
  exception when insufficient_privilege then null;
  end;
  perform faturar_ordem(os, '[{"forma":"pix","valor":100}]', null, 100, current_date, 'Pix', adm);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'faturada' then
    raise exception 'FALHOU (C2): o admin não faturou';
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
  -- a venda de balcão gravada direto (o jeito do programa) e o orçamento guardado
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', mec::text, true);
  begin
    insert into ordens_servico (loja_id, cliente_id, status, tipo) values (loja_a, cliente, 'concluida', 'venda_balcao');
    raise exception 'FALHOU (F6): o mecânico gravou uma venda de balcão que não pode cobrar';
  exception when insufficient_privilege then
    if sqlerrm not like '%Faturar e receber%' then raise; end if;
  end;
  insert into ordens_servico (loja_id, cliente_id, status, tipo) values (loja_a, cliente, 'orcamento', 'venda_balcao');
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'em_andamento');
  perform set_config('request.jwt.claim.sub', atend::text, true);
  insert into ordens_servico (loja_id, cliente_id, status, tipo) values (loja_a, cliente, 'concluida', 'venda_balcao');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  -- o orçamento de OS comum o mecânico ainda aprova (aprovar OS não cobra)
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'orcamento') returning id into os;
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
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'em_andamento') returning id into os;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'servico', 'Serviço', 1, 100);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', inat::text, true);
  begin
    perform faturar_ordem(os, linhas_pix, null, 100, '2026-12-16', 'Pix', inat);
    raise exception 'FALHOU (D1): o operador inativo faturou';
  exception when raise_exception then
    if sqlerrm not like '%não foi encontrada%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select status from ordens_servico where id = os) <> 'em_andamento' then
    raise exception 'FALHOU (D2): a OS foi faturada pelo inativo';
  end if;

  -- ---- 3b. "receber depois" e a taxa do cartão ------------------------------------------
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'em_andamento') returning id into os2;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os2, 'servico', 'Serviço', 1, 100);
  insert into caixa_movimentos (loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao)
    values (loja_a, os2, 'entrada', 'cartao_credito', 100, 'Entrada no cartão') returning id into mov;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', mec::text, true);
  begin
    insert into caixa_taxas_cartao (movimento_id, loja_id, forma, parcelas, taxa_percentual, prazo_dias, valor_bruto, valor_taxa, valor_liquido)
      values (mov, loja_a, 'cartao_credito', 1, 3, 30, 100, 3, 97);
    raise exception 'FALHOU (G1): o mecânico gravou a taxa do cartão';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  begin
    insert into caixa_cartao_a_receber (movimento_id, loja_id, numero, data_prevista, valor)
      values (mov, loja_a, 1, current_date + 30, 97);
    raise exception 'FALHOU (G2): o mecânico gravou a data do cartão a receber';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', atend::text, true);
  insert into caixa_taxas_cartao (movimento_id, loja_id, forma, parcelas, taxa_percentual, prazo_dias, valor_bruto, valor_taxa, valor_liquido)
    values (mov, loja_a, 'cartao_credito', 1, 3, 30, 100, 3, 97);
  insert into caixa_cartao_a_receber (movimento_id, loja_id, numero, data_prevista, valor)
    values (mov, loja_a, 1, current_date + 30, 97);
  perform faturar_ordem(os2, linhas_pix, '2027-01-10', 100, '2026-12-16', 'A receber', atend);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if (select count(*) from contas_receber where ordem_servico_id = os2) <> 1 then
    raise exception 'FALHOU (G3): o atendimento não criou a conta a receber da OS';
  end if;

  -- ---- 4. os vizinhos: Caixa e Contas a Receber continuam como sempre -----------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', cx::text, true);
  insert into caixa_movimentos (loja_id, tipo, forma_pagamento, valor, descricao)
    values (loja_a, 'entrada', 'dinheiro', 10, 'Entrada avulsa');
  insert into caixa_movimentos (loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao)
    values (loja_a, os2, 'entrada', 'dinheiro', 10, 'Entrada de uma OS, pelo Caixa');
  -- a chave sem o módulo OS não abre porta nova
  begin
    insert into contas_receber (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento)
      values (loja_a, cliente, os, 'x', 100, '2027-01-10');
    raise exception 'FALHOU (I1): quem só tem Caixa ganhou a porta de Contas a Receber';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', rec::text, true);
  insert into contas_receber (loja_id, cliente_id, descricao, valor, vencimento)
    values (loja_a, cliente, 'Conta avulsa', 50, '2027-01-10');
  insert into caixa_movimentos (loja_id, tipo, forma_pagamento, valor, descricao)
    values (loja_a, 'entrada', 'pix', 50, 'Recebimento de conta');
  insert into caixa_movimentos (loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao)
    values (loja_a, os2, 'entrada', 'pix', 50, 'Recebimento da conta de uma OS');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ---- 5. SQL direto (não é conta de API) não é barrado --------------------------------
  update ordens_servico set status = 'faturada' where id = os;
  get diagnostics qtd = row_count;
  if qtd <> 1 then raise exception 'FALHOU (E1): o SQL direto foi barrado'; end if;

  -- ---- 6. faturada não volta pela API (senão refatura e o Caixa entra em dobro) -----------
  -- Nem a chave nem o admin estornam o Caixa; e o "Encerrar OS" de uma tela
  -- aberta antes do faturamento grava status = 'concluida' sem olhar o atual.
  declare
    quem    uuid;
    destino text;
    entradas int;
  begin
    insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (loja_a, cliente, carro, 1000, 'em_andamento') returning id into os;
    insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
      values (os, 'servico', 'Serviço', 1, 100);
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', atend::text, true);
    perform faturar_ordem(os, linhas_pix, null, 100, '2026-12-16', 'Pix', atend);
    reset role;
    select count(*) into entradas from caixa_movimentos where ordem_servico_id = os;

    foreach quem in array array[mec, atend, adm] loop
      foreach destino in array array['concluida', 'em_andamento', 'orcamento', 'recusado'] loop
        set local role authenticated;
        perform set_config('request.jwt.claim.sub', quem::text, true);
        begin
          update ordens_servico set status = destino where id = os;
          raise exception 'FALHOU (J1): % tirou a OS de faturada para %', (select nome from operadores where id = quem), destino;
        exception when others then
          if sqlerrm not like '%já foi faturada%' then raise; end if;
        end;
        reset role;
      end loop;
    end loop;

    -- o vizinho: editar outro campo, e gravar 'faturada' por cima de faturada, seguem passando
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', mec::text, true);
    update ordens_servico set descricao_problema = 'anotação depois' where id = os;
    get diagnostics qtd = row_count;
    if qtd <> 1 then raise exception 'FALHOU (J2): não deu pra editar outro campo da OS faturada'; end if;
    update ordens_servico set status = 'faturada', descricao_problema = 'de novo' where id = os;
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);

    if (select status from ordens_servico where id = os) <> 'faturada'
       or (select count(*) from caixa_movimentos where ordem_servico_id = os) <> entradas then
      raise exception 'FALHOU (J3): a OS saiu de faturada ou o Caixa mudou';
    end if;
    -- SQL direto continua livre pra desfazer um faturamento errado
    update ordens_servico set status = 'concluida' where id = os;
  end;

  -- ---- 7. a migration não deu nem tirou permissão de ninguém ------------------------------
  if exists (select 1 from operadores where id = mec and permissoes_finas <> array['os_comercial']) then
    raise exception 'FALHOU (H1): o mecânico ganhou permissão fina';
  end if;

end;
$$;

-- ===================================================================
-- O pré-voo: num banco que ainda não tem a trava, quem fatura todo dia e está
-- sem a permissão PARA a migration, com o número e sem nome.
-- ===================================================================
drop trigger trigger_ordens_servico_exigir_os_faturar on ordens_servico;
drop trigger trigger_z_ordens_servico_transicao on ordens_servico;
insert into auditoria (tabela, registro_id, acao, operador_id, dados_antes, dados_depois)
  select 'ordens_servico', gen_random_uuid(), 'atualizar', '10501111-0000-0000-0000-000000000001',
         '{"status": "concluida"}', '{"status": "faturada"}';

\set ON_ERROR_STOP off
begin;
\ir ../migrations/0113_faturar_so_com_a_permissao.sql
rollback;
\set ON_ERROR_STOP on
create temp table t113_ficou as
  select exists (select 1 from pg_trigger where tgname = 'trigger_ordens_servico_exigir_os_faturar') as trava;
do $$
begin
  if (select trava from t113_ficou) then
    raise exception 'FALHOU (V1): o pré-voo devia parar a 0113 com um operador que fatura sem a permissão';
  end if;
end;
$$;

-- Tirada de propósito depois de faturar: não é balcão que vai parar. Passa.
begin;
insert into auditoria (tabela, registro_id, acao, dados_antes, dados_depois, criado_em) values
  ('operadores', '10501111-0000-0000-0000-000000000001', 'atualizar',
   '{"permissoes_finas": ["os_faturar"], "permissoes": []}', '{"permissoes_finas": [], "permissoes": []}', now() + interval '1 minute');
\ir ../migrations/0113_faturar_so_com_a_permissao.sql
rollback;

-- Dada a permissão, passa. O faturamento de 40 dias atrás não conta.
update operadores set permissoes_finas = array['os_faturar'] where id = '10501111-0000-0000-0000-000000000001';
insert into auth.users (id) values ('10501111-0000-0000-0000-000000000009');
insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
  ('10501111-0000-0000-0000-000000000009', 't113_antigo', 'Antigo', false, array['painel','ordens_servico'], true);
insert into auditoria (tabela, registro_id, acao, operador_id, dados_antes, dados_depois, criado_em) values
  ('ordens_servico', gen_random_uuid(), 'atualizar', '10501111-0000-0000-0000-000000000009',
   '{"status": "concluida"}', '{"status": "faturada"}', now() - interval '40 days');
\ir ../migrations/0113_faturar_so_com_a_permissao.sql
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trigger_ordens_servico_exigir_os_faturar') then
    raise exception 'FALHOU (V2): com a permissão dada, a 0113 devia passar';
  end if;
  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
