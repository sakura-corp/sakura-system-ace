-- Sakura System — AutoCenter Edition
-- TESTE da migration 0100 (os ajustes do Estoquista, #1111). NÃO é migration,
-- e NUNCA deve ser rodado no Supabase de verdade — grava dado de teste (e
-- apaga o que gravou no fim). Só dado inventado.
--
-- A promessa:
--   • `estoque_config_loja` existe, com o `loja_id` de chave (uma linha por
--     loja) e todos os números opcionais (vazio = vale o padrão);
--   • `fornecedores` ganhou `prazo_entrega_dias` e `pedido_minimo`, opcionais;
--   • `pecas_reposicao_loja` existe, com a chave (peça, loja) e o "não repor"
--     nascendo falso;
--   • cada trava aceita os limites e o vazio, e recusa o que passa da faixa,
--     pelo nome que a tela traduz (src/lib/errors.ts);
--   • apagar a peça leva o ajuste dela junto, e as chaves pra loja também são
--     `on delete cascade`;
--   • a RLS está ligada nas duas tabelas novas, com as quatro policies:
--     quem tem o módulo Estoque e é da loja lê e grava a dela; quem é de
--     outra loja não lê nem grava; quem não tem o módulo Estoque não lê nem
--     grava, nem na loja dele; o anônimo também não;
--   • rodar a migration de novo não quebra nem duplica trava nem policy.
--
-- As checagens de "não altera / não apaga" são SEM filtro e contam com
-- `get diagnostics ... = row_count` (§6 item 74), como no
-- testar-atendimento-da-loja.
--
-- A rodada usa o arquivo da migration DE VERDADE (\ir), não uma cópia.
-- Como rodar: `npm run test:sql -- testar-estoquista-ajustes`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

-- A instalação completa JÁ rodou a 0100; esta segunda rodada é a de
-- "rodar de novo" (idempotente).
\ir ../migrations/0100_estoquista_ajustes.sql

do $$
declare
  loja_a      uuid := '11110000-0000-0000-0000-00000000000a';
  loja_b      uuid := '11110000-0000-0000-0000-00000000000b';
  peca_1      uuid := '11112222-0000-0000-0000-000000000001';
  peca_2      uuid := '11112222-0000-0000-0000-000000000002';
  peca_solta  uuid := '11112222-0000-0000-0000-000000000003'; -- só pra provar o cascade
  forn        uuid := '11113333-0000-0000-0000-000000000001';
  o_estoq_a   uuid := '11111111-0000-0000-0000-000000000001'; -- módulo Estoque, só loja A
  o_estoq_b   uuid := '11111111-0000-0000-0000-000000000002'; -- módulo Estoque, só loja B
  o_balcao_a  uuid := '11111111-0000-0000-0000-000000000003'; -- loja A, SEM o módulo Estoque
  n           int;
  achado      text;
  proibido    text[];
begin
  -- ===================================================================
  -- 1 a 6. A estrutura
  -- ===================================================================
  -- 1. a migration grava a versão
  if not exists (select 1 from schema_versao where versao = 100) then
    raise exception 'FALHOU 1: a 0100 não gravou a versão 100';
  end if;

  -- 2. estoque_config_loja: as colunas, com o tipo e o "pode ficar vazio"
  --    certos, e o loja_id é a chave inteira
  select count(*) into n
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'estoque_config_loja'
     and (column_name, data_type, is_nullable) in (
       ('loja_id', 'uuid', 'NO'),
       ('prazo_padrao_dias', 'integer', 'YES'),
       ('dias_entre_compras', 'integer', 'YES'),
       ('folga_a', 'integer', 'YES'),
       ('folga_b', 'integer', 'YES'),
       ('folga_c', 'integer', 'YES'),
       ('semanas_historico', 'integer', 'YES'),
       ('dias_parado', 'integer', 'YES'),
       ('meses_sobrando', 'integer', 'YES'),
       ('alta_preco_percentual', 'integer', 'YES'),
       ('atualizado_em', 'timestamp with time zone', 'NO'));
  if n <> 11 then
    raise exception 'FALHOU 2: esperava as 11 colunas de estoque_config_loja do jeito certo, achou %', n;
  end if;
  if (select array_agg(a.attname::text)
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
       where i.indrelid = 'estoque_config_loja'::regclass
         and i.indisprimary) is distinct from array['loja_id'] then
    raise exception 'FALHOU 2: a chave de estoque_config_loja devia ser só o loja_id';
  end if;

  -- 3. pecas_reposicao_loja: as colunas, a chave (peça, loja) nessa ordem e o
  --    "não repor" que nasce falso
  select count(*) into n
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'pecas_reposicao_loja'
     and (column_name, data_type, is_nullable) in (
       ('peca_id', 'uuid', 'NO'),
       ('loja_id', 'uuid', 'NO'),
       ('multiplo', 'numeric', 'YES'),
       ('nao_repor', 'boolean', 'NO'),
       ('maximo', 'numeric', 'YES'),
       ('minimo', 'numeric', 'YES'),
       ('atualizado_em', 'timestamp with time zone', 'NO'));
  if n <> 7 then
    raise exception 'FALHOU 3: esperava as 7 colunas de pecas_reposicao_loja do jeito certo, achou %', n;
  end if;
  if (select array_agg(a.attname::text order by k.ordem)
        from pg_index i
        cross join lateral unnest(i.indkey) with ordinality as k (attnum, ordem)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where i.indrelid = 'pecas_reposicao_loja'::regclass
         and i.indisprimary) is distinct from array['peca_id', 'loja_id'] then
    raise exception 'FALHOU 3: a chave de pecas_reposicao_loja devia ser (peca_id, loja_id)';
  end if;
  if (select column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'pecas_reposicao_loja'
         and column_name = 'nao_repor') is distinct from 'false' then
    raise exception 'FALHOU 3: o padrão de nao_repor devia ser false';
  end if;
  -- os números com duas casas, como o resto das quantidades do sistema
  select count(*) into n
    from information_schema.columns
   where table_schema = 'public' and table_name = 'pecas_reposicao_loja'
     and column_name in ('multiplo', 'maximo', 'minimo')
     and numeric_precision = 12 and numeric_scale = 2;
  if n <> 3 then
    raise exception 'FALHOU 3: multiplo, maximo e minimo deviam ser numeric(12,2), achou % assim', n;
  end if;

  -- 4. fornecedores ganhou as duas colunas, opcionais
  select count(*) into n
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'fornecedores'
     and (column_name, data_type, is_nullable) in (
       ('prazo_entrega_dias', 'integer', 'YES'),
       ('pedido_minimo', 'numeric', 'YES'));
  if n <> 2 then
    raise exception 'FALHOU 4: esperava prazo_entrega_dias e pedido_minimo em fornecedores, achou %', n;
  end if;

  -- 5. cada trava existe uma vez só (a segunda rodada não duplicou)
  foreach proibido slice 1 in array array[
    ['estoque_config_loja',  'ck_estoque_config_loja_prazo_padrao'],
    ['estoque_config_loja',  'ck_estoque_config_loja_dias_entre_compras'],
    ['estoque_config_loja',  'ck_estoque_config_loja_folgas'],
    ['estoque_config_loja',  'ck_estoque_config_loja_semanas_historico'],
    ['estoque_config_loja',  'ck_estoque_config_loja_dias_parado'],
    ['estoque_config_loja',  'ck_estoque_config_loja_meses_sobrando'],
    ['estoque_config_loja',  'ck_estoque_config_loja_alta_preco'],
    ['fornecedores',         'ck_fornecedores_prazo_entrega'],
    ['fornecedores',         'ck_fornecedores_pedido_minimo'],
    ['pecas_reposicao_loja', 'ck_pecas_reposicao_loja_multiplo'],
    ['pecas_reposicao_loja', 'ck_pecas_reposicao_loja_maximo'],
    ['pecas_reposicao_loja', 'ck_pecas_reposicao_loja_minimo']
  ] loop
    select count(*) into n
      from pg_constraint c
     where c.conrelid = proibido[1]::regclass
       and c.conname = proibido[2];
    if n <> 1 then
      raise exception 'FALHOU 5: esperava 1 trava % em %, achou %', proibido[2], proibido[1], n;
    end if;
  end loop;

  -- 6. as duas tabelas novas: RLS ligada, uma policy por comando (quatro, e
  --    nenhuma `for all`), cada uma com o módulo Estoque E a loja, e as
  --    chaves pra peça e pra loja apagando em cascata
  foreach achado in array array['estoque_config_loja', 'pecas_reposicao_loja'] loop
    if not (select relrowsecurity from pg_class where oid = achado::regclass) then
      raise exception 'FALHOU 6: a RLS de % está desligada', achado;
    end if;
    select count(*) into n from pg_policies where schemaname = 'public' and tablename = achado;
    if n <> 4 then
      raise exception 'FALHOU 6: esperava 4 policies em %, achou %', achado, n;
    end if;
    if (select array_agg(cmd::text order by cmd::text) from pg_policies
         where schemaname = 'public' and tablename = achado)
       is distinct from array['DELETE', 'INSERT', 'SELECT', 'UPDATE'] then
      raise exception 'FALHOU 6: as policies de % deviam ser uma por comando (select, insert, update, delete)', achado;
    end if;
    select count(*) into n
      from pg_policies
     where schemaname = 'public' and tablename = achado
       and roles = array['authenticated']::name[]
       and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) like '%operador_tem_permissao(''estoque''%'
       and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) like '%operador_tem_acesso_loja(loja_id)%';
    if n <> 4 then
      raise exception 'FALHOU 6: só % das 4 policies de % exigem o módulo Estoque E a loja, pra authenticated', n, achado;
    end if;
  end loop;
  select count(*) into n
    from pg_constraint c
   where c.contype = 'f'
     and c.conrelid in ('estoque_config_loja'::regclass, 'pecas_reposicao_loja'::regclass)
     and c.confdeltype = 'c';
  if n <> 3 then
    raise exception 'FALHOU 6: esperava 3 chaves estrangeiras com on delete cascade (loja da config, peça e loja do ajuste), achou %', n;
  end if;

  -- ===================================================================
  -- Preparo (como dono do banco, sem RLS)
  -- ===================================================================
  insert into lojas (id, nome, cidade, uf) values
    (loja_a, 'Loja A (teste #1111)', 'Araraquara', 'SP'),
    (loja_b, 'Loja B (teste #1111)', 'Araraquara', 'SP');
  insert into pecas (id, descricao, ativo) values
    (peca_1, 'Peça 1 (teste #1111)', true),
    (peca_2, 'Peça 2 (teste #1111)', true),
    (peca_solta, 'Peça solta (teste #1111)', true);
  insert into fornecedores (id, nome, ativo) values (forn, 'Fornecedor (teste #1111)', true);
  insert into auth.users (id) values (o_estoq_a), (o_estoq_b), (o_balcao_a) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_estoq_a,  't1111_estoq_a',  'Estoque da A (teste #1111)', false, array['painel', 'estoque'], true),
    (o_estoq_b,  't1111_estoq_b',  'Estoque da B (teste #1111)', false, array['painel', 'estoque'], true),
    (o_balcao_a, 't1111_balcao_a', 'Balcão da A (teste #1111)',  false, array['painel', 'ordens_servico', 'caixa'], true);
  insert into operador_lojas (operador_id, loja_id) values
    (o_estoq_a, loja_a), (o_estoq_b, loja_b), (o_balcao_a, loja_a);

  -- 7. loja nova não tem configuração (tudo no padrão) nem ajuste
  if exists (select 1 from estoque_config_loja where loja_id in (loja_a, loja_b))
     or exists (select 1 from pecas_reposicao_loja where loja_id in (loja_a, loja_b)) then
    raise exception 'FALHOU 7: a loja nova já nasceu com configuração ou ajuste do Estoquista';
  end if;

  -- ===================================================================
  -- 8 a 12. As travas (como dono)
  -- ===================================================================
  -- 8. a configuração aceita tudo vazio (= o padrão) e os limites de cada faixa
  insert into estoque_config_loja (loja_id) values (loja_a);
  if (select atualizado_em from estoque_config_loja where loja_id = loja_a) is null then
    raise exception 'FALHOU 8: atualizado_em veio vazio';
  end if;
  update estoque_config_loja
     set prazo_padrao_dias = 0, dias_entre_compras = 1, folga_a = 0, folga_b = 0, folga_c = 0,
         semanas_historico = 4, dias_parado = 7, meses_sobrando = 1, alta_preco_percentual = 1
   where loja_id = loja_a;
  update estoque_config_loja
     set prazo_padrao_dias = 365, dias_entre_compras = 365, folga_a = 90, folga_b = 90, folga_c = 90,
         semanas_historico = 52, dias_parado = 3650, meses_sobrando = 60, alta_preco_percentual = 100
   where loja_id = loja_a;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 8: não aceitou os limites de cima da configuração';
  end if;

  -- 9. uma linha por loja: a segunda vira chave duplicada
  begin
    insert into estoque_config_loja (loja_id, prazo_padrao_dias) values (loja_a, 10);
    raise exception 'FALHOU 9: a loja ficou com duas configurações do Estoquista';
  exception
    when unique_violation then null;
  end;

  -- 10. a configuração recusa o que passa da faixa, pela trava certa
  foreach proibido slice 1 in array array[
    ['prazo_padrao_dias',     '-1',   'ck_estoque_config_loja_prazo_padrao'],
    ['prazo_padrao_dias',     '366',  'ck_estoque_config_loja_prazo_padrao'],
    ['dias_entre_compras',    '0',    'ck_estoque_config_loja_dias_entre_compras'],
    ['dias_entre_compras',    '366',  'ck_estoque_config_loja_dias_entre_compras'],
    ['folga_a',               '-1',   'ck_estoque_config_loja_folgas'],
    ['folga_a',               '91',   'ck_estoque_config_loja_folgas'],
    ['folga_b',               '91',   'ck_estoque_config_loja_folgas'],
    ['folga_c',               '-1',   'ck_estoque_config_loja_folgas'],
    ['semanas_historico',     '3',    'ck_estoque_config_loja_semanas_historico'],
    ['semanas_historico',     '53',   'ck_estoque_config_loja_semanas_historico'],
    ['dias_parado',           '6',    'ck_estoque_config_loja_dias_parado'],
    ['dias_parado',           '3651', 'ck_estoque_config_loja_dias_parado'],
    ['meses_sobrando',        '0',    'ck_estoque_config_loja_meses_sobrando'],
    ['meses_sobrando',        '61',   'ck_estoque_config_loja_meses_sobrando'],
    ['alta_preco_percentual', '0',    'ck_estoque_config_loja_alta_preco'],
    ['alta_preco_percentual', '101',  'ck_estoque_config_loja_alta_preco']
  ] loop
    begin
      execute format('update estoque_config_loja set %I = %L where loja_id = %L', proibido[1], proibido[2], loja_a);
      raise exception 'FALHOU 10: a trava deixou passar % = %', proibido[1], proibido[2];
    exception
      when check_violation then
        if sqlerrm not like '%' || proibido[3] || '%' then
          raise exception 'FALHOU 10: % = %: esperava a trava %, veio: %', proibido[1], proibido[2], proibido[3], sqlerrm;
        end if;
    end;
  end loop;

  -- 11. o fornecedor: vazio vale, os limites valem, fora da faixa não
  update fornecedores set prazo_entrega_dias = 0, pedido_minimo = 0.01 where id = forn;
  update fornecedores set prazo_entrega_dias = 365, pedido_minimo = 500.00 where id = forn;
  update fornecedores set prazo_entrega_dias = null, pedido_minimo = null where id = forn;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 11: o fornecedor não aceitou prazo e pedido mínimo vazios';
  end if;
  foreach proibido slice 1 in array array[
    ['prazo_entrega_dias', '-1',  'ck_fornecedores_prazo_entrega'],
    ['prazo_entrega_dias', '366', 'ck_fornecedores_prazo_entrega'],
    ['pedido_minimo',      '0',   'ck_fornecedores_pedido_minimo'],
    ['pedido_minimo',      '-10', 'ck_fornecedores_pedido_minimo']
  ] loop
    begin
      execute format('update fornecedores set %I = %L where id = %L', proibido[1], proibido[2], forn);
      raise exception 'FALHOU 11: a trava deixou passar % = %', proibido[1], proibido[2];
    exception
      when check_violation then
        if sqlerrm not like '%' || proibido[3] || '%' then
          raise exception 'FALHOU 11: % = %: esperava a trava %, veio: %', proibido[1], proibido[2], proibido[3], sqlerrm;
        end if;
    end;
  end loop;

  -- 12. o ajuste da peça: nasce com "não repor" falso, aceita vazio e os
  --     limites, recusa fora da faixa, e uma linha por (peça, loja)
  insert into pecas_reposicao_loja (peca_id, loja_id) values (peca_1, loja_a);
  if (select nao_repor from pecas_reposicao_loja where peca_id = peca_1 and loja_id = loja_a) is distinct from false then
    raise exception 'FALHOU 12: o ajuste nasceu com nao_repor diferente de false';
  end if;
  if (select atualizado_em from pecas_reposicao_loja where peca_id = peca_1 and loja_id = loja_a) is null then
    raise exception 'FALHOU 12: atualizado_em do ajuste veio vazio';
  end if;
  begin
    insert into pecas_reposicao_loja (peca_id, loja_id, nao_repor) values (peca_2, loja_a, null);
    raise exception 'FALHOU 12: o ajuste aceitou nao_repor vazio';
  exception
    when not_null_violation then null;
  end;
  update pecas_reposicao_loja set multiplo = 0.01, maximo = 0, minimo = 0
   where peca_id = peca_1 and loja_id = loja_a;
  update pecas_reposicao_loja set multiplo = 4, maximo = 20, minimo = 2, nao_repor = true
   where peca_id = peca_1 and loja_id = loja_a;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 12: o ajuste não aceitou múltiplo 4, máximo 20, mínimo 2';
  end if;
  begin
    insert into pecas_reposicao_loja (peca_id, loja_id, multiplo) values (peca_1, loja_a, 2);
    raise exception 'FALHOU 12: a peça ficou com dois ajustes na mesma loja';
  exception
    when unique_violation then null;
  end;
  foreach proibido slice 1 in array array[
    ['multiplo', '0',    'ck_pecas_reposicao_loja_multiplo'],
    ['multiplo', '-1',   'ck_pecas_reposicao_loja_multiplo'],
    ['maximo',   '-0.01','ck_pecas_reposicao_loja_maximo'],
    ['minimo',   '-1',   'ck_pecas_reposicao_loja_minimo']
  ] loop
    begin
      execute format('update pecas_reposicao_loja set %I = %L where peca_id = %L and loja_id = %L',
                     proibido[1], proibido[2], peca_1, loja_a);
      raise exception 'FALHOU 12: a trava deixou passar % = %', proibido[1], proibido[2];
    exception
      when check_violation then
        if sqlerrm not like '%' || proibido[3] || '%' then
          raise exception 'FALHOU 12: % = %: esperava a trava %, veio: %', proibido[1], proibido[2], proibido[3], sqlerrm;
        end if;
    end;
  end loop;

  -- 13. apagar a peça leva o ajuste dela junto (on delete cascade)
  insert into pecas_reposicao_loja (peca_id, loja_id, multiplo) values
    (peca_solta, loja_a, 2), (peca_solta, loja_b, 3);
  delete from pecas where id = peca_solta;
  if exists (select 1 from pecas_reposicao_loja where peca_id = peca_solta) then
    raise exception 'FALHOU 13: apagou a peça e o ajuste dela ficou';
  end if;

  -- O dado das checagens de RLS: configuração e ajuste nas duas lojas.
  insert into estoque_config_loja (loja_id, prazo_padrao_dias) values (loja_b, 10);
  insert into pecas_reposicao_loja (peca_id, loja_id, multiplo) values (peca_1, loja_b, 6);

  -- ===================================================================
  -- 14. Ninguém logado (anon): nem lê, nem grava
  -- ===================================================================
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  foreach achado in array array['estoque_config_loja', 'pecas_reposicao_loja'] loop
    begin
      execute format('select count(*) from %I', achado) into n;
      if n <> 0 then
        raise exception 'FALHOU 14a: o anônimo leu % linha(s) de %', n, achado;
      end if;
    exception when insufficient_privilege then null;
    end;
    begin
      execute format('update %I set atualizado_em = now()', achado);
      get diagnostics n = row_count;
      if n <> 0 then
        raise exception 'FALHOU 14b: o anônimo alterou % linha(s) de %', n, achado;
      end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    insert into estoque_config_loja (loja_id) values ('11110000-0000-0000-0000-0000000000ff');
    raise exception 'FALHOU 14c: o anônimo gravou uma configuração do Estoquista';
  exception
    when insufficient_privilege then null;
    when foreign_key_violation then
      raise exception 'FALHOU 14c: a RLS deixou o anônimo passar (bateu só na chave estrangeira)';
  end;
  reset role;

  set local role authenticated;

  -- ===================================================================
  -- 15 a 17. Quem tem o módulo Estoque, da loja A: lê e grava a dele
  -- ===================================================================
  perform set_config('request.jwt.claim.sub', o_estoq_a::text, true);

  -- 15. lê só a linha da loja dele, nas duas tabelas
  select count(*) into n from estoque_config_loja;
  if n <> 1 or not exists (select 1 from estoque_config_loja where loja_id = loja_a) then
    raise exception 'FALHOU 15: quem tem Estoque na A leu % configuração(ões) (devia ler só a da A)', n;
  end if;
  select count(*) into n from pecas_reposicao_loja;
  if n <> 1 or not exists (select 1 from pecas_reposicao_loja where loja_id = loja_a) then
    raise exception 'FALHOU 15b: quem tem Estoque na A leu % ajuste(s) (devia ler só o da A)', n;
  end if;

  -- 16. altera: sem filtro, só a linha da loja dele
  update estoque_config_loja set dias_entre_compras = 30, atualizado_em = now();
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 16: quem tem Estoque na A alterou % configuração(ões) (devia ser só a da A)', n;
  end if;
  update pecas_reposicao_loja set maximo = 12, atualizado_em = now();
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 16b: quem tem Estoque na A alterou % ajuste(s) (devia ser só o da A)', n;
  end if;

  -- 17. cria e apaga ajuste na loja dele
  insert into pecas_reposicao_loja (peca_id, loja_id, nao_repor) values (peca_2, loja_a, true);
  delete from pecas_reposicao_loja where peca_id = peca_2;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 17: quem tem Estoque na A não criou e apagou o ajuste da loja dele (apagou %)', n;
  end if;

  -- ===================================================================
  -- 18 a 21. Quem tem Estoque na loja A não alcança a loja B
  -- ===================================================================
  -- 18. não lê a B
  if exists (select 1 from estoque_config_loja where loja_id = loja_b)
     or exists (select 1 from pecas_reposicao_loja where loja_id = loja_b) then
    raise exception 'FALHOU 18: quem tem Estoque na A leu a configuração ou o ajuste da loja B';
  end if;

  -- 19. não altera nem apaga a B
  update estoque_config_loja set prazo_padrao_dias = 1 where loja_id = loja_b;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 19: quem tem Estoque na A alterou a configuração da loja B';
  end if;
  delete from pecas_reposicao_loja where loja_id = loja_b;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 19b: quem tem Estoque na A apagou o ajuste da loja B';
  end if;
  delete from estoque_config_loja where loja_id = loja_b;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 19c: quem tem Estoque na A apagou a configuração da loja B';
  end if;

  -- 20. não cria ajuste na B (pela RLS, e não pela chave)
  begin
    insert into pecas_reposicao_loja (peca_id, loja_id) values (peca_2, loja_b);
    raise exception 'FALHOU 20: quem tem Estoque na A gravou um ajuste na loja B';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;

  -- 21. não leva a linha dele pra loja B: o `with check` tem de recusar.
  --     Sem `where` de propósito: com um `where` que lê coluna, o Postgres
  --     também confere a linha nova pela policy de LEITURA, e aí um `with
  --     check` sem a loja passaria despercebido (visto ao quebrar de propósito).
  begin
    update pecas_reposicao_loja set loja_id = loja_b;
    raise exception 'FALHOU 21: quem tem Estoque na A mudou o ajuste dele pra loja B';
  exception
    when insufficient_privilege then
      if sqlerrm not like '%row-level security%' then raise; end if;
    when unique_violation then
      raise exception 'FALHOU 21: o with check deixou passar (bateu só na chave duplicada)';
  end;

  -- ===================================================================
  -- 22 e 23. Quem tem Estoque na loja B não lê nem cria a configuração da A
  -- ===================================================================
  perform set_config('request.jwt.claim.sub', o_estoq_b::text, true);
  select count(*) into n from estoque_config_loja where loja_id = loja_a;
  if n <> 0 then
    raise exception 'FALHOU 22: quem tem Estoque na B leu a configuração da loja A';
  end if;
  select count(*) into n from estoque_config_loja;
  if n <> 1 then
    raise exception 'FALHOU 22b: quem tem Estoque na B leu % configuração(ões) (devia ler só a da B)', n;
  end if;
  reset role;
  delete from estoque_config_loja where loja_id = loja_a;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_estoq_b::text, true);
  begin
    insert into estoque_config_loja (loja_id, prazo_padrao_dias) values (loja_a, 3);
    raise exception 'FALHOU 23: quem tem Estoque na B gravou a configuração da loja A';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;

  -- ===================================================================
  -- 24 a 26. Quem é da loja A mas NÃO tem o módulo Estoque: nada
  -- ===================================================================
  perform set_config('request.jwt.claim.sub', o_balcao_a::text, true);

  -- 24. não lê nem a da loja dele
  select count(*) into n from estoque_config_loja;
  if n <> 0 then
    raise exception 'FALHOU 24: quem não tem Estoque leu % configuração(ões)', n;
  end if;
  select count(*) into n from pecas_reposicao_loja;
  if n <> 0 then
    raise exception 'FALHOU 24b: quem não tem Estoque leu % ajuste(s)', n;
  end if;

  -- 25. não cria na loja dele
  begin
    insert into estoque_config_loja (loja_id, prazo_padrao_dias) values (loja_a, 3);
    raise exception 'FALHOU 25: quem não tem Estoque gravou a configuração da loja dele';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  begin
    insert into pecas_reposicao_loja (peca_id, loja_id) values (peca_2, loja_a);
    raise exception 'FALHOU 25b: quem não tem Estoque gravou um ajuste na loja dele';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;

  -- 26. não altera nem apaga o ajuste da loja dele
  update pecas_reposicao_loja set maximo = 1;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 26: quem não tem Estoque alterou % ajuste(s)', n;
  end if;
  delete from pecas_reposicao_loja;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 26b: quem não tem Estoque apagou % ajuste(s)', n;
  end if;

  -- 27. e quem tem Estoque na A cria de novo a configuração da loja dele
  perform set_config('request.jwt.claim.sub', o_estoq_a::text, true);
  insert into estoque_config_loja (loja_id, prazo_padrao_dias) values (loja_a, 5);
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 27: quem tem Estoque na A não gravou a configuração da loja dele';
  end if;
  reset role;

  -- ===================================================================
  -- Limpeza
  -- ===================================================================
  delete from pecas_reposicao_loja where loja_id in (loja_a, loja_b);
  delete from estoque_config_loja where loja_id in (loja_a, loja_b);
  delete from depositos where loja_id in (loja_a, loja_b);
  delete from configuracoes_garantia where loja_id in (loja_a, loja_b);
  delete from configuracoes_fiscais_loja where loja_id in (loja_a, loja_b);
  delete from configuracoes_painel_inicio where loja_id in (loja_a, loja_b);
  delete from configuracoes_juros_parcelas where loja_id in (loja_a, loja_b);
  delete from operador_lojas where operador_id in (o_estoq_a, o_estoq_b, o_balcao_a);
  delete from auditoria where operador_id in (o_estoq_a, o_estoq_b, o_balcao_a);
  delete from operadores where id in (o_estoq_a, o_estoq_b, o_balcao_a);
  delete from auth.users where id in (o_estoq_a, o_estoq_b, o_balcao_a);
  delete from pecas where id in (peca_1, peca_2);
  delete from fornecedores where id = forn;
  delete from lojas where id in (loja_a, loja_b);
  delete from auditoria
   where registro_id in (loja_a, loja_b, o_estoq_a, o_estoq_b, o_balcao_a, peca_1, peca_2, peca_solta, forn);
end;
$$;

\echo TODAS AS CHECAGENS PASSARAM
