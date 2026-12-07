-- Sakura System — AutoCenter Edition
-- TESTE da migration 0096 (a marca do lote de importação não muda, e o
-- histórico do lote fica fixo, tarefa #993). NÃO é migration, e NUNCA deve
-- ser rodado no Supabase de verdade — grava e apaga dado de teste.
--
-- A promessa:
--   • ninguém muda a marca do lote (`importacao_lote_id`) de um cliente ou
--     veículo — nem quem só tem o módulo Clientes, nem o administrador: nem
--     pra outro lote, nem de vazio pra preenchido, nem pra vazio. Sem isso,
--     marcar um cliente cadastrado à mão faria o "Desfazer" apagá-lo;
--   • editar o resto do cadastro importado continua normal (o telefone, e até
--     um update que manda a marca com o MESMO valor, como um formulário);
--   • no lote, o programa só grava os números e a marca de "desfeito" (na
--     hora, por quem está logado); quem importou, quando, o tipo e o arquivo
--     nunca mudam, e depois de desfeito nada muda;
--   • importar e desfazer continuam funcionando (o desfazer apaga o que tem a
--     marca, e o cadastro feito à mão fica);
--   • as chaves `on delete set null` continuam funcionando: apagar um lote
--     (só pelo SQL Editor) deixa o cliente sem a marca, e apagar um operador
--     deixa o lote sem "quem importou";
--   • rodar a migration de novo não muda nada.
--
-- A rodada usa o arquivo da migration DE VERDADE (\ir), não uma cópia.
-- Como rodar: `npm run test:sql -- testar-marca-do-lote` (ver o cabeçalho de
-- scripts/testar-sql.mjs). Terminou imprimindo "TODAS AS CHECAGENS PASSARAM",
-- passou.

do $$
declare
  loja_a      uuid := '09930000-0000-0000-0000-00000000000a';
  o_admin     uuid := '09931111-0000-0000-0000-000000000001';  -- admin da loja A
  o_cli       uuid := '09931111-0000-0000-0000-000000000002';  -- Clientes, não é admin
  o_tmp       uuid := '09931111-0000-0000-0000-000000000003';  -- vai ser apagado
  lote_1      uuid := '09932222-0000-0000-0000-000000000001';
  lote_2      uuid := '09932222-0000-0000-0000-000000000002';
  lote_3      uuid := '09932222-0000-0000-0000-000000000003';
  c_imp       uuid := '09933333-0000-0000-0000-000000000001';  -- veio do lote 1
  c_imp2      uuid := '09933333-0000-0000-0000-000000000002';  -- veio do lote 1
  c_mao       uuid := '09933333-0000-0000-0000-0000000000f1';  -- cadastrado à mão
  c_lote3     uuid := '09933333-0000-0000-0000-000000000003';  -- veio do lote 3
  v_imp       uuid := '09934444-0000-0000-0000-000000000001';  -- veio do lote 1
  v_mao       uuid := '09934444-0000-0000-0000-0000000000f1';  -- cadastrado à mão
  papel       uuid;
  n           int;
  r           jsonb;
  criado      timestamptz;
begin
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A da marca do lote', 'Araraquara', 'SP');
  insert into auth.users (id) values (o_admin), (o_cli), (o_tmp);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_admin, 'teste_lote_admin', 'Admin da loja A', true,  array['painel'],            true),
    (o_cli,   'teste_lote_cli',   'Só Clientes',     false, array['painel','clientes'], true),
    (o_tmp,   'teste_lote_tmp',   'Vai embora',      false, array['painel'],            true);
  insert into operador_lojas (operador_id, loja_id) values (o_admin, loja_a), (o_cli, loja_a);

  -- ---- o caminho do programa: o admin importa (lote + insert com a marca) --
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_admin::text, true);

  insert into importacao_lotes (id, nome_arquivo, total_linhas) values (lote_1, 'antigos.csv', 3);
  insert into importacao_lotes (id, nome_arquivo) values (lote_2, 'outro.csv');
  insert into clientes (id, nome, importacao_lote_id) values
    (c_imp,  'Importado Um',   lote_1),
    (c_imp2, 'Importado Dois', lote_1);
  insert into veiculos (id, cliente_id, placa, importacao_lote_id) values
    (v_imp, c_imp, 'LOT9A01', lote_1);
  -- o cadastro feito à mão (sem marca)
  insert into clientes (id, nome) values (c_mao, 'Feito à Mão');
  insert into veiculos (id, cliente_id, placa) values (v_mao, c_mao, 'MAO9F01');

  -- o programa grava os números no fim (o update direto que já existia)
  update importacao_lotes set clientes_criados = 2, veiculos_criados = 1 where id = lote_1;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 0: o admin não conseguiu gravar os números do lote';
  end if;

  -- ---- 1. ninguém muda a marca: nem Clientes sem admin, nem o admin ------
  foreach papel in array array[o_cli, o_admin] loop
    perform set_config('request.jwt.claim.sub', papel::text, true);

    -- 1a. o ataque da issue: marcar um cliente feito à mão com um lote
    begin
      update clientes set importacao_lote_id = lote_1 where id = c_mao;
      raise exception 'FALHOU 1a: % marcou um cliente feito à mão com o lote (o desfazer o apagaria)', papel;
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
      if sqlerrm not like '%marca da importação não pode ser mudada%' then
        raise exception 'FALHOU 1a: a recusa pra % não é a da marca do lote: %', papel, sqlerrm;
      end if;
    end;
    -- 1b. trocar pra outro lote
    begin
      update clientes set importacao_lote_id = lote_2 where id = c_imp;
      raise exception 'FALHOU 1b: % trocou a marca de um cliente pra outro lote', papel;
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
      if sqlerrm not like '%marca da importação não pode ser mudada%' then
        raise exception 'FALHOU 1b: a recusa pra % não é a da marca do lote: %', papel, sqlerrm;
      end if;
    end;
    -- 1c. apagar a marca (tiraria o cliente do desfazer)
    begin
      update clientes set importacao_lote_id = null where id = c_imp;
      raise exception 'FALHOU 1c: % apagou a marca do lote de um cliente', papel;
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
      if sqlerrm not like '%marca da importação não pode ser mudada%' then
        raise exception 'FALHOU 1c: a recusa pra % não é a da marca do lote: %', papel, sqlerrm;
      end if;
    end;
    -- 1d. os mesmos três no veículo
    begin
      update veiculos set importacao_lote_id = lote_1 where id = v_mao;
      raise exception 'FALHOU 1d: % marcou um veículo feito à mão com o lote', papel;
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
      if sqlerrm not like '%marca da importação não pode ser mudada%' then
        raise exception 'FALHOU 1d: a recusa pra % não é a da marca do lote: %', papel, sqlerrm;
      end if;
    end;
    begin
      update veiculos set importacao_lote_id = lote_2 where id = v_imp;
      raise exception 'FALHOU 1d: % trocou a marca de um veículo pra outro lote', papel;
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
      if sqlerrm not like '%marca da importação não pode ser mudada%' then
        raise exception 'FALHOU 1d: a recusa pra % não é a da marca do lote: %', papel, sqlerrm;
      end if;
    end;
    begin
      update veiculos set importacao_lote_id = null where id = v_imp;
      raise exception 'FALHOU 1d: % apagou a marca do lote de um veículo', papel;
    exception when others then
      if sqlerrm like 'FALHOU%' then raise; end if;
      if sqlerrm not like '%marca da importação não pode ser mudada%' then
        raise exception 'FALHOU 1d: a recusa pra % não é a da marca do lote: %', papel, sqlerrm;
      end if;
    end;

    -- ---- 2. editar o resto do cadastro importado continua normal --------
    update clientes set telefone = '16 99999-0000' where id = c_imp;
    get diagnostics n = row_count;
    if n <> 1 then
      raise exception 'FALHOU 2: % não conseguiu mudar o telefone de um cliente importado', papel;
    end if;
    -- um formulário que manda a linha inteira, com a marca igual
    update clientes set nome = 'Importado Um', importacao_lote_id = lote_1 where id = c_imp;
    get diagnostics n = row_count;
    if n <> 1 then
      raise exception 'FALHOU 2: % não conseguiu salvar o cliente mandando a marca com o mesmo valor', papel;
    end if;
    update veiculos set modelo = 'Gol' where id = v_imp;
    get diagnostics n = row_count;
    if n <> 1 then
      raise exception 'FALHOU 2: % não conseguiu editar um veículo importado', papel;
    end if;
  end loop;

  -- nada mudou de marca
  if (select importacao_lote_id from clientes where id = c_mao) is not null
     or (select importacao_lote_id from veiculos where id = v_mao) is not null
     or (select count(*) from clientes where importacao_lote_id = lote_1) <> 2
     or (select count(*) from veiculos where importacao_lote_id = lote_1) <> 1 then
    raise exception 'FALHOU 2: uma tentativa recusada mudou alguma marca';
  end if;

  -- ---- 3. o histórico do lote: só os números e o "desfeito" ---------------
  perform set_config('request.jwt.claim.sub', o_admin::text, true);
  select criado_em into criado from importacao_lotes where id = lote_1;

  begin
    update importacao_lotes set operador_id = o_cli where id = lote_1;
    raise exception 'FALHOU 3a: o admin mudou quem importou o lote';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%histórico da importação não pode ser mudado%' then
      raise exception 'FALHOU 3a: a recusa não é a do histórico do lote: %', sqlerrm;
    end if;
  end;
  begin
    update importacao_lotes set operador_id = null where id = lote_1;
    raise exception 'FALHOU 3a: o admin apagou quem importou o lote';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%histórico da importação não pode ser mudado%' then
      raise exception 'FALHOU 3a: a recusa não é a do histórico do lote: %', sqlerrm;
    end if;
  end;
  begin
    update importacao_lotes set criado_em = criado - interval '30 days' where id = lote_1;
    raise exception 'FALHOU 3b: o admin mudou quando o lote foi importado';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%histórico da importação não pode ser mudado%' then
      raise exception 'FALHOU 3b: a recusa não é a do histórico do lote: %', sqlerrm;
    end if;
  end;
  begin
    update importacao_lotes set nome_arquivo = 'outro-nome.csv' where id = lote_1;
    raise exception 'FALHOU 3c: o admin mudou o arquivo do lote';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%histórico da importação não pode ser mudado%' then
      raise exception 'FALHOU 3c: a recusa não é a do histórico do lote: %', sqlerrm;
    end if;
  end;
  -- 3d. "desfeito" inventado: com data de outro dia, ou em nome de outra pessoa
  begin
    update importacao_lotes set desfeito_em = now() - interval '1 day', desfeito_por = o_admin
     where id = lote_1;
    raise exception 'FALHOU 3d: o admin marcou o lote como desfeito com uma data inventada';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%marcada como desfeita na hora%' then
      raise exception 'FALHOU 3d: a recusa não é a do desfeito: %', sqlerrm;
    end if;
  end;
  begin
    update importacao_lotes set desfeito_em = now(), desfeito_por = o_cli where id = lote_1;
    raise exception 'FALHOU 3d: o admin marcou o lote como desfeito em nome de outro operador';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%marcada como desfeita na hora%' then
      raise exception 'FALHOU 3d: a recusa não é a do desfeito: %', sqlerrm;
    end if;
  end;
  begin
    update importacao_lotes set desfeito_por = o_admin where id = lote_1;
    raise exception 'FALHOU 3d: o admin gravou "desfeito por" sem desfazer';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%marcada como desfeita na hora%' then
      raise exception 'FALHOU 3d: a recusa não é a do desfeito: %', sqlerrm;
    end if;
  end;
  -- 3e. o nascimento: lote com data inventada nasce com a data de agora, e
  --     lote que já nasce "desfeito" é recusado
  insert into importacao_lotes (id, nome_arquivo, criado_em)
  values ('09932222-0000-0000-0000-000000000004', 'data-velha.csv', now() - interval '1 year');
  if (select criado_em from importacao_lotes where id = '09932222-0000-0000-0000-000000000004') <> now() then
    raise exception 'FALHOU 3e: o admin criou um lote com data inventada';
  end if;
  begin
    insert into importacao_lotes (nome_arquivo, desfeito_em, desfeito_por)
    values ('ja-desfeito.csv', now(), o_admin);
    raise exception 'FALHOU 3e: o admin criou um lote que já nasceu desfeito';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%nasce sem estar desfeita%' then
      raise exception 'FALHOU 3e: a recusa não é a do nascimento do lote: %', sqlerrm;
    end if;
  end;

  if not exists (select 1 from importacao_lotes
                  where id = lote_1 and operador_id = o_admin and criado_em = criado
                    and nome_arquivo = 'antigos.csv' and desfeito_em is null and desfeito_por is null
                    and total_linhas = 3 and clientes_criados = 2 and veiculos_criados = 1) then
    raise exception 'FALHOU 3: uma tentativa recusada mexeu no histórico do lote';
  end if;

  -- ---- 4. desfazer continua funcionando -----------------------------------
  r := desfazer_importacao(lote_1);
  if (r ->> 'clientes_apagados')::int <> 2 or (r ->> 'veiculos_apagados')::int <> 1 then
    raise exception 'FALHOU 4: o desfazer devia apagar 2 clientes e 1 veículo: %', r;
  end if;
  if exists (select 1 from clientes where id in (c_imp, c_imp2))
     or exists (select 1 from veiculos where id = v_imp) then
    raise exception 'FALHOU 4: o que veio do lote continua lá depois do desfazer';
  end if;
  if not exists (select 1 from clientes where id = c_mao)
     or not exists (select 1 from veiculos where id = v_mao) then
    raise exception 'FALHOU 4: o desfazer apagou o cadastro feito à mão';
  end if;
  if not exists (select 1 from importacao_lotes
                  where id = lote_1 and desfeito_em = now() and desfeito_por = o_admin) then
    raise exception 'FALHOU 4: o lote não ficou marcado como desfeito, na hora, pelo admin';
  end if;

  -- ---- 5. depois de desfeito, o lote não muda mais ------------------------
  begin
    update importacao_lotes set desfeito_em = null, desfeito_por = null where id = lote_1;
    raise exception 'FALHOU 5: o admin "desdesfez" o lote';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%já foi desfeita%' then
      raise exception 'FALHOU 5: a recusa não é a do lote desfeito: %', sqlerrm;
    end if;
  end;
  begin
    update importacao_lotes set clientes_criados = 99 where id = lote_1;
    raise exception 'FALHOU 5: o admin mudou os números de um lote já desfeito';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%já foi desfeita%' then
      raise exception 'FALHOU 5: a recusa não é a do lote desfeito: %', sqlerrm;
    end if;
  end;

  reset role;

  -- ---- 6. as chaves `on delete set null` continuam funcionando ------------
  -- 6a. apagar um lote pelo SQL Editor: o cliente fica, sem a marca
  insert into importacao_lotes (id, operador_id, nome_arquivo) values (lote_3, o_tmp, 'apagar.csv');
  insert into clientes (id, nome, importacao_lote_id) values (c_lote3, 'Do Lote Apagado', lote_3);
  delete from importacao_lotes where id = lote_3;
  if not exists (select 1 from clientes where id = c_lote3 and importacao_lote_id is null) then
    raise exception 'FALHOU 6a: apagar o lote pelo SQL Editor não deixou o cliente sem a marca';
  end if;
  -- 6b. apagar um operador: o lote fica, sem "quem importou"
  update importacao_lotes set operador_id = operador_id where id = lote_2;  -- nada muda: passa
  insert into importacao_lotes (id, operador_id, nome_arquivo) values (lote_3, o_tmp, 'do-tmp.csv');
  delete from operadores where id = o_tmp;
  if not exists (select 1 from importacao_lotes where id = lote_3 and operador_id is null) then
    raise exception 'FALHOU 6b: apagar o operador não deixou o lote sem "quem importou"';
  end if;
  -- 6c. e o dono do banco também não muda a marca de um lote que existe
  begin
    update clientes set importacao_lote_id = lote_2 where id = c_mao;
    raise exception 'FALHOU 6c: o dono do banco marcou um cliente com o lote';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%marca da importação não pode ser mudada%' then
      raise exception 'FALHOU 6c: a recusa não é a da marca do lote: %', sqlerrm;
    end if;
  end;
end;
$$;

-- A instalação completa JÁ rodou a 0096; esta segunda rodada é a de "rodar
-- de novo".
\ir ../migrations/0096_marca_do_lote_fixa.sql

do $$
declare
  n int;
begin
  -- ---- 7. rodar de novo não duplicou nada ---------------------------------
  if not exists (select 1 from schema_versao where versao = 96) then
    raise exception 'FALHOU 7: a 0096 não gravou a versão 96';
  end if;
  select count(*) into n from pg_trigger
   where not tgisinternal
     and tgname in ('trigger_clientes_marca_do_lote_fixa',
                    'trigger_veiculos_marca_do_lote_fixa',
                    'trigger_importacao_lote_historico_fixo');
  if n <> 3 then
    raise exception 'FALHOU 7: devia haver os 3 gatilhos, um de cada, e há %', n;
  end if;
  select count(*) into n from pg_proc
   where proname in ('marca_do_lote_fixa', 'importacao_lote_historico_fixo')
     and prosecdef and proconfig @> array['search_path=public, pg_temp'];
  if n <> 2 then
    raise exception 'FALHOU 7: as 2 funções dos gatilhos deviam ser security definer, com search_path';
  end if;
  -- a policy de alteração do lote continua lá (quem pode é ela; o quê é o gatilho)
  select count(*) into n from pg_policy where polrelid = 'importacao_lotes'::regclass;
  if n <> 3 then
    raise exception 'FALHOU 7: importacao_lotes devia continuar com 3 policies e tem %', n;
  end if;
  -- funções de gatilho não se chamam direto: sem execute pra ninguém do app
  if has_function_privilege('anon', 'marca_do_lote_fixa()', 'execute')
     or has_function_privilege('authenticated', 'marca_do_lote_fixa()', 'execute')
     or has_function_privilege('anon', 'importacao_lote_historico_fixo()', 'execute')
     or has_function_privilege('authenticated', 'importacao_lote_historico_fixo()', 'execute') then
    raise exception 'FALHOU 7: as funções dos gatilhos não deviam ter execute pra anon/authenticated';
  end if;

  -- ---- limpeza ------------------------------------------------------------
  delete from veiculos where id::text like '09934444-%';
  delete from clientes where id::text like '09933333-%';
end;
$$;

\echo TODAS AS CHECAGENS PASSARAM
