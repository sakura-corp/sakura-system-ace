-- Sakura System — AutoCenter Edition
-- TESTE das migrations 0117 e 0118 (custo só com "Ver custo e lucro", #1327).
-- NÃO é migration, e NUNCA deve ser rodado no Supabase de verdade: grava e
-- apaga dado de teste.
--
-- A promessa:
--   • sem "Ver custo e lucro", o custo do item não sai por porta nenhuma
--     (tabela, funções, janela), e o resto do balcão continua funcionando;
--   • quem não vê o custo não o apaga, por nenhum caminho de gravação;
--   • quem vê (a chave, Relações, Funcionários, administrador) lê tudo;
--   • a mudança de lugar dos custos antigos não perde nenhum.
--
-- Como rodar: `npm run test:sql -- testar-ver-custo`. Terminou imprimindo
-- "TODAS AS CHECAGENS PASSARAM", passou.

-- O custo guardado, lido com os direitos do dono (a tabela não tem porta).
create function pg_temp.guardado(p_item uuid) returns numeric
language sql security definer as $f$
  select custo_unitario from public.ordens_servico_itens_custos where item_id = p_item
$f$;

-- Roda o comando e devolve o SQLSTATE (null se passou).
create function pg_temp.tentar(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end;
$f$;

create function pg_temp.entrar(p_quem uuid) returns void
language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', p_quem::text, false);
  perform set_config('request.jwt.claims', '', false);
end;
$f$;

do $$
declare
  loja   uuid := '13270000-0000-0000-0000-00000000000a';
  outra  uuid := '13270000-0000-0000-0000-00000000000b';
  sem    uuid := '13271111-0000-0000-0000-000000000001';  -- balcão sem a chave
  com    uuid := '13271111-0000-0000-0000-000000000002';  -- balcão com a chave
  adm    uuid := '13271111-0000-0000-0000-000000000003';
  rel    uuid := '13271111-0000-0000-0000-000000000004';  -- Relações
  func   uuid := '13271111-0000-0000-0000-000000000005';  -- Funcionários
  fora   uuid := '13271111-0000-0000-0000-000000000006';  -- inativo, com a chave
  longe  uuid := '13271111-0000-0000-0000-000000000007';  -- outra loja, com a chave
  cli    uuid := '13272222-0000-0000-0000-000000000001';
  vei    uuid := '13277777-0000-0000-0000-000000000001';
  os     uuid := '13274444-0000-0000-0000-000000000001';
  orc    uuid := '13274444-0000-0000-0000-000000000002';
  fat    uuid := '13274444-0000-0000-0000-000000000003';
  peca   uuid := '13275555-0000-0000-0000-000000000001';
  nova   uuid := '13275555-0000-0000-0000-000000000002';  -- cadastrada da avulsa
  nova2  uuid := '13275555-0000-0000-0000-000000000003';  -- na aprovação
  velha  uuid := '13275555-0000-0000-0000-000000000004';  -- antiga, sem custo
  a1     uuid := '13276666-0000-0000-0000-000000000001';  -- avulsa da OS
  a2     uuid := '13276666-0000-0000-0000-000000000002';
  o1     uuid := '13276666-0000-0000-0000-000000000003';  -- avulsas do orçamento
  o2     uuid := '13276666-0000-0000-0000-000000000004';
  o3     uuid := '13276666-0000-0000-0000-000000000005';
  f1     uuid := '13276666-0000-0000-0000-000000000006';  -- avulsa da faturada
  novo   uuid;
  linha  record;
  n      int;
  v      numeric;
  quem   uuid;
  aud    int;
begin
  insert into lojas (id, nome, cidade, uf) values
    (loja, 'Loja (teste #1327)', 'Araraquara', 'SP'), (outra, 'Outra (teste #1327)', 'Araraquara', 'SP');
  insert into depositos (id, loja_id, nome, ativo) values
    ('13273333-0000-0000-0000-000000000001', loja, 'Principal', true);
  insert into auth.users (id) values (sem), (com), (adm), (rel), (func), (fora), (longe) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (sem,   't1327_sem',   'Operadora Exemplo', false, array['painel','ordens_servico','caixa'], true),
    (com,   't1327_com',   'Operador Exemplo',  false, array['painel','ordens_servico','caixa'], true),
    (adm,   't1327_adm',   'Gerente Exemplo',   true,  array['painel','ordens_servico'], true),
    (rel,   't1327_rel',   'Só Relações',       false, array['painel','relatorios'], true),
    (func,  't1327_func',  'Só Funcionários',   false, array['painel','funcionarios'], true),
    (fora,  't1327_fora',  'Desligado',         false, array['painel','ordens_servico','caixa'], false),
    (longe, 't1327_longe', 'De outra loja',     false, array['painel','ordens_servico'], true);
  update operadores set permissoes_finas = array['os_faturar','os_comercial'] where id = sem;
  update operadores set permissoes_finas = array['ver_custo'] where id in (com, fora, longe);
  insert into operador_lojas (operador_id, loja_id) values
    (sem, loja), (com, loja), (adm, loja), (rel, loja), (func, loja), (fora, loja), (longe, outra);
  insert into clientes (id, nome) values (cli, 'Cliente (teste #1327)');
  insert into veiculos (id, cliente_id, placa) values (vei, cli, 'TST2E34');
  insert into pecas (id, descricao, preco_custo) values (peca, 'Pneu (teste #1327)', 30);
  insert into pecas (id, descricao) values (nova, 'Nova da avulsa'), (nova2, 'Nova na aprovação'), (velha, 'Antiga sem custo');
  update pecas set criado_em = now() - interval '90 days' where id = velha;
  insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status, tipo) values
    (os,  loja, cli, vei, 1000, 'em_andamento', 'os'),
    (orc, loja, cli, vei, 1000, 'orcamento', 'os'),
    (fat, loja, cli, vei, 1000, 'em_andamento', 'os');
  insert into ordens_servico_itens (id, ordem_servico_id, tipo, descricao, quantidade, preco_unitario, custo_unitario) values
    (a1, os,  'peca', 'Avulsa um',   2, 100, 40),
    (a2, os,  'peca', 'Avulsa dois', 1, 50, 10),
    (o1, orc, 'peca', 'Vira cadastro', 1, 80, 33),
    (o2, orc, 'peca', 'Vai na aprovação', 1, 70, 22),
    (o3, orc, 'peca', 'Liga na antiga', 1, 60, 11),
    (f1, fat, 'peca', 'Avulsa da faturada', 1, 90, 45);
  update ordens_servico set status = 'faturada', data_fechamento = now() where id = fat;

  -- ---- 0. nada fica na linha do item; nada se perde ------------------------
  if exists (select 1 from ordens_servico_itens where custo_unitario is not null) then
    raise exception 'FALHOU (0a): sobrou custo na linha do item';
  end if;
  if pg_temp.guardado(a1) is distinct from 40 or pg_temp.guardado(f1) is distinct from 45 then
    raise exception 'FALHOU (0b): o custo gravado não foi pra tabela nova';
  end if;

  -- ---- 1. sem a chave: nenhuma porta ----------------------------------------
  perform pg_temp.entrar(sem);
  set role authenticated;
  select count(*), max(custo_unitario) into n, v from ordens_servico_itens where ordem_servico_id = os;
  if n <> 2 or v is not null then
    raise exception 'FALHOU (1a): sem a chave devia ler os 2 itens sem custo (% itens, custo %)', n, v;
  end if;
  select * into linha from ordens_servico_itens where id = a1;  -- "select *" continua valendo
  select count(*) into n from ordens_servico_itens_custos;
  update ordens_servico_itens_custos set custo_unitario = 0;
  delete from ordens_servico_itens_custos;
  if n <> 0 or pg_temp.guardado(a1) is distinct from 40
     or pg_temp.tentar(format('insert into ordens_servico_itens_custos values (%L, 1)', a1)) is distinct from '42501' then
    raise exception 'FALHOU (1b): a tabela dos custos tem porta';
  end if;
  -- zero e incompleto pra cada OS, sem erro: o programa anterior chama pra todo mundo
  select count(*) into n from custo_das_ordens(array[os, orc, fat]) c where c.custo = 0 and not c.custo_completo;
  if n <> 3 or (select count(*) from custo_das_ordens(array[os, orc, fat])) <> 3 then
    raise exception 'FALHOU (1c): sem a chave, custo_das_ordens devia dar zero incompleto nas 3 (%)', n;
  end if;
  if pg_temp.tentar(format('select * from custo_dos_itens(array[%L]::uuid[])', os)) is distinct from '42501' then
    raise exception 'FALHOU (1d): sem a chave leu custo_dos_itens';
  end if;
  if pg_temp.tentar(format('select limpar_custo_do_item(%L)', a1)) is distinct from '42501' then
    raise exception 'FALHOU (1e): sem a chave apagou o custo';
  end if;
  if (select count(*) from ordens_servico_comissoes where id = fat) <> 0
     or (select count(*) from auditoria where tabela like 'ordens_servico_itens%') <> 0 then
    raise exception 'FALHOU (1f): o custo saiu pela janela das comissões ou pela auditoria';
  end if;

  -- ---- 2. sem a chave: o balcão grava e não apaga o que não vê --------------
  -- editar sem mandar o custo, mandando vazio, e update direto (API)
  perform editar_item_ordem(a1, '{"preco_unitario": 110}'::jsonb, sem);
  perform editar_item_ordem(a1, '{"custo_unitario": null, "quantidade": 3}'::jsonb, sem);
  update ordens_servico_itens set custo_unitario = null, descricao = 'Avulsa um (ajustada)' where id = a1;
  -- quem lê de volta o que gravou não recebe o custo dos outros
  update ordens_servico_itens set quantidade = 2 where id = a1 returning custo_unitario into v;
  if v is not null or pg_temp.guardado(a1) is distinct from 40 then
    raise exception 'FALHOU (2a): editar sem ver o custo mudou ou devolveu o custo (% / %)', v, pg_temp.guardado(a1);
  end if;
  -- nem zero nem outro número, pela função ou direto na tabela, trocam o gravado
  foreach v in array array[0, 12, 0.01] loop
    perform editar_item_ordem(a2, jsonb_build_object('custo_unitario', v, 'preco_unitario', 60), sem);
    update ordens_servico_itens set custo_unitario = v where id = a2;
    if pg_temp.guardado(a2) is distinct from 10 then
      raise exception 'FALHOU (2b): sem ver, trocou o custo guardado por % (%)', v, pg_temp.guardado(a2);
    end if;
  end loop;
  if (select preco_unitario from ordens_servico_itens where id = a2) is distinct from 60 then
    raise exception 'FALHOU (2b2): o resto da edição se perdeu junto com o custo';
  end if;
  -- lançar peça avulsa na OS, pela função e direto
  perform adicionar_itens_ordem(os, jsonb_build_array(jsonb_build_object(
    'tipo', 'peca', 'descricao', 'Avulsa nova', 'quantidade', 1, 'preco_unitario', 20, 'custo_unitario', 7)), sem);
  select id into novo from ordens_servico_itens where ordem_servico_id = os and descricao = 'Avulsa nova';
  if pg_temp.guardado(novo) is distinct from 7 then
    raise exception 'FALHOU (2c): o custo da peça lançada se perdeu';
  end if;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, custo_unitario)
    values (os, 'peca', 'Direto', 1, 20, 8) returning id into novo;
  if pg_temp.guardado(novo) is distinct from 8 then
    raise exception 'FALHOU (2d): o insert direto perdeu o custo';
  end if;
  if pg_temp.tentar(format($q$insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, custo_unitario)
       values (%L, 'peca', 'Negativa', 1, -1)$q$, os)) is distinct from '23514' then
    raise exception 'FALHOU (2e): aceitou custo negativo';
  end if;
  -- "insert ... on conflict do nothing" em item que existe não troca o custo
  insert into ordens_servico_itens (id, ordem_servico_id, tipo, descricao, quantidade, custo_unitario)
    values (a1, os, 'peca', 'Intruso', 1, 1) on conflict do nothing;
  if pg_temp.guardado(a1) is distinct from 40 then
    raise exception 'FALHOU (2f): o on conflict do nothing trocou o custo';
  end if;

  -- aprovar, ligar ao cadastro e cadastrar a peça do item
  perform aprovar_orcamento(orc, 'Cliente', sem, jsonb_build_array(
    jsonb_build_object('item_id', o2, 'peca_id', nova2),
    jsonb_build_object('item_id', o3, 'peca_id', velha)));
  if not cadastrar_peca_do_item(o1, nova, sem) then
    raise exception 'FALHOU (2g): não cadastrou a peça do item';
  end if;
  reset role;
  if (select preco_custo from pecas_custos where peca_id = nova) is distinct from 33
     or (select preco_custo from pecas_custos where peca_id = nova2) is distinct from 22 then
    raise exception 'FALHOU (2h): o custo da avulsa não foi pro cadastro novo';
  end if;
  if (select preco_custo from pecas_custos where peca_id = velha) is not null then
    raise exception 'FALHOU (2i): ligar a uma peça antiga mexeu no custo dela';
  end if;
  set role authenticated;

  -- encerrar e faturar
  update ordens_servico set status = 'concluida' where id = os;
  perform faturar_ordem(os, jsonb_build_array(jsonb_build_object(
      'forma', 'pix', 'parcelas', 1, 'valor',
      (select sum(quantidade * preco_unitario - desconto) from ordens_servico_itens where ordem_servico_id = os))),
    null, (select sum(quantidade * preco_unitario - desconto) from ordens_servico_itens where ordem_servico_id = os),
    current_date, 'Pix', sem);
  reset role;
  if (select status from ordens_servico where id = os) <> 'faturada' then
    raise exception 'FALHOU (2j): quem não vê o custo não conseguiu faturar';
  end if;

  -- ---- 3. o gerente corrige e troca: o custo continua ------------------------
  perform pg_temp.entrar(adm);
  set role authenticated;
  perform trocar_itens_os_faturada(fat, jsonb_build_array(jsonb_build_object(
      'id', f1, 'tipo', 'peca', 'descricao', 'Avulsa trocada', 'quantidade', 1,
      'preco_unitario', 90, 'desconto', 0, 'custo_unitario', null)),
    'descrição errada', (select data_fechamento::date from ordens_servico where id = fat), false, adm);
  perform corrigir_os_faturada(fat, jsonb_build_array(jsonb_build_object(
      'id', f1, 'tipo', 'peca', 'descricao', 'Avulsa corrigida', 'quantidade', 1,
      'preco_unitario', 90, 'desconto', 0, 'custo_unitario', null)),
    'descrição errada de novo', current_date, 90, null, null, null, gen_random_uuid(), false, adm);
  reset role;
  if pg_temp.guardado(f1) is distinct from 45 then
    raise exception 'FALHOU (3a): corrigir a OS faturada apagou o custo';
  end if;

  -- ---- 4. quem vê, vê tudo ---------------------------------------------------
  foreach quem in array array[com, adm, rel, func] loop
    perform pg_temp.entrar(quem);
    set role authenticated;
    select custo_unitario into v from custo_dos_itens(array[os, fat]) where item_id = a1;
    select count(*) into n from custo_dos_itens(array[os, fat]) where item_id = f1;
    if v is distinct from 40 or n <> 1 then
      raise exception 'FALHOU (4a): % devia ler o custo dos itens (% / %)', quem, v, n;
    end if;
    select custo::numeric into v from custo_das_ordens(array[fat]);
    if v is distinct from 45 then
      raise exception 'FALHOU (4b): % leu custo % da OS, esperava 45', quem, v;
    end if;
    reset role;
  end loop;
  perform pg_temp.entrar(func);
  set role authenticated;
  select (e ->> 'custo_unitario')::numeric into v
    from ordens_servico_comissoes c, jsonb_array_elements(c.itens) e
   where c.id = fat;
  if v is distinct from 45 then
    raise exception 'FALHOU (4c): a janela das comissões veio sem o custo (%)', v;
  end if;
  reset role;

  -- ---- 5. inativo, crachá velho e outra loja: nada ---------------------------
  perform pg_temp.entrar(fora);
  set role authenticated;
  if pg_temp.tentar(format('select * from custo_dos_itens(array[%L]::uuid[])', fat)) is distinct from '42501'
     or pg_temp.tentar(format('select * from custo_das_ordens(array[%L]::uuid[])', fat)) is distinct from '42501' then
    raise exception 'FALHOU (5a): operador desligado leu o custo';
  end if;
  reset role;
  update operadores set sessoes_validas_desde = to_timestamp(1000000) where id = com;
  perform pg_temp.entrar(com);
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'iat', 999999)::text, false);
  set role authenticated;
  if pg_temp.tentar(format('select * from custo_dos_itens(array[%L]::uuid[])', fat)) is distinct from '42501' then
    raise exception 'FALHOU (5b): crachá velho leu o custo';
  end if;
  reset role;
  update operadores set sessoes_validas_desde = null where id = com;
  perform pg_temp.entrar(longe);
  set role authenticated;
  select count(*) into n from custo_dos_itens(array[os, fat]);
  if n <> 0 or pg_temp.tentar(format('select limpar_custo_do_item(%L)', a1)) is not null then
    raise exception 'FALHOU (5c): outra loja leu % custo(s)', n;
  end if;
  reset role;
  if pg_temp.guardado(a1) is distinct from 40 then
    raise exception 'FALHOU (5d): outra loja apagou o custo';
  end if;
  if has_function_privilege('anon', 'custo_dos_itens(uuid[])', 'execute')
     or has_function_privilege('anon', 'limpar_custo_do_item(uuid)', 'execute')
     or has_function_privilege('anon', 'custo_das_ordens(uuid[])', 'execute') then
    raise exception 'FALHOU (5e): quem não está logado chama função de custo';
  end if;

  -- ---- 6. apagar de propósito ------------------------------------------------
  -- Recusada e com nota ficam como estão (#1325), também pro custo à parte.
  insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status, tipo)
    values ('13276666-0000-0000-0000-0000000000f0', loja, cli, vei, 1000, 'recusado', 'os');
  insert into ordens_servico_itens (id, ordem_servico_id, tipo, descricao, quantidade, preco_unitario, custo_unitario)
    values ('13276666-0000-0000-0000-0000000000f1', '13276666-0000-0000-0000-0000000000f0', 'peca', 'Recusada', 1, 10, 4);
  insert into notas_fiscais_arquivos (loja_id, ordem_servico_id, tipo, competencia, nome_arquivo, storage_path, status)
    values (loja, os, 'nfse', date_trunc('month', current_date), 'n.xml', 'teste/n.xml', 'autorizado');
  update ordens_servico set status = 'concluida' where id = os;
  perform pg_temp.entrar(com);
  set role authenticated;
  perform limpar_custo_do_item('13276666-0000-0000-0000-0000000000f1');
  perform limpar_custo_do_item(a1);
  reset role;
  if pg_temp.guardado('13276666-0000-0000-0000-0000000000f1') is distinct from 4 then
    raise exception 'FALHOU (6b): apagou o custo de orçamento recusado';
  end if;
  if pg_temp.guardado(a1) is distinct from 40 then
    raise exception 'FALHOU (6c): apagou o custo de OS com nota';
  end if;
  update ordens_servico set status = 'faturada' where id = os;
  delete from notas_fiscais_arquivos where ordem_servico_id = os;
  update ordens_servico set status = 'concluida' where id = orc;
  select id into novo from ordens_servico_itens where ordem_servico_id = orc and id = o1;
  perform pg_temp.entrar(com);
  set role authenticated;
  perform limpar_custo_do_item(o1);
  perform limpar_custo_do_item(a1);  -- OS faturada: não mexe
  reset role;
  if pg_temp.guardado(o1) is not null or pg_temp.guardado(a1) is distinct from 40 then
    raise exception 'FALHOU (6a): limpar_custo_do_item (% / %)', pg_temp.guardado(o1), pg_temp.guardado(a1);
  end if;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;

-- ===================================================================
-- Parte 2: o banco de antes (custo na linha) e a mudança de lugar
-- ===================================================================
drop trigger trigger_guardar_custo on ordens_servico_itens;
update ordens_servico_itens set custo_unitario = 99 where id = '13276666-0000-0000-0000-000000000004';
create temp table t1327_antes as
  select (select count(*) from auditoria where tabela = 'ordens_servico_itens') as itens;

-- a tranca sozinha, e depois as duas de novo, na ordem
\ir ../migrations/0118_ver_custo_tranca.sql
\ir ../migrations/0117_ver_custo_leitura.sql
\ir ../migrations/0118_ver_custo_tranca.sql

do $$
declare
  o2 uuid := '13276666-0000-0000-0000-000000000004';
  a1 uuid := '13276666-0000-0000-0000-000000000001';
begin
  if pg_temp.guardado(o2) is distinct from 99 or pg_temp.guardado(a1) is distinct from 40 then
    raise exception 'FALHOU (7a): a mudança de lugar perdeu custo (% / %)', pg_temp.guardado(o2), pg_temp.guardado(a1);
  end if;
  if exists (select 1 from ordens_servico_itens where custo_unitario is not null) then
    raise exception 'FALHOU (7b): sobrou custo na linha';
  end if;
  if (select count(*) from auditoria where tabela = 'ordens_servico_itens') <> (select itens from t1327_antes) then
    raise exception 'FALHOU (7c): a mudança de lugar encheu a auditoria';
  end if;
  if (select tgenabled from pg_trigger where tgrelid = 'ordens_servico_itens'::regclass
       and tgname = 'trigger_auditoria') <> 'O' then
    raise exception 'FALHOU (7d): a auditoria do item ficou desligada';
  end if;
  -- Rodadas de novo na ordem, quem vale é a definição da 0118.
  if position('ordens_servico_itens_custos' in pg_get_functiondef('custo_dos_itens(uuid[])'::regprocedure)) = 0 then
    raise exception 'FALHOU (7e): custo_dos_itens voltou a ler da coluna';
  end if;
  raise notice 'TODAS AS CHECAGENS PASSARAM';
end $$;
