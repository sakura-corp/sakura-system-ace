-- Sakura System — AutoCenter Edition
-- TESTE da migration 0115 (#1326): apagar OS é só do dono da
-- empresa (nem outro administrador apaga), faturada não sai pela API, e o "desfazer" do programa
-- até a 0.9.69 (orçamento e venda de balcão que falharam no meio) continua
-- funcionando. NÃO é migration, e NUNCA deve ser rodado no Supabase de verdade.
--
-- Como rodar: `npm run test:sql -- testar-apagar-ordem`.

-- ===================================================================
-- Preparo
-- ===================================================================
do $$
declare
  loja    uuid := '13260000-0000-0000-0000-00000000000a';
  loja_b  uuid := '13260000-0000-0000-0000-00000000000b';
  o_op    uuid := '13261111-0000-0000-0000-000000000001';  -- operadora com OS
  o_op2   uuid := '13261111-0000-0000-0000-000000000002';  -- outra com OS
  o_adm   uuid := '13261111-0000-0000-0000-000000000003';  -- admin da loja A
  o_admb  uuid := '13261111-0000-0000-0000-000000000004';  -- admin da loja B
  o_dono  uuid := '13261111-0000-0000-0000-000000000005';  -- dono, ligado à loja A
begin
  insert into lojas (id, nome, cidade, uf) values
    (loja, 'Loja Teste 1326 A', 'Araraquara', 'SP'), (loja_b, 'Loja Teste 1326 B', 'Araraquara', 'SP');
  insert into auth.users (id) values (o_op), (o_op2), (o_adm), (o_admb), (o_dono);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_op,   't1326_op',   'Operadora Exemplo', false, array['painel','ordens_servico'], true),
    (o_op2,  't1326_op2',  'Outra Exemplo',     false, array['painel','ordens_servico'], true),
    (o_adm,  't1326_adm',  'Admin Exemplo',     true,  array['painel','ordens_servico'], true),
    (o_admb, 't1326_admb', 'Admin B Exemplo',   true,  array['painel','ordens_servico'], true),
    (o_dono, 't1326_dono', 'Dono Exemplo',      true,  array['painel','ordens_servico'], true);
  update operadores set dono = true where id = o_dono;
  -- Venda de balcão só nasce por quem tem "Faturar e receber" (0113).
  update operadores set permissoes_finas = array['os_faturar'] where id in (o_op, o_op2);
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id) values
    (o_op, loja), (o_op2, loja), (o_adm, loja), (o_admb, loja_b), (o_dono, loja);
  insert into clientes (id, nome, tipo_pessoa)
    values ('13262222-0000-0000-0000-000000000001', 'Cliente de Teste', 'fisica');
  insert into veiculos (id, cliente_id, placa, km_atual)
    values ('13263333-0000-0000-0000-000000000001', '13262222-0000-0000-0000-000000000001', 'TST1D26', 1000);
  insert into depositos (id, loja_id, nome, ativo)
    values ('13264444-0000-0000-0000-000000000001', loja, 'Depósito de teste', true);
  insert into pecas (id, descricao) values ('13265555-0000-0000-0000-000000000001', 'Peça um');
  insert into estoque_movimentos (peca_id, deposito_id, tipo, quantidade, motivo, loja_id)
    values ('13265555-0000-0000-0000-000000000001', '13264444-0000-0000-0000-000000000001',
            'entrada', 100, 'compra', loja);
end;
$$;

-- Como um operador, pela API.
create function public.t1326_como(p_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  set local role authenticated;
end;
$$;

-- Os passos soltos do programa até a 0.9.69: cabeçalho...
create function public.t1326_cabecalho(p_uid uuid, p_status text, p_tipo text default 'os')
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status, tipo, validade,
                              criado_por_id, atualizado_por_id)
  values ('13260000-0000-0000-0000-00000000000a', '13262222-0000-0000-0000-000000000001',
          case when p_tipo = 'os' then '13263333-0000-0000-0000-000000000001'::uuid end,
          case when p_tipo = 'os' then 1100 end, p_status, p_tipo,
          case when p_status = 'orcamento' then date '2027-01-31' end, p_uid, p_uid)
  returning id into v;
  return v;
end;
$$;

-- ...itens...
create function public.t1326_itens(p_ordem uuid) returns void language sql as $$
  insert into ordens_servico_itens (ordem_servico_id, tipo, peca_id, descricao, quantidade, preco_unitario)
  values (p_ordem, 'peca', '13265555-0000-0000-0000-000000000001', 'Peça um', 1, 50);
$$;

-- ...e a baixa.
create function public.t1326_baixa(p_ordem uuid) returns void language sql as $$
  insert into estoque_movimentos (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
  select '13265555-0000-0000-0000-000000000001', '13264444-0000-0000-0000-000000000001', 'saida', 1,
         'uso_em_os', nome_documento_ordem(o.status, o.numero, o.numero_orcamento, o.tipo), o.loja_id
    from ordens_servico o where o.id = p_ordem;
$$;

-- O delete do programa: nunca lê o resultado, e recusa pela RLS não é erro.
-- Devolve quantas linhas saíram.
create function public.t1326_apagar(p_uid text, p_ordem uuid) returns int language plpgsql as $$
declare n int;
begin
  perform t1326_como(p_uid);
  delete from ordens_servico where id = p_ordem;
  get diagnostics n = row_count;
  reset role;
  return n;
end;
$$;

create function public.t1326_existe(p_ordem uuid) returns boolean language sql security definer as
  $$ select exists (select 1 from ordens_servico where id = p_ordem) $$;

-- ===================================================================
-- 1. O "desfazer" do programa até a 0.9.69 continua funcionando
-- ===================================================================
do $$
declare
  op text := '13261111-0000-0000-0000-000000000001';
  v uuid;
  caso text;
begin
  foreach caso in array array['orcamento_sem_itens', 'orcamento_com_itens', 'venda_sem_itens',
                              'venda_com_itens_sem_baixa'] loop
    perform t1326_como(op);
    if caso like 'orcamento%' then
      v := t1326_cabecalho(op::uuid, 'orcamento');
    else
      v := t1326_cabecalho(op::uuid, 'concluida', 'venda_balcao');
    end if;
    if caso like '%com_itens%' then perform t1326_itens(v); end if;
    reset role;
    if t1326_apagar(op, v) <> 1 or t1326_existe(v) then
      raise exception 'FALHOU (P1) %: o desfazer do programa antigo foi barrado', caso;
    end if;
  end loop;
end;
$$;

-- ===================================================================
-- 2. O que o operador não apaga (recusa calada, nada muda)
-- ===================================================================
do $$
declare
  op  text := '13261111-0000-0000-0000-000000000001';
  op2 text := '13261111-0000-0000-0000-000000000002';
  v uuid;
  item uuid;
  n_mov int;
begin
  -- venda cuja baixa entrou (a resposta se perdeu): fica inteira.
  perform t1326_como(op);
  v := t1326_cabecalho(op::uuid, 'concluida', 'venda_balcao');
  perform t1326_itens(v);
  perform t1326_baixa(v);
  reset role;
  if t1326_apagar(op, v) <> 0 or not t1326_existe(v)
     or (select count(*) from ordens_servico_itens where ordem_servico_id = v) <> 1 then
    raise exception 'FALHOU (P2): apagou venda com baixa de estoque';
  end if;

  -- a mesma venda com o número trocado: a baixa continua valendo.
  perform t1326_como(op);
  update ordens_servico set numero = 987654 where id = v;
  reset role;
  if t1326_apagar(op, v) <> 0 then
    raise exception 'FALHOU (P2b): trocar o número escondeu a baixa de estoque';
  end if;

  -- venda de um serviço que virou peça na correção: a baixa tem outro nome.
  perform t1326_como(op);
  v := t1326_cabecalho(op::uuid, 'concluida', 'venda_balcao');
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (v, 'servico', 'Serviço', 1, 50) returning id into item;
  perform editar_item_ordem(item, '{"tipo":"peca","peca_id":"13265555-0000-0000-0000-000000000001","quantidade":4}', op::uuid);
  reset role;
  if not exists (select 1 from estoque_movimentos where referencia like '%(correção de item)') then
    raise exception 'FALHOU (P2c): a correção não baixou o estoque (o caso não prova nada)';
  end if;
  if t1326_apagar(op, v) <> 0 then
    raise exception 'FALHOU (P2d): apagou venda com baixa feita na correção de item';
  end if;

  -- item mexido direto pela tabela também encerra o desfazer.
  perform t1326_como(op);
  v := t1326_cabecalho(op::uuid, 'orcamento');
  perform t1326_itens(v);
  update ordens_servico_itens set quantidade = 2 where ordem_servico_id = v;
  reset role;
  if t1326_apagar(op, v) <> 0 then
    raise exception 'FALHOU (P2e): apagou orçamento já alterado';
  end if;

  -- OS comum, recém-criada, sem nada: não é caminho de desfazer do programa.
  perform t1326_como(op);
  v := t1326_cabecalho(op::uuid, 'em_andamento');
  reset role;
  if t1326_apagar(op, v) <> 0 then
    raise exception 'FALHOU (P3): operador apagou OS';
  end if;

  -- orçamento de outra pessoa.
  perform t1326_como(op);
  v := t1326_cabecalho(op::uuid, 'orcamento');
  reset role;
  if t1326_apagar(op2, v) <> 0 then
    raise exception 'FALHOU (P4): apagou orçamento criado por outro login';
  end if;

  -- orçamento de mais de 10 minutos (a auditoria é quem sabe a hora).
  update auditoria set criado_em = now() - interval '11 minutes' where registro_id = v;
  if t1326_apagar(op, v) <> 0 then
    raise exception 'FALHOU (P5): apagou orçamento antigo';
  end if;
  -- mexer na data de abertura não engana (a API permite o update).
  perform t1326_como(op);
  update ordens_servico set data_abertura = now() where id = v;
  reset role;
  if t1326_apagar(op, v) <> 0 then
    raise exception 'FALHOU (P6): data de abertura nova abriu a porta';
  end if;

  -- outra loja não apaga, nem o admin dela.
  if t1326_apagar('13261111-0000-0000-0000-000000000004', v) <> 0 then
    raise exception 'FALHOU (P7): admin de outra loja apagou';
  end if;
end;
$$;

-- ===================================================================
-- 3. Só o dono apaga; faturada não sai pela API
-- ===================================================================
do $$
declare
  o_dono text := '13261111-0000-0000-0000-000000000005';
  adm text := '13261111-0000-0000-0000-000000000003';
  op  text := '13261111-0000-0000-0000-000000000001';
  loja uuid := '13260000-0000-0000-0000-00000000000a';
  v uuid;
  receber uuid;
  caixa uuid;
begin
  perform t1326_como(op);
  v := t1326_cabecalho(op::uuid, 'em_andamento');
  perform t1326_itens(v);
  reset role;
  if t1326_apagar(adm, v) <> 0 or not t1326_existe(v) then
    raise exception 'FALHOU (P8a): administrador que não é o dono apagou OS';
  end if;
  -- o dono desligado da empresa não apaga; de volta, apaga.
  update operadores set ativo = false where id = o_dono::uuid;
  if t1326_apagar(o_dono, v) <> 0 then
    raise exception 'FALHOU (P8b): dono inativo apagou OS';
  end if;
  update operadores set ativo = true where id = o_dono::uuid;
  -- o dono sem vínculo com a loja também não.
  delete from operador_lojas where operador_id = o_dono::uuid;
  if t1326_apagar(o_dono, v) <> 0 then
    raise exception 'FALHOU (P8c): dono apagou OS de loja a que não está ligado';
  end if;
  insert into operador_lojas (operador_id, loja_id) values (o_dono::uuid, loja);
  if t1326_apagar(o_dono, v) <> 1 or t1326_existe(v) then
    raise exception 'FALHOU (P8): o dono não apagou OS aberta';
  end if;

  -- Faturada "a receber": nem o dono apaga, e a conta continua ligada.
  v := t1326_cabecalho(op::uuid, 'em_andamento');
  update ordens_servico set status = 'faturada', data_fechamento = now() where id = v;
  insert into contas_receber (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, origem, status)
    values (loja, '13262222-0000-0000-0000-000000000001', v, 'Faturamento de teste', 50, current_date + 30, 'faturamento', 'pendente')
    returning id into receber;
  if t1326_apagar(o_dono, v) <> 0 or t1326_apagar(op, v) <> 0 then
    raise exception 'FALHOU (P9): apagou OS faturada';
  end if;
  if (select ordem_servico_id from contas_receber where id = receber) is distinct from v then
    raise exception 'FALHOU (P10): a conta a receber ficou solta';
  end if;
  -- Voltar o status pela API não solta a conta.
  update ordens_servico set status = 'concluida', data_fechamento = null where id = v;
  if t1326_apagar(o_dono, v) <> 0 then
    raise exception 'FALHOU (P11): apagou OS com conta a receber';
  end if;

  -- Faturada sem nada no Caixa nem a receber (R$ 0,00): também não sai.
  v := t1326_cabecalho(op::uuid, 'em_andamento');
  update ordens_servico set status = 'faturada', data_fechamento = now() where id = v;
  if t1326_apagar(o_dono, v) <> 0 then
    raise exception 'FALHOU (P12): apagou faturada sem conta';
  end if;

  -- Com lançamento no Caixa, mesmo não faturada: recusa calada (antes era erro
  -- de chave estrangeira).
  v := t1326_cabecalho(op::uuid, 'em_andamento');
  insert into caixa_movimentos (loja_id, tipo, valor, descricao, ordem_servico_id)
    values (loja, 'entrada', 10, 'Sinal de teste', v);
  if t1326_apagar(o_dono, v) <> 0 then
    raise exception 'FALHOU (P13): apagou OS com lançamento no Caixa';
  end if;

  -- O suporte, por SQL direto, continua apagando (scripts de limpeza).
  v := t1326_cabecalho(op::uuid, 'em_andamento');
  update ordens_servico set status = 'faturada', data_fechamento = now() where id = v;
  delete from ordens_servico where id = v;
  if t1326_existe(v) then
    raise exception 'FALHOU (P14): SQL direto não apagou';
  end if;

  if has_function_privilege('anon', 'ordem_servico_pode_apagar(uuid)', 'execute') then
    raise exception 'FALHOU (P15): anônimo chama a função';
  end if;
end;
$$;

select 'TODAS AS CHECAGENS PASSARAM';
