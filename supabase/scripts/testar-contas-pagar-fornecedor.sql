-- Sakura System — AutoCenter Edition
-- TESTE da migration 0095 (a conta a pagar diz de qual fornecedor ela é,
-- #1229). NÃO é migration, e NUNCA deve ser rodado no Supabase de verdade —
-- grava dado de teste (dentro de uma transação que é desfeita no fim, então
-- não sobra nada).
--
-- A promessa:
--   • `contas_pagar` ganhou `fornecedor_id` (uuid), OPCIONAL: conta sem
--     fornecedor (luz, aluguel) continua salvando;
--   • a migration não preencheu fornecedor em conta nenhuma (nem na que tem o
--     nome do fornecedor na descrição) e não mexeu na que já tinha um;
--   • fornecedor que não existe é recusado (chave estrangeira com nome fixo,
--     uma só, mesmo depois de rodar de novo);
--   • apagar o fornecedor deixa a conta lá, sem fornecedor (on delete set
--     null) — inclusive quando quem apaga tem só o módulo Fornecedores;
--   • o índice das pendentes da loja por fornecedor existe, com o filtro;
--   • a regra de quem vê o quê não mudou: quem tem só Contas a Pagar grava e
--     lê conta com fornecedor na loja dele, e não enxerga nem grava na outra.
--
-- A rodada usa o arquivo da migration DE VERDADE (\ir), não uma cópia.
-- Como rodar: `npm run test:sql -- testar-contas-pagar-fornecedor` (ver o
-- cabeçalho de scripts/testar-sql.mjs), depois da instalação completa.
-- Terminou imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

\set ON_ERROR_STOP 1

begin;

-- O que a loja já tinha antes da segunda rodada: tem que sobreviver igual.
insert into lojas (id, nome, cidade, uf) values
  ('12290000-0000-0000-0000-00000000000a', 'Loja A (#1229)', 'Araraquara', 'SP'),
  ('12290000-0000-0000-0000-00000000000b', 'Loja B (#1229)', 'Araraquara', 'SP')
  on conflict (id) do nothing;
insert into fornecedores (id, nome) values
  ('12290000-0000-0000-0000-0000000000f1', 'Pneus Exemplo (#1229)');
-- Conta antiga SEM fornecedor, com o nome dele na descrição: a migration não
-- pode "adivinhar" e ligar as duas.
insert into contas_pagar (id, loja_id, descricao, valor, vencimento) values
  ('12290000-0000-0000-0000-0000000000c1', '12290000-0000-0000-0000-00000000000a',
   'Boleto Pneus Exemplo (#1229)', 500.00, current_date);
-- Conta que já tinha fornecedor (gravada depois da primeira rodada, que veio
-- com a instalação): continua com ele.
insert into contas_pagar (id, loja_id, descricao, valor, vencimento, fornecedor_id) values
  ('12290000-0000-0000-0000-0000000000c2', '12290000-0000-0000-0000-00000000000a',
   'Nota de pneus (#1229)', 800.00, current_date, '12290000-0000-0000-0000-0000000000f1');

-- A segunda rodada: idempotente, sem erro.
\ir ../migrations/0095_contas_pagar_fornecedor.sql

do $$
declare
  loja_a    uuid := '12290000-0000-0000-0000-00000000000a';
  loja_b    uuid := '12290000-0000-0000-0000-00000000000b';
  f1        uuid := '12290000-0000-0000-0000-0000000000f1';  -- de antes da 2ª rodada
  f2        uuid := '12290000-0000-0000-0000-0000000000f2';  -- apagado pelo dono
  f3        uuid := '12290000-0000-0000-0000-0000000000f3';  -- apagado por quem tem só Fornecedores
  nenhum    uuid := '12290000-0000-0000-0000-0000000000ff';  -- não existe
  o_pagar   uuid := '12291111-0000-0000-0000-000000000001';  -- só Contas a Pagar, loja A
  o_forn    uuid := '12291111-0000-0000-0000-000000000002';  -- só Fornecedores, loja A
  conta_id  uuid;
  coluna    record;
  n         int;
  definicao text;
begin
  -- 1. a migration grava a versão
  if not exists (select 1 from schema_versao where versao = 95) then
    raise exception 'FALHOU 1: a 0095 não gravou a versão 95';
  end if;

  -- 2. a coluna existe, é uuid e aceita vazio
  select data_type, is_nullable into coluna
    from information_schema.columns
   where table_schema = 'public' and table_name = 'contas_pagar' and column_name = 'fornecedor_id';
  if not found then
    raise exception 'FALHOU 2: contas_pagar não tem a coluna fornecedor_id';
  end if;
  if coluna.data_type <> 'uuid' or coluna.is_nullable <> 'YES' then
    raise exception 'FALHOU 2: fornecedor_id devia ser uuid opcional e é % (nullable=%)', coluna.data_type, coluna.is_nullable;
  end if;

  -- 3. UMA chave estrangeira pra fornecedores, com o nome fixo e o "set null"
  --    (rodar de novo não pode ter criado uma segunda)
  select count(*) into n from pg_constraint
   where conrelid = 'contas_pagar'::regclass and contype = 'f'
     and confrelid = 'fornecedores'::regclass;
  if n <> 1 then
    raise exception 'FALHOU 3: esperava 1 chave de contas_pagar pra fornecedores e achei %', n;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'contas_pagar_fornecedor_id_fkey' and conrelid = 'contas_pagar'::regclass
       and contype = 'f' and confdeltype = 'n'
  ) then
    raise exception 'FALHOU 3: a chave contas_pagar_fornecedor_id_fkey não existe ou não é "on delete set null"';
  end if;

  -- 4. a migration não preencheu nada e não mexeu no que havia
  if (select fornecedor_id from contas_pagar where id = '12290000-0000-0000-0000-0000000000c1') is not null then
    raise exception 'FALHOU 4: a conta antiga sem fornecedor ganhou um (a migration adivinhou pelo nome)';
  end if;
  if (select fornecedor_id from contas_pagar where id = '12290000-0000-0000-0000-0000000000c2') is distinct from f1 then
    raise exception 'FALHOU 4: a conta que já tinha fornecedor perdeu ou trocou o dela';
  end if;
  select count(*) into n from contas_pagar
   where fornecedor_id is not null and id <> '12290000-0000-0000-0000-0000000000c2';
  if n <> 0 then
    raise exception 'FALHOU 4: % conta(s) ganharam fornecedor sem ninguém escolher', n;
  end if;

  -- 5. conta SEM fornecedor continua salvando (luz, aluguel)
  insert into contas_pagar (loja_id, descricao, valor, vencimento)
    values (loja_a, 'Luz (#1229)', 300.00, current_date) returning id into conta_id;
  if (select fornecedor_id from contas_pagar where id = conta_id) is not null then
    raise exception 'FALHOU 5: conta salva sem fornecedor nasceu com fornecedor';
  end if;

  -- 6. fornecedor que não existe é recusado, pela chave com o nome fixo
  begin
    insert into contas_pagar (loja_id, descricao, valor, vencimento, fornecedor_id)
      values (loja_a, 'Fornecedor inventado (#1229)', 10.00, current_date, nenhum);
    raise exception 'FALHOU 6: a conta aceitou um fornecedor que não existe';
  exception when foreign_key_violation then
    if sqlerrm not like '%contas_pagar_fornecedor_id_fkey%' then raise; end if;
  end;

  -- 7. apagar o fornecedor deixa a conta lá, sem fornecedor (pendente e paga)
  insert into fornecedores (id, nome) values (f2, 'Fornecedor que vai sair (#1229)');
  insert into contas_pagar (id, loja_id, descricao, valor, vencimento, fornecedor_id, status) values
    ('12290000-0000-0000-0000-0000000000c7', loja_a, 'Pendente do f2 (#1229)', 120.00, current_date, f2, 'pendente'),
    ('12290000-0000-0000-0000-0000000000c8', loja_a, 'Paga do f2 (#1229)',     130.00, current_date, f2, 'paga');
  delete from fornecedores where id = f2;
  select count(*) into n from contas_pagar
   where id in ('12290000-0000-0000-0000-0000000000c7', '12290000-0000-0000-0000-0000000000c8');
  if n <> 2 then
    raise exception 'FALHOU 7: apagar o fornecedor levou % conta(s) junto', 2 - n;
  end if;
  select count(*) into n from contas_pagar
   where id in ('12290000-0000-0000-0000-0000000000c7', '12290000-0000-0000-0000-0000000000c8')
     and fornecedor_id is null;
  if n <> 2 then
    raise exception 'FALHOU 7: apagar o fornecedor não deixou as contas sem fornecedor (% de 2)', n;
  end if;

  -- 8. o índice das pendentes da loja por fornecedor, com o filtro
  select count(*) into n from pg_indexes
   where schemaname = 'public' and tablename = 'contas_pagar' and indexname = 'contas_pagar_fornecedor_pendentes_idx';
  if n <> 1 then
    raise exception 'FALHOU 8: o índice contas_pagar_fornecedor_pendentes_idx não existe';
  end if;
  select indexdef into definicao from pg_indexes
   where schemaname = 'public' and indexname = 'contas_pagar_fornecedor_pendentes_idx';
  if definicao not like '%(loja_id, fornecedor_id) WHERE (status = ''pendente''::text)' then
    raise exception 'FALHOU 8: o índice não é (loja_id, fornecedor_id) só das pendentes: %', definicao;
  end if;

  -- ---- preparo: quem tem só Contas a Pagar, e quem tem só Fornecedores ----
  insert into auth.users (id) values (o_pagar), (o_forn) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_pagar, 'teste_1229_pagar', 'Só Contas a Pagar (#1229)', false, array['painel','contas_pagar'], true),
    (o_forn,  'teste_1229_forn',  'Só Fornecedores (#1229)',   false, array['painel','fornecedores'], true)
    on conflict (id) do nothing;
  insert into operador_lojas (operador_id, loja_id) values (o_pagar, loja_a), (o_forn, loja_a)
    on conflict do nothing;
  -- uma conta do f1 na loja B (o operador da A não pode ver)
  insert into contas_pagar (loja_id, descricao, valor, vencimento, fornecedor_id)
    values (loja_b, 'Conta da B do f1 (#1229)', 900.00, current_date, f1);

  -- ===================================================================
  -- A regra de quem vê o quê não mudou (0061: loja + módulo)
  -- ===================================================================
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_pagar::text, true);

  -- 9. ele grava conta com fornecedor na loja dele (sem `returning`, igual ao
  --    programa) — mesmo sem o módulo Fornecedores: a chave não passa pela
  --    regra de leitura de `fornecedores`
  insert into contas_pagar (loja_id, descricao, valor, vencimento, fornecedor_id)
    values (loja_a, 'Nova do f1 pelo operador (#1229)', 250.00, current_date + 10, f1);

  -- 10. e lê as do fornecedor na loja dele (a antiga e a nova), nunca a da B
  select count(*) into n from contas_pagar where fornecedor_id = f1;
  if n <> 2 then
    raise exception 'FALHOU 10: quem tem Contas a Pagar devia ler 2 contas do fornecedor (as da loja A) e leu %', n;
  end if;

  -- 11. não grava conta com fornecedor na loja dos outros
  begin
    insert into contas_pagar (loja_id, descricao, valor, vencimento, fornecedor_id)
      values (loja_b, 'Na loja B (#1229)', 10.00, current_date, f1);
    raise exception 'FALHOU 11: quem é só da loja A gravou conta na loja B';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;

  -- 12. quem tem só Fornecedores continua sem ler conta nenhuma...
  perform set_config('request.jwt.claim.sub', o_forn::text, true);
  select count(*) into n from contas_pagar;
  if n <> 0 then
    raise exception 'FALHOU 12: quem tem só Fornecedores leu % conta(s) a pagar', n;
  end if;
  reset role;

  -- 13. ...mas apagar um fornecedor que tem conta funciona pra ele, e a conta
  --     fica, sem fornecedor (o "set null" não esbarra na regra das contas)
  insert into fornecedores (id, nome) values (f3, 'Fornecedor do balcão (#1229)');
  insert into contas_pagar (id, loja_id, descricao, valor, vencimento, fornecedor_id) values
    ('12290000-0000-0000-0000-0000000000c9', loja_a, 'Pendente do f3 (#1229)', 70.00, current_date, f3);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_forn::text, true);
  delete from fornecedores where id = f3;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then
    raise exception 'FALHOU 13: quem tem só Fornecedores não conseguiu apagar o fornecedor com conta (apagou %)', n;
  end if;
  if not exists (select 1 from contas_pagar where id = '12290000-0000-0000-0000-0000000000c9' and fornecedor_id is null) then
    raise exception 'FALHOU 13: a conta do fornecedor apagado sumiu ou ficou com o fornecedor';
  end if;
end;
$$;

rollback;

\echo TODAS AS CHECAGENS PASSARAM
