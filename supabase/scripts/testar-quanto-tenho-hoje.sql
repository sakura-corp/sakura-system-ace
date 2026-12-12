-- Sakura System — AutoCenter Edition
-- TESTE da migration 0097 (o "quanto tenho hoje" de cada loja, #1177). NÃO é
-- migration, e NUNCA deve ser rodado no Supabase de verdade — grava dado de
-- teste (e apaga o que gravou no fim). Só dado inventado.
--
-- A promessa:
--   • a tabela `saldos_informados` existe, com o `loja_id` de chave (uma
--     linha por loja, apontando pra `lojas`), o valor em numeric(14,2), o dia
--     em `date` sem default e o `atualizado_em` que vem sozinho;
--   • aceita saldo negativo (conta no vermelho) e os limites exatos; recusa,
--     pela trava com o nome que a tela traduz (src/lib/errors.ts), o que
--     passa de 999.999.999,99 pra cima ou pra baixo;
--   • a RLS está ligada, com exatamente quatro policies (uma por comando,
--     todas só pra `authenticated`):
--       – LÊ só quem tem a loja E pode ver Relações: o admin da loja e quem
--         tem a permissão `relatorios`; o balconista sem Relações não lê;
--       – GRAVA (cria, altera, apaga) só o admin da loja: quem tem Relações
--         mas não é admin lê e não grava;
--       – o admin de outra loja não lê nem grava a desta; o admin desligado
--         não lê nem grava; o anônimo também não;
--   • rodar a migration de novo não quebra nem duplica trava nem policy.
--
-- As checagens de "não altera / não apaga" são SEM filtro e contam com
-- `get diagnostics ... = row_count` (§6 item 74). E a de escrita usa quem
-- LÊ a linha (o gerente com Relações), senão o zero viria da regra de
-- leitura e não da de escrita (§6 item 73).
--
-- A rodada usa o arquivo da migration DE VERDADE (\ir), não uma cópia.
-- Como rodar: `npm run test:sql -- testar-quanto-tenho-hoje`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

-- A instalação completa JÁ rodou a 0097; esta segunda rodada é a de
-- "rodar de novo" (idempotente).
\ir ../migrations/0097_quanto_tenho_hoje.sql

do $$
declare
  loja_a      uuid := '11770000-0000-0000-0000-00000000000a';
  loja_b      uuid := '11770000-0000-0000-0000-00000000000b';
  o_admin_a   uuid := '11771111-0000-0000-0000-000000000001'; -- admin só da loja A
  o_gerente_a uuid := '11771111-0000-0000-0000-000000000002'; -- loja A, não admin, COM Relações
  o_balcao_a  uuid := '11771111-0000-0000-0000-000000000003'; -- loja A, não admin, só Caixa
  o_admin_b   uuid := '11771111-0000-0000-0000-000000000004'; -- admin só da loja B
  o_desligado uuid := '11771111-0000-0000-0000-000000000005'; -- era admin da A, foi desligado
  operador    uuid;
  n           int;
  achado      text;
  proibido    text[];
begin
  -- ===================================================================
  -- 1 a 4. A estrutura
  -- ===================================================================
  -- 1. a migration grava a versão
  if not exists (select 1 from schema_versao where versao = 97) then
    raise exception 'FALHOU 1: a 0097 não gravou a versão 97';
  end if;

  -- 2. as quatro colunas, todas obrigatórias, com o tipo certo; o valor é
  --    numeric(14,2); o dia não tem default (quem manda é o programa, com o
  --    dia local); e o loja_id é a chave inteira e aponta pra lojas
  select count(*) into n
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'saldos_informados'
     and (column_name, data_type, is_nullable) in (
       ('loja_id', 'uuid', 'NO'),
       ('valor', 'numeric', 'NO'),
       ('informado_em', 'date', 'NO'),
       ('atualizado_em', 'timestamp with time zone', 'NO'));
  if n <> 4 then
    raise exception 'FALHOU 2: esperava as 4 colunas de saldos_informados do jeito certo, achou %', n;
  end if;
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'saldos_informados') <> 4 then
    raise exception 'FALHOU 2: saldos_informados tem coluna a mais';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'saldos_informados'
                    and column_name = 'valor' and numeric_precision = 14 and numeric_scale = 2) then
    raise exception 'FALHOU 2b: o valor devia ser numeric(14,2)';
  end if;
  if (select column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'saldos_informados'
         and column_name = 'informado_em') is not null then
    raise exception 'FALHOU 2c: informado_em ganhou default (o dia tem de vir do programa, no calendário da loja)';
  end if;
  if (select array_agg(a.attname::text)
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
       where i.indrelid = 'saldos_informados'::regclass
         and i.indisprimary) is distinct from array['loja_id'] then
    raise exception 'FALHOU 2d: a chave de saldos_informados devia ser só o loja_id';
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'saldos_informados'::regclass
                    and contype = 'f' and confrelid = 'lojas'::regclass) then
    raise exception 'FALHOU 2e: saldos_informados.loja_id não aponta pra lojas';
  end if;

  -- 3. a trava existe uma vez só (a segunda rodada não duplicou), e a RLS
  --    está ligada
  select count(*) into n
    from pg_constraint
   where conrelid = 'saldos_informados'::regclass
     and conname = 'ck_saldos_informados_valor';
  if n <> 1 then
    raise exception 'FALHOU 3: esperava 1 trava ck_saldos_informados_valor, achou %', n;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'saldos_informados'::regclass) then
    raise exception 'FALHOU 3b: a RLS de saldos_informados está desligada';
  end if;

  -- 4. exatamente as quatro policies, uma por comando, só pra authenticated
  --    (uma `for all` que sobrasse reabriria a escrita: as policies se somam
  --    com OU)
  select count(*) into n
    from pg_policies
   where schemaname = 'public' and tablename = 'saldos_informados';
  if n <> 4 then
    raise exception 'FALHOU 4: saldos_informados tem % policies (deviam ser 4, uma por comando)', n;
  end if;
  select string_agg(policyname || '=' || cmd || ' ' || roles::text, ', ') into achado
    from pg_policies
   where schemaname = 'public' and tablename = 'saldos_informados'
     and ((policyname, cmd) not in (
            ('saldos_informados_leitura', 'SELECT'),
            ('saldos_informados_insercao', 'INSERT'),
            ('saldos_informados_alteracao', 'UPDATE'),
            ('saldos_informados_exclusao', 'DELETE'))
          or roles <> array['authenticated']::name[]);
  if achado is not null then
    raise exception 'FALHOU 4b: policy fora do lugar em saldos_informados: %', achado;
  end if;

  -- ===================================================================
  -- Preparo (como dono do banco, sem RLS)
  -- ===================================================================
  insert into lojas (id, nome, cidade, uf) values
    (loja_a, 'Loja A (teste #1177)', 'Araraquara', 'SP'),
    (loja_b, 'Loja B (teste #1177)', 'Araraquara', 'SP');
  insert into auth.users (id) values (o_admin_a), (o_gerente_a), (o_balcao_a), (o_admin_b), (o_desligado)
    on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_admin_a,   't1177_admin_a',   'Dono da A (teste #1177)',          true,  array[]::text[],                 true),
    (o_gerente_a, 't1177_gerente_a', 'Gerente da A (teste #1177)',       false, array['painel', 'relatorios'],   true),
    (o_balcao_a,  't1177_balcao_a',  'Balcão da A (teste #1177)',        false, array['painel', 'caixa'],        true),
    (o_admin_b,   't1177_admin_b',   'Dono da B (teste #1177)',          true,  array[]::text[],                 true),
    (o_desligado, 't1177_desligado', 'Ex-dono da A (teste #1177)',       true,  array['relatorios'],             false);
  insert into operador_lojas (operador_id, loja_id) values
    (o_admin_a, loja_a), (o_gerente_a, loja_a), (o_balcao_a, loja_a), (o_admin_b, loja_b), (o_desligado, loja_a);

  -- 5. loja nova não tem linha (nunca informou: o cartão começa do zero)
  if exists (select 1 from saldos_informados where loja_id in (loja_a, loja_b)) then
    raise exception 'FALHOU 5: a loja nova já nasceu com saldo informado';
  end if;

  -- ===================================================================
  -- 6 a 8. A trava e o obrigatório (como dono)
  -- ===================================================================
  -- 6. aceita o dado de verdade, negativo e os dois limites exatos; a data de
  --    atualização vem sozinha
  insert into saldos_informados (loja_id, valor, informado_em) values (loja_a, 1234.56, date '2026-11-17');
  if (select valor from saldos_informados where loja_id = loja_a) is distinct from 1234.56
     or (select informado_em from saldos_informados where loja_id = loja_a) is distinct from date '2026-11-17' then
    raise exception 'FALHOU 6: gravou o saldo e voltou outra coisa';
  end if;
  if (select atualizado_em from saldos_informados where loja_id = loja_a) is null then
    raise exception 'FALHOU 6: atualizado_em veio vazio';
  end if;
  update saldos_informados set valor = -350.10 where loja_id = loja_a;   -- conta no vermelho
  update saldos_informados set valor = 0 where loja_id = loja_a;
  update saldos_informados set valor = 999999999.99 where loja_id = loja_a;
  update saldos_informados set valor = -999999999.99 where loja_id = loja_a;
  if (select valor from saldos_informados where loja_id = loja_a) is distinct from -999999999.99 then
    raise exception 'FALHOU 6b: o limite de baixo não ficou gravado';
  end if;

  -- 7. uma linha por loja: a segunda vira chave duplicada
  begin
    insert into saldos_informados (loja_id, valor, informado_em) values (loja_a, 1, date '2026-11-18');
    raise exception 'FALHOU 7: a loja ficou com dois saldos informados';
  exception
    when unique_violation then null;
  end;

  -- 8. recusa o que passa do limite, pela trava certa; e recusa sem valor ou
  --    sem dia
  foreach proibido slice 1 in array array[
    ['1000000000.00'],
    ['-1000000000.00'],
    ['999999999999.99']  -- o maior que cabe em numeric(14,2): quem recusa é a trava, não o tipo
  ] loop
    begin
      execute format('update saldos_informados set valor = %s where loja_id = %L', proibido[1], loja_a);
      raise exception 'FALHOU 8: a trava deixou passar valor = %', proibido[1];
    exception
      when check_violation then
        if sqlerrm not like '%ck_saldos_informados_valor%' then
          raise exception 'FALHOU 8: valor = %: esperava a trava ck_saldos_informados_valor, veio: %', proibido[1], sqlerrm;
        end if;
    end;
  end loop;
  begin
    insert into saldos_informados (loja_id, valor) values (loja_b, 10);
    raise exception 'FALHOU 8b: gravou saldo sem o dia em que foi informado';
  exception when not_null_violation then null;
  end;
  begin
    insert into saldos_informados (loja_id, informado_em) values (loja_b, date '2026-11-17');
    raise exception 'FALHOU 8c: gravou saldo sem valor';
  exception when not_null_violation then null;
  end;

  -- As checagens de RLS começam com a loja A e a loja B SEM linha: quem
  -- grava é o admin, pela própria RLS (o caminho de verdade).
  delete from saldos_informados where loja_id in (loja_a, loja_b);

  -- ===================================================================
  -- 9. Ninguém logado (anon): nem lê, nem grava
  -- ===================================================================
  insert into saldos_informados (loja_id, valor, informado_em) values (loja_b, 500, date '2026-11-17');
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    select count(*) into n from saldos_informados;
    if n <> 0 then
      raise exception 'FALHOU 9a: o anônimo leu % linha(s) de saldos_informados', n;
    end if;
  exception when insufficient_privilege then null;
  end;
  begin
    insert into saldos_informados (loja_id, valor, informado_em) values (loja_a, 1, date '2026-11-17');
    raise exception 'FALHOU 9b: o anônimo gravou o saldo da loja A';
  exception when insufficient_privilege then null;
  end;
  begin
    update saldos_informados set valor = 1;
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'FALHOU 9c: o anônimo alterou % linha(s) de saldos_informados', n;
    end if;
  exception when insufficient_privilege then null;
  end;
  begin
    delete from saldos_informados;
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'FALHOU 9d: o anônimo apagou % linha(s) de saldos_informados', n;
    end if;
  exception when insufficient_privilege then null;
  end;
  reset role;
  delete from saldos_informados where loja_id = loja_b;

  set local role authenticated;

  -- ===================================================================
  -- 10 e 11. Quem não é admin NÃO cria (com ou sem Relações), e o admin cria
  -- ===================================================================
  -- 10. o gerente com Relações e o balconista não criam o saldo da loja dele
  foreach operador in array array[o_gerente_a, o_balcao_a, o_desligado] loop
    perform set_config('request.jwt.claim.sub', operador::text, true);
    begin
      insert into saldos_informados (loja_id, valor, informado_em) values (loja_a, 1, date '2026-11-17');
      raise exception 'FALHOU 10: % (não admin, ou desligado) criou o saldo da loja A', operador;
    exception when insufficient_privilege then
      if sqlerrm not like '%row-level security%' then raise; end if;
    end;
  end loop;

  -- 11. o admin da A cria o da loja dele, e não cria o da B; o admin da B
  --     cria o da B
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);
  insert into saldos_informados (loja_id, valor, informado_em) values (loja_a, 1500.00, date '2026-11-17');
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 11: o admin da A não criou o saldo da loja dele';
  end if;
  begin
    insert into saldos_informados (loja_id, valor, informado_em) values (loja_b, 1, date '2026-11-17');
    raise exception 'FALHOU 11b: o admin da A criou o saldo da loja B';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', o_admin_b::text, true);
  insert into saldos_informados (loja_id, valor, informado_em) values (loja_b, 800.00, date '2026-11-17');

  -- ===================================================================
  -- 12 a 14. Quem LÊ
  -- ===================================================================
  -- 12. o admin da A lê só a da loja dele
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);
  select count(*) into n from saldos_informados;
  if n <> 1 then
    raise exception 'FALHOU 12: o admin da A leu % linha(s) (devia ler só a da loja dele)', n;
  end if;

  -- 13. o gerente com Relações lê a da loja dele (e só ela)
  perform set_config('request.jwt.claim.sub', o_gerente_a::text, true);
  select count(*) into n from saldos_informados;
  if n <> 1 then
    raise exception 'FALHOU 13: o gerente com Relações leu % linha(s) (devia ler só a da loja dele)', n;
  end if;
  if (select valor from saldos_informados where loja_id = loja_a) is distinct from 1500.00 then
    raise exception 'FALHOU 13b: o gerente com Relações não leu o saldo da loja dele';
  end if;

  -- 14. quem não pode ver Relações não lê, nem sendo da loja: o balconista
  --     (só Caixa), o admin desligado e o admin da outra loja (pra A)
  foreach operador in array array[o_balcao_a, o_desligado] loop
    perform set_config('request.jwt.claim.sub', operador::text, true);
    select count(*) into n from saldos_informados;
    if n <> 0 then
      raise exception 'FALHOU 14: % (sem Relações, ou desligado) leu % linha(s) de saldos_informados', operador, n;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub', o_admin_b::text, true);
  select count(*) into n from saldos_informados where loja_id = loja_a;
  if n <> 0 then
    raise exception 'FALHOU 14b: o admin da B leu o saldo da loja A';
  end if;

  -- ===================================================================
  -- 15 a 17. Quem ALTERA e APAGA (sem filtro: conta o que a regra deixa)
  -- ===================================================================
  -- 15. o gerente com Relações LÊ a linha e mesmo assim não altera nem apaga
  --     (aqui o zero vem da regra de escrita, não da de leitura: §6 item 73)
  perform set_config('request.jwt.claim.sub', o_gerente_a::text, true);
  update saldos_informados set valor = 1, informado_em = date '2026-11-18';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 15: o gerente com Relações (não admin) alterou % saldo(s)', n;
  end if;
  delete from saldos_informados;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 15b: o gerente com Relações (não admin) apagou % saldo(s)', n;
  end if;

  -- 16. o balconista e o admin desligado também não
  foreach operador in array array[o_balcao_a, o_desligado] loop
    perform set_config('request.jwt.claim.sub', operador::text, true);
    update saldos_informados set valor = 1;
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'FALHOU 16: % alterou % saldo(s)', operador, n;
    end if;
    delete from saldos_informados;
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'FALHOU 16b: % apagou % saldo(s)', operador, n;
    end if;
  end loop;

  -- 17. o admin da B não leva a linha dele pra loja A: o `with check` tem de
  --     recusar (pela RLS, e não pela chave duplicada)
  perform set_config('request.jwt.claim.sub', o_admin_b::text, true);
  begin
    update saldos_informados set loja_id = loja_a where loja_id = loja_b;
    raise exception 'FALHOU 17: o admin da B mudou o saldo dele pra loja A';
  exception
    when insufficient_privilege then
      if sqlerrm not like '%row-level security%' then raise; end if;
    when unique_violation then
      raise exception 'FALHOU 17: o with check deixou passar (bateu só na chave duplicada)';
  end;

  -- 18. o admin da A altera e apaga só a da loja dele
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);
  update saldos_informados set valor = -200.00, informado_em = date '2026-11-20', atualizado_em = now();
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 18: o admin da A alterou % saldo(s) (devia ser só o da loja dele)', n;
  end if;
  delete from saldos_informados;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 18b: o admin da A apagou % saldo(s) (devia ser só o da loja dele)', n;
  end if;

  reset role;

  -- 19. o que sobrou é exatamente o da loja B, intacto
  if (select count(*) from saldos_informados where loja_id in (loja_a, loja_b)) <> 1
     or (select valor from saldos_informados where loja_id = loja_b) is distinct from 800.00 then
    raise exception 'FALHOU 19: o saldo da loja B mudou ou sumiu com a mexida dos outros';
  end if;

  -- ===================================================================
  -- Limpeza
  -- ===================================================================
  delete from saldos_informados where loja_id in (loja_a, loja_b);
  delete from depositos where loja_id in (loja_a, loja_b);
  delete from configuracoes_garantia where loja_id in (loja_a, loja_b);
  delete from configuracoes_fiscais_loja where loja_id in (loja_a, loja_b);
  delete from configuracoes_painel_inicio where loja_id in (loja_a, loja_b);
  delete from configuracoes_juros_parcelas where loja_id in (loja_a, loja_b);
  delete from operador_lojas where operador_id in (o_admin_a, o_gerente_a, o_balcao_a, o_admin_b, o_desligado);
  delete from auditoria where operador_id in (o_admin_a, o_gerente_a, o_balcao_a, o_admin_b, o_desligado)
     or registro_id in (loja_a, loja_b);
  delete from operadores where id in (o_admin_a, o_gerente_a, o_balcao_a, o_admin_b, o_desligado);
  delete from auth.users where id in (o_admin_a, o_gerente_a, o_balcao_a, o_admin_b, o_desligado);
  delete from lojas where id in (loja_a, loja_b);
  delete from auditoria where registro_id in (loja_a, loja_b, o_admin_a, o_gerente_a, o_balcao_a, o_admin_b, o_desligado);
end;
$$;

\echo TODAS AS CHECAGENS PASSARAM
