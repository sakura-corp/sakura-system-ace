-- Sakura System — AutoCenter Edition
-- TESTE da migration 0112 (#1395, parte 2): quem tira o vínculo de quem em
-- `operador_lojas`. NÃO é migration, e NUNCA deve ser rodado no Supabase de verdade.
--
-- A promessa:
--   1. O admin de uma loja NÃO tira dela o dono nem outro administrador (só o
--      dono tira administrador). Continua tirando quem não é administrador,
--      inclusive quem também está em outra loja.
--   2. O administrador só sai da própria loja se ela ficar com outro
--      administrador ativo (senão ela fica sem dono, e "loja sem ninguém" pode
--      ser tomada por qualquer administrador de outra loja).
--   3. Ninguém altera um vínculo (UPDATE) pela conta de API: o programa só
--      insere e apaga.
--   4. Inserir vínculo continua como antes e não dá poder a quem insere.
--
-- Como rodar: `npm run test:sql -- testar-vinculo-de-loja`.

-- Roda o comando COMO o operador, devolve quantas linhas mexeu e desfaz tudo.
create function pg_temp.tenta(p_quem uuid, p_sql text, p_iat bigint default null)
returns int language plpgsql as $$
declare
  n int := 0;
begin
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', p_quem::text, true);
    perform set_config('request.jwt.claims',
      case when p_iat is null then '' else json_build_object('sub', p_quem, 'iat', p_iat)::text end, true);
    begin
      execute p_sql;
      get diagnostics n = row_count;
    exception when insufficient_privilege then
      n := 0;  -- o WITH CHECK recusa com erro; o USING filtra calado
    end;
    raise exception 'desfaz' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  return n;
end;
$$;

do $$
declare
  la uuid := '01120000-0000-0000-0000-00000000000a';
  lb uuid := '01120000-0000-0000-0000-00000000000b';
  lc uuid := '01120000-0000-0000-0000-00000000000c';  -- um admin só
  lz uuid := '01120000-0000-0000-0000-00000000000f';  -- ainda sem ninguém
  v_dono uuid := '01121111-0000-0000-0000-000000000001';  -- dono, A e B
  adm_a  uuid := '01121111-0000-0000-0000-000000000002';
  adm_a2 uuid := '01121111-0000-0000-0000-000000000003';
  adm_b  uuid := '01121111-0000-0000-0000-000000000004';
  adm_ab uuid := '01121111-0000-0000-0000-000000000005';  -- admin de A e B, não é dono
  op_a   uuid := '01121111-0000-0000-0000-000000000006';
  op_ab  uuid := '01121111-0000-0000-0000-000000000007';
  op_b   uuid := '01121111-0000-0000-0000-000000000008';
  adm_c  uuid := '01121111-0000-0000-0000-000000000009';  -- único admin ativo da C
  adm_ci uuid := '01121111-0000-0000-0000-00000000000a';  -- admin INATIVO, da C
  op_c   uuid := '01121111-0000-0000-0000-00000000000b';
  inat   uuid := '01121111-0000-0000-0000-00000000000c';  -- admin inativo da A
  velho  uuid := '01121111-0000-0000-0000-00000000000d';  -- admin da A, crachá velho
  orfao  uuid := '01121111-0000-0000-0000-00000000000e';
  falhas text[] := '{}';
  r record;
  n int;
  ok boolean;
begin
  insert into lojas (id, nome) values (la, 'Loja A (vínculo)'), (lb, 'Loja B (vínculo)'),
    (lc, 'Loja C (vínculo)'), (lz, 'Loja Z (vínculo)');
  insert into auth.users (id) values (v_dono),(adm_a),(adm_a2),(adm_b),(adm_ab),(op_a),(op_ab),(op_b),
    (adm_c),(adm_ci),(op_c),(inat),(velho),(orfao);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo)
  select u.id, 't0112_' || u.n, 'Operador ' || u.n, u.adm, array['painel'], u.atv
    from (values (v_dono,'dono',true,true),(adm_a,'adm_a',true,true),(adm_a2,'adm_a2',true,true),
      (adm_b,'adm_b',true,true),(adm_ab,'adm_ab',true,true),(op_a,'op_a',false,true),
      (op_ab,'op_ab',false,true),(op_b,'op_b',false,true),(adm_c,'adm_c',true,true),
      (adm_ci,'adm_ci',true,false),(op_c,'op_c',false,true),(inat,'inat',true,false),
      (velho,'velho',true,true),(orfao,'orfao',false,true)) as u(id, n, adm, atv);
  update operadores set dono = (id = v_dono) where dono or id = v_dono;
  update operadores set sessoes_validas_desde = to_timestamp(2000000000) where id = velho;
  insert into operador_lojas (operador_id, loja_id) values
    (v_dono,la),(v_dono,lb),(adm_a,la),(adm_a2,la),(adm_b,lb),(adm_ab,la),(adm_ab,lb),
    (op_a,la),(op_ab,la),(op_ab,lb),(op_b,lb),(adm_c,lc),(adm_ci,lc),(op_c,lc),(inat,la),(velho,la);

  -- ---- 1. apagar: quem tira quem -------------------------------------------
  for r in select * from (values
      (adm_a,  v_dono, la, 0, 'admin da A apaga o vínculo do DONO'),
      (adm_a,  adm_a2, la, 0, 'admin da A apaga o vínculo de outro admin'),
      (adm_a,  adm_ab, la, 0, 'admin da A apaga o vínculo do admin de A e B'),
      (adm_a,  inat,   la, 0, 'admin da A apaga o vínculo de admin inativo'),
      (adm_ab, v_dono, lb, 0, 'admin de A e B (não dono) apaga o vínculo do dono'),
      (adm_a,  op_a,   la, 1, 'vizinho: admin tira o balconista da sua loja'),
      (adm_a,  op_ab,  la, 1, 'vizinho: admin da A tira da A quem também é da B'),
      (adm_a,  op_ab,  lb, 0, 'admin da A não tira ninguém da B'),
      (v_dono, adm_a,  la, 1, 'dono tira outro admin'),
      (v_dono, op_ab,  lb, 1, 'dono tira balconista'),
      (adm_a,  adm_a,  la, 1, 'admin sai da loja que fica com outro admin ativo'),
      (v_dono, v_dono, la, 1, 'dono sai de loja que fica com outro admin'),
      (adm_c,  adm_c,  lc, 0, 'único admin ATIVO sai da própria loja (o outro é inativo)'),
      (adm_c,  op_c,   lc, 1, 'vizinho: único admin tira o balconista'),
      (adm_c,  adm_ci, lc, 0, 'único admin apaga o admin inativo (só o dono)'),
      (op_a,   op_ab,  la, 0, 'balconista não apaga vínculo'),
      (inat,   op_a,   la, 0, 'admin inativo não apaga vínculo'),
      (velho,  op_a,   la, 0, 'crachá velho não apaga vínculo')
    ) as t(quem, alvo, loja, esperado, nota)
  loop
    n := pg_temp.tenta(r.quem,
      format('delete from operador_lojas where operador_id = %L and loja_id = %L', r.alvo, r.loja),
      case when r.quem = velho then 1000000000 end);
    if n <> r.esperado then
      falhas := falhas || format('(D) %s: esperado %s, apagou %s', r.nota, r.esperado, n);
    end if;
  end loop;

  -- Um DELETE sem filtro de operador, de quem não é dono, leva só quem ele pode tirar.
  n := pg_temp.tenta(adm_a, format('delete from operador_lojas where loja_id = %L', la));
  if n <> 3 then  -- op_a, op_ab e o próprio (sobra outro admin)
    falhas := falhas || format('(D2) admin da A limpa a loja: esperado 3, apagou %s', n);
  end if;

  -- ---- 2. o único admin não larga a loja pra outro admin tomar --------------
  delete from operador_lojas where operador_id = adm_ci;  -- SQL direto: a C fica só com adm_c e op_c
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm_c::text, true);
  delete from operador_lojas where operador_id = op_c;
  delete from operador_lojas where operador_id = adm_c;
  reset role;
  n := pg_temp.tenta(adm_a,
    format('insert into operador_lojas (operador_id, loja_id) values (%L, %L)', adm_a, lc));
  if n <> 0 then
    falhas := falhas || 'FALHOU (T1) o admin da A tomou a loja C depois de o único admin sair dela'::text;
  end if;

  -- ---- 3. UPDATE fechado ----------------------------------------------------
  for r in select * from (values
      (adm_a, format('update operador_lojas set operador_id = %L where operador_id = %L and loja_id = %L', orfao, v_dono, la),
        'troca operador_id do vínculo do dono'),
      (adm_ab, format('update operador_lojas set loja_id = %L where operador_id = %L and loja_id = %L', lb, adm_a, la),
        'troca loja_id do vínculo de outro admin'),
      (v_dono, format('update operador_lojas set operador_id = %L where operador_id = %L', orfao, op_a),
        'nem o dono altera vínculo pela API')
    ) as t(quem, comando, nota)
  loop
    n := pg_temp.tenta(r.quem, r.comando);
    if n <> 0 then
      falhas := falhas || format('(U) %s: mexeu em %s linha(s)', r.nota, n);
    end if;
  end loop;

  -- ---- 4. INSERIR não dá poder a quem insere --------------------------------
  -- O admin da A pode ligar à A alguém de outra loja (inclusive um admin). Isso
  -- só AUMENTA o conjunto de lojas do alvo: não passa a administrar ninguém que
  -- tenha loja, e depois não consegue tirar dele a outra loja.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm_a::text, true);
  insert into operador_lojas (operador_id, loja_id) values (op_b, la), (adm_b, la);
  ok := operador_administra(op_b) or operador_administra(adm_b);
  delete from operador_lojas where operador_id in (op_b, adm_b) and loja_id = lb;
  get diagnostics n = row_count;
  reset role;
  if ok then
    falhas := falhas || '(I1) ligar gente da B à A fez o admin da A administrá-la'::text;
  end if;
  if n <> 0 then
    falhas := falhas || format('(I2) depois de ligar à A, o admin da A apagou %s vínculo(s) da B', n);
  end if;
  -- Não dá pra ligar ninguém (nem a si) a uma loja alheia que já tem gente.
  n := pg_temp.tenta(adm_a,
    format('insert into operador_lojas (operador_id, loja_id) values (%L, %L)', adm_a, lb));
  if n <> 0 then
    falhas := falhas || '(I3) admin da A se ligou à B'::text;
  end if;
  -- Vizinho: o primeiro vínculo de uma loja nova continua passando (criarLoja).
  n := pg_temp.tenta(adm_a,
    format('insert into operador_lojas (operador_id, loja_id) values (%L, %L)', adm_a, lz));
  if n <> 1 then
    falhas := falhas || '(I4) criar loja: o primeiro vínculo não passou'::text;
  end if;

  -- ---- 5. cascata e SQL direto continuam livres -----------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  delete from operadores where id = adm_a2;  -- a cascata não passa pela policy
  reset role;
  if exists (select 1 from operador_lojas where operador_id = adm_a2) then
    falhas := falhas || '(C1) excluir operador deixou vínculo'::text;
  end if;
  set local role service_role;
  update operador_lojas set criado_em = now() where operador_id = v_dono and loja_id = la;
  get diagnostics n = row_count;
  reset role;
  delete from operador_lojas where operador_id = v_dono and loja_id = la;  -- SQL direto
  if exists (select 1 from operador_lojas where operador_id = v_dono and loja_id = la) then
    falhas := falhas || '(C2) SQL direto não apagou'::text;
  end if;

  if array_length(falhas, 1) > 0 then
    raise exception E'FALHOU:\n%', array_to_string(falhas, E'\n');
  end if;

  -- limpeza
  delete from operador_lojas where loja_id in (la, lb, lc, lz);
  delete from operadores where usuario like 't0112\_%';
  delete from lojas where id in (la, lb, lc, lz);
  -- função security definer nova não nasce aberta pra quem não fez login (#1396)
  if has_function_privilege('anon', 'operador_pode_tirar_vinculo(uuid, uuid)', 'execute') then
    raise exception 'FALHOU (P1): quem não fez login executa operador_pode_tirar_vinculo';
  end if;
  if not has_function_privilege('authenticated', 'operador_pode_tirar_vinculo(uuid, uuid)', 'execute') then
    raise exception 'FALHOU (P2): a policy de apagar perdeu a função';
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
