-- Sakura System — AutoCenter Edition
-- TESTE de quem altera, inativa, rebaixa e apaga quem em `operadores` (#1370; o
-- conserto é a migration 0102, com a regra do dono explícito). NÃO é migration, e
-- NUNCA deve ser rodado no Supabase de verdade — grava e apaga dado de teste.
--
-- O testar-quem-administra-quem confere a função `operador_administra()` e alguns casos
-- gravados; aqui TODO par da tarefa é gravado de verdade, pela conta de API, porque é a
-- policy de UPDATE/DELETE que segura a gravação. A promessa:
--   1. admin só da A não altera o dono, nem outro admin, nem quem também é da B,
--      nem quem não tem loja (direto: ligar antes a pessoa à loja A é outro caminho,
--      anotado no relatório da #1370);
--   2. admin só da A altera, inativa, religa e apaga o balconista só da A;
--   3. o dono faz tudo isso com o admin só da A;
--   4. admin desligado e balconista não mexem em ninguém;
--   5. loja única: o dono e o admin cuidam da equipe, e ninguém tira o dono;
--   6. o dono e o admin não mudam o próprio admin, ativo nem permissoes, mas mudam o
--      próprio nome; balconista e admin desligado não mudam nem a própria linha;
--   7. ninguém troca o id de uma linha pelo de outro login.
--
-- Como rodar: `npm run test:sql -- testar-operador-administra`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

-- Roda um comando como a pessoa, pela API, e desfaz. Devolve quantas linhas
-- alcançou; recusa de permissão vale 0. Outro erro qualquer derruba o teste.
create function pg_temp.alcanca(p_quem uuid, p_sql text) returns bigint
language plpgsql as $$
declare
  n bigint;
begin
  begin
    perform set_config('request.jwt.claim.sub', p_quem::text, true);
    set local role authenticated;
    execute p_sql;
    get diagnostics n = row_count;
    raise exception using errcode = 'T1370', message = n::text;
  exception
    when sqlstate 'T1370' then n := sqlerrm::bigint;
    when insufficient_privilege then n := 0;
  end;
  return n;   -- o bloco desfeito já devolveu o papel e o crachá de antes
end;
$$;

do $$
declare
  loja_a uuid := '13700000-0000-0000-0000-00000000000a';
  loja_b uuid := '13700000-0000-0000-0000-00000000000b';
  loja_u uuid := '13700000-0000-0000-0000-00000000000c';   -- só o dono, um admin e um balconista
  o_dono uuid := '13701111-0000-0000-0000-000000000001';   -- A, B e U
  adm_a  uuid := '13701111-0000-0000-0000-000000000002';
  adm_a2 uuid := '13701111-0000-0000-0000-000000000003';
  op_a   uuid := '13701111-0000-0000-0000-000000000004';
  op_ab  uuid := '13701111-0000-0000-0000-000000000005';
  solto  uuid := '13701111-0000-0000-0000-000000000006';   -- sem loja
  adm_u  uuid := '13701111-0000-0000-0000-000000000007';
  op_u   uuid := '13701111-0000-0000-0000-000000000008';
  op_ina uuid := '13701111-0000-0000-0000-000000000009';   -- balconista desligado, da A
  adm_i  uuid := '13701111-0000-0000-0000-00000000000a';   -- admin desligado, da A
  r record;
  g record;
  eu uuid;
  vago uuid := '13701111-0000-0000-0000-00000000000b';   -- login sem linha em operadores
  n bigint;
begin
  insert into lojas (id, nome, cidade, uf) values
    (loja_a, 'Loja A (1370)', 'Cidade Teste', 'SP'),
    (loja_b, 'Loja B (1370)', 'Cidade Teste', 'SP'),
    (loja_u, 'Loja U (1370)', 'Cidade Teste', 'SP');
  insert into auth.users (id) values
    (o_dono), (adm_a), (adm_a2), (op_a), (op_ab), (solto), (adm_u), (op_u), (op_ina), (adm_i), (vago);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo, dono) values
    (o_dono, 't1370_dono',   'Dono',           true,  array['painel'], true,  true),
    (adm_a,  't1370_adm_a',  'Admin A',        true,  array['painel'], true,  false),
    (adm_a2, 't1370_adm_a2', 'Admin A2',       true,  array['painel'], true,  false),
    (op_a,   't1370_op_a',   'Balconista A',   false, array['painel'], true,  false),
    (op_ab,  't1370_op_ab',  'Balconista A+B', false, array['painel'], true,  false),
    (solto,  't1370_solto',  'Sem loja',       false, array['painel'], true,  false),
    (adm_u,  't1370_adm_u',  'Admin U',        true,  array['painel'], true,  false),
    (op_u,   't1370_op_u',   'Balconista U',   false, array['painel'], true,  false),
    (op_ina, 't1370_op_ina', 'Desligado A',    false, array['painel'], false, false),
    (adm_i,  't1370_adm_i',  'Admin desligado', true, array['painel'], false, false);
  insert into operador_lojas (operador_id, loja_id) values
    (o_dono, loja_a), (o_dono, loja_b), (o_dono, loja_u),
    (adm_a, loja_a), (adm_a2, loja_a), (op_a, loja_a), (op_ina, loja_a), (adm_i, loja_a),
    (op_ab, loja_a), (op_ab, loja_b),
    (adm_u, loja_u), (op_u, loja_u);

  -- ---- 1 a 5. cada par, em cada tipo de gravação ------------------------------
  for r in
    select * from (values
      (adm_a,  o_dono, 0, 'admin só da A x dono'),
      (adm_a,  adm_a2, 0, 'admin da A x outro admin da A'),
      (adm_a,  op_ab,  0, 'admin só da A x balconista da A e da B'),
      (adm_a,  solto,  0, 'admin da A x operador sem loja'),
      (adm_a,  op_u,   0, 'admin da A x balconista de outra loja'),
      (adm_a,  op_a,   1, 'admin da A x balconista só da A'),
      (adm_a,  op_ina, 1, 'admin da A x balconista desligado da A'),
      (o_dono, adm_a,  1, 'dono x admin só da A'),
      (o_dono, op_ab,  1, 'dono x balconista da A e da B'),
      (o_dono, solto,  0, 'dono x operador sem loja'),
      (adm_u,  op_u,   1, 'loja única: admin x balconista'),
      (adm_u,  o_dono, 0, 'loja única: admin x dono'),
      (o_dono, adm_u,  1, 'loja única: dono x admin'),
      (op_a,   op_ina, 0, 'balconista x balconista'),
      (adm_i,  op_a,   0, 'admin desligado x balconista só da A')
    ) as t (quem, alvo, esperado, nota)
  loop
    for g in
      select * from (values
        ('editar o nome',        'update operadores set nome = ''Trocado'' where id = %L'),
        ('desligar',             'update operadores set ativo = false where id = %L'),
        ('religar',              'update operadores set ativo = true where id = %L'),
        ('tirar o admin',        'update operadores set admin = false where id = %L'),
        ('trocar as permissões', 'update operadores set permissoes = array[''painel'',''caixa''] where id = %L'),
        ('apagar',               'delete from operadores where id = %L')
      ) as t (acao, comando)
    loop
      n := pg_temp.alcanca(r.quem, format(g.comando, r.alvo));
      if n <> r.esperado then
        raise exception 'FALHOU (A) %, %: alcançou % linha(s), esperado %', r.nota, g.acao, n, r.esperado;
      end if;
    end loop;
  end loop;

  -- ---- 6. a própria linha ------------------------------------------------------
  foreach eu in array array[o_dono, adm_a] loop
    if pg_temp.alcanca(eu, format('update operadores set nome = ''Eu'' where id = %L', eu)) <> 1 then
      raise exception 'FALHOU (B1): o admin % não mudou o próprio nome', eu;
    end if;
    if pg_temp.alcanca(eu, format('update operadores set ativo = false where id = %L', eu)) <> 0
       or pg_temp.alcanca(eu, format('update operadores set admin = false where id = %L', eu)) <> 0
       or pg_temp.alcanca(eu, format('update operadores set permissoes = ''{}'' where id = %L', eu)) <> 0
       or pg_temp.alcanca(eu, format('delete from operadores where id = %L', eu)) <> 0 then
      raise exception 'FALHOU (B2): o admin % mudou os próprios poderes ou se apagou', eu;
    end if;
  end loop;

  foreach eu in array array[op_a, adm_i] loop
    if pg_temp.alcanca(eu, format('update operadores set nome = ''Eu'' where id = %L', eu)) <> 0 then
      raise exception 'FALHOU (B3): balconista ou admin desligado (%) editou a própria linha', eu;
    end if;
  end loop;
  if pg_temp.alcanca(adm_a, format('update operadores set id = %L where id = %L', vago, op_a)) <> 0 then
    raise exception 'FALHOU (B4): o admin da A trocou o login de um operador por outro';
  end if;

  -- ---- 7. um comando só pra todo mundo também não passa por cima ---------------
  -- O admin da A alcança ele mesmo, o balconista da A e o desligado da A. Só.
  n := pg_temp.alcanca(adm_a, 'update operadores set nome = nome || ''!'' where usuario like ''t1370%''');
  if n <> 3 then
    raise exception 'FALHOU (C1): update de todos pelo admin da A alcançou % linha(s), esperado 3', n;
  end if;
  n := pg_temp.alcanca(adm_a, 'delete from operadores where usuario like ''t1370%''');
  if n <> 2 then
    raise exception 'FALHOU (C2): delete de todos pelo admin da A alcançou % linha(s), esperado 2', n;
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
