-- Sakura System — AutoCenter Edition
-- TESTE da migration 0102 (Leva 9 · onda 0 · 0.2, #1317): operador inativo
-- perde o acesso na hora, e o último admin ativo não se inativa. NÃO é
-- migration, e NUNCA deve ser rodado no Supabase de verdade — grava e apaga
-- dado de teste.
--
-- A promessa, em duas metades:
--   • quem está inativo lê 0 linhas e não grava numa tabela que só confere a
--     loja (notas_fiscais_arquivos); reativado, volta na hora; o admin ativo e
--     o operador ativo ao lado continuam iguais (o vizinho);
--   • NENHUMA LOJA fica sem admin ativo (decisão da dona, 17/12): o único admin
--     ativo de uma loja não se inativa nem perde o `admin`, nem por SQL direto,
--     MESMO com admin ativo em outra loja; com outro admin ativo NA MESMA loja,
--     consegue; os dois juntos, não.
--
-- Como rodar: `npm run test:sql -- testar-operador-inativo`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

do $$
declare
  loja_a     uuid := '10200000-0000-0000-0000-00000000000a';
  o_admin    uuid := '10201111-0000-0000-0000-000000000001';  -- admin da loja A
  o_admin2   uuid := '10201111-0000-0000-0000-000000000002';  -- segundo admin
  o_atend    uuid := '10201111-0000-0000-0000-000000000003';  -- atendimento, ativo
  o_alvo     uuid := '10201111-0000-0000-0000-000000000004';  -- o que vai ser inativado
  o_admin_b  uuid := '10201111-0000-0000-0000-000000000005';  -- admin só da loja B
  loja_b     uuid := '10200000-0000-0000-0000-00000000000b';
  quantas    int;
begin
  -- ---- preparo -------------------------------------------------------
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A de Teste (0.2)', 'Araraquara', 'SP')
    on conflict (id) do nothing;
  insert into lojas (id, nome, cidade, uf) values (loja_b, 'Loja B de Teste (0.2)', 'Araraquara', 'SP')
    on conflict (id) do nothing;
  insert into auth.users (id) values (o_admin), (o_admin2), (o_atend), (o_alvo), (o_admin_b) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_admin,  't102_admin',  'Admin 1',     true,  array['painel'], true),
    (o_atend,  't102_atend',  'Atendimento', false, array['painel','ordens_servico'], true),
    (o_alvo,   't102_alvo',   'Alvo',        false, array['painel','ordens_servico','caixa'], true),
    (o_admin_b,'t102_admin_b','Admin B',     true,  array['painel'], true)
    on conflict (id) do nothing;
  insert into operador_lojas (operador_id, loja_id) values
    (o_admin, loja_a), (o_atend, loja_a), (o_alvo, loja_a), (o_admin_b, loja_b) on conflict do nothing;
  insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
    values (loja_a, 'nfe', date_trunc('month', current_date), 'a.xml', 'nfe/t102-a.xml');

  -- ---- 1. ativo lê e grava; é a linha de base ----------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_alvo::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 1 then raise exception 'FALHOU (A1): o operador ativo devia ler 1 arquivo, leu %', quantas; end if;
  insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
    values (loja_a, 'nfe', date_trunc('month', current_date), 'b.xml', 'nfe/t102-b.xml');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);   -- volta a ser SQL direto (auth.uid() nulo)

  -- ---- 2. inativa: lê 0 e não grava, na hora -----------------------------
  update operadores set ativo = false where id = o_alvo;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_alvo::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 0 then raise exception 'FALHOU (B1): o inativo leu % arquivo(s), esperado 0', quantas; end if;
  begin
    insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
      values (loja_a, 'nfe', date_trunc('month', current_date), 'c.xml', 'nfe/t102-c.xml');
    raise exception 'FALHOU (B2): o inativo gravou um arquivo';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);   -- volta a ser SQL direto (auth.uid() nulo)

  -- ---- 3. os vizinhos continuam iguais -----------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_atend::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (C1): o operador ativo ao lado devia ler 2, leu %', quantas; end if;
  perform set_config('request.jwt.claim.sub', o_admin::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (C2): o admin ativo devia ler 2, leu %', quantas; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);   -- volta a ser SQL direto (auth.uid() nulo)

  -- ---- 4. reativado volta na hora ----------------------------------------
  update operadores set ativo = true where id = o_alvo;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_alvo::text, true);
  select count(*) into quantas from notas_fiscais_arquivos where loja_id = loja_a;
  if quantas <> 2 then raise exception 'FALHOU (D1): reativado devia ler 2, leu %', quantas; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);   -- volta a ser SQL direto (auth.uid() nulo)

  -- ---- 5. o último admin ativo não se inativa nem se rebaixa --------------
  begin
    update operadores set ativo = false where id = o_admin;
    raise exception 'FALHOU (E1): o único admin da loja A foi inativado (havia admin ativo só na loja B)';
  exception when check_violation then
    if sqlerrm not like 'A loja "%" ficaria sem administrador ativo%' then raise; end if;
  end;
  begin
    update operadores set admin = false where id = o_admin;
    raise exception 'FALHOU (E2): o último admin ativo foi rebaixado';
  exception when check_violation then
    if sqlerrm not like 'A loja "%" ficaria sem administrador ativo%' then raise; end if;
  end;
  -- pela API, como o próprio admin: quem fala é a regra "ninguém altera os próprios
  -- poderes" (0102, #1370), que dispara antes da guarda da loja
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_admin::text, true);
  begin
    update operadores set ativo = false where id = o_admin;
    raise exception 'FALHOU (E3): o admin se inativou pela API';
  exception when insufficient_privilege then
    if sqlerrm not like 'Ninguém altera as próprias permissões%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);   -- volta a ser SQL direto (auth.uid() nulo)

  -- ---- 6. com outro admin ativo NA MESMA loja, pode; o que sobrou é o único ---
  insert into operadores (id, usuario, nome, admin, permissoes, ativo)
    values (o_admin2, 't102_admin2', 'Admin 2', true, array['painel'], true);
  insert into operador_lojas (operador_id, loja_id) values (o_admin2, loja_a);
  update operadores set ativo = false where id = o_admin;          -- passa
  begin
    update operadores set ativo = false where id = o_admin2;       -- agora é o último
    raise exception 'FALHOU (F1): o admin que sobrou foi inativado';
  exception when check_violation then
    if sqlerrm not like 'A loja "%" ficaria sem administrador ativo%' then raise; end if;
  end;

  -- ---- 7. quem não é admin se inativa à vontade ---------------------------
  update operadores set ativo = false where id = o_atend;
  update operadores set ativo = true where id = o_atend;
  -- e admin inativo que volta a ser ativo não esbarra na guarda
  update operadores set ativo = true where id = o_admin;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
