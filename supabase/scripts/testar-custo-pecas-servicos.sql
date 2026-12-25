-- Sakura System — AutoCenter Edition
-- TESTE das migrations 0119 e 0120 (custo de peças e serviços só com "Ver custo
-- e lucro"; Serviços travado por módulo, #1328).
-- NÃO é migration, e NUNCA deve ser rodado no Supabase de verdade: grava e
-- apaga dado de teste.
--
-- A promessa:
--   • sem "Ver custo e lucro", o custo do cadastro não sai por porta nenhuma,
--     e o resto do cadastro continua lido e gravado;
--   • quem não vê o custo grava o da nota de compra e o que falta, e não apaga
--     nem troca o que já está gravado;
--   • quem vê continua lendo, gravando e apagando;
--   • a tabela de serviços só muda com o módulo Serviços;
--   • coluna nova em `pecas` ou `servicos` não fica esquecida sem leitura.
--
-- Como rodar: `npm run test:sql -- testar-custo-pecas-servicos`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

-- O custo guardado, lido com os direitos do dono.
create function pg_temp.custo_peca(p_id uuid) returns numeric
language sql security definer as $f$ select preco_custo from public.pecas where id = p_id $f$;
create function pg_temp.custo_servico(p_id uuid) returns numeric
language sql security definer as $f$ select custo from public.servicos where id = p_id $f$;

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
  loja   uuid := '13280000-0000-0000-0000-00000000000a';
  semc   uuid := '13281111-0000-0000-0000-000000000001';  -- Estoque e Serviços, sem a chave
  com    uuid := '13281111-0000-0000-0000-000000000002';  -- Estoque e Serviços, com a chave
  adm    uuid := '13281111-0000-0000-0000-000000000003';
  rel    uuid := '13281111-0000-0000-0000-000000000004';  -- Relações
  func   uuid := '13281111-0000-0000-0000-000000000005';  -- Funcionários
  mec    uuid := '13281111-0000-0000-0000-000000000006';  -- só OS, sem a chave
  mecv   uuid := '13281111-0000-0000-0000-000000000007';  -- só OS, com a chave
  fora   uuid := '13281111-0000-0000-0000-000000000008';  -- desligado, com a chave
  forn   uuid := '13281111-0000-0000-0000-000000000009';  -- só Fornecedores, sem a chave
  p1     uuid := '13285555-0000-0000-0000-000000000001';
  p2     uuid := '13285555-0000-0000-0000-000000000002';
  s1     uuid := '13286666-0000-0000-0000-000000000001';
  s2     uuid := '13286666-0000-0000-0000-000000000002';
  cli    uuid := '13282222-0000-0000-0000-000000000001';
  vei    uuid := '13287777-0000-0000-0000-000000000001';
  os     uuid := '13284444-0000-0000-0000-000000000001';
  novo   uuid;
  quem   uuid;
  n      int;
  v      numeric;
  col    text;
begin
  insert into lojas (id, nome, cidade, uf) values (loja, 'Loja (teste #1328)', 'Araraquara', 'SP');
  insert into depositos (loja_id, nome, ativo) values (loja, 'Principal', true);
  insert into auth.users (id) values (semc), (com), (adm), (rel), (func), (mec), (mecv), (fora), (forn) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, permissoes_finas, ativo) values
    (semc, 't1328_semc', 'Operadora Exemplo', false, array['painel','estoque','servicos','fornecedores'], '{}', true),
    (com,  't1328_com',  'Operador Exemplo',  false, array['painel','estoque','servicos'], array['ver_custo'], true),
    (adm,  't1328_adm',  'Gerente Exemplo',   true,  array['painel'], '{}', true),
    (rel,  't1328_rel',  'Só Relações',       false, array['painel','relatorios'], '{}', true),
    (func, 't1328_func', 'Só Funcionários',   false, array['painel','funcionarios'], '{}', true),
    (mec,  't1328_mec',  'Só Ordens',         false, array['painel','ordens_servico'], '{}', true),
    (mecv, 't1328_mecv', 'Ordens com a chave',false, array['painel','ordens_servico'], array['ver_custo'], true),
    (fora, 't1328_fora', 'Desligado',         false, array['painel','estoque','servicos'], array['ver_custo'], false),
    (forn, 't1328_forn', 'Só Fornecedores',   false, array['painel','fornecedores'], '{}', true);
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id)
    select unnest(array[semc, com, adm, rel, func, mec, mecv, fora, forn]), loja;
  insert into pecas (id, descricao, preco_custo, preco_venda) values
    (p1, 'Pneu (teste #1328)', 30, 100), (p2, 'Válvula (teste #1328)', 5, 15);
  insert into servicos (id, descricao, custo, preco_padrao) values
    (s1, 'Alinhamento (teste #1328)', 12, 80), (s2, 'Balanceamento (teste #1328)', 7, 40);
  insert into clientes (id, nome) values (cli, 'Cliente (teste #1328)');
  insert into veiculos (id, cliente_id, placa) values (vei, cli, 'TST3F28');
  insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status, tipo)
    values (os, loja, cli, vei, 1000, 'em_andamento', 'os');

  -- ---- 1. a leitura comum não traz o custo, pra papel nenhum -----------------
  foreach quem in array array[semc, com, adm, rel, func, mec, forn] loop
    perform pg_temp.entrar(quem);
    set role authenticated;
    if pg_temp.tentar('select preco_custo from pecas') is distinct from '42501'
       or pg_temp.tentar('select custo from servicos') is distinct from '42501' then
      raise exception 'FALHOU (1a): % leu a coluna do custo', quem;
    end if;
    -- filtrar e ordenar pelo custo também contaria o valor
    if pg_temp.tentar('select id from pecas where preco_custo > 10') is distinct from '42501'
       or pg_temp.tentar('select id from servicos order by custo') is distinct from '42501' then
      raise exception 'FALHOU (1b): % descobriu o custo pelo filtro', quem;
    end if;
    reset role;
  end loop;

  -- ---- 2. sem a chave: função nenhuma; o cadastro continua -------------------
  foreach quem in array array[semc, mec, forn, fora] loop
    perform pg_temp.entrar(quem);
    set role authenticated;
    if pg_temp.tentar('select * from custo_das_pecas()') is distinct from '42501'
       or pg_temp.tentar('select * from custo_dos_servicos()') is distinct from '42501' then
      raise exception 'FALHOU (2a): % leu o custo pela função', quem;
    end if;
    reset role;
  end loop;
  -- quem só tem OS não lê o cadastro de peças, nem com a chave (regra da 0074)
  perform pg_temp.entrar(mecv);
  set role authenticated;
  if pg_temp.tentar('select * from custo_das_pecas()') is distinct from '42501' then
    raise exception 'FALHOU (2b): a chave abriu o cadastro de peças pra quem não tem o módulo';
  end if;
  reset role;

  perform pg_temp.entrar(semc);
  set role authenticated;
  if (select preco_venda from pecas where id = p1) is distinct from 100
     or (select preco_padrao from servicos where id = s1) is distinct from 80 then
    raise exception 'FALHOU (2c): sem a chave o cadastro deixou de ser lido';
  end if;
  -- nota de compra: grava o custo e não lê de volta
  insert into pecas (descricao, preco_custo) values ('Da nota (teste #1328)', 44) returning id into novo;
  if pg_temp.custo_peca(novo) is distinct from 44 then
    raise exception 'FALHOU (2d): o custo da nota de compra não foi gravado';
  end if;
  if pg_temp.tentar($q$insert into pecas (descricao, preco_custo) values ('Volta', 1) returning preco_custo$q$)
     is distinct from '42501' then
    raise exception 'FALHOU (2e): o insert devolveu o custo';
  end if;
  -- edição cega não troca o custo gravado, nem por 1 centavo; o resto salva
  foreach v in array array[31, 30.01, 0.01, 999999] loop
    update pecas set preco_custo = v, preco_venda = 101 where id = p1;
    update servicos set custo = v, preco_padrao = 81 where id = s1;
    if pg_temp.custo_peca(p1) is distinct from 30 or pg_temp.custo_servico(s1) is distinct from 12 then
      raise exception 'FALHOU (2f): sem ver, trocou o custo gravado por % (% / %)', v, pg_temp.custo_peca(p1), pg_temp.custo_servico(s1);
    end if;
  end loop;
  if (select preco_venda from pecas where id = p1) is distinct from 101
     or (select preco_padrao from servicos where id = s1) is distinct from 81 then
    raise exception 'FALHOU (2f2): o resto da edição se perdeu junto com o custo';
  end if;
  -- cadastro ainda sem custo (vazio ou zero) aceita o primeiro
  insert into pecas (descricao) values ('Sem custo (teste #1328)') returning id into novo;
  update pecas set preco_custo = 21 where id = novo;
  if pg_temp.custo_peca(novo) is distinct from 21 then
    raise exception 'FALHOU (2f3): o primeiro custo da peça não foi gravado';
  end if;
  insert into pecas (descricao, preco_custo) values ('Zerada (teste #1328)', 0) returning id into novo;
  update pecas set preco_custo = 22 where id = novo;
  if pg_temp.custo_peca(novo) is distinct from 22 then
    raise exception 'FALHOU (2f4): a peça com custo zero não aceitou o primeiro custo';
  end if;
  -- salvar sem ver não apaga, com vazio nem com zero
  update pecas set descricao = 'Pneu ajustado', preco_custo = null where id = p1;
  update pecas set preco_custo = 0 where id = p2;
  update servicos set descricao = 'Alinhamento ajustado', custo = null where id = s1;
  update servicos set custo = 0 where id = s2;
  if pg_temp.custo_peca(p1) is distinct from 30 or pg_temp.custo_peca(p2) is distinct from 5
     or pg_temp.custo_servico(s1) is distinct from 12 or pg_temp.custo_servico(s2) is distinct from 7 then
    raise exception 'FALHOU (2g): salvar sem ver o custo apagou o custo (% / % / % / %)',
      pg_temp.custo_peca(p1), pg_temp.custo_peca(p2), pg_temp.custo_servico(s1), pg_temp.custo_servico(s2);
  end if;
  if (select descricao from pecas where id = p1) <> 'Pneu ajustado' then
    raise exception 'FALHOU (2h): o resto da edição se perdeu';
  end if;
  insert into servicos (descricao, custo) values ('Novo (teste #1328)', 9) returning id into novo;
  if pg_temp.custo_servico(novo) is distinct from 9 then
    raise exception 'FALHOU (2i): o custo do serviço novo não foi gravado';
  end if;
  if (select count(*) from auditoria where tabela in ('pecas', 'servicos')) <> 0 then
    raise exception 'FALHOU (2j): o custo saiu pela auditoria';
  end if;
  reset role;

  -- importação de XML (só Fornecedores): grava o custo pela função
  perform pg_temp.entrar(forn);
  set role authenticated;
  novo := cadastrar_peca_rapida('{"descricao": "Do XML (teste #1328)", "preco_custo": 55}'::jsonb);
  if pg_temp.custo_peca(novo) is distinct from 55 then
    raise exception 'FALHOU (2k): a importação de XML perdeu o custo';
  end if;
  reset role;

  -- ---- 3. quem vê, vê; troca e apaga de propósito ----------------------------
  foreach quem in array array[com, adm] loop
    perform pg_temp.entrar(quem);
    set role authenticated;
    update pecas set preco_custo = case when quem = com then 33 else 31 end where id = p1;
    update servicos set custo = case when quem = com then 14 else 13 end where id = s1;
    if pg_temp.custo_peca(p1) is distinct from (case when quem = com then 33 else 31 end)
       or pg_temp.custo_servico(s1) is distinct from (case when quem = com then 14 else 13 end) then
      raise exception 'FALHOU (3z): % vê o custo e não conseguiu trocar', quem;
    end if;
    reset role;
  end loop;
  foreach quem in array array[com, adm, rel, func] loop
    perform pg_temp.entrar(quem);
    set role authenticated;
    select c.custo into v from custo_das_pecas() c where c.id = p1;
    if v is distinct from 31 then
      raise exception 'FALHOU (3a): % devia ler o custo da peça (%)', quem, v;
    end if;
    select count(*) into n from custo_das_pecas(array[p2]);
    select c.custo into v from custo_dos_servicos() c where c.id = s1;
    if n <> 1 or v is distinct from 13 then
      raise exception 'FALHOU (3b): % devia ler uma peça e o custo do serviço (% / %)', quem, n, v;
    end if;
    reset role;
  end loop;
  -- a OS usa o custo do serviço, e serviço todo mundo da oficina lê
  perform pg_temp.entrar(mecv);
  set role authenticated;
  select c.custo into v from custo_dos_servicos() c where c.id = s1;
  if v is distinct from 13 then
    raise exception 'FALHOU (3c): com a chave, a OS ficou sem o custo do serviço';
  end if;
  reset role;
  perform pg_temp.entrar(com);
  set role authenticated;
  update pecas set preco_custo = null where id = p2;
  update servicos set custo = null where id = s2;
  if pg_temp.custo_peca(p2) is not null or pg_temp.custo_servico(s2) is not null then
    raise exception 'FALHOU (3d): quem vê o custo não conseguiu apagar';
  end if;
  reset role;

  -- ---- 4. a OS de quem não vê o custo ----------------------------------------
  perform pg_temp.entrar(mec);
  set role authenticated;
  select count(*) into n from servicos where id in (s1, s2);
  if n <> 2 then
    raise exception 'FALHOU (4a): quem faz OS não acha o serviço';
  end if;
  perform adicionar_itens_ordem(os, jsonb_build_array(
    jsonb_build_object('tipo', 'servico', 'servico_id', s1, 'descricao', 'Alinhamento', 'quantidade', 1, 'preco_unitario', 80),
    jsonb_build_object('tipo', 'peca', 'peca_id', p1, 'descricao', 'Pneu', 'quantidade', 1, 'preco_unitario', 100)), mec);
  if (select count(*) from ordens_servico_itens where ordem_servico_id = os) <> 2 then
    raise exception 'FALHOU (4b): sem ver o custo não lançou peça e serviço na OS';
  end if;

  -- ---- 5. Serviços só muda com o módulo (0102) -------------------------------
  update servicos set descricao = 'Invadido', custo = 1;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FALHOU (5a): sem o módulo Serviços alterou % serviço(s)', n;
  end if;
  delete from servicos;
  get diagnostics n = row_count;
  if n <> 0 or pg_temp.tentar($q$insert into servicos (descricao) values ('Invadido')$q$) is distinct from '42501' then
    raise exception 'FALHOU (5b): sem o módulo Serviços criou ou apagou serviço';
  end if;
  reset role;
  -- a conta da OS continua certa: 80 + 100 vendidos, 13 + 31 de custo
  perform pg_temp.entrar(adm);
  set role authenticated;
  select custo::numeric into v from custo_das_ordens(array[os]);
  if v is distinct from 44 then
    raise exception 'FALHOU (5c): o custo da OS mudou (%)', v;
  end if;
  reset role;

  -- ---- 6. quem não está logado, e as colunas de amanhã -----------------------
  if has_function_privilege('anon', 'custo_das_pecas(uuid[])', 'execute')
     or has_function_privilege('anon', 'custo_dos_servicos()', 'execute')
     or has_column_privilege('anon', 'pecas', 'preco_custo', 'select')
     or has_column_privilege('anon', 'servicos', 'custo', 'select') then
    raise exception 'FALHOU (6a): quem não está logado alcança o custo';
  end if;
  -- Coluna nova não herda a leitura: quem criar uma precisa dar o grant dela.
  select string_agg(c.table_name || '.' || c.column_name, ', ') into col
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name in ('pecas', 'servicos')
     and (c.table_name, c.column_name) not in (('pecas', 'preco_custo'), ('servicos', 'custo'))
     and not has_column_privilege('authenticated', format('public.%I', c.table_name), c.column_name, 'select');
  if col is not null then
    raise exception 'FALHOU (6b): coluna sem leitura pro programa: %. Falta "grant select (coluna) on tabela to authenticated" na migration que a criou.', col;
  end if;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;

-- ---- 7. rodar de novo, fora de ordem inclusive, não abre nem fecha nada -----
\ir ../migrations/0120_custo_do_cadastro_tranca.sql
\ir ../migrations/0119_custo_do_cadastro_leitura.sql
\ir ../migrations/0120_custo_do_cadastro_tranca.sql

do $$
begin
  if has_column_privilege('authenticated', 'pecas', 'preco_custo', 'select')
     or has_column_privilege('authenticated', 'servicos', 'custo', 'select')
     or not has_column_privilege('authenticated', 'pecas', 'descricao', 'select')
     or not has_column_privilege('authenticated', 'pecas', 'preco_custo', 'update')
     or not has_table_privilege('service_role', 'pecas', 'select') then
    raise exception 'FALHOU (7a): rodar de novo mudou quem lê o quê';
  end if;
  raise notice 'TODAS AS CHECAGENS PASSARAM';
end $$;
