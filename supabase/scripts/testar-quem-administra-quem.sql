-- Sakura System — AutoCenter Edition
-- TESTE da migration 0102 (Leva 9 · onda 0 · 0.2; achados #1370 e #1366 da
-- auditoria): quem administra quem, ninguém muda os próprios poderes, e os
-- catálogos só pra operador ativo com loja (escrita pelo módulo dono). NÃO é
-- migration, e NUNCA deve ser rodado no Supabase de verdade.
--
-- A promessa:
--   1. `operador_administra(alvo)`: o chamador é admin ativo e o alvo tem loja.
--      O DONO (marcado em `operadores.dono`, decisão da dona em 19/12) toca em
--      todos, menos em si mesmo. Os outros admins só tocam em quem NÃO é admin e
--      tem TODAS as lojas entre as do chamador. Admin só da loja A não toca em
--      quem é da A e da B nem no dono; dois admins da mesma loja não se tocam,
--      nem se um deles criar uma loja de fachada (#1395).
--   2. Ninguém altera o próprio `admin`, `ativo` ou `permissoes` (nem o dono); o
--      admin ainda muda o próprio nome. Não admin não edita nem a própria linha.
--   3. Catálogos (categorias, categorias_servicos, categorias_caixa, servicos):
--      lê operador ativo com loja; inativo e sem loja leem 0; escreve só quem
--      tem o módulo dono (e o admin). Operador sem módulo lê mas não grava.
--   4. `lojas`, `operadores` e `operador_lojas`: operador ativo com loja lê; sem
--      loja ou inativo lê só a PRÓPRIA linha.
--   5. O dono explícito: continua mandando no admin a quem deu todas as lojas
--      dele (antes a contagem empatava); rebaixa outro admin; alcança quem é de
--      loja em que ele não está; ninguém muda o campo `dono` pela API; um dono
--      só por empresa, e ele é admin.
--
-- Como rodar: `npm run test:sql -- testar-quem-administra-quem`.

do $$
declare
  loja_a uuid := '10210000-0000-0000-0000-00000000000a';
  loja_b uuid := '10210000-0000-0000-0000-00000000000b';
  v_dono uuid := '10211111-0000-0000-0000-000000000001';  -- admin das duas lojas
  adm_a  uuid := '10211111-0000-0000-0000-000000000002';  -- admin só da A
  adm_a2 uuid := '10211111-0000-0000-0000-000000000003';  -- outro admin só da A
  op_a   uuid := '10211111-0000-0000-0000-000000000004';  -- balconista da A (sem módulos de catálogo)
  op_ab  uuid := '10211111-0000-0000-0000-000000000005';  -- balconista das duas
  orfao  uuid := '10211111-0000-0000-0000-000000000006';  -- sem loja
  inat   uuid := '10211111-0000-0000-0000-000000000007';  -- inativo, da A
  estq   uuid := '10211111-0000-0000-0000-000000000008';  -- módulo Estoque, da A
  serv   uuid := '10211111-0000-0000-0000-000000000009';  -- módulo Serviços, da A
  cx     uuid := '10211111-0000-0000-0000-00000000000a';  -- módulo Caixa, da A
  qtd int;
  ok boolean;
begin
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A (0.2b)', 'Araraquara', 'SP'), (loja_b, 'Loja B (0.2b)', 'Araraquara', 'SP');
  insert into auth.users (id) values (v_dono),(adm_a),(adm_a2),(op_a),(op_ab),(orfao),(inat),(estq),(serv),(cx);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (v_dono,  't102b_dono',  'Dono',   true,  array['painel'], true),
    (adm_a, 't102b_adm_a', 'Admin A',true,  array['painel'], true),
    (adm_a2,'t102b_adm_a2','Admin A2',true, array['painel'], true),
    (op_a,  't102b_op_a',  'Op A',   false, array['painel','ordens_servico'], true),
    (op_ab, 't102b_op_ab', 'Op AB',  false, array['painel','ordens_servico'], true),
    (orfao, 't102b_orfao', 'Órfão',  false, array['painel','estoque','servicos','caixa'], true),
    (inat,  't102b_inat',  'Inativo',false, array['painel','estoque','servicos','caixa'], false),
    (estq,  't102b_estq',  'Estoque',false, array['painel','estoque'], true),
    (serv,  't102b_serv',  'Serviços',false, array['painel','servicos'], true),
    (cx,    't102b_cx',    'Caixa',  false, array['painel','caixa'], true);
  insert into operador_lojas (operador_id, loja_id) values
    (v_dono,loja_a),(v_dono,loja_b),(adm_a,loja_a),(adm_a2,loja_a),(op_a,loja_a),(op_ab,loja_a),(op_ab,loja_b),
    (inat,loja_a),(estq,loja_a),(serv,loja_a),(cx,loja_a);
  insert into categorias (nome) values ('Cat peça');
  insert into categorias_servicos (nome) values ('Cat serviço');
  insert into categorias_caixa (nome, tipo) values ('Cat caixa', 'entrada');
  insert into servicos (descricao, ativo) values ('Serviço X', true);

  -- ---- 0. loja de fachada (#1395): criar loja não dá poder sobre outro admin --
  -- O admin só da A cria a loja Z e se liga a ela (as duas coisas a RLS deixa).
  -- Com a regra antiga ("lojas a mais"), ele passava a mandar no outro admin da A.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm_a::text, true);
  insert into lojas (id, nome, cidade, uf) values ('10210000-0000-0000-0000-00000000000f', 'Loja de fachada (0.2b)', 'Araraquara', 'SP');
  insert into operador_lojas (operador_id, loja_id) values (adm_a, '10210000-0000-0000-0000-00000000000f');
  ok := operador_administra(adm_a2);
  reset role;
  if ok then
    raise exception 'FALHOU (Z1) loja de fachada: o admin da A criou uma loja, se ligou a ela e passou a administrar o outro admin da A';
  end if;
  delete from operador_lojas where loja_id = '10210000-0000-0000-0000-00000000000f';

  -- O dono da empresa é marcado (pelo suporte, como SQL direto).
  update operadores set dono = true where id = v_dono;

  -- ---- 1. operador_administra -------------------------------------------
  create temp table t_adm (quem uuid, alvo uuid, esperado boolean, nota text) on commit drop;
  insert into t_adm values
    (v_dono,  adm_a,  true,  'dono toca em outro admin'),
    (v_dono,  op_ab,  true,  'dono toca em quem é das duas'),
    (v_dono,  op_a,   true,  'dono toca em balconista'),
    (v_dono,  v_dono,   false, 'ninguém administra a si mesmo, nem o dono'),
    (adm_a, op_a,   true,  'admin da A toca em balconista da A'),
    (adm_a, op_ab,  false, 'admin só da A NÃO toca em quem também é da B'),
    (adm_a, v_dono,   false, 'admin só da A NÃO toca no dono'),
    (adm_a, adm_a2, false, 'dois admins da mesma loja não se tocam'),
    (adm_a, orfao,  false, 'ninguém toca em quem não tem loja'),
    (op_a,  op_a,   false, 'balconista não administra ninguém'),
    (inat,  op_a,   false, 'inativo não administra');
  declare r record;
  begin
    for r in select * from t_adm loop
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', r.quem::text, true);
      ok := operador_administra(r.alvo);
      reset role;
      if ok is distinct from r.esperado then
        raise exception 'FALHOU (A1) %: esperado %, veio %', r.nota, r.esperado, ok;
      end if;
    end loop;
  end;

  -- ---- 2. os próprios poderes ---------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  update operadores set nome = 'Dono Renomeado' where id = v_dono;        -- o nome pode
  begin
    update operadores set admin = false where id = v_dono;
    raise exception 'FALHOU (B1): o dono se rebaixou';
  exception when insufficient_privilege then
    if sqlerrm not like 'Ninguém altera as próprias permissões%' then raise; end if;
  end;
  begin
    update operadores set ativo = false where id = v_dono;
    raise exception 'FALHOU (B2): o dono se inativou';
  exception when insufficient_privilege then
    if sqlerrm not like 'Ninguém altera as próprias permissões%' then raise; end if;
  end;
  begin
    update operadores set permissoes = array['painel','caixa'] where id = v_dono;
    raise exception 'FALHOU (B3): o dono mudou as próprias permissões';
  exception when insufficient_privilege then
    if sqlerrm not like 'Ninguém altera as próprias permissões%' then raise; end if;
  end;
  reset role;
  if (select nome from operadores where id = v_dono) <> 'Dono Renomeado' then
    raise exception 'FALHOU (B4): o admin não conseguiu mudar o próprio nome';
  end if;

  -- o dono mexe nas permissões de OUTRO (admin só da A), mas o admin da A não mexe nas do dono
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  update operadores set permissoes = array['painel','ordens_servico','garantias'] where id = op_a;
  get diagnostics qtd = row_count;
  if qtd <> 1 then raise exception 'FALHOU (B5): o dono não alterou as permissões de outro operador'; end if;
  perform set_config('request.jwt.claim.sub', adm_a::text, true);
  update operadores set permissoes = array['painel'] where id = v_dono;
  get diagnostics qtd = row_count;
  if qtd <> 0 then raise exception 'FALHOU (B6): admin só da A alterou o dono'; end if;
  update operadores set permissoes = array['painel'] where id = op_ab;
  get diagnostics qtd = row_count;
  if qtd <> 0 then raise exception 'FALHOU (B7): admin só da A alterou quem também é da B'; end if;
  -- balconista não edita nem a própria linha
  perform set_config('request.jwt.claim.sub', op_a::text, true);
  update operadores set nome = 'Eu' where id = op_a;
  get diagnostics qtd = row_count;
  if qtd <> 0 then raise exception 'FALHOU (B8): balconista editou a própria linha'; end if;
  reset role;

  -- ---- 3. catálogos ---------------------------------------------------------
  create temp table t_cat (quem uuid, tabela text, le int, grava boolean, nota text) on commit drop;
  insert into t_cat values
    (op_a,  'categorias',          1, false, 'balconista lê, não grava'),
    (estq,  'categorias',          1, true,  'Estoque grava categorias'),
    (serv,  'categorias',          1, false, 'Serviços não grava categoria de peça'),
    (serv,  'categorias_servicos', 1, true,  'Serviços grava categorias de serviço'),
    (serv,  'servicos',            1, true,  'Serviços grava serviços'),
    (estq,  'servicos',            1, false, 'Estoque não grava serviços'),
    (cx,    'categorias_caixa',    1, true,  'Caixa grava categorias do caixa'),
    (op_a,  'categorias_caixa',    1, false, 'balconista não grava categorias do caixa'),
    (v_dono,  'servicos',            1, true,  'admin grava'),
    (inat,  'categorias',          0, false, 'inativo não lê nem grava'),
    (inat,  'servicos',            0, false, 'inativo não lê nem grava'),
    (orfao, 'categorias',          0, false, 'sem loja não lê nem grava, mesmo com o módulo'),
    (orfao, 'servicos',            0, false, 'sem loja não lê nem grava, mesmo com o módulo');
  declare r record; lidas int; total int; gravou boolean;
  begin
    for r in select * from t_cat loop
      execute format('select count(*) from %I', r.tabela) into total;   -- como SQL direto
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', r.quem::text, true);
      execute format('select count(*) from %I', r.tabela) into lidas;
      begin
        if r.tabela = 'categorias' then insert into categorias (nome) values ('x' || r.nota);
        elsif r.tabela = 'categorias_servicos' then insert into categorias_servicos (nome) values ('x' || r.nota);
        elsif r.tabela = 'categorias_caixa' then insert into categorias_caixa (nome, tipo) values ('x' || r.nota, 'entrada');
        else insert into servicos (descricao, ativo) values ('x' || r.nota, true);
        end if;
        gravou := true;
      exception when insufficient_privilege then
        gravou := false;
      end;
      reset role;
      -- r.le = 1 quer dizer "lê tudo que existe"; 0, "lê nada"
      if lidas <> (case when r.le > 0 then total else 0 end) or gravou <> r.grava then
        raise exception 'FALHOU (C1) %: %.leu % de % (esperado %), gravou % (esperado %)', r.nota, r.tabela, lidas, total, case when r.le > 0 then 'tudo' else 'nada' end, gravou, r.grava;
      end if;
    end loop;
  end;

  -- ---- 4. lojas, operadores, operador_lojas -----------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', op_a::text, true);
  select count(*) into qtd from lojas;
  if qtd < 2 then raise exception 'FALHOU (D1): operador ativo com loja devia ler todas as lojas (leu %)', qtd; end if;
  perform set_config('request.jwt.claim.sub', inat::text, true);
  if (select count(*) from lojas) <> 0 then raise exception 'FALHOU (D2): inativo leu lojas'; end if;
  if (select count(*) from operadores) <> 1 or (select count(*) from operador_lojas) <> 1 then
    raise exception 'FALHOU (D3): inativo devia ler só a própria linha de operadores e operador_lojas';
  end if;
  perform set_config('request.jwt.claim.sub', orfao::text, true);
  if (select count(*) from operadores) <> 1 or (select count(*) from operador_lojas) <> 0 or (select count(*) from lojas) <> 0 then
    raise exception 'FALHOU (D4): operador sem loja devia ler só a própria linha de operadores';
  end if;
  reset role;

  -- ---- 5. o dono explícito (decisão da dona, 19/12) --------------------------
  -- 5a. O dono dá ao admin A2 a loja B: os dois ficam com {A, B}. Antes a
  --     contagem empatava e o dono perdia o controle dele.
  insert into operador_lojas (operador_id, loja_id) values (adm_a2, loja_b);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  if not operador_administra(adm_a2) then
    raise exception 'FALHOU (E1): o dono deu todas as lojas dele a um admin e perdeu o controle dele';
  end if;
  -- 5a2. Um admin que não é o dono não apaga outro admin nem rebaixa o dono.
  perform set_config('request.jwt.claim.sub', adm_a::text, true);
  delete from operadores where id = adm_a2;
  get diagnostics qtd = row_count;
  if qtd <> 0 then raise exception 'FALHOU (E9): um admin que não é o dono apagou outro admin'; end if;
  update operadores set admin = false where id = v_dono;
  get diagnostics qtd = row_count;
  if qtd <> 0 then raise exception 'FALHOU (E10): um admin que não é o dono rebaixou o dono'; end if;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  -- 5b. O dono rebaixa outro admin (a loja A segue com o dono e o Admin A).
  update operadores set admin = false where id = adm_a2;
  get diagnostics qtd = row_count;
  if qtd <> 1 then raise exception 'FALHOU (E2): o dono não conseguiu rebaixar outro admin'; end if;
  reset role;

  -- 5b2. Dono inativo (pelo suporte) perde o poder. O Admin A cobre a loja B
  --      enquanto isso, senão a trava do último admin recusa.
  insert into operador_lojas (operador_id, loja_id) values (adm_a, loja_b);
  update operadores set ativo = false where id = v_dono;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  if operador_administra(op_a) then
    raise exception 'FALHOU (E11): o dono inativo continuou administrando';
  end if;
  reset role;
  update operadores set ativo = true where id = v_dono;
  delete from operador_lojas where operador_id = adm_a and loja_id = loja_b;

  -- 5c. O dono alcança quem é de loja em que ele não está.
  insert into lojas (id, nome, cidade, uf) values ('10210000-0000-0000-0000-00000000000c', 'Loja C (0.2b)', 'Araraquara', 'SP');
  insert into auth.users (id) values ('10211111-0000-0000-0000-00000000000c');
  insert into operadores (id, usuario, nome, admin, permissoes, ativo)
    values ('10211111-0000-0000-0000-00000000000c', 't102b_op_c', 'Op C', false, array['painel'], true);
  insert into operador_lojas (operador_id, loja_id) values ('10211111-0000-0000-0000-00000000000c', '10210000-0000-0000-0000-00000000000c');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  if not operador_administra('10211111-0000-0000-0000-00000000000c') then
    raise exception 'FALHOU (E3): o dono não alcança quem é de uma loja em que ele não está';
  end if;

  -- 5d. Ninguém muda o campo `dono` pela API: nem o próprio dono...
  begin
    update operadores set dono = false where id = v_dono;
    raise exception 'FALHOU (E4): o dono deixou de ser dono pela API';
  exception when insufficient_privilege then
    if sqlerrm not like 'Quem é o dono da empresa só muda pelo suporte%' then raise; end if;
  end;
  -- ...nem um admin que manda no alvo...
  perform set_config('request.jwt.claim.sub', adm_a::text, true);
  begin
    update operadores set dono = true where id = op_a;
    raise exception 'FALHOU (E5): um admin marcou outro operador como dono';
  exception when insufficient_privilege then
    if sqlerrm not like 'Quem é o dono da empresa só muda pelo suporte%' then raise; end if;
  end;
  -- ...nem quem cria um operador novo já marcado.
  reset role;
  insert into auth.users (id) values ('10211111-0000-0000-0000-00000000000d');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm_a::text, true);
  begin
    insert into operadores (id, usuario, nome, admin, permissoes, ativo, dono)
      values ('10211111-0000-0000-0000-00000000000d', 't102b_novo', 'Novo', false, array['painel'], true, true);
    raise exception 'FALHOU (E6): um admin criou um operador já marcado como dono';
  exception when insufficient_privilege then
    if sqlerrm not like 'Quem é o dono da empresa só muda pelo suporte%' then raise; end if;
  end;
  reset role;

  -- 5e. Um dono só por empresa, e o dono é admin (mesmo por SQL direto).
  begin
    update operadores set dono = true where id = adm_a;
    raise exception 'FALHOU (E7): a empresa ficou com dois donos';
  exception when unique_violation then null;
  end;
  begin
    update operadores set dono = false where id = v_dono;
    update operadores set dono = true where id = op_a;
    raise exception 'FALHOU (E8): um operador que não é admin virou dono';
  exception when check_violation then null;
  end;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
