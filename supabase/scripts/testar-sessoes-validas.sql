-- Sakura System — AutoCenter Edition
-- TESTE da migration 0103 (Leva 9 · onda 0 · 0.3, #1318): "sair de todos os
-- aparelhos" e senha trocada derrubam o login. NÃO é migration, e NUNCA deve
-- ser rodado no Supabase de verdade — grava e apaga dado de teste.
--
-- A promessa:
--   • com `sessoes_validas_desde` gravada, o crachá (token) emitido 1 s ANTES
--     é recusado e o emitido 1 s DEPOIS é aceito (os vizinhos), na leitura e na
--     gravação, pela função da loja (operador_tem_acesso_loja), pela do módulo
--     (operador_tem_permissao) e pela do admin (operador_administra);
--   • no mesmo segundo da saída, antes da fração, recusa (lado seguro);
--   • crachá sem `iat`: recusa se há data; vale se não há (o de sempre);
--   • quem está ao lado, sem data, segue igual;
--   • a data é a do SERVIDOR (now()), nunca a do aparelho;
--   • pela API ninguém muda a data (nem o admin, nem o próprio); só as funções;
--   • `encerrar_minhas_outras_sessoes` mantém este aparelho e nunca volta a
--     data pra trás; `encerrar_sessoes_do_operador` é só da função de serviço.
--
-- Como rodar: `npm run test:sql -- testar-sessoes-validas`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

do $$
declare
  loja_a   uuid := '10300000-0000-0000-0000-00000000000a';
  o_admin  uuid := '10301111-0000-0000-0000-000000000001';  -- admin da loja A
  o_alvo   uuid := '10301111-0000-0000-0000-000000000002';  -- o que sai de todos
  o_vizinho uuid := '10301111-0000-0000-0000-000000000003'; -- ao lado, nunca saiu
  cliente  uuid := '10302222-0000-0000-0000-000000000001';
  -- 20/12/2026 10:00:00 UTC, em segundos (o `iat` do crachá é assim)
  t0       bigint := extract(epoch from timestamptz '2026-12-20 10:00:00+00')::bigint;
  agora_s  bigint := floor(extract(epoch from now()))::bigint;
  o_novo   uuid := '10301111-0000-0000-0000-000000000004';  -- cadastrado pela API (seção 12)
  quantas  int;
  data_lida timestamptz;
  r        record;
begin
  -- ---- preparo -------------------------------------------------------
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A de Teste (0.3)', 'Araraquara', 'SP')
    on conflict (id) do nothing;
  insert into auth.users (id) values (o_admin), (o_alvo), (o_vizinho) on conflict do nothing;
  -- notas_fiscais: o teste usa o arquivo de nota como amostra do acesso à loja, e
  -- desde a 0110 (#1364) a tabela exige o módulo
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_admin,   't103_admin',   'Admin',   true,  array['painel'], true),
    (o_alvo,    't103_alvo',    'Alvo',    false, array['painel','clientes','notas_fiscais'], true),
    (o_vizinho, 't103_vizinho', 'Vizinho', false, array['painel','clientes','notas_fiscais'], true)
    on conflict (id) do nothing;
  insert into operador_lojas (operador_id, loja_id) values
    (o_admin, loja_a), (o_alvo, loja_a), (o_vizinho, loja_a) on conflict do nothing;
  insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
    values (loja_a, 'nfe', date_trunc('month', current_date), 'a.xml', 'nfe/t103-a.xml');
  insert into clientes (id, nome, cpf_cnpj) values (cliente, 'Cliente de Teste 0.3', '123');

  -- ---- 1. sem data: vale como sempre, com ou sem iat ----------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_alvo::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', t0 - 3600)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 1 then raise exception 'FALHOU (A1): sem data, o crachá velho devia ler 1 arquivo, leu %', quantas; end if;
  perform set_config('request.jwt.claims', '', true);   -- crachá sem iat (como na matriz de RLS)
  select count(*) into quantas from clientes where id = cliente;
  if quantas <> 1 then raise exception 'FALHOU (A2): sem data e sem iat, devia ler o cliente, leu %', quantas; end if;
  reset role;

  -- ---- 2. a data gravada: 1 s antes recusa, 1 s depois aceita --------------
  update operadores set sessoes_validas_desde = to_timestamp(t0) where id = o_alvo;   -- SQL direto: pode

  set local role authenticated;
  -- 1 s ANTES: recusa na loja, no módulo e na gravação
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', t0 - 1)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 0 then raise exception 'FALHOU (B1): crachá 1 s antes leu % arquivo(s), esperado 0', quantas; end if;
  select count(*) into quantas from clientes where id = cliente;
  if quantas <> 0 then raise exception 'FALHOU (B2): crachá 1 s antes leu o cliente (módulo)'; end if;
  begin
    insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
      values (loja_a, 'nfe', date_trunc('month', current_date), 'b.xml', 'nfe/t103-b.xml');
    raise exception 'FALHOU (B3): crachá 1 s antes gravou um arquivo';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;

  -- 1 s DEPOIS: aceita
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', t0 + 1)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 1 then raise exception 'FALHOU (B4): crachá 1 s depois devia ler 1 arquivo, leu %', quantas; end if;
  select count(*) into quantas from clientes where id = cliente;
  if quantas <> 1 then raise exception 'FALHOU (B5): crachá 1 s depois devia ler o cliente, leu %', quantas; end if;
  insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
    values (loja_a, 'nfe', date_trunc('month', current_date), 'c.xml', 'nfe/t103-c.xml');

  -- no segundo exato da data: aceita (a data caiu no segundo cheio)
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', t0)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (B6): crachá no segundo exato devia ler 2, leu %', quantas; end if;

  -- sem iat, com data: recusa
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 0 then raise exception 'FALHOU (B7): crachá sem iat, com data gravada, leu %', quantas; end if;
  reset role;

  -- ---- 3. a tolerância: mesmo segundo, antes da fração, recusa -------------
  update operadores set sessoes_validas_desde = to_timestamp(t0) + interval '0.5 second' where id = o_alvo;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', t0)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 0 then raise exception 'FALHOU (C1): crachá do mesmo segundo, antes da fração, leu %', quantas; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', t0 + 1)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (C2): crachá do segundo seguinte devia ler 2, leu %', quantas; end if;

  -- ---- 4. o vizinho (sem data) segue igual, com o crachá velho -------------
  perform set_config('request.jwt.claim.sub', o_vizinho::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', o_vizinho, 'iat', t0 - 3600)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (D1): o vizinho devia ler 2, leu %', quantas; end if;
  reset role;

  -- ---- 5. o admin com crachá velho não administra; com o novo, sim ---------
  update operadores set sessoes_validas_desde = to_timestamp(t0) where id = o_admin;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', o_admin, 'iat', t0 - 1)::text, true);
  update operadores set nome = 'Vizinho (mudado por crachá velho)' where id = o_vizinho;
  get diagnostics quantas = row_count;
  if quantas <> 0 then raise exception 'FALHOU (E1): admin com crachá velho alterou outro operador'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', o_admin, 'iat', t0 + 1)::text, true);
  update operadores set nome = 'Vizinho (mudado)' where id = o_vizinho;
  get diagnostics quantas = row_count;
  if quantas <> 1 then raise exception 'FALHOU (E2): admin com crachá novo devia alterar o vizinho, alterou %', quantas; end if;

  -- ---- 6. pela API ninguém mexe na data ------------------------------------
  -- o admin (crachá válido) zerando a data do alvo pra ressuscitar crachá velho
  begin
    update operadores set sessoes_validas_desde = null where id = o_alvo;
    raise exception 'FALHOU (F1): o admin mudou a data de outro operador pela API';
  exception when insufficient_privilege then
    if sqlerrm not like 'A hora de "sair de todos os aparelhos" só muda pelo botão%' then raise; end if;
  end;
  -- nem a própria
  begin
    update operadores set sessoes_validas_desde = to_timestamp(t0 - 999999) where id = o_admin;
    raise exception 'FALHOU (F2): o admin mudou a própria data pela API';
  exception when insufficient_privilege then
    if sqlerrm not like 'A hora de "sair de todos os aparelhos" só muda pelo botão%' then raise; end if;
  end;

  -- ---- 7. sair_de_todos_os_aparelhos: data do SERVIDOR, este crachá cai ----
  perform set_config('request.jwt.claim.sub', o_alvo::text, true);
  -- o crachá do alvo foi emitido "agora" pelo servidor; o relógio do aparelho não entra
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', agora_s - 1)::text, true);
  perform sair_de_todos_os_aparelhos();
  reset role;
  select sessoes_validas_desde into data_lida from operadores where id = o_alvo;
  if data_lida is distinct from now() then
    raise exception 'FALHOU (G1): a data devia ser o now() do banco (%), ficou %', now(), data_lida;
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_alvo::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', agora_s - 1)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 0 then raise exception 'FALHOU (G2): depois de sair de todos, o crachá velho leu %', quantas; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', agora_s + 1)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (G3): o login novo depois de sair de todos devia ler 2, leu %', quantas; end if;

  -- ---- 8. encerrar_minhas_outras_sessoes: este fica, os mais velhos caem ---
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', agora_s + 100)::text, true);
  perform encerrar_minhas_outras_sessoes();
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (H1): o aparelho que trocou a senha devia continuar, leu %', quantas; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', agora_s + 99)::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 0 then raise exception 'FALHOU (H2): o aparelho mais velho devia cair, leu %', quantas; end if;
  -- o crachá velho chamando de novo não volta a data pra trás
  perform encerrar_minhas_outras_sessoes();
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 0 then raise exception 'FALHOU (H3): o crachá velho se ressuscitou chamando encerrar_minhas_outras_sessoes'; end if;

  -- ---- 9. encerrar_sessoes_do_operador: só a função de serviço -------------
  begin
    perform encerrar_sessoes_do_operador(o_vizinho);
    raise exception 'FALHOU (I1): um operador logado chamou encerrar_sessoes_do_operador';
  exception when insufficient_privilege then
    if sqlerrm not like 'permission denied for function%' then raise; end if;
  end;
  reset role;
  set local role service_role;
  perform encerrar_sessoes_do_operador(o_vizinho);
  reset role;
  select sessoes_validas_desde into data_lida from operadores where id = o_vizinho;
  if data_lida is distinct from now() then raise exception 'FALHOU (I2): a função de serviço devia gravar now(), gravou %', data_lida; end if;

  -- sem login não dá pra sair de todos
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  begin
    perform sair_de_todos_os_aparelhos();
    raise exception 'FALHOU (I3): sair_de_todos_os_aparelhos rodou sem login';
  exception when insufficient_privilege then
    if sqlerrm not like 'Faça login%' then raise; end if;
  end;
  reset role;

  -- ---- 10. crachá morto não derruba ninguém -------------------------------
  -- o alvo está com a data = agora + 100 s (seção 8); um crachá de agora + 99 s
  -- já não vale, e chamar sair_de_todos com ele não pode mexer na data
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_alvo::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', o_alvo, 'iat', agora_s + 99)::text, true);
  perform sair_de_todos_os_aparelhos();
  reset role;
  select sessoes_validas_desde into data_lida from operadores where id = o_alvo;
  if data_lida is distinct from to_timestamp(agora_s + 100) then
    raise exception 'FALHOU (J1): um crachá morto mexeu na data (ficou %)', data_lida;
  end if;

  -- ---- 11. as 7 funções, uma a uma, com o admin de data = t0 ---------------
  -- (o teste de leitura acima passa por 3 delas; aqui cada uma é chamada direto,
  -- pra que tirar a linha nova de qualquer uma reprove)
  perform set_config('request.jwt.claim.sub', o_admin::text, true);
  for r in
    select * from (values (-1, false), (1, true)) as v(desvio, esperado)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', o_admin, 'iat', t0 + r.desvio)::text, true);
    if operador_atual_e_admin() is distinct from r.esperado then
      raise exception 'FALHOU (K1): operador_atual_e_admin com iat t0 + (%) s devia ser %', r.desvio, r.esperado; end if;
    if operador_tem_acesso_loja(loja_a) is distinct from r.esperado then
      raise exception 'FALHOU (K2): operador_tem_acesso_loja com iat t0 + (%) s devia ser %', r.desvio, r.esperado; end if;
    if operador_e_admin_da_loja(loja_a) is distinct from r.esperado then
      raise exception 'FALHOU (K3): operador_e_admin_da_loja com iat t0 + (%) s devia ser %', r.desvio, r.esperado; end if;
    if operador_atual_e_admin_de_alguma_loja() is distinct from r.esperado then
      raise exception 'FALHOU (K4): operador_atual_e_admin_de_alguma_loja com iat t0 + (%) s devia ser %', r.desvio, r.esperado; end if;
    if operador_tem_permissao('painel') is distinct from r.esperado then
      raise exception 'FALHOU (K5): operador_tem_permissao com iat t0 + (%) s devia ser %', r.desvio, r.esperado; end if;
    if operador_ativo_com_loja() is distinct from r.esperado then
      raise exception 'FALHOU (K6): operador_ativo_com_loja com iat t0 + (%) s devia ser %', r.desvio, r.esperado; end if;
    if operador_administra(o_vizinho) is distinct from r.esperado then
      raise exception 'FALHOU (K7): operador_administra com iat t0 + (%) s devia ser %', r.desvio, r.esperado; end if;
  end loop;

  -- ---- 12. operador cadastrado pela API nasce com a data = agora -----------
  -- (senão: apagar e recriar com o mesmo id e a data nula ressuscitaria crachás)
  insert into auth.users (id) values (o_novo) on conflict do nothing;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', o_admin, 'iat', t0 + 1)::text, true);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo, sessoes_validas_desde)
    values (o_novo, 't103_novo', 'Novo', false, array['painel'], true, null);
  reset role;
  select sessoes_validas_desde into data_lida from operadores where id = o_novo;
  if data_lida is distinct from now() then
    raise exception 'FALHOU (L1): operador cadastrado pela API devia nascer com a data = now(), nasceu com %', data_lida;
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
