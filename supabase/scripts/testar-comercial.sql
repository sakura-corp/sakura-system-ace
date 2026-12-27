-- Sakura System — AutoCenter Edition
-- TESTE da migration 0122 (Leva 9 · onda 0 · 0.9, #1324): preço, desconto e
-- resposta do orçamento só com `os_comercial`. NÃO é migration, e NUNCA deve ser
-- rodado no Supabase de verdade.
--
-- A promessa:
--   • o mecânico (OS, sem a chave) põe item pelo preço do cadastro e sem desconto;
--     um centavo a mais ou a menos, ou desconto, é recusado, pelas funções E
--     direto na tabela; sem cadastro, só a R$ 0,00;
--   • cadastro que mudou de preço depois não trava a edição de quantidade;
--   • ele não diminui a quantidade de item com desconto (aumentar, manter, ou
--     diminuir item sem desconto, passa);
--   • ele não aprova, não recusa e não reabre, pela função nem por update direto;
--   • atendimento (com a chave) e administrador fazem tudo isso; o inativo, nada;
--   • peça cadastrada na hora por quem só tem OS nasce sem preço;
--   • ligar a peça digitada ao cadastro segue passando, e o preço dela fica;
--   • SQL direto (sem ser conta de API) não é barrado; a migration não muda dado.
--
-- Como rodar: `npm run test:sql -- testar-comercial`.

\ir ../migrations/0122_preco_e_orcamento_so_com_a_permissao.sql
-- A ordem das lojas: a 0123 (#1329) reescreve as policies de escrita por cima da 0122.
\ir ../migrations/0123_so_consulta_nao_grava.sql

-- Roda UM comando como conta de API e DESFAZ: 'ok', 'nada' (zero linha) ou a recusa.
create or replace function pg_temp.tenta(p_quem uuid, p_sql text) returns text
language plpgsql as $$
declare
  v_linhas bigint;
  v_res text;
begin
  begin
    perform set_config('request.jwt.claim.sub', p_quem::text, true);
    set local role authenticated;
    execute p_sql;
    get diagnostics v_linhas = row_count;
    v_res := case when v_linhas = 0 then 'nada' else 'ok' end;
    raise exception 'desfazer' using errcode = 'P9999';
  exception
    when sqlstate 'P9999' then null;
    when others then v_res := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return v_res;
end;
$$;

create or replace function pg_temp.espera(p_caso text, p_obtido text, p_padrao text) returns void
language plpgsql as $$
begin
  if p_obtido is null or p_obtido not like p_padrao then
    raise exception 'FALHOU (%): esperava "%", veio "%"', p_caso, p_padrao, p_obtido;
  end if;
end;
$$;

-- O item como o programa manda, pelos três caminhos.
create or replace function pg_temp.pela_funcao(p_os uuid, p_item jsonb) returns text language sql as $$
  select format('select adicionar_itens_ordem(%L, %L, auth.uid())', p_os, jsonb_build_array(p_item));
$$;
create or replace function pg_temp.direto(p_os uuid, p_item jsonb) returns text language sql as $$
  select format('insert into ordens_servico_itens (ordem_servico_id, tipo, peca_id, servico_id, descricao, quantidade, preco_unitario, desconto, desconto_motivo)
                 select %L, i.tipo, i.peca_id, i.servico_id, i.descricao, i.quantidade, i.preco_unitario, i.desconto, i.desconto_motivo
                   from jsonb_populate_record(null::ordens_servico_itens, %L) i', p_os, p_item);
$$;
create or replace function pg_temp.edita(p_item uuid, p_patch jsonb) returns text language sql as $$
  select format('select editar_item_ordem(%L, %L, auth.uid())', p_item, p_patch);
$$;

do $$
declare
  loja    uuid := '13240000-0000-0000-0000-00000000000a';
  loja_b  uuid := '13240000-0000-0000-0000-00000000000b';
  mec     uuid := '13241111-0000-0000-0000-000000000001';
  atend   uuid := '13241111-0000-0000-0000-000000000002';
  adm     uuid := '13241111-0000-0000-0000-000000000003';
  inat    uuid := '13241111-0000-0000-0000-000000000004';
  sem_os  uuid := '13241111-0000-0000-0000-000000000005';  -- a chave, sem o módulo OS
  cli     uuid := '13242222-0000-0000-0000-000000000001';
  carro   uuid := '13243333-0000-0000-0000-000000000001';
  peca    uuid := '13244444-0000-0000-0000-000000000001';  -- R$ 100
  cara    uuid := '13244444-0000-0000-0000-000000000002';  -- R$ 900
  semp    uuid := '13244444-0000-0000-0000-000000000003';  -- sem preço no cadastro
  igual   uuid := '13244444-0000-0000-0000-000000000004';  -- R$ 100, nunca usada em estoque
  serv    uuid := '13245555-0000-0000-0000-000000000001';  -- R$ 80
  os      uuid := '13246666-0000-0000-0000-000000000001';  -- em andamento
  orc     uuid := '13246666-0000-0000-0000-000000000002';  -- orçamento
  rec     uuid := '13246666-0000-0000-0000-000000000003';  -- recusado
  orc_b   uuid := '13246666-0000-0000-0000-000000000004';  -- orçamento da outra loja
  i_peca  uuid := '13247777-0000-0000-0000-000000000001';  -- R$ 90 (combinado), desconto 10
  i_avul  uuid := '13247777-0000-0000-0000-000000000002';  -- peça digitada, R$ 50
  i_serv  uuid := '13247777-0000-0000-0000-000000000003';  -- serviço a R$ 80, o do cadastro
  i_igual uuid := '13247777-0000-0000-0000-000000000004';
  negado  constant text := '42501 Você não tem a permissão "Preço, desconto e aprovar orçamento"%';
  menos   constant text := '42501 Você não tem a permissão "Preço, desconto e aprovar orçamento": não dá pra diminuir a quantidade de um item com desconto. Peça a alguém com essa permissão.';
  p jsonb; s jsonb; c record; v text; antes jsonb;
begin
  insert into lojas (id, nome, cidade, uf) values (loja, 'Loja (teste #1324)', 'Cidade', 'SP'), (loja_b, 'Loja B (teste #1324)', 'Cidade', 'SP');
  insert into depositos (loja_id, nome) select l, 'Principal' from unnest(array[loja, loja_b]) l
   where not exists (select 1 from depositos d where d.loja_id = l);
  insert into auth.users (id) select unnest(array[mec, atend, adm, inat, sem_os]);
  insert into operadores (id, usuario, nome, admin, permissoes, permissoes_finas, ativo) values
    (mec,    't1324_mec',   'Mecânico',    false, array['painel','ordens_servico'], '{}', true),
    (atend,  't1324_atend', 'Atendimento', false, array['painel','ordens_servico'], array['os_comercial'], true),
    (adm,    't1324_adm',   'Admin',       true,  array['painel'], '{}', true),
    (inat,   't1324_inat',  'Inativo',     false, array['painel','ordens_servico'], array['os_comercial'], false),
    (sem_os, 't1324_sem',   'Sem OS',      false, array['painel','caixa'], array['os_comercial'], true);
  insert into operador_lojas (operador_id, loja_id) select unnest(array[mec, atend, adm, inat, sem_os]), loja;
  insert into clientes (id, nome) values (cli, 'Cliente (teste #1324)');
  insert into veiculos (id, cliente_id, placa) values (carro, cli, 'TST1D24');
  insert into pecas (id, descricao, preco_venda) values
    (peca, 'Pastilha', 100), (cara, 'Amortecedor', 900), (semp, 'Sem preço', null), (igual, 'Pastilha repetida', 100);
  insert into servicos (id, descricao, preco_padrao) values (serv, 'Alinhamento', 80);
  insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status, recusado_em) values
    (os, loja, cli, carro, 1000, 'em_andamento', null), (orc, loja, cli, carro, 1000, 'orcamento', null),
    (rec, loja, cli, carro, 1000, 'recusado', now()), (orc_b, loja_b, cli, carro, 1000, 'orcamento', null);
  insert into ordens_servico_itens (id, ordem_servico_id, tipo, peca_id, servico_id, descricao, quantidade, preco_unitario, desconto, desconto_motivo) values
    (i_peca, os, 'peca', peca, null, 'Pastilha', 2, 90, 10, 'cliente antigo'),
    (i_avul, os, 'peca', null, null, 'Mangueira digitada', 1, 50, 0, null),
    (i_serv, os, 'servico', null, serv, 'Alinhamento', 1, 80, 0, null),
    (i_igual, os, 'peca', igual, null, 'Pastilha repetida', 1, 70, 0, null);

  p := jsonb_build_object('tipo', 'peca', 'peca_id', peca, 'descricao', 'Pastilha', 'quantidade', 1, 'preco_unitario', 100, 'desconto', 0);
  s := jsonb_build_object('tipo', 'servico', 'servico_id', serv, 'descricao', 'Alinhamento', 'quantidade', 1, 'preco_unitario', 80, 'desconto', 0);

  -- ---- A. item novo: o mesmo resultado pela função, direto na tabela e na OS nova -------------
  for c in
    select * from (values
      ('peça pelo preço do cadastro',  p,                                                       true),
      ('peça R$ 0,01 a mais',          p || '{"preco_unitario":100.01}',                        false),
      ('peça R$ 0,01 a menos',         p || '{"preco_unitario":99.99}',                         false),
      ('peça com desconto',            p || '{"desconto":0.01,"desconto_motivo":"combinado"}',  false),
      ('serviço pelo preço do cadastro', s,                                                     true),
      ('serviço R$ 0,01 a mais',       s || '{"preco_unitario":80.01}',                         false),
      ('serviço com desconto',         s || '{"desconto":5,"desconto_motivo":"combinado"}',     false),
      ('cadastro sem preço, a zero',   p || jsonb_build_object('peca_id', semp, 'preco_unitario', 0), true),
      ('cadastro sem preço, com valor', p || jsonb_build_object('peca_id', semp, 'preco_unitario', 10), false),
      ('peça digitada a zero',         p || '{"peca_id":null,"preco_unitario":0}',              true),
      ('peça digitada com valor',      p || '{"peca_id":null}',                                 false),
      ('serviço digitado a zero',      s || '{"servico_id":null,"preco_unitario":0}',           true),
      ('serviço digitado com valor',   s || '{"servico_id":null}',                              false),
      ('serviço com a peça de carona', s || jsonb_build_object('peca_id', cara, 'preco_unitario', 900), false)
    ) as t (nome, item, passa)
  loop
    foreach v in array array['função', 'direto', 'OS nova'] loop
      declare
        comando text := case v
          when 'função' then pg_temp.pela_funcao(os, c.item)
          when 'direto' then pg_temp.direto(os, c.item)
          else format('select criar_ordem(%L, %L)',
                 jsonb_build_object('id', gen_random_uuid(), 'loja_id', loja, 'cliente_id', cli, 'status', 'orcamento'),
                 jsonb_build_array(c.item)) end;
      begin
        perform pg_temp.espera(format('A mecânico, %s, %s', c.nome, v), pg_temp.tenta(mec, comando),
                               case when c.passa then 'ok' else negado end);
        perform pg_temp.espera(format('A atendimento, %s, %s', c.nome, v), pg_temp.tenta(atend, comando), 'ok');
        perform pg_temp.espera(format('A admin, %s, %s', c.nome, v), pg_temp.tenta(adm, comando), 'ok');
      end;
    end loop;
  end loop;
  -- a frase não entrega o preço do cadastro
  if pg_temp.tenta(mec, pg_temp.pela_funcao(os, p || '{"preco_unitario":1}')) like '%100%' then
    raise exception 'FALHOU (A frase): a recusa diz o preço do cadastro';
  end if;

  -- ---- B. editar ------------------------------------------------------------------------------
  -- O cadastro subiu depois de o item entrar: só a quantidade muda, e passa.
  update pecas set preco_venda = 130 where id = peca;
  update servicos set preco_padrao = 95 where id = serv;
  for c in
    select * from (values
      ('só a quantidade, com o patch inteiro da tela', i_peca, '{"tipo":"peca","quantidade":3,"preco_unitario":90,"desconto":10,"desconto_motivo":"cliente antigo"}'::jsonb
                                                                || jsonb_build_object('peca_id', peca), true),
      ('só a quantidade do serviço',     i_serv, '{"quantidade":2}', true),
      ('só a descrição',                 i_avul, '{"descricao":"Mangueira do radiador"}', true),
      ('tira o desconto',                i_peca, '{"desconto":0}', true),
      ('troca o preço pelo do cadastro', i_peca, '{"preco_unitario":130,"desconto":0}', true),
      ('troca só o preço, desconto fica', i_peca, '{"preco_unitario":130}', true),
      ('preço R$ 0,01 acima do cadastro', i_peca, '{"preco_unitario":130.01}', false),
      ('preço antigo do cadastro',       i_serv, '{"preco_unitario":79.99}', false),
      ('aumenta o desconto',             i_peca, '{"desconto":10.01}', false),
      ('diminui o desconto',             i_peca, '{"desconto":9}', false),
      ('põe desconto',                   i_serv, '{"desconto":1,"desconto_motivo":"combinado"}', false),
      ('vira outra peça, mesmo preço',   i_peca, jsonb_build_object('peca_id', cara, 'desconto', 0), false),
      ('vira outra peça, preço dela',    i_peca, jsonb_build_object('peca_id', cara, 'preco_unitario', 900, 'desconto', 0), true),
      ('vira outra peça com o desconto', i_peca, jsonb_build_object('peca_id', cara, 'preco_unitario', 900), false),
      ('digitada vira peça cara',        i_avul, jsonb_build_object('peca_id', cara), false),
      ('do cadastro vira digitada',      i_igual, '{"peca_id":null}', false),
      ('peça vira serviço',              i_avul, jsonb_build_object('tipo', 'servico', 'servico_id', serv), false),
      ('peça vira serviço, preço dele',  i_avul, jsonb_build_object('tipo', 'servico', 'servico_id', serv, 'preco_unitario', 95), true),
      ('digitada muda de preço',         i_avul, '{"preco_unitario":51}', false),
      -- diminuir a quantidade com o desconto de outra pessoa (decisão da dona, 25/12/2026)
      ('diminui com desconto',           i_peca, '{"quantidade":1}', false),
      ('diminui com desconto, com o patch inteiro da tela', i_peca, '{"tipo":"peca","quantidade":1.99,"preco_unitario":90,"desconto":10,"desconto_motivo":"cliente antigo"}'::jsonb
                                                                || jsonb_build_object('peca_id', peca), false),
      ('mantém com desconto',            i_peca, '{"quantidade":2}', true),
      ('aumenta com desconto',           i_peca, '{"quantidade":2.01}', true),
      ('diminui e tira o desconto',      i_peca, '{"quantidade":1,"desconto":0}', true),
      ('diminui sem desconto, e o cadastro subiu', i_serv, '{"quantidade":0.5}', true)
    ) as t (nome, item, patch, passa)
  loop
    perform pg_temp.espera('B mecânico, ' || c.nome, pg_temp.tenta(mec, pg_temp.edita(c.item, c.patch)),
                           case when c.passa then 'ok' else negado end);
    perform pg_temp.espera('B atendimento, ' || c.nome, pg_temp.tenta(atend, pg_temp.edita(c.item, c.patch)), 'ok');
    perform pg_temp.espera('B admin, ' || c.nome, pg_temp.tenta(adm, pg_temp.edita(c.item, c.patch)), 'ok');
  end loop;
  -- o motivo do desconto de outra pessoa não se troca; o que faltava se preenche
  perform pg_temp.espera('B motivo alheio', pg_temp.tenta(mec, format('update ordens_servico_itens set desconto_motivo = ''inventado'' where id = %L', i_peca)), negado);
  perform pg_temp.espera('B motivo, atendimento', pg_temp.tenta(atend, format('update ordens_servico_itens set desconto_motivo = ''inventado'' where id = %L', i_peca)), 'ok');
  begin
    update ordens_servico_itens set desconto_motivo = null where id = i_peca;
    perform pg_temp.espera('B motivo que faltava', pg_temp.tenta(mec, pg_temp.edita(i_peca, '{"quantidade":3,"desconto_motivo":"cliente antigo"}')), 'ok');
    raise exception 'desfazer' using errcode = 'P9999';
  exception when sqlstate 'P9999' then null;
  end;
  -- os mesmos atalhos, direto na tabela
  perform pg_temp.espera('B direto preço', pg_temp.tenta(mec, format('update ordens_servico_itens set preco_unitario = 1 where id = %L', i_peca)), negado);
  perform pg_temp.espera('B direto desconto', pg_temp.tenta(mec, format('update ordens_servico_itens set desconto = 20 where id = %L', i_peca)), negado);
  perform pg_temp.espera('B direto peça', pg_temp.tenta(mec, format('update ordens_servico_itens set peca_id = %L where id = %L', cara, i_avul)), negado);
  perform pg_temp.espera('B direto servico_id', pg_temp.tenta(mec, format('update ordens_servico_itens set servico_id = null where id = %L', i_serv)), negado);
  perform pg_temp.espera('B direto tipo', pg_temp.tenta(mec, format('update ordens_servico_itens set tipo = ''servico'' where id = %L', i_avul)), negado);
  perform pg_temp.espera('B direto outra OS', pg_temp.tenta(mec, format('update ordens_servico_itens set ordem_servico_id = %L where id = %L', orc, i_avul)), negado);
  perform pg_temp.espera('B direto quantidade', pg_temp.tenta(mec, format('update ordens_servico_itens set quantidade = 5 where id = %L', i_peca)), 'ok');
  for c in
    select * from (values
      ('diminui com desconto', i_peca, 1,   false),
      ('mantém com desconto',  i_peca, 2,   true),
      ('diminui sem desconto', i_serv, 0.5, true)
    ) as t (nome, item, quantidade, passa)
  loop
    v := format('update ordens_servico_itens set quantidade = %s where id = %L', c.quantidade, c.item);
    perform pg_temp.espera('B direto, mecânico, ' || c.nome, pg_temp.tenta(mec, v), case when c.passa then 'ok' else menos end);
    perform pg_temp.espera('B direto, atendimento, ' || c.nome, pg_temp.tenta(atend, v), 'ok');
    perform pg_temp.espera('B direto, admin, ' || c.nome, pg_temp.tenta(adm, v), 'ok');
  end loop;
  perform pg_temp.espera('B a frase de diminuir', pg_temp.tenta(mec, pg_temp.edita(i_peca, '{"quantidade":1}')), menos);

  -- ---- C. o vizinho: ligar a peça digitada ao cadastro -------------------------------------------
  perform pg_temp.espera('C ligar peça digitada', pg_temp.tenta(mec, format('select cadastrar_peca_do_item(%L, %L, %L)', i_avul, cara, mec)), 'ok');
  begin
    perform set_config('request.jwt.claim.sub', mec::text, true);
    set local role authenticated;
    if not cadastrar_peca_do_item(i_avul, cara, mec) then raise exception 'não ligou'; end if;
    reset role;
    perform pg_temp.espera('C ligada mantém o preço',
      (select peca_id::text || ' ' || preco_unitario from ordens_servico_itens where id = i_avul), cara || ' 50.00');
    raise exception 'desfazer' using errcode = 'P9999';
  exception when sqlstate 'P9999' then null;
  end;
  perform set_config('request.jwt.claim.sub', '', true);

  -- peça cadastrada na hora: a de quem só tem OS nasce sem preço (não dá pra criar
  -- uma de R$ 1 e lançar "pelo cadastro"); a de quem tem a chave, com o preço
  declare
    quem uuid; nova uuid; preco numeric; n int := 0;
  begin
    foreach quem in array array[mec, atend, adm] loop
      n := n + 1;
      perform set_config('request.jwt.claim.sub', quem::text, true);
      set local role authenticated;
      nova := cadastrar_peca_rapida(jsonb_build_object('descricao', 'Peça na hora ' || n, 'preco_venda', 1));
      reset role;
      perform set_config('request.jwt.claim.sub', '', true);
      select preco_venda into preco from pecas where id = nova;
      if nova is null or preco is distinct from (case when quem = mec then null else 1 end) then
        raise exception 'FALHOU (C peça na hora, %): peça %, preço %', n, nova, preco;
      end if;
      if quem = mec then
        perform pg_temp.espera('C lança a própria peça com preço',
          pg_temp.tenta(mec, pg_temp.pela_funcao(os, p || jsonb_build_object('peca_id', nova, 'preco_unitario', 1))), negado);
      end if;
    end loop;
  end;

  -- ---- D. aprovar, recusar e reabrir --------------------------------------------------------------
  for c in
    select * from (values
      ('aprovar pela função',  format('select aprovar_orcamento(%L, ''Cliente'', auth.uid())', orc), negado || 'aprovar%'),
      ('aprovar direto',       format('update ordens_servico set status = ''em_andamento'' where id = %L', orc), negado || 'aprovar%'),
      ('recusar pela função',  format('select recusar_orcamento(%L, ''preco'', auth.uid())', orc), negado || 'recusar%'),
      ('recusar direto (programa anterior)', format('update ordens_servico set status = ''recusado'', motivo_recusa = ''preco'', recusado_em = now() where id = %L', orc), '42501%row-level security%'),
      ('reabrir pela função',  format('select reabrir_orcamento(%L, ''cliente voltou'', current_date + 7, auth.uid())', rec), negado || 'reabrir%')
    ) as t (nome, comando, recusa)
  loop
    perform pg_temp.espera('D mecânico, ' || c.nome, pg_temp.tenta(mec, c.comando), c.recusa);
    perform pg_temp.espera('D atendimento, ' || c.nome, pg_temp.tenta(atend, c.comando), 'ok');
    perform pg_temp.espera('D admin, ' || c.nome, pg_temp.tenta(adm, c.comando), 'ok');
    v := pg_temp.tenta(inat, c.comando);
    if v = 'ok' and c.nome <> 'aprovar pela função' then raise exception 'FALHOU (D inativo, %): passou', c.nome; end if;
  end loop;
  -- nascer recusada
  v := format('insert into ordens_servico (loja_id, cliente_id, status) values (%L, %L, ''recusado'')', loja, cli);
  perform pg_temp.espera('D mecânico, nasce recusada', pg_temp.tenta(mec, v), '42501%row-level security%');
  perform pg_temp.espera('D atendimento, nasce recusada', pg_temp.tenta(atend, v), 'ok');
  -- o que não é resposta continua com o mecânico
  perform pg_temp.espera('D mecânico muda a observação', pg_temp.tenta(mec, format('update ordens_servico set descricao_problema = ''barulho'' where id = %L', orc)), 'ok');
  perform pg_temp.espera('D mecânico encerra a OS', pg_temp.tenta(mec, format('update ordens_servico set status = ''concluida'' where id = %L', os)), 'ok');

  -- ---- E. a recusa grava, e a segunda não acha orçamento ----------------------------------------
  perform set_config('request.jwt.claim.sub', atend::text, true);
  set local role authenticated;
  if recusar_orcamento(orc_b, null, atend) then raise exception 'FALHOU (E1): recusou orçamento de outra loja'; end if;
  if recusar_orcamento(os, null, atend) then raise exception 'FALHOU (E2): recusou o que já é OS'; end if;
  if not recusar_orcamento(orc, 'prazo', adm) then raise exception 'FALHOU (E3): não recusou'; end if;
  if recusar_orcamento(orc, 'preco', atend) then raise exception 'FALHOU (E4): recusou duas vezes'; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  if not exists (select 1 from ordens_servico where id = orc and status = 'recusado' and motivo_recusa = 'prazo'
                   and recusado_em is not null and atualizado_por_id = atend) then
    raise exception 'FALHOU (E5): a recusa não gravou motivo, hora e quem';
  end if;
  if (select status from ordens_servico where id = orc_b) <> 'orcamento' then
    raise exception 'FALHOU (E6): mexeu na outra loja';
  end if;
  -- a chave sozinha, sem o módulo OS, não abre nada
  perform set_config('request.jwt.claim.sub', sem_os::text, true);
  set local role authenticated;
  if recusar_orcamento(rec, null, sem_os) then raise exception 'FALHOU (E7)'; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ---- F. SQL direto livre; a migration não deu permissão a ninguém -------------------------------
  update ordens_servico_itens set preco_unitario = 7, desconto = 1, desconto_motivo = 'ajuste' where id = i_serv;
  update ordens_servico set status = 'em_andamento' where id = orc_b;
  if (select permissoes_finas from operadores where id = mec) <> '{}' then
    raise exception 'FALHOU (F1): o mecânico ganhou permissão';
  end if;
  if has_function_privilege('anon', 'recusar_orcamento(uuid, text, uuid)', 'execute') then
    raise exception 'FALHOU (F2): recusar_orcamento aberta sem login';
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
