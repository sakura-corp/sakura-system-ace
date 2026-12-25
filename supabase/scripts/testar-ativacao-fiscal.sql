-- Sakura System — AutoCenter Edition
-- TESTE da migration 0098 (a ativação fiscal da loja, #376). NÃO é
-- migration, e NUNCA deve ser rodado no Supabase de verdade — grava dado de
-- teste (e apaga o que gravou no fim). Só dado inventado: nenhum segredo,
-- nenhum CNPJ de verdade.
--
-- A promessa:
--   • a tabela `ativacao_fiscal_passos` existe, com a chave (loja, passo), as
--     sete colunas e nenhuma a mais (nenhum lugar pra guardar segredo), e o
--     `loja_id` SEM cascade (é a lista do "excluir loja" que apaga, #951);
--   • as quatro travas recusam o valor errado, cada uma pelo nome que a tela
--     traduz (src/lib/errors.ts), e aceitam o certo e o vazio;
--   • o gatilho carimba quando mudou (now()) e quem mudou (o operador
--     logado) em todo insert e update, MESMO que o programa mande outra data
--     ou outra pessoa, ou tente esvaziar o "quem";
--   • apagar o operador esvazia o "quem" sem mexer na data;
--   • a RLS: só o admin DAQUELA loja lê e grava. O operador da loja que não
--     é admin (só Caixa) não lê nem grava; o admin de outra loja não lê nem
--     grava a desta; o anônimo também não;
--   • a loja com passos gravados não se apaga sozinha (23503), e apaga
--     depois de apagar os passos, como o excluirLoja() faz;
--   • rodar a migration de novo não quebra nem duplica trava, policy nem
--     gatilho.
--
-- As checagens de "não altera / não apaga" são SEM filtro e contam com
-- `get diagnostics ... = row_count` (docs/licoes.md, item 74).
--
-- A rodada usa o arquivo da migration DE VERDADE (\ir), não uma cópia.
-- Como rodar: `npm run test:sql -- testar-ativacao-fiscal`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

-- A instalação completa JÁ rodou a 0098; esta segunda rodada é a de
-- "rodar de novo" (idempotente).
\ir ../migrations/0098_ativacao_fiscal.sql

do $$
declare
  loja_a     uuid := '03760000-0000-0000-0000-00000000000a';
  loja_b     uuid := '03760000-0000-0000-0000-00000000000b';
  o_admin_a  uuid := '0376a000-0000-0000-0000-000000000001'; -- admin só da loja A
  o_admin_b  uuid := '0376a000-0000-0000-0000-000000000002'; -- admin só da loja B
  o_caixa_a  uuid := '0376a000-0000-0000-0000-000000000003'; -- loja A, só Caixa, NÃO admin
  o_saiu     uuid := '0376a000-0000-0000-0000-000000000004'; -- admin da loja A que vai ser apagado
  todos      uuid[];
  ontem      constant timestamptz := now() - interval '1 day';
  n          int;
  qtd_a      int;
  qtd_b      int;
  achado     text;
  proibido   text[];
  quando     timestamptz;
  quem       uuid;
begin
  todos := array[o_admin_a, o_admin_b, o_caixa_a, o_saiu];
  -- Ninguém logado até a parte da RLS (o "quem" do gatilho fica vazio).
  perform set_config('request.jwt.claim.sub', '', true);

  -- ===================================================================
  -- 1 a 4. A estrutura
  -- ===================================================================
  -- 1. a migration grava a versão
  if not exists (select 1 from schema_versao where versao = 98) then
    raise exception 'FALHOU 1: a 0098 não gravou a versão 98';
  end if;

  -- 2. as sete colunas, com o tipo e o "pode ficar vazio" certos, e nenhuma
  --    a mais (a tabela não tem onde guardar senha, token nem CSC)
  select count(*) into n
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'ativacao_fiscal_passos'
     and (column_name, data_type, is_nullable) in (
       ('loja_id', 'uuid', 'NO'),
       ('passo', 'text', 'NO'),
       ('situacao', 'text', 'NO'),
       ('responsavel', 'text', 'YES'),
       ('observacao', 'text', 'YES'),
       ('mudado_em', 'timestamp with time zone', 'NO'),
       ('mudado_por', 'uuid', 'YES'));
  if n <> 7 then
    raise exception 'FALHOU 2: esperava as 7 colunas de ativacao_fiscal_passos do jeito certo, achou %', n;
  end if;
  select count(*) into n
    from information_schema.columns
   where table_schema = 'public' and table_name = 'ativacao_fiscal_passos';
  if n <> 7 then
    raise exception 'FALHOU 2b: ativacao_fiscal_passos devia ter 7 colunas e tem %', n;
  end if;
  if (select array_agg(a.attname::text order by a.attname)
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
       where i.indrelid = 'ativacao_fiscal_passos'::regclass
         and i.indisprimary) is distinct from array['loja_id', 'passo'] then
    raise exception 'FALHOU 2c: a chave de ativacao_fiscal_passos devia ser (loja_id, passo)';
  end if;

  -- 3. as chaves estrangeiras: a loja SEM cascade (entra na lista do
  --    "excluir loja"); o operador com set null
  select string_agg(c.confdeltype::text, ',') into achado
    from pg_constraint c
   where c.conrelid = 'ativacao_fiscal_passos'::regclass
     and c.contype = 'f'
     and c.confrelid = 'lojas'::regclass;
  if achado is distinct from 'a' then
    raise exception 'FALHOU 3: a chave da loja devia ser uma só e sem ação no delete (a), veio %', achado;
  end if;
  select string_agg(c.confdeltype::text, ',') into achado
    from pg_constraint c
   where c.conrelid = 'ativacao_fiscal_passos'::regclass
     and c.contype = 'f'
     and c.confrelid = 'operadores'::regclass;
  if achado is distinct from 'n' then
    raise exception 'FALHOU 3b: a chave do operador devia ser uma só, com set null (n), veio %', achado;
  end if;

  -- 4. cada trava, cada policy e o gatilho existem uma vez só (a segunda
  --    rodada não duplicou), e a RLS está ligada
  foreach achado in array array[
    'ck_ativacao_fiscal_passos_passo',
    'ck_ativacao_fiscal_passos_situacao',
    'ck_ativacao_fiscal_passos_responsavel',
    'ck_ativacao_fiscal_passos_observacao'
  ] loop
    select count(*) into n
      from pg_constraint c
     where c.conrelid = 'ativacao_fiscal_passos'::regclass
       and c.conname = achado;
    if n <> 1 then
      raise exception 'FALHOU 4: esperava 1 trava %, achou %', achado, n;
    end if;
  end loop;

  select count(*) into n
    from pg_policies
   where schemaname = 'public' and tablename = 'ativacao_fiscal_passos';
  if n <> 4 then
    raise exception 'FALHOU 4b: esperava 4 policies em ativacao_fiscal_passos (uma por comando), achou %', n;
  end if;
  -- uma por comando, só pra quem logou, e todas pela regra do admin da loja
  select count(*) into n
    from pg_policies
   where schemaname = 'public'
     and tablename = 'ativacao_fiscal_passos'
     and roles = array['authenticated']::name[]
     and (
          (policyname = 'ativacao_fiscal_passos_leitura' and cmd = 'SELECT'
             and qual like '%operador_e_admin_da_loja(loja_id)%' and with_check is null)
       or (policyname = 'ativacao_fiscal_passos_insercao' and cmd = 'INSERT'
             and qual is null and with_check like '%operador_e_admin_da_loja(loja_id)%')
       or (policyname = 'ativacao_fiscal_passos_alteracao' and cmd = 'UPDATE'
             and qual like '%operador_e_admin_da_loja(loja_id)%'
             and with_check like '%operador_e_admin_da_loja(loja_id)%')
       or (policyname = 'ativacao_fiscal_passos_exclusao' and cmd = 'DELETE'
             and qual like '%operador_e_admin_da_loja(loja_id)%' and with_check is null)
     );
  if n <> 4 then
    raise exception 'FALHOU 4c: as 4 policies deviam ser leitura/insercao/alteracao/exclusao, to authenticated, pelo operador_e_admin_da_loja; bateram %', n;
  end if;

  if not (select relrowsecurity from pg_class where oid = 'ativacao_fiscal_passos'::regclass) then
    raise exception 'FALHOU 4d: a RLS de ativacao_fiscal_passos está desligada';
  end if;

  select count(*) into n
    from pg_trigger
   where tgrelid = 'ativacao_fiscal_passos'::regclass
     and not tgisinternal
     and tgname <> 'trigger_so_consulta_nao_grava'; -- o de toda tabela (0122)
  if n <> 1 then
    raise exception 'FALHOU 4e: esperava 1 gatilho em ativacao_fiscal_passos, achou %', n;
  end if;
  if not exists (select 1 from pg_trigger
                  where tgrelid = 'ativacao_fiscal_passos'::regclass
                    and tgname = 'ativacao_fiscal_passos_carimbo') then
    raise exception 'FALHOU 4e: o gatilho ativacao_fiscal_passos_carimbo não existe';
  end if;
  select count(*) into n from pg_proc where proname = 'carimbar_ativacao_fiscal_passo';
  if n <> 1 then
    raise exception 'FALHOU 4f: esperava 1 função carimbar_ativacao_fiscal_passo, achou %', n;
  end if;

  -- ===================================================================
  -- Preparo (como dono do banco, sem RLS e sem ninguém logado)
  -- ===================================================================
  insert into lojas (id, nome, cidade, uf) values
    (loja_a, 'Loja A (teste #376)', 'Araraquara', 'SP'),
    (loja_b, 'Loja B (teste #376)', 'Araraquara', 'SP');
  insert into auth.users (id) select unnest(todos) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_admin_a, 't376_admin_a', 'Admin da A (teste #376)',  true,  array['painel'],          true),
    (o_admin_b, 't376_admin_b', 'Admin da B (teste #376)',  true,  array['painel'],          true),
    (o_caixa_a, 't376_caixa_a', 'Caixa da A (teste #376)',  false, array['painel', 'caixa'], true),
    (o_saiu,    't376_saiu',    'Admin que saiu (teste #376)', true, array['painel'],        true);
  insert into operador_lojas (operador_id, loja_id) values
    (o_admin_a, loja_a), (o_admin_b, loja_b), (o_caixa_a, loja_a), (o_saiu, loja_a);

  -- 5. loja nova não tem linha nenhuma (passo sem linha = não começado)
  if exists (select 1 from ativacao_fiscal_passos where loja_id in (loja_a, loja_b)) then
    raise exception 'FALHOU 5: a loja nova já nasceu com passos gravados';
  end if;

  -- ===================================================================
  -- 6 a 9. As travas (como dono)
  -- ===================================================================
  -- 6. aceita o dado de verdade
  insert into ativacao_fiscal_passos (loja_id, passo, situacao, responsavel, observacao)
    values (loja_a, 'documentos_emissor', 'feito', 'sakura', 'Conferido no painel do emissor.');
  if (select situacao from ativacao_fiscal_passos where loja_id = loja_a and passo = 'documentos_emissor') is distinct from 'feito'
     or (select responsavel from ativacao_fiscal_passos where loja_id = loja_a and passo = 'documentos_emissor') is distinct from 'sakura'
     or (select observacao from ativacao_fiscal_passos where loja_id = loja_a and passo = 'documentos_emissor') is distinct from 'Conferido no painel do emissor.' then
    raise exception 'FALHOU 6: gravou o passo e voltou outra coisa';
  end if;

  -- 7. o mínimo: nasce "não começado", sem responsável nem observação, com a
  --    data de agora e sem "quem" (ninguém logado)
  insert into ativacao_fiscal_passos (loja_id, passo) values (loja_a, 'certificado_digital');
  select situacao, mudado_em, mudado_por into achado, quando, quem
    from ativacao_fiscal_passos where loja_id = loja_a and passo = 'certificado_digital';
  if achado is distinct from 'nao_comecado' then
    raise exception 'FALHOU 7: o passo devia nascer nao_comecado e nasceu %', achado;
  end if;
  if quando is distinct from now() or quem is not null then
    raise exception 'FALHOU 7b: sem ninguém logado, devia carimbar agora e sem "quem"; veio % / %', quando, quem;
  end if;
  if (select responsavel from ativacao_fiscal_passos where loja_id = loja_a and passo = 'certificado_digital') is not null
     or (select observacao from ativacao_fiscal_passos where loja_id = loja_a and passo = 'certificado_digital') is not null then
    raise exception 'FALHOU 7c: o passo novo nasceu com responsável ou observação';
  end if;

  -- 8. os valores e os limites que valem: as 4 situações, os 3 responsáveis
  --    e o vazio, observação de 500 letras e vazia, passo de 60 letras
  foreach achado in array array['nao_comecado', 'em_andamento', 'feito', 'nao_se_aplica'] loop
    update ativacao_fiscal_passos set situacao = achado
     where loja_id = loja_a and passo = 'documentos_emissor';
  end loop;
  foreach achado in array array['loja', 'contabilidade', 'sakura'] loop
    update ativacao_fiscal_passos set responsavel = achado
     where loja_id = loja_a and passo = 'documentos_emissor';
  end loop;
  update ativacao_fiscal_passos set responsavel = null, observacao = repeat('o', 500)
   where loja_id = loja_a and passo = 'documentos_emissor';
  update ativacao_fiscal_passos set observacao = null
   where loja_id = loja_a and passo = 'documentos_emissor';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 8: não deixou esvaziar a observação';
  end if;
  insert into ativacao_fiscal_passos (loja_id, passo) values (loja_a, repeat('a', 60));
  insert into ativacao_fiscal_passos (loja_id, passo) values (loja_a, 'prefeitura_rps_2');
  delete from ativacao_fiscal_passos where loja_id = loja_a and passo in (repeat('a', 60), 'prefeitura_rps_2');

  -- 9. recusa o que está fora da regra, pela trava certa
  foreach proibido slice 1 in array array[
    ['passo',       'Documentos_emissor',  'ck_ativacao_fiscal_passos_passo'],
    ['passo',       'documentos emissor',  'ck_ativacao_fiscal_passos_passo'],
    ['passo',       'documentos-emissor',  'ck_ativacao_fiscal_passos_passo'],
    ['passo',       '',                    'ck_ativacao_fiscal_passos_passo'],
    ['passo',       repeat('a', 61),       'ck_ativacao_fiscal_passos_passo'],
    ['situacao',    'pronto',              'ck_ativacao_fiscal_passos_situacao'],
    ['situacao',    'FEITO',               'ck_ativacao_fiscal_passos_situacao'],
    ['situacao',    'nao comecado',        'ck_ativacao_fiscal_passos_situacao'],
    ['situacao',    '',                    'ck_ativacao_fiscal_passos_situacao'],
    ['responsavel', 'cliente',             'ck_ativacao_fiscal_passos_responsavel'],
    ['responsavel', 'Sakura',              'ck_ativacao_fiscal_passos_responsavel'],
    ['responsavel', '',                    'ck_ativacao_fiscal_passos_responsavel'],
    ['observacao',  '',                    'ck_ativacao_fiscal_passos_observacao'],
    ['observacao',  '   ',                 'ck_ativacao_fiscal_passos_observacao'],
    ['observacao',  repeat('o', 501),      'ck_ativacao_fiscal_passos_observacao']
  ] loop
    begin
      execute format('update ativacao_fiscal_passos set %I = %L where loja_id = %L and passo = %L',
                     proibido[1], proibido[2], loja_a, 'documentos_emissor');
      raise exception 'FALHOU 9: a trava deixou passar % = "%"', proibido[1], proibido[2];
    exception
      when check_violation then
        if sqlerrm not like '%' || proibido[3] || '%' then
          raise exception 'FALHOU 9: % = "%": esperava a trava %, veio: %', proibido[1], proibido[2], proibido[3], sqlerrm;
        end if;
    end;
  end loop;
  -- a situação não fica vazia (é not null, e o padrão é "não começado")
  begin
    update ativacao_fiscal_passos set situacao = null where loja_id = loja_a and passo = 'documentos_emissor';
    raise exception 'FALHOU 9b: deixou a situação vazia';
  exception when not_null_violation then null;
  end;

  -- ===================================================================
  -- 10 a 12. O carimbo de quando e quem
  -- ===================================================================
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);

  -- 10. no insert, o programa manda outra data e outra pessoa: o banco
  --     grava agora e o admin logado
  insert into ativacao_fiscal_passos (loja_id, passo, situacao, mudado_em, mudado_por)
    values (loja_a, 'sefaz_nfce_homologacao', 'em_andamento', '2020-01-01 10:00-03', o_admin_b);
  select mudado_em, mudado_por into quando, quem
    from ativacao_fiscal_passos where loja_id = loja_a and passo = 'sefaz_nfce_homologacao';
  if quem is distinct from o_admin_a then
    raise exception 'FALHOU 10: o insert gravou o "quem" que o programa mandou (%), e não o admin logado', quem;
  end if;
  if quando is distinct from now() then
    raise exception 'FALHOU 10b: o insert gravou a data que o programa mandou (%), e não a de agora', quando;
  end if;
  reset role;

  -- O now() é o mesmo na transação inteira (item 76): pra ver o update
  -- carimbar de novo, a linha volta pra ontem e pra outra pessoa com o
  -- gatilho desligado (só o dono do banco consegue).
  set local session_replication_role = replica;
  update ativacao_fiscal_passos set mudado_em = ontem, mudado_por = o_admin_b
   where loja_id = loja_a and passo = 'sefaz_nfce_homologacao';
  set local session_replication_role = origin;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);

  -- 11. no update, a mesma coisa
  update ativacao_fiscal_passos
     set situacao = 'feito', mudado_em = '2020-01-01 10:00-03', mudado_por = o_admin_b
   where loja_id = loja_a and passo = 'sefaz_nfce_homologacao';
  select mudado_em, mudado_por into quando, quem
    from ativacao_fiscal_passos where loja_id = loja_a and passo = 'sefaz_nfce_homologacao';
  if quem is distinct from o_admin_a or quando is distinct from now() then
    raise exception 'FALHOU 11: o update devia carimbar agora e o admin logado; veio % / %', quando, quem;
  end if;

  -- 12. o programa tenta mexer SÓ no carimbo (esvaziar o "quem" e voltar a
  --     data): continua sendo agora e o admin logado. A exceção do gatilho
  --     (a chave estrangeira, checagem 13) não vale pra quem grava direto.
  update ativacao_fiscal_passos set mudado_por = null, mudado_em = ontem
   where loja_id = loja_a and passo = 'sefaz_nfce_homologacao';
  select mudado_em, mudado_por into quando, quem
    from ativacao_fiscal_passos where loja_id = loja_a and passo = 'sefaz_nfce_homologacao';
  if quem is distinct from o_admin_a or quando is distinct from now() then
    raise exception 'FALHOU 12: o programa conseguiu mexer no carimbo sozinho; veio % / %', quando, quem;
  end if;
  reset role;

  -- ===================================================================
  -- 13. Apagar o operador esvazia o "quem" e não mexe na data
  -- ===================================================================
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_saiu::text, true);
  insert into ativacao_fiscal_passos (loja_id, passo, situacao, responsavel)
    values (loja_a, 'csc_token', 'feito', 'loja');
  reset role;
  if (select mudado_por from ativacao_fiscal_passos where loja_id = loja_a and passo = 'csc_token') is distinct from o_saiu then
    raise exception 'FALHOU 13: o passo do operador que vai sair não ficou com o nome dele';
  end if;
  set local session_replication_role = replica;
  update ativacao_fiscal_passos set mudado_em = ontem where loja_id = loja_a and passo = 'csc_token';
  set local session_replication_role = origin;

  -- Quem apaga é o admin da A (logado): se o gatilho tratasse a limpeza
  -- como mudança, o passo ficaria com o nome DELE e a data de hoje.
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);
  delete from operadores where id = o_saiu;
  perform set_config('request.jwt.claim.sub', '', true);
  select mudado_em, mudado_por into quando, quem
    from ativacao_fiscal_passos where loja_id = loja_a and passo = 'csc_token';
  if quem is not null then
    raise exception 'FALHOU 13b: apagaram o operador e o "quem" do passo virou %', quem;
  end if;
  if quando is distinct from ontem then
    raise exception 'FALHOU 13c: apagar o operador mudou a data do passo (devia ficar %, ficou %)', ontem, quando;
  end if;
  if (select situacao from ativacao_fiscal_passos where loja_id = loja_a and passo = 'csc_token') is distinct from 'feito' then
    raise exception 'FALHOU 13d: apagar o operador mexeu na situação do passo';
  end if;

  -- ===================================================================
  -- 14 a 17. A RLS: só o admin DAQUELA loja
  -- ===================================================================
  -- A loja B também tem passos, pra "outra loja não lê a desta" ter o que
  -- comparar.
  insert into ativacao_fiscal_passos (loja_id, passo, situacao, responsavel) values
    (loja_b, 'documentos_emissor', 'feito', 'sakura'),
    (loja_b, 'cst_cfop_pecas', 'em_andamento', 'contabilidade');
  select count(*) into qtd_a from ativacao_fiscal_passos where loja_id = loja_a;
  select count(*) into qtd_b from ativacao_fiscal_passos where loja_id = loja_b;
  if qtd_a <> 4 or qtd_b <> 2 then
    raise exception 'FALHOU 14: o preparo da RLS devia ter 4 passos na A e 2 na B, tem % e %', qtd_a, qtd_b;
  end if;

  -- 14. Ninguém logado (anon): nem lê, nem grava
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    select count(*) into n from ativacao_fiscal_passos;
    if n <> 0 then
      raise exception 'FALHOU 14a: o anônimo leu % passo(s)', n;
    end if;
  exception when insufficient_privilege then null;
  end;
  begin
    insert into ativacao_fiscal_passos (loja_id, passo) values (loja_a, 'nfse_nacional');
    raise exception 'FALHOU 14b: o anônimo gravou um passo';
  exception when insufficient_privilege then null;
  end;
  begin
    update ativacao_fiscal_passos set observacao = 'anônimo';
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'FALHOU 14c: o anônimo alterou % passo(s)', n;
    end if;
  exception when insufficient_privilege then null;
  end;
  begin
    delete from ativacao_fiscal_passos;
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'FALHOU 14d: o anônimo apagou % passo(s)', n;
    end if;
  exception when insufficient_privilege then null;
  end;
  reset role;

  set local role authenticated;

  -- 15. O operador da loja A que NÃO é admin (só Caixa): tem acesso à loja,
  --     e mesmo assim não lê nem grava
  perform set_config('request.jwt.claim.sub', o_caixa_a::text, true);
  select count(*) into n from ativacao_fiscal_passos;
  if n <> 0 then
    raise exception 'FALHOU 15a: o Caixa da loja A (não admin) leu % passo(s)', n;
  end if;
  begin
    insert into ativacao_fiscal_passos (loja_id, passo) values (loja_a, 'nfse_nacional');
    raise exception 'FALHOU 15b: o Caixa da loja A (não admin) gravou um passo';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  update ativacao_fiscal_passos set observacao = 'caixa';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 15c: o Caixa da loja A (não admin) alterou % passo(s)', n;
  end if;
  delete from ativacao_fiscal_passos;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU 15d: o Caixa da loja A (não admin) apagou % passo(s)', n;
  end if;

  -- 16. O admin da loja A: lê, grava, altera, só na loja dele
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);
  select count(*) into n from ativacao_fiscal_passos;
  if n <> qtd_a then
    raise exception 'FALHOU 16a: o admin da A devia ler os % passos da loja dele e leu %', qtd_a, n;
  end if;
  select count(*) into n from ativacao_fiscal_passos where loja_id = loja_b;
  if n <> 0 then
    raise exception 'FALHOU 16b: o admin da A leu % passo(s) da loja B', n;
  end if;
  insert into ativacao_fiscal_passos (loja_id, passo, situacao, responsavel, observacao)
    values (loja_a, 'nfse_nacional', 'em_andamento', 'contabilidade', 'Esperando a liberação no portal.');
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 16c: o admin da A não gravou o passo da loja dele';
  end if;
  qtd_a := qtd_a + 1;
  begin
    insert into ativacao_fiscal_passos (loja_id, passo) values (loja_b, 'percentual_tributos');
    raise exception 'FALHOU 16d: o admin da A gravou um passo da loja B';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  update ativacao_fiscal_passos set observacao = observacao;
  get diagnostics n = row_count;
  if n <> qtd_a then
    raise exception 'FALHOU 16e: o admin da A alterou % passo(s); esperava só os % da loja dele', n, qtd_a;
  end if;
  -- não leva um passo dele pra loja B: o `with check` tem de recusar
  begin
    update ativacao_fiscal_passos set loja_id = loja_b where loja_id = loja_a and passo = 'nfse_nacional';
    raise exception 'FALHOU 16f: o admin da A mudou um passo dele pra loja B';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;

  -- 17. O admin da loja B não lê nem grava a loja A
  perform set_config('request.jwt.claim.sub', o_admin_b::text, true);
  select count(*) into n from ativacao_fiscal_passos where loja_id = loja_a;
  if n <> 0 then
    raise exception 'FALHOU 17a: o admin da B leu % passo(s) da loja A', n;
  end if;
  select count(*) into n from ativacao_fiscal_passos;
  if n <> qtd_b then
    raise exception 'FALHOU 17b: o admin da B devia ler só os % passos da loja dele e leu %', qtd_b, n;
  end if;
  begin
    insert into ativacao_fiscal_passos (loja_id, passo) values (loja_a, 'percentual_tributos');
    raise exception 'FALHOU 17c: o admin da B gravou um passo da loja A';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  begin
    update ativacao_fiscal_passos set loja_id = loja_a where loja_id = loja_b and passo = 'cst_cfop_pecas';
    raise exception 'FALHOU 17d: o admin da B mudou um passo dele pra loja A';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  -- sem filtro: só os da loja B podem mudar e sumir
  update ativacao_fiscal_passos set observacao = observacao;
  get diagnostics n = row_count;
  if n <> qtd_b then
    raise exception 'FALHOU 17e: o admin da B alterou % passo(s); esperava só os % da loja dele', n, qtd_b;
  end if;
  delete from ativacao_fiscal_passos;
  get diagnostics n = row_count;
  if n <> qtd_b then
    raise exception 'FALHOU 17f: o admin da B apagou % passo(s); esperava só os % da loja dele', n, qtd_b;
  end if;
  reset role;
  select count(*) into n from ativacao_fiscal_passos where loja_id = loja_a;
  if n <> qtd_a then
    raise exception 'FALHOU 17g: os passos da loja A mudaram (% → %) quando o admin da B apagou os dele', qtd_a, n;
  end if;

  -- ===================================================================
  -- 18. Excluir a loja A com passos gravados, como o excluirLoja() faz
  -- ===================================================================
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);
  -- 18a. com os passos lá, a loja não sai: a chave não tem cascade, e por
  --      isso a tabela está na função excluir_loja (0109). Desde a 0109 só o
  --      dono exclui loja: o admin da A passa a ser o dono neste trecho.
  reset role;
  update operadores set dono = false where dono;
  update operadores set dono = true where id = o_admin_a;
  set local role authenticated;
  begin
    delete from lojas where id = loja_a;
    get diagnostics n = row_count;
    raise exception 'FALHOU 18a: apagou % loja(s) com os passos ainda gravados (esperava o erro 23503)', n;
  exception when foreign_key_violation then
    if sqlerrm not like '%ativacao_fiscal_passos%' then raise; end if;
  end;
  -- 18b. apagando os passos antes (o filtro é o do excluirLoja), a loja sai
  delete from ativacao_fiscal_passos where loja_id = loja_a;
  get diagnostics n = row_count;
  if n <> qtd_a then
    raise exception 'FALHOU 18b: o admin da A apagou % passo(s) da loja dele; esperava %', n, qtd_a;
  end if;
  delete from lojas where id = loja_a;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FALHOU 18c: depois de apagar os passos, a loja A não saiu (% linha)', n;
  end if;
  reset role;

  -- ===================================================================
  -- Limpeza
  -- ===================================================================
  perform set_config('request.jwt.claim.sub', '', true);
  delete from ativacao_fiscal_passos where loja_id in (loja_a, loja_b);
  delete from auditoria where operador_id = any (todos);
  delete from funcionarios where operador_id = any (todos) or nome like '%(teste #376)';
  delete from operador_lojas where operador_id = any (todos);
  delete from operadores where id = any (todos);
  delete from auth.users where id = any (todos);
  delete from lojas where id in (loja_a, loja_b);
  delete from auditoria where registro_id in (loja_a, loja_b) or registro_id = any (todos);
end;
$$;

\echo TODAS AS CHECAGENS PASSARAM
