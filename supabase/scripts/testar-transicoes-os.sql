-- Sakura System — AutoCenter Edition
-- TESTE da migration 0116 (Leva 9 · item 0.10, #1325): a OS só muda de estado
-- pelos caminhos certos, e OS faturada ou recusada não muda por baixo. NÃO é
-- migration, e NUNCA deve ser rodado no Supabase de verdade.
--
-- Os 25 casos (5 estados × 5 destinos) são feitos como conta de API de um
-- ADMINISTRADOR (quem mais pode): o que ele não consegue, ninguém consegue.
-- Depois os vizinhos: cabeçalho, itens, funções e o que continua livre (SQL
-- direto e chave de serviço).
--
-- Como rodar: `npm run test:sql -- testar-transicoes-os`.

\ir ../migrations/0116_transicoes_e_cabecalho_da_os.sql

-- Roda UM comando como conta de API e DESFAZ: devolve 'ok' ou a recusa. Zero
-- linha afetada vira 'nada' (RLS que esconde não pode parecer sucesso).
create or replace function pg_temp.tenta(p_quem uuid, p_sql text) returns text
language plpgsql as $$
declare
  v_linhas bigint;
  v_res text;
begin
  begin
    perform set_config('request.jwt.claim.sub', p_quem::text, true);
    set local role authenticated;
    execute p_sql;
    get diagnostics v_linhas = row_count;
    v_res := case when v_linhas = 0 then 'nada' else 'ok' end;
    raise exception 'desfazer' using errcode = 'P9999';
  exception
    when sqlstate 'P9999' then null;
    when others then v_res := 'recusa: ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return v_res;
end;
$$;

-- O mesmo, gravando de verdade (erro sobe).
create or replace function pg_temp.faz(p_quem uuid, p_sql text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_quem::text, true);
  set local role authenticated;
  execute p_sql;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;

create or replace function pg_temp.espera(p_caso text, p_obtido text, p_padrao text) returns void
language plpgsql as $$
begin
  if p_obtido not like p_padrao then
    raise exception 'FALHOU (%): esperava "%", veio "%"', p_caso, p_padrao, p_obtido;
  end if;
end;
$$;

-- Uma OS nova (pelo dono do banco) no estado pedido, com um serviço de R$ 100.
create or replace function pg_temp.os(p_status text, p_tipo text default 'os') returns uuid
language plpgsql as $$
declare
  v_id uuid;
  v_n int := (random() * 1000000000)::int;
  v_orc boolean := p_status in ('orcamento', 'recusado');
begin
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status, tipo, numero, numero_orcamento, data_fechamento)
    values ('11500000-0000-0000-0000-00000000000a', '11502222-0000-0000-0000-000000000001',
            '11503333-0000-0000-0000-000000000001', 1000, p_status, p_tipo,
            case when v_orc then null else v_n end, case when v_orc then v_n end, case when p_status = 'faturada' then now() end)
    returning id into v_id;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (v_id, 'servico', 'Serviço teste', 1, 100);
  return v_id;
end;
$$;

do $$
declare
  loja    uuid := '11500000-0000-0000-0000-00000000000a';
  loja_b  uuid := '11500000-0000-0000-0000-00000000000b';
  adm     uuid := '11501111-0000-0000-0000-000000000001';
  atend   uuid := '11501111-0000-0000-0000-000000000002';  -- OS + os_faturar
  mec     uuid := '11501111-0000-0000-0000-000000000003';  -- só OS
  cliente uuid := '11502222-0000-0000-0000-000000000001';
  outro   uuid := '11502222-0000-0000-0000-000000000002';
  carro   uuid := '11503333-0000-0000-0000-000000000001';
  carro2  uuid := '11503333-0000-0000-0000-000000000002';
  func    uuid;
  func2   uuid;
  peca    uuid;
  peca2   uuid;
  serv    uuid;
  estados constant text[] := array['orcamento', 'em_andamento', 'concluida', 'faturada', 'recusado'];
  -- Linha = de onde; coluna = pra onde (mesma ordem de `estados`). s = pode.
  esperado constant text[] := array[
    's s n n s',   -- orcamento: aprovar ou recusar
    'n s s n n',   -- em_andamento: encerrar (faturar é pela função)
    'n s s n n',   -- concluida: voltar a em andamento
    'n n n s n',   -- faturada: fica
    'n n n n s'];  -- recusado: só pelo "Reabrir"
  de int; para int; quem uuid; fn text;
  os uuid; os2 uuid; it uuid; nota uuid;
  res text; q text; col text;
  nomes text[];
  linhas constant text := $l$'[{"forma":"pix","valor":100}]'$l$;
begin
  insert into lojas (id, nome, cidade, uf) values
    (loja, 'Loja A (teste 0.10)', 'Araraquara', 'SP'), (loja_b, 'Loja B (teste 0.10)', 'Araraquara', 'SP');
  insert into clientes (id, nome, tipo_pessoa) values
    (cliente, 'Cliente Teste Pipa', 'fisica'), (outro, 'Cliente Teste Lume', 'fisica');
  insert into veiculos (id, cliente_id, placa, km_atual) values
    (carro, cliente, 'TST1A11', 1000), (carro2, cliente, 'TST1A22', 1000);
  insert into auth.users (id) values (adm), (atend), (mec);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (adm,   't115_adm',   'Gerente',     true,  array['painel'], true),
    (atend, 't115_atend', 'Atendimento', false, array['painel','ordens_servico'], true),
    (mec,   't115_mec',   'Mecânico',    false, array['painel','ordens_servico'], true);
  update operadores set permissoes_finas = array['os_faturar'] where id = atend;
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id)
    select o, l from unnest(array[adm]) o, unnest(array[loja, loja_b]) l
    union all select o, loja from unnest(array[atend, mec]) o;
  insert into funcionarios (nome, loja_id) values ('Vendedor Teste', loja) returning id into func;
  insert into funcionarios (nome, loja_id) values ('Outro Vendedor Teste', loja) returning id into func2;
  insert into depositos (loja_id, nome) values (loja, 'Depósito teste');
  insert into pecas (descricao, preco_venda) values ('Peça teste A', 50) returning id into peca;
  insert into pecas (descricao, preco_venda) values ('Peça teste B', 50) returning id into peca2;
  insert into servicos (descricao) values ('Serviço do cadastro teste') returning id into serv;

  -- =====================================================================
  -- 1. Os 25 casos
  -- =====================================================================
  for de in 1..5 loop
    for para in 1..5 loop
      os := pg_temp.os(estados[de]);
      -- pra orçamento/recusado vindo de OS, a conta de API precisa trocar os
      -- números junto (a trava de numeração); é o ataque de verdade.
      q := format('update ordens_servico set status = %L', estados[para]);
      if estados[para] in ('orcamento', 'recusado') and estados[de] not in ('orcamento', 'recusado') then
        q := q || format(', numero = null, numero_orcamento = %s', (random() * 1000000000)::int);
      end if;
      res := pg_temp.tenta(adm, q || format(' where id = %L', os));
      if (split_part(esperado[de], ' ', para) = 's') <> (res = 'ok') then
        raise exception 'FALHOU (T %→%): esperava %, veio "%"', estados[de], estados[para],
          split_part(esperado[de], ' ', para), res;
      end if;
    end loop;
  end loop;

  -- a porta de entrada: OS que já nasce faturada, por insert direto
  res := pg_temp.tenta(adm, format(
    'insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status) values (%L, %L, %L, 1000, ''faturada'')',
    loja, cliente, carro));
  perform pg_temp.espera('T0 nascer faturada', res, 'recusa: %Faturar e receber%');

  -- =====================================================================
  -- 2. Os caminhos legítimos continuam (ninguém fica preso)
  -- =====================================================================
  -- a função de faturar, de em andamento e de concluída
  for de in 2..3 loop
    os := pg_temp.os(estados[de]);
    perform pg_temp.espera('F1 faturar_ordem', pg_temp.tenta(atend, format(
      'select faturar_ordem(%L, %s, null, 100, current_date, ''Pix'', %L)', os, linhas, atend)), 'ok');
    -- a antiga (0086) faturava sem Caixa: fechada, nem pro administrador
    foreach quem in array array[atend, adm] loop
      perform pg_temp.espera('F2 marcar_ordem_faturada', pg_temp.tenta(quem, format(
        'select marcar_ordem_faturada(%L, ''Pix'', 1, 100, %L)', os, quem)), 'recusa: permission denied%');
    end loop;
  end loop;
  -- o mecânico continua sem faturar, com a frase da permissão
  os := pg_temp.os('concluida');
  perform pg_temp.espera('F3 mecânico', pg_temp.tenta(mec, format(
    'select faturar_ordem(%L, %s, null, 100, current_date, ''Pix'', %L)', os, linhas, mec)),
    'recusa: %Faturar e receber%');
  -- balcão: aprovar → concluir → faturar (o "Virar venda" do programa)
  os := pg_temp.os('orcamento', 'venda_balcao');
  perform pg_temp.faz(atend, format('select aprovar_orcamento(%L, ''Venda de balcão'', %L)', os, atend));
  perform pg_temp.faz(atend, format('update ordens_servico set status = ''concluida'' where id = %L', os));
  perform pg_temp.faz(atend, format(
    'select faturar_ordem(%L, %s, null, 100, current_date, ''Pix'', %L)', os, linhas, atend));
  if (select status from ordens_servico where id = os) <> 'faturada' then
    raise exception 'FALHOU (F4): a venda de balcão não chegou a faturada';
  end if;
  -- recusado sai pelo Reabrir
  os := pg_temp.os('recusado');
  perform pg_temp.faz(mec, format(
    'select reabrir_orcamento(%L, ''voltou'', current_date + 7, %L)', os, mec));
  if (select status from ordens_servico where id = os) <> 'orcamento' then
    raise exception 'FALHOU (F5): o recusado não reabriu';
  end if;

  -- =====================================================================
  -- 3. Cabeçalho de faturada e de recusada
  -- =====================================================================
  os := pg_temp.os('faturada');
  os2 := pg_temp.os('recusado');
  foreach col in array array[
    format('cliente_id = %L', outro),
    format('veiculo_id = %L', carro2),
    'veiculo_id = null',
    format('loja_id = %L', loja_b),
    'numero_orcamento = 999999999',
    'forma_pagamento = ''Outra''',
    'parcelas = 7',
    'data_abertura = now() - interval ''40 days''',
    'data_fechamento = now() + interval ''1 day''',
    format('criado_por_id = %L', mec),
    'aprovado_por = ''Outra pessoa''',
    'aprovado_em = now()',
    'orcado_em = now() - interval ''1 day'''
  ] loop
    res := pg_temp.tenta(adm, format('update ordens_servico set %s where id = %L', col, os));
    perform pg_temp.espera('C faturada: ' || col, res, 'recusa: %já foi faturada%');
    res := pg_temp.tenta(adm, format('update ordens_servico set %s where id = %L', col, os2));
    perform pg_temp.espera('C recusada: ' || col, res, 'recusa: %recusado%');
  end loop;
  -- a frase diz qual campo está travado, com o nome da tela, e só ele
  perform pg_temp.espera('C frase de um campo', pg_temp.tenta(adm, format(
    'update ordens_servico set veiculo_id = %L, descricao_problema = ''x'' where id = %L', carro2, os)),
    'recusa: Esta OS já foi faturada e não dá mais pra mudar: veículo.%');
  perform pg_temp.espera('C frase de dois campos', pg_temp.tenta(adm, format(
    'update ordens_servico set cliente_id = %L, parcelas = 7 where id = %L', outro, os)),
    'recusa: Esta OS já foi faturada e não dá mais pra mudar: cliente, parcelas.%');
  perform pg_temp.espera('C frase da recusada', pg_temp.tenta(adm, format(
    'update ordens_servico set km_entrada = 5 where id = %L', os2)),
    'recusa: Este orçamento foi recusado e não dá pra mudar: quilometragem.%');
  -- o que é de orçamento também não se escreve numa faturada
  foreach col in array array['validade = current_date + 30', 'motivo_recusa = ''preco''', 'recusado_em = now()'] loop
    perform pg_temp.espera('C faturada: ' || col, pg_temp.tenta(adm, format(
      'update ordens_servico set %s where id = %L', col, os)), 'recusa: %já foi faturada%');
  end loop;
  -- venda que vira OS (o contrário, OS que vira venda, a conferência já recusa)
  perform pg_temp.espera('C faturada: tipo', pg_temp.tenta(adm, format(
    'update ordens_servico set tipo = ''os'' where id = %L', pg_temp.os('faturada', 'venda_balcao'))),
    'recusa: %já foi faturada%');
  perform pg_temp.espera('C faturada: numero', pg_temp.tenta(adm, format(
    'update ordens_servico set numero = 999999998 where id = %L', os)), 'recusa: %já foi faturada%');
  foreach col in array array['motivo_recusa = ''preco''', 'recusado_em = now()', 'validade = current_date + 30',
                             'descricao_problema = ''x''', 'km_entrada = 5', 'vendedor_id = null, origem = ''google'''] loop
    res := pg_temp.tenta(adm, format('update ordens_servico set %s where id = %L', col, os2));
    perform pg_temp.espera('C recusada: ' || col, res, 'recusa: %recusado%');
  end loop;

  -- o que ainda se corrige numa faturada
  foreach col in array array[
    'descricao_problema = ''observação depois''', 'km_entrada = 1234',
    'origem = ''google'', origem_detalhe = ''busca''',
    format('atualizado_por_id = %L', mec),
    -- pedido de liberação que chega de outro computador depois de faturar
    format('liberacao_pedida_em = now(), liberacao_pedida_por = %L', mec),
    -- o "Salvar alterações" do programa: o cabeçalho inteiro, sem mudar o travado (nem o vendedor)
    format('cliente_id = %L, veiculo_id = %L, km_entrada = 1000, descricao_problema = ''obs'', vendedor_id = null, origem = null, origem_detalhe = null, atualizado_por_id = %L',
           cliente, carro, mec)
  ] loop
    perform pg_temp.espera('C livre: ' || col, pg_temp.tenta(mec, format(
      'update ordens_servico set %s where id = %L', col, os)), 'ok');
  end loop;
  -- vendedor de faturada (comissão): só o administrador da loja. Pôr, trocar e tirar.
  -- Sem vendedor: o programa até a 0.9.69 manda junto quem está na tela. O resto
  -- salva e a OS continua sem vendedor.
  foreach quem in array array[mec, atend] loop
    os2 := pg_temp.os('faturada');
    perform pg_temp.faz(quem, format(
      'update ordens_servico set vendedor_id = %L, descricao_problema = ''obs'' where id = %L', func, os2));
    if exists (select 1 from ordens_servico where id = os2
                and (vendedor_id is not null or descricao_problema is distinct from 'obs')) then
      raise exception 'FALHOU (V1): faturada sem vendedor ganhou um pelo operador, ou perdeu a observação';
    end if;
  end loop;
  os2 := pg_temp.os('recusado');
  perform pg_temp.faz(adm, format('update ordens_servico set vendedor_id = %L where id = %L', func, os));
  if (select vendedor_id from ordens_servico where id = os) is distinct from func then
    raise exception 'FALHOU (V2): o administrador não corrigiu o vendedor';
  end if;
  foreach col in array array[format('vendedor_id = %L', func2), 'vendedor_id = null'] loop
    perform pg_temp.espera('V3 mecânico: ' || col, pg_temp.tenta(mec, format(
      'update ordens_servico set %s where id = %L', col, os)), 'recusa: %só o administrador%');
    perform pg_temp.espera('V4 administrador: ' || col, pg_temp.tenta(adm, format(
      'update ordens_servico set %s where id = %L', col, os)), 'ok');
  end loop;
  -- mandar o mesmo vendedor junto com a observação não é trocar
  perform pg_temp.espera('V5 mesmo vendedor', pg_temp.tenta(mec, format(
    'update ordens_servico set vendedor_id = %L, descricao_problema = ''obs'' where id = %L', func, os)), 'ok');
  -- o vendedor não abre a porta do resto do cabeçalho
  perform pg_temp.espera('V6 vendedor e cliente', pg_temp.tenta(adm, format(
    'update ordens_servico set vendedor_id = %L, cliente_id = %L where id = %L', func2, outro, os)), 'recusa: %já foi faturada%');
  -- antes de faturar, continua de todo mundo que tem o módulo
  perform pg_temp.espera('V7 vendedor em OS aberta', pg_temp.tenta(mec, format(
    'update ordens_servico set vendedor_id = %L where id = %L', func, pg_temp.os('concluida'))), 'ok');
  -- o da recusada: só quem mexeu (o programa chama assim ao salvar sem item novo)
  perform pg_temp.espera('C recusada: atualizado_por', pg_temp.tenta(mec, format(
    'update ordens_servico set atualizado_por_id = %L where id = %L', mec, os2)), 'ok');

  -- apagar o veículo (cadastro) solta o vínculo da faturada e da recusada
  insert into veiculos (id, cliente_id, placa) values ('11503333-0000-0000-0000-000000000009', cliente, 'TST1A99');
  update ordens_servico set veiculo_id = '11503333-0000-0000-0000-000000000009' where id in (os, os2);
  perform pg_temp.faz(adm, 'delete from veiculos where id = ''11503333-0000-0000-0000-000000000009''');
  if exists (select 1 from ordens_servico where id in (os, os2) and veiculo_id is not null) then
    raise exception 'FALHOU (C9): o veículo apagado continuou na OS';
  end if;

  -- =====================================================================
  -- 4. Itens: recusado, nota emitida e faturada
  -- =====================================================================
  -- 4a. recusado: nem pelas funções nem pela tabela
  os := pg_temp.os('recusado');
  select id into it from ordens_servico_itens where ordem_servico_id = os;
  foreach q in array array[
    format('select adicionar_itens_ordem(%L, ''[{"tipo":"servico","descricao":"N","quantidade":1,"preco_unitario":1}]'', %L)', os, mec),
    format('select editar_item_ordem(%L, ''{"preco_unitario":1}'', %L)', it, mec),
    format('insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario) values (%L, ''servico'', ''N'', 1, 1)', os),
    format('update ordens_servico_itens set preco_unitario = 1 where id = %L', it),
    format('delete from ordens_servico_itens where id = %L', it),
    format('update ordens_servico_itens set ordem_servico_id = %L where id = %L', pg_temp.os('em_andamento'), it)
  ] loop
    perform pg_temp.espera('I recusado: ' || q, pg_temp.tenta(mec, q), 'recusa: %recusado%');
  end loop;
  -- ...nem empurrando um item de outra OS pra dentro dele
  perform pg_temp.espera('I recusado: entrar', pg_temp.tenta(mec, format(
    'update ordens_servico_itens set ordem_servico_id = %L where ordem_servico_id = %L',
    os, pg_temp.os('em_andamento'))), 'recusa: %recusado%');

  -- 4b. nota emitida (autorizada ou XML anexado) trava; cancelada libera
  os := pg_temp.os('concluida');
  select id into it from ordens_servico_itens where ordem_servico_id = os;
  insert into notas_fiscais_arquivos (tipo, competencia, nome_arquivo, storage_path, ordem_servico_id, loja_id, status)
    values ('nfse', date_trunc('month', current_date), 'n.xml', 'teste/n.xml', os, loja, 'autorizado')
    returning id into nota;
  foreach q in array array[
    format('select adicionar_itens_ordem(%L, ''[{"tipo":"servico","descricao":"N","quantidade":1,"preco_unitario":1}]'', %L)', os, adm),
    format('select editar_item_ordem(%L, ''{"preco_unitario":1}'', %L)', it, adm),
    format('insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario) values (%L, ''servico'', ''N'', 1, 1)', os),
    format('update ordens_servico_itens set quantidade = 2 where id = %L', it),
    format('delete from ordens_servico_itens where id = %L', it)
  ] loop
    perform pg_temp.espera('I nota: ' || q, pg_temp.tenta(adm, q), 'recusa: %nota fiscal%');
  end loop;
  -- e a OS com nota ainda é faturada (não fica presa)
  perform pg_temp.espera('I nota: faturar', pg_temp.tenta(atend, format(
    'select faturar_ordem(%L, %s, null, 100, current_date, ''Pix'', %L)', os, linhas, atend)), 'ok');
  update notas_fiscais_arquivos set status = null where id = nota;   -- XML anexado à mão
  perform pg_temp.espera('I XML anexado', pg_temp.tenta(adm, format(
    'update ordens_servico_itens set quantidade = 2 where id = %L', it)), 'recusa: %nota fiscal%');
  update notas_fiscais_arquivos set status = 'cancelado' where id = nota;
  perform pg_temp.espera('I nota cancelada', pg_temp.tenta(mec, format(
    'select editar_item_ordem(%L, ''{"preco_unitario":90}'', %L)', it, mec)), 'ok');

  -- 4c. faturada: a tabela direta não muda o que foi cobrado; as duas funções
  -- de corrigir continuam
  os := pg_temp.os('faturada');
  select id into it from ordens_servico_itens where ordem_servico_id = os;
  foreach q in array array[
    format('insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario) values (%L, ''servico'', ''N'', 1, 1)', os),
    format('update ordens_servico_itens set preco_unitario = 1 where id = %L', it),
    format('delete from ordens_servico_itens where id = %L', it)
  ] loop
    perform pg_temp.espera('I faturada: ' || q, pg_temp.tenta(adm, q), 'recusa: %já foi faturada%');
  end loop;
  -- cada coluna do item, uma por vez: custo é lucro, técnico é comissão, desconto
  -- é o cobrado. Coluna que sair da lista do gatilho reprova aqui.
  update ordens_servico_itens set desconto = 10, desconto_motivo = 'motivo de antes' where id = it;
  foreach col in array array[
    'tipo = ''peca''', 'descricao = ''Outra coisa''', 'desconto = 20', 'desconto_motivo = ''outro motivo''',
    format('servico_id = %L', serv), format('tecnico_id = %L', func), 'custo_unitario = 1',
    -- o histórico das trocas aponta pro id do item
    'id = gen_random_uuid()'
  ] loop
    perform pg_temp.espera('I faturada, coluna: ' || col, pg_temp.tenta(adm, format(
      'update ordens_servico_itens set %s where id = %L', col, it)), 'recusa: %já foi faturada%');
  end loop;
  update ordens_servico_itens set desconto = 0, desconto_motivo = null where id = it;
  perform pg_temp.espera('I corrigir_os_faturada', pg_temp.tenta(adm, format(
    'select corrigir_os_faturada(%L, %L, ''faltou um serviço'', current_date, 100, ''pago_agora'', ''pix'', null, gen_random_uuid(), false, %L)',
    os, jsonb_build_array(
          jsonb_build_object('id', it, 'tipo', 'servico', 'descricao', 'Serviço teste', 'quantidade', 1, 'preco_unitario', 100, 'desconto', 0),
          jsonb_build_object('tipo', 'servico', 'descricao', 'Extra', 'quantidade', 1, 'preco_unitario', 10, 'desconto', 0)),
    adm)), 'ok');
  perform pg_temp.espera('I trocar_itens_os_faturada', pg_temp.tenta(adm, format(
    'select trocar_itens_os_faturada(%L, %L, ''troca'', current_date, false, %L)',
    os, jsonb_build_array(jsonb_build_object('tipo', 'servico', 'descricao', 'Outro', 'quantidade', 1, 'preco_unitario', 100, 'desconto', 0)),
    adm)), 'ok');
  -- ligar o cadastro a um item (cadastrar_peca_do_item, juntar_pecas) não muda o cobrado (o custo, sim)
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (os, 'peca', 'Avulsa', 1, 0) returning id into it;
  perform pg_temp.espera('I cadastrar_peca_do_item', pg_temp.tenta(adm, format(
    'select cadastrar_peca_do_item(%L, %L, %L)', it, peca, adm)), 'ok');
  -- a peça ligada muda o custo e o lucro: direto na tabela, não, nem pra vazio
  foreach q in array array[format('peca_id = %L', peca2), format('peca_id = %L', peca), 'peca_id = null, quantidade = 2'] loop
    perform pg_temp.espera('I trocar a peça direto: ' || q, pg_temp.tenta(mec, format(
      'update ordens_servico_itens set %s where id = %L', q, it)), 'recusa: %já foi faturada%');
  end loop;
  update ordens_servico_itens set peca_id = peca where id = it;
  perform pg_temp.espera('I juntar_pecas', pg_temp.tenta(adm, format(
    'select juntar_pecas(%L, %L)', peca2, peca)), 'ok');
  -- apagar a OS leva os itens, mesmo recusada (quem apaga é o dono, 0115)
  os := pg_temp.os('recusado');
  perform pg_temp.espera('I apagar recusada: outro admin', pg_temp.tenta(adm, format(
    'delete from ordens_servico where id = %L', os)), 'nada');
  update operadores set dono = true where id = adm;
  perform pg_temp.espera('I apagar recusada', pg_temp.tenta(adm, format(
    'delete from ordens_servico where id = %L', os)), 'ok');
  update operadores set dono = false where id = adm;

  -- =====================================================================
  -- 5. SQL direto e chave de serviço seguem livres
  -- =====================================================================
  os := pg_temp.os('em_andamento');
  update ordens_servico set status = 'faturada' where id = os;
  update ordens_servico set cliente_id = outro, veiculo_id = null where id = os;
  update ordens_servico_itens set preco_unitario = 1 where ordem_servico_id = os;
  os := pg_temp.os('concluida');
  set local role service_role;
  update ordens_servico set status = 'faturada' where id = os;
  update ordens_servico set cliente_id = outro where id = os;
  update ordens_servico_itens set preco_unitario = 2 where ordem_servico_id = os;
  reset role;

  -- =====================================================================
  -- 6. Quem pode chamar é reconhecido pelo NOME: renomear uma função sem mudar
  --    o gatilho tem que reprovar aqui, e não calar na loja
  -- =====================================================================
  select array_agg(distinct nome order by nome) into nomes
    from pg_proc p,
         regexp_matches(p.prosrc, '\(public\\\.\)\?\(([a-z_|]+)\)', 'g') as m,
         regexp_split_to_table(m[1], '\|') as nome
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('ordens_servico_transicao_e_cabecalho', 'ordens_servico_itens_so_em_os_aberta');
  if nomes is distinct from array['cadastrar_peca_do_item', 'corrigir_os_faturada', 'faturar_ordem', 'juntar_pecas', 'trocar_itens_os_faturada'] then
    raise exception 'FALHOU (N1): os gatilhos reconhecem %, esperado cadastrar, corrigir, faturar, juntar e trocar', nomes;
  end if;
  foreach fn in array nomes loop
    if not exists (select 1 from pg_proc p join pg_language l on l.oid = p.prolang
                    where p.pronamespace = 'public'::regnamespace and p.proname = fn and l.lanname = 'plpgsql'
                      and has_function_privilege('authenticated', p.oid, 'execute')) then
      raise exception 'FALHOU (N2): o gatilho libera "%", que não existe mais com esse nome', fn;
    end if;
  end loop;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
