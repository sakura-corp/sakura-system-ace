-- Sakura System — AutoCenter Edition
-- TESTE das migrations 0107 e 0108 (o desconto do item com limite, motivo e
-- autor, #1323). NÃO é migration, e NUNCA deve ser rodado no Supabase de
-- verdade: grava e apaga dado de teste, e derruba uma trava pra imitar o banco
-- antigo que nunca a teve.
--
-- A promessa, em duas metades:
--   • (0108) quem não tem o campo do motivo (manda nulo) entra e vira pendência
--     com o autor do login; quem tem o campo e deixa em branco é recusado;
--   • o que é recusado, pelas funções E direto na tabela (a API): desconto um
--     centavo maior que o item, 9.999 numa OS de R$ 820, desconto sem motivo
--     (ou com motivo de 1 letra), inventar quem deu; e o faturar de uma OS com
--     item antigo fora da regra;
--   • o que continua passando: desconto igual ao item (total 0), item sem
--     desconto, OS faturada com item antigo (fica como está), ligar a peça ao
--     cadastro num item antigo, faturar a venda de balcão de antes do motivo, a
--     correção da OS faturada, o SQL sem login, e apagar um operador que já deu desconto.
--
-- Como rodar: `npm run test:sql -- testar-desconto-motivo`. Terminou imprimindo
-- "TODAS AS CHECAGENS PASSARAM", passou.

-- Roda um comando e devolve o código e a mensagem do erro (null se passou).
create function pg_temp.t1323_tentar(p_sql text, out codigo text, out mensagem text)
language plpgsql
as $$
begin
  execute p_sql;
exception when others then
  codigo := sqlstate;
  mensagem := sqlerrm;
end;
$$;

-- ===================================================================
-- Parte 1: o preparo
-- ===================================================================

do $$
declare
  loja    uuid := '13230000-0000-0000-0000-00000000000a';
  o_a     uuid := '13231111-0000-0000-0000-00000000000a';
  o_b     uuid := '13231111-0000-0000-0000-00000000000b';
  gerente uuid := '13231111-0000-0000-0000-00000000000c';
  cliente uuid := '13232222-0000-0000-0000-000000000001';
  veiculo uuid := '13237777-0000-0000-0000-000000000001';
  r       int;
begin
  insert into lojas (id, nome, cidade, uf) values (loja, 'Loja (teste #1323)', 'Araraquara', 'SP');
  insert into depositos (id, loja_id, nome, ativo) values
    ('13233333-0000-0000-0000-000000000001', loja, 'Principal', true);
  insert into auth.users (id) values (o_a), (o_b), (gerente) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_a, 't1323_a', 'Operadora Exemplo', false, array['painel', 'ordens_servico', 'os_faturar'], true),
    (o_b, 't1323_b', 'Operador Exemplo Dois', false, array['painel', 'ordens_servico', 'os_faturar'], true),
    (gerente, 't1323_g', 'Gerente Exemplo', true, array['painel', 'ordens_servico'], true);
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id) values (o_a, loja), (o_b, loja), (gerente, loja);
  insert into clientes (id, nome) values (cliente, 'Cliente (teste #1323)');
  insert into veiculos (id, cliente_id, placa) values (veiculo, cliente, 'TST1D23');
  insert into pecas (id, descricao) values ('13235555-0000-0000-0000-000000000001', 'Peça (teste #1323)');

  -- 1: OS em andamento. 2: orçamento. 3: venda de balcão. 4: OS que vai ter
  -- item antigo ruim. 5: OS já faturada com item antigo ruim. 6: OS que vai
  -- ser faturada e corrigida. 7: OS faturada com desconto de antes da 0107.
  -- 8: orçamento de balcão. 9: venda de balcão com desconto de antes da 0107.
  -- a: orçamento de balcão com desconto de antes da 0107.
  for r in 1..9 loop
    insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status, tipo)
      values (('13234444-0000-0000-0000-00000000000' || r)::uuid, loja, cliente,
              case when r in (3, 8, 9) then null else veiculo end, 1000,
              case when r in (2, 8) then 'orcamento' when r in (3, 9) then 'concluida' else 'em_andamento' end,
              case when r in (3, 8, 9) then 'venda_balcao' else 'os' end);
  end loop;
  insert into ordens_servico (id, loja_id, cliente_id, status, tipo)
    values ('13234444-0000-0000-0000-00000000000a', loja, cliente, 'orcamento', 'venda_balcao');
  insert into ordens_servico_itens (id, ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto) values
    ('13236666-0000-0000-0000-000000000009', '13234444-0000-0000-0000-000000000009', 'servico', 'Venda antiga', 1, 100, 10),
    ('13236666-0000-0000-0000-00000000000a', '13234444-0000-0000-0000-00000000000a', 'servico', 'Orçamento antigo', 1, 100, 10);
end $$;

-- ===================================================================
-- Parte 2: lançar e editar, pelas funções e direto na tabela
-- ===================================================================

do $$
declare
  o_a   uuid := '13231111-0000-0000-0000-00000000000a';
  o_b   uuid := '13231111-0000-0000-0000-00000000000b';
  os    uuid := '13234444-0000-0000-0000-000000000001';
  orc   uuid := '13234444-0000-0000-0000-000000000002';
  venda uuid := '13234444-0000-0000-0000-000000000003';
  orc_balcao  uuid := '13234444-0000-0000-0000-000000000008';
  venda_velha uuid := '13234444-0000-0000-0000-000000000009';
  item_velho  uuid := '13236666-0000-0000-0000-000000000009';
  orc_velho   uuid := '13234444-0000-0000-0000-00000000000a';
  alvo  uuid;
  item  uuid;
  linha record;
  t     record;
  v_antes int;
  -- como o programa manda: um item de R$ 820
  modelo text := 'select adicionar_itens_ordem(%L, jsonb_build_array(jsonb_build_object(
    ''tipo'', ''servico'', ''descricao'', ''Revisão'', ''quantidade'', 1, ''preco_unitario'', 820) || %L::jsonb), %L)';
  direto text := 'insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto, desconto_motivo)
    values (%L, ''servico'', ''Direto'', 1, 820, %s, %L)';
begin
  if has_function_privilege('anon', 'adicionar_itens_ordem(uuid, jsonb, uuid)', 'execute')
     or has_function_privilege('anon', 'editar_item_ordem(uuid, jsonb, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'adicionar_itens_ordem(uuid, jsonb, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'editar_item_ordem(uuid, jsonb, uuid)', 'execute') then
    raise exception 'FALHOU (A0): as permissões das funções da 0071 mudaram';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_a::text, true);

  -- A. Na OS e no orçamento, o mesmo.
  foreach alvo in array array[os, orc] loop
    t := pg_temp.t1323_tentar(format(modelo, alvo, '{"desconto": 820.01, "desconto_motivo": "cliente antigo"}', o_a));
    if t.codigo is distinct from '23514' or t.mensagem not like '%ck_ordens_servico_itens_desconto"%' then
      raise exception 'FALHOU (A1): um centavo acima do item devia ser recusado (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(modelo, alvo, '{"desconto": 9999, "desconto_motivo": "cliente antigo"}', o_a));
    if t.codigo is distinct from '23514' then
      raise exception 'FALHOU (A2): 9.999 num item de 820 devia ser recusado pela função (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(direto, alvo, 9999, 'cliente antigo'));
    if t.codigo is distinct from '23514' then
      raise exception 'FALHOU (A3): 9.999 num item de 820 devia ser recusado pela API (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(modelo, alvo, '{"desconto": 10, "desconto_motivo": ""}', o_a));
    if t.codigo is distinct from 'SKDES' or t.mensagem not like 'Diga o motivo do desconto do item "Revisão"%' then
      raise exception 'FALHOU (A4): desconto sem motivo devia ser recusado pela função (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(modelo, alvo, '{"desconto": 10, "desconto_motivo": "   "}', o_a));
    if t.codigo is distinct from 'SKDES' then
      raise exception 'FALHOU (A5): motivo só com espaços devia ser recusado (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(direto, alvo, 10, E' \n\r\n\t '));
    if t.codigo is distinct from 'SKDES' then
      raise exception 'FALHOU (A5b): motivo só com quebras de linha devia ser recusado (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(direto, alvo, 10, ''));
    if t.codigo is distinct from 'SKDES' then
      raise exception 'FALHOU (A6): desconto sem motivo devia ser recusado pela API (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(direto, alvo, 10, 'x'));
    if t.codigo is distinct from '23514' or t.mensagem not like '%ck_ordens_servico_itens_desconto_motivo%' then
      raise exception 'FALHOU (A7): motivo de 1 letra devia ser recusado (veio %: %)', t.codigo, t.mensagem;
    end if;
    select count(*) into v_antes from ordens_servico_itens where ordem_servico_id = alvo;
    if v_antes <> 0 then
      raise exception 'FALHOU (A8): uma recusa gravou item (% na ordem)', v_antes;
    end if;

    -- Desconto igual ao item passa, e o total fica zero.
    perform adicionar_itens_ordem(alvo, '[{"tipo": "servico", "descricao": "Cortesia", "quantidade": 1,
      "preco_unitario": 820, "desconto": 820, "desconto_motivo": "  garantia do serviço "}]'::jsonb, o_a);
    select * into linha from ordens_servico_itens where ordem_servico_id = alvo;
    if linha.quantidade * linha.preco_unitario - linha.desconto <> 0
       or linha.desconto_motivo is distinct from 'garantia do serviço'
       or linha.desconto_por is distinct from o_a
       or linha.desconto_por_nome is distinct from 'Operadora Exemplo' then
      raise exception 'FALHOU (A9): desconto = subtotal devia passar com motivo e autor (%)', linha;
    end if;
  end loop;

  -- B. Sem desconto: nada é pedido, e motivo ou autor mandados somem.
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto,
                                    desconto_motivo, desconto_por, desconto_por_nome)
    values (os, 'servico', 'Sem desconto', 1, 100, 0, 'sobrou', o_b, 'Inventado')
    returning * into linha;
  if linha.desconto_motivo is not null or linha.desconto_por is not null or linha.desconto_por_nome is not null then
    raise exception 'FALHOU (B1): sem desconto, motivo e autor devem ficar vazios (%)', linha;
  end if;
  item := linha.id;

  -- C. Editar.
  t := pg_temp.t1323_tentar(format('select editar_item_ordem(%L, ''{"desconto": 5, "desconto_motivo": ""}'', %L)', item, o_a));
  if t.codigo is distinct from 'SKDES' then
    raise exception 'FALHOU (C1): editar pondo desconto sem motivo devia ser recusado (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1323_tentar(format('update ordens_servico_itens set desconto = 5, desconto_motivo = '''' where id = %L', item));
  if t.codigo is distinct from 'SKDES' then
    raise exception 'FALHOU (C2): o update direto também (veio %: %)', t.codigo, t.mensagem;
  end if;
  perform editar_item_ordem(item, '{"desconto": 5, "desconto_motivo": "pagou no Pix"}'::jsonb, o_a);
  t := pg_temp.t1323_tentar(format('select editar_item_ordem(%L, ''{"quantidade": 0.04}'', %L)', item, o_a));
  if t.codigo is distinct from '23514' then
    raise exception 'FALHOU (C3): baixar a quantidade até o desconto passar do item devia ser recusado (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- Quem deu é quem mexeu no desconto, não quem mexeu no resto nem quem a tela diz.
  perform set_config('request.jwt.claim.sub', o_b::text, true);
  perform editar_item_ordem(item, format('{"quantidade": 2, "desconto_por": "%s", "desconto_por_nome": "Inventado"}', o_b)::jsonb, o_b);
  update ordens_servico_itens set desconto_por = o_b, desconto_por_nome = 'Inventado' where id = item;
  update ordens_servico_itens set desconto_por = null, desconto_por_nome = null where id = item;
  select * into linha from ordens_servico_itens where id = item;
  if linha.quantidade <> 2 or linha.desconto_por is distinct from o_a or linha.desconto_por_nome <> 'Operadora Exemplo' then
    raise exception 'FALHOU (C4): mexer só na quantidade, ou mandar outro autor, não troca quem deu (%)', linha;
  end if;
  perform editar_item_ordem(item, '{"desconto": 6}'::jsonb, o_b);
  select * into linha from ordens_servico_itens where id = item;
  if linha.desconto_por is distinct from o_b or linha.desconto_por_nome <> 'Operador Exemplo Dois'
     or linha.desconto_motivo <> 'pagou no Pix' then
    raise exception 'FALHOU (C5): quem mudou o desconto passa a ser o autor (%)', linha;
  end if;
  t := pg_temp.t1323_tentar(format('update ordens_servico_itens set desconto_motivo = null where id = %L', item));
  if t.codigo is distinct from 'SKDES' then
    raise exception 'FALHOU (C6): apagar o motivo devia ser recusado (veio %: %)', t.codigo, t.mensagem;
  end if;
  perform editar_item_ordem(item, '{"desconto": 0}'::jsonb, o_b);
  select * into linha from ordens_servico_itens where id = item;
  if linha.desconto_motivo is not null or linha.desconto_por is not null or linha.desconto_por_nome is not null then
    raise exception 'FALHOU (C7): tirar o desconto limpa motivo e autor (%)', linha;
  end if;

  -- D. Venda de balcão e orçamento de balcão: a mesma regra da OS.
  foreach alvo in array array[venda, orc_balcao] loop
    t := pg_temp.t1323_tentar(format(direto, alvo, 10, ''));
    if t.codigo is distinct from 'SKDES' then
      raise exception 'FALHOU (D1): desconto sem motivo no balcão devia ser recusado pela API (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(modelo, alvo, '{"desconto": 10, "desconto_motivo": ""}', o_b));
    if t.codigo is distinct from 'SKDES' then
      raise exception 'FALHOU (D2): desconto sem motivo no balcão devia ser recusado pela função (veio %: %)', t.codigo, t.mensagem;
    end if;
    t := pg_temp.t1323_tentar(format(direto, alvo, 820.01, 'cortesia'));
    if t.codigo is distinct from '23514' then
      raise exception 'FALHOU (D3): um centavo acima do item devia ser recusado no balcão (veio %: %)', t.codigo, t.mensagem;
    end if;
    -- Desconto igual ao item passa, com total zero, motivo e autor do login.
    execute format(direto, alvo, 820, 'cortesia');
    select * into linha from ordens_servico_itens where ordem_servico_id = alvo;
    if linha.quantidade * linha.preco_unitario - linha.desconto <> 0
       or linha.desconto_motivo is distinct from 'cortesia'
       or linha.desconto_por is distinct from o_b
       or linha.desconto_por_nome is distinct from 'Operador Exemplo Dois' then
      raise exception 'FALHOU (D4): desconto = subtotal no balcão devia passar com motivo e autor (%)', linha;
    end if;
    t := pg_temp.t1323_tentar(format('update ordens_servico_itens set desconto_motivo = null where id = %L', linha.id));
    if t.codigo is distinct from 'SKDES' then
      raise exception 'FALHOU (D5): apagar o motivo no balcão devia ser recusado (veio %: %)', t.codigo, t.mensagem;
    end if;
  end loop;

  -- A venda de antes do motivo: não passa o item pra uma OS sem motivo, mas
  -- fatura como estava, e o item fica intacto.
  t := pg_temp.t1323_tentar(format('update ordens_servico_itens set ordem_servico_id = %L, desconto_motivo = '''' where id = %L', os, item_velho));
  if t.codigo is distinct from 'SKDES' then
    raise exception 'FALHOU (D6): passar item com desconto sem motivo pra outra ordem devia pedir o motivo (veio %: %)', t.codigo, t.mensagem;
  end if;
  perform set_config('request.jwt.claim.sub', o_a::text, true);
  perform faturar_ordem(venda_velha, '[{"forma":"pix","valor":90,"parcelas":1}]'::jsonb, null, 90, current_date, 'Pix', null);
  select * into linha from ordens_servico_itens where id = item_velho;
  if (select status from ordens_servico where id = venda_velha) <> 'faturada'
     or linha.desconto <> 10 or linha.desconto_motivo is not null or linha.desconto_por is not null then
    raise exception 'FALHOU (D7): a venda de antes do motivo devia faturar com o item como estava (%)', linha;
  end if;
  -- O orçamento de balcão de antes do motivo vira venda (os passos do programa).
  t := pg_temp.t1323_tentar(format('select aprovar_orcamento(%L, ''Venda de balcão'', %L)', orc_velho, o_a));
  if t.codigo is not null then
    raise exception 'FALHOU (D8): o orçamento de balcão antigo devia virar venda (veio %: %)', t.codigo, t.mensagem;
  end if;
  update ordens_servico set status = 'concluida' where id = orc_velho;
  perform faturar_ordem(orc_velho, '[{"forma":"pix","valor":90,"parcelas":1}]'::jsonb, null, 90, current_date, 'Pix', null);
  select * into linha from ordens_servico_itens where ordem_servico_id = orc_velho;
  if (select status from ordens_servico where id = orc_velho) <> 'faturada'
     or linha.desconto <> 10 or linha.desconto_motivo is not null then
    raise exception 'FALHOU (D9): o orçamento antigo virado venda devia faturar com o item como estava (%)', linha;
  end if;
end $$;

-- ===================================================================
-- Parte 3: o item antigo, num banco que nunca teve a trava da 0060
-- ===================================================================

alter table ordens_servico_itens drop constraint ck_ordens_servico_itens_desconto;
alter table ordens_servico_itens disable trigger trigger_desconto_1_regra;
insert into ordens_servico_itens (id, ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto) values
  ('13236666-0000-0000-0000-000000000004', '13234444-0000-0000-0000-000000000004', 'peca', 'Pneu antigo', 1, 100, 150),
  ('13236666-0000-0000-0000-000000000014', '13234444-0000-0000-0000-000000000004', 'servico', 'Montagem', 1, 200, 0),
  ('13236666-0000-0000-0000-000000000005', '13234444-0000-0000-0000-000000000005', 'peca', 'Pneu faturado', 1, 100, 150);
alter table ordens_servico_itens enable trigger trigger_desconto_1_regra;
alter table ordens_servico disable trigger user;
update ordens_servico set status = 'faturada', data_fechamento = now()
 where id = '13234444-0000-0000-0000-000000000005';
alter table ordens_servico enable trigger user;

-- A 0107 de novo, no banco com item fora da regra: avisa, não cria a trava da
-- 0060 e não muda item nenhum. (De quebra, prova que ela pode rodar duas vezes.)
create temp table t1323_antes as select * from ordens_servico_itens;
\ir ../migrations/0107_desconto_motivo_e_autor.sql
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'ck_ordens_servico_itens_desconto') then
    raise exception 'FALHOU (E0): com item fora da regra, a 0107 não devia criar a trava';
  end if;
  if exists (select * from ordens_servico_itens except select * from t1323_antes)
     or (select count(*) from ordens_servico_itens) <> (select count(*) from t1323_antes) then
    raise exception 'FALHOU (E0): a 0107 mudou item antigo';
  end if;
end $$;

do $$
declare
  o_a   uuid := '13231111-0000-0000-0000-00000000000a';
  os    uuid := '13234444-0000-0000-0000-000000000004';
  velho uuid := '13236666-0000-0000-0000-000000000004';
  linha record;
  t     record;
begin
  -- A conferência "item zerado" (0101) também pegaria este item; liberada, só
  -- sobra a trava desta migration, que não se libera.
  insert into liberacoes (ordem_id, regra, motivo, operador_id) values (os, 'item_zerado', 'teste #1323', o_a);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_a::text, true);

  t := pg_temp.t1323_tentar(format('insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto, desconto_motivo)
    values (%L, ''servico'', ''Novo'', 1, 10, 10.01, ''teste'')', os));
  if t.codigo is distinct from '23514' then
    raise exception 'FALHOU (E1): sem a trava da 0060, o gatilho tem que segurar o item novo (veio %: %)', t.codigo, t.mensagem;
  end if;

  t := pg_temp.t1323_tentar(format('select editar_item_ordem(%L, ''{"desconto": 200.01, "desconto_motivo": "teste"}'', %L)',
    '13236666-0000-0000-0000-000000000014', o_a));
  if t.codigo is distinct from '23514' then
    raise exception 'FALHOU (E1b): sem a trava da 0060, editar acima do item devia ser recusado (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1323_tentar(format('update ordens_servico_itens set desconto = 200.01, desconto_motivo = ''teste'' where id = %L',
    '13236666-0000-0000-0000-000000000014'));
  if t.codigo is distinct from '23514' then
    raise exception 'FALHOU (E1c): sem a trava da 0060, o update direto acima do item também (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- O faturar, pelos três caminhos.
  t := pg_temp.t1323_tentar(format('select faturar_ordem(%L, ''[{"forma":"pix","valor":150,"parcelas":1}]'', null, 150, current_date, ''Pix'', null)', os));
  if t.mensagem is distinct from 'O item "Pneu antigo" está com desconto maior que o valor dele. Abra a OS e corrija o item antes de faturar.' then
    raise exception 'FALHOU (E2): faturar_ordem devia travar no item antigo (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1323_tentar(format('select marcar_ordem_faturada(%L, ''Pix'', 1, 150, %L)', os, o_a));
  if t.codigo is distinct from '42501' then
    raise exception 'FALHOU (E3): marcar_ordem_faturada (fechada pra API na 0116) devia recusar (veio %: %)', t.codigo, t.mensagem;
  end if;
  t := pg_temp.t1323_tentar(format('update ordens_servico set status = ''faturada'' where id = %L', os));
  if t.mensagem is null or t.mensagem not like 'O item "Pneu antigo"%' then
    raise exception 'FALHOU (E4): o update direto devia travar (veio %: %)', t.codigo, t.mensagem;
  end if;

  -- Mexer no que não é valor não esbarra no desconto antigo (juntar peças,
  -- ligar a peça avulsa ao cadastro), nem na OS aberta nem na faturada.
  update ordens_servico_itens set peca_id = '13235555-0000-0000-0000-000000000001'
   where id = velho;
  -- na faturada, pelo caminho do programa: direto na tabela a 0116 recusa (#1325)
  perform cadastrar_peca_do_item('13236666-0000-0000-0000-000000000005', '13235555-0000-0000-0000-000000000001', o_a);
  if (select count(*) from ordens_servico_itens
       where peca_id = '13235555-0000-0000-0000-000000000001' and desconto = 150 and desconto_por is null) <> 2 then
    raise exception 'FALHOU (E5): ligar a peça ao cadastro mudou (ou recusou) o item antigo';
  end if;

  -- Corrigiu o item: fatura.
  perform editar_item_ordem(velho, '{"desconto": 20, "desconto_motivo": "acerto do cadastro"}'::jsonb, o_a);
  perform faturar_ordem(os, '[{"forma":"pix","valor":280,"parcelas":1}]'::jsonb, null, 280, current_date, 'Pix', null);
  if (select status from ordens_servico where id = os) <> 'faturada' then
    raise exception 'FALHOU (E6): com o item corrigido a OS devia faturar';
  end if;
  select * into linha from ordens_servico_itens where id = '13236666-0000-0000-0000-000000000005';
  if linha.desconto <> 150 or linha.desconto_motivo is not null then
    raise exception 'FALHOU (E7): o item da OS faturada devia ficar como estava (%)', linha;
  end if;
end $$;

-- ===================================================================
-- Parte 4: a correção da OS faturada, o SQL sem login e o operador apagado
-- ===================================================================

do $$
declare
  o_a     uuid := '13231111-0000-0000-0000-00000000000a';
  gerente uuid := '13231111-0000-0000-0000-00000000000c';
  os      uuid := '13234444-0000-0000-0000-000000000006';
  fica    uuid;
  linha   record;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_a::text, true);
  perform adicionar_itens_ordem(os, '[{"tipo": "servico", "descricao": "Fica", "quantidade": 1, "preco_unitario": 100,
    "desconto": 10, "desconto_motivo": "cliente antigo"}]'::jsonb, o_a);
  select id into fica from ordens_servico_itens where ordem_servico_id = os;
  perform faturar_ordem(os, '[{"forma":"pix","valor":90,"parcelas":1}]'::jsonb, null, 90, current_date, 'Pix', null);

  -- "Manter o total": o item que fica não muda; o novo entra com desconto e sem
  -- motivo próprio (a janela de corrigir não tem o campo). Total 90 + 0 = 90.
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  perform corrigir_os_faturada(os, jsonb_build_array(
      jsonb_build_object('id', fica, 'tipo', 'servico', 'descricao', 'Fica', 'quantidade', 1, 'preco_unitario', 100, 'desconto', 10),
      jsonb_build_object('tipo', 'servico', 'descricao', 'Entrou', 'quantidade', 1, 'preco_unitario', 40, 'desconto', 40)),
    'faltou lançar', (now() at time zone 'UTC')::date, 90, null, null, null, gen_random_uuid(), false, gerente);
  select * into linha from ordens_servico_itens where id = fica;
  if linha.desconto_motivo is distinct from 'cliente antigo' or linha.desconto_por is distinct from o_a then
    raise exception 'FALHOU (F1): corrigir a OS faturada mexeu no desconto que não mudou (%)', linha;
  end if;
  select * into linha from ordens_servico_itens where ordem_servico_id = os and id <> fica;
  if linha.desconto_motivo is null or linha.desconto_motivo not like 'Correção depois de faturada%'
     or linha.desconto_por is distinct from gerente then
    raise exception 'FALHOU (F2): o desconto que entrou na correção devia apontar pro histórico, com o gerente (%)', linha;
  end if;

  -- Mudou o desconto do que fica: o motivo velho não serve mais.
  perform corrigir_os_faturada(os, (select jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo, 'descricao', descricao,
        'quantidade', quantidade, 'preco_unitario', preco_unitario + case when id = fica then 5 else 0 end,
        'desconto', desconto + case when id = fica then 5 else 0 end))
      from ordens_servico_itens where ordem_servico_id = os),
    'preço errado', (now() at time zone 'UTC')::date, 90, null, null, null, gen_random_uuid(), false, gerente);
  select * into linha from ordens_servico_itens where id = fica;
  if linha.desconto <> 15 or linha.desconto_motivo not like 'Correção depois de faturada%'
     or linha.desconto_por is distinct from gerente then
    raise exception 'FALHOU (F3): desconto mudado na correção devia trocar motivo e autor (%)', linha;
  end if;
end $$;

-- A OS faturada de antes da 0107: desconto sem motivo. O gerente corrige só a
-- quantidade e o preço (total igual), e o motivo não é cobrado.
do $$
declare
  o_a     uuid := '13231111-0000-0000-0000-00000000000a';
  gerente uuid := '13231111-0000-0000-0000-00000000000c';
  os      uuid := '13234444-0000-0000-0000-000000000007';
  velho   uuid := '13236666-0000-0000-0000-000000000007';
  linha   record;
  t       record;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  insert into ordens_servico_itens (id, ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto)
    values (velho, os, 'servico', 'Antigo', 1, 100, 10);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_a::text, true);
  perform faturar_ordem(os, '[{"forma":"pix","valor":90,"parcelas":1}]'::jsonb, null, 90, current_date, 'Pix', null);

  -- Quem não é gerente não ganha a frase da correção escrevendo direto na tabela.
  t := pg_temp.t1323_tentar(format('insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto)
    values (%L, ''servico'', ''Por fora'', 1, 10, 5)', os));
  if t.mensagem is null or t.mensagem not like 'Esta OS já foi faturada%' then
    raise exception 'FALHOU (F4): item direto na OS faturada, sem motivo e sem ser gerente, devia ser recusado (veio %: %)', t.codigo, t.mensagem;
  end if;

  perform set_config('request.jwt.claim.sub', gerente::text, true);
  perform corrigir_os_faturada(os, jsonb_build_array(
      jsonb_build_object('id', velho, 'tipo', 'servico', 'descricao', 'Antigo', 'quantidade', 2, 'preco_unitario', 50, 'desconto', 10)),
    'quantidade errada', (now() at time zone 'UTC')::date, 90, null, null, null, gen_random_uuid(), false, gerente);
  select * into linha from ordens_servico_itens where id = velho;
  if linha.quantidade <> 2 or linha.desconto <> 10 or linha.desconto_motivo is not null then
    raise exception 'FALHOU (F5): a correção do item antigo sem motivo devia passar e deixar o desconto como estava (%)', linha;
  end if;
end $$;

do $$
declare
  o_b   uuid := '13231111-0000-0000-0000-00000000000b';
  linha record;
begin
  -- G. Sem login (SQL Editor, dados de exemplo): o motivo não é exigido.
  perform set_config('request.jwt.claim.sub', '', true);
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto)
    values ('13234444-0000-0000-0000-000000000001', 'servico', 'Exemplo', 1, 50, 5);

  -- H. Apagar o operador que deu desconto: passa, e o nome continua.
  delete from operador_lojas where operador_id = o_b;
  update ordens_servico set atualizado_por_id = null where atualizado_por_id = o_b;
  delete from operadores where id = o_b;
  select * into linha from ordens_servico_itens where ordem_servico_id = '13234444-0000-0000-0000-000000000003';
  if linha.desconto_por is not null or linha.desconto_por_nome is distinct from 'Operador Exemplo Dois' then
    raise exception 'FALHOU (H1): apagado o operador, sobra só o nome (%)', linha;
  end if;

end $$;

-- ===================================================================
-- P. A ponte da 0108: o programa que não tem o campo do motivo
-- ===================================================================
do $$
declare
  o_a     uuid := '13231111-0000-0000-0000-00000000000a';
  gerente uuid := '13231111-0000-0000-0000-00000000000c';
  os      uuid := '13234444-0000-0000-0000-000000000001';
  item    uuid;
  item2   uuid;
  p       record;
  linha   record;
  t       record;
  n       int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_a::text, true);

  -- P1. A chave nem vem: entra, sem motivo inventado, com o autor do login.
  perform adicionar_itens_ordem(os, '[{"tipo": "servico", "descricao": "Do velho", "quantidade": 1,
    "preco_unitario": 100, "desconto": 10}]'::jsonb, gerente);
  select * into linha from ordens_servico_itens where ordem_servico_id = os and descricao = 'Do velho';
  item := linha.id;
  if linha.desconto <> 10 or linha.desconto_motivo is not null or linha.desconto_por is distinct from o_a then
    raise exception 'FALHOU (P1): o desconto do programa antigo devia entrar como veio (%)', linha;
  end if;
  -- P2. O balconista não lê nem mexe na fila.
  select count(*) into n from descontos_sem_motivo;
  t := pg_temp.t1323_tentar(format('insert into descontos_sem_motivo (item_id, ordem_servico_id, loja_id, desconto)
    select %L, id, loja_id, 1 from ordens_servico where id = %L', gen_random_uuid(), os));
  update descontos_sem_motivo set operador_id = gerente;
  delete from descontos_sem_motivo;
  if n <> 0 or t.codigo is distinct from '42501' then
    raise exception 'FALHOU (P2): a fila tem porta pra quem não administra (% linhas, %)', n, t.codigo;
  end if;
  t := pg_temp.t1323_tentar(format('select resolver_desconto_sem_motivo(%L, ''eu mesmo'')', item));
  if t.codigo is distinct from '42501' then
    raise exception 'FALHOU (P2b): quem deu o desconto resolveu a própria pendência (%)', t.codigo;
  end if;

  -- P3. A pendência, vista pelo gerente. O operador que o pedido citou não vale.
  perform set_config('request.jwt.claim.sub', gerente::text, true);
  select * into p from descontos_sem_motivo where item_id = item;
  if p.operador_id is distinct from o_a or p.operador_nome is distinct from 'Operadora Exemplo'
     or p.desconto <> 10 or p.resolvido_em is not null then
    raise exception 'FALHOU (P3): a pendência devia nascer com o autor do login (%)', p;
  end if;

  -- P4. Mudar só o preço não troca quem deu; mudar o desconto, sim.
  perform editar_item_ordem(item, '{"preco_unitario": 110}'::jsonb, gerente);
  select * into p from descontos_sem_motivo where item_id = item;
  if p.operador_id is distinct from o_a then
    raise exception 'FALHOU (P4): mexer no preço trocou o autor da pendência (%)', p;
  end if;
  perform editar_item_ordem(item, '{"desconto": 12}'::jsonb, gerente);
  select * into p from descontos_sem_motivo where item_id = item;
  if p.operador_id is distinct from gerente or p.desconto <> 12 then
    raise exception 'FALHOU (P4b): o desconto novo devia levar o autor novo (%)', p;
  end if;

  -- P5. O programa novo põe o motivo: a pendência fecha sozinha.
  perform editar_item_ordem(item, '{"desconto": 12, "desconto_motivo": "cliente antigo"}'::jsonb, gerente);
  select * into p from descontos_sem_motivo where item_id = item;
  if p.resolvido_em is null or p.motivo is distinct from 'cliente antigo' then
    raise exception 'FALHOU (P5): o motivo no item devia fechar a pendência (%)', p;
  end if;
  -- P6. O programa antigo edita um item que JÁ tem motivo: o motivo fica.
  perform editar_item_ordem(item, '{"quantidade": 2, "descricao": "Do velho 2"}'::jsonb, gerente);
  select * into linha from ordens_servico_itens where id = item;
  if linha.desconto_motivo is distinct from 'cliente antigo' then
    raise exception 'FALHOU (P6): o programa antigo apagou o motivo que não enxerga (%)', linha;
  end if;

  -- P7. Pela fila: o motivo é gravado nela, e o item e o autor não mudam.
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto)
    values (os, 'servico', 'Pela tabela', 1, 50, 5) returning id into item2;
  t := pg_temp.t1323_tentar(format('select resolver_desconto_sem_motivo(%L, '' x '')', item2));
  if t.codigo is distinct from 'SKDES' then
    raise exception 'FALHOU (P7): motivo de 1 letra na fila devia ser recusado (%)', t.codigo;
  end if;
  perform resolver_desconto_sem_motivo(item2, 'acerto de balcão');
  select * into p from descontos_sem_motivo where item_id = item2;
  select * into linha from ordens_servico_itens where id = item2;
  if p.motivo is distinct from 'acerto de balcão' or p.resolvido_por is distinct from gerente
     or linha.desconto_motivo is not null or linha.desconto_por is distinct from gerente then
    raise exception 'FALHOU (P7b): resolver pela fila (% / %)', p, linha;
  end if;
  -- P8. Item apagado leva a pendência.
  delete from ordens_servico_itens where id = item2;
  if exists (select 1 from descontos_sem_motivo where item_id = item2) then
    raise exception 'FALHOU (P8): sobrou pendência de item apagado';
  end if;
end $$;

-- I. A 0107 num banco limpo que não tem a trava da 0060: ela é criada.
delete from ordens_servico_itens where id = '13236666-0000-0000-0000-000000000005';
\ir ../migrations/0107_desconto_motivo_e_autor.sql
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'ck_ordens_servico_itens_desconto' and convalidated) then
    raise exception 'FALHOU (I1): sem item fora da regra, a 0107 devia criar a trava da 0060';
  end if;
  raise notice 'TODAS AS CHECAGENS PASSARAM';
end $$;
