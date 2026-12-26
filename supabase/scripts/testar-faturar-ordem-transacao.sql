-- Sakura System — AutoCenter Edition
-- TESTE da migration 0106 (Leva 9 · onda 0 · 0.5, #1320): `faturar_ordem`
-- fatura a OS, lança o Caixa (com a taxa da maquininha) ou a conta a receber
-- TUDO NUMA TRANSAÇÃO. NÃO é migration, e NUNCA deve ser rodado no Supabase de
-- verdade — grava e apaga dado de teste, e abre ligações de volta pro próprio
-- banco (dblink) pra simular dois computadores ao mesmo tempo.
--
-- A promessa, em seis partes:
--   1. PARIDADE: os casos de `supabase/scripts/casos-faturamento.json` (o mesmo
--      arquivo que o vitest `faturamento.paridadeSql.test.ts` confere contra a
--      conta do programa) dão exatamente o `esperado` do arquivo: valor cobrado,
--      Caixa por forma, taxa, líquido, datas e valores do cartão, conta a
--      receber. Pagamento dividido em 2 e 3 formas fecha o centavo; o centavo
--      que sobra do cartão vai pras últimas parcelas.
--   2. TUDO OU NADA: com a rede (aqui, um gatilho) falhando no MEIO do
--      lançamento do Caixa, a OS NÃO fica faturada e não sobra Caixa nem taxa.
--   3. RECUSAS: o total da tela velho (SK803), a soma das formas que não bate,
--      forma desconhecida, OS já faturada, e quem não tem a OS — e nada é gravado.
--   4. DOIS BALCÕES: dois computadores faturando a MESMA OS ao mesmo tempo: um
--      passa, o outro recebe "já foi faturada" (a trava `for update`).
--   5. A TRAVA DAS CONFERÊNCIAS (0101) vale aqui também: OS sem veículo, sem km
--      ou com item de R$ 0,00 é recusada (SK108) sem gravar NADA, nem Caixa nem
--      conta a receber; liberada, fatura; a km sobe pro veículo.
--   6. IGUAL AO ANTES: a OS que teve item trocado fica gravada igual à que a
--      `marcar_ordem_faturada` (0086) gravava, e a correção depois de faturada
--      (0092/0099) funciona em cima dela.
--
-- Como rodar, DA RAIZ do repositório: `npm run test:sql -- testar-faturar-ordem-transacao`
-- (lê o JSON por caminho a partir da raiz). Precisa de dblink. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

create extension if not exists dblink;

\set casos `cat supabase/scripts/casos-faturamento.json`
select set_config('t104.casos', :'casos', false) as _ \gset

-- ===================================================================
-- Preparo
-- ===================================================================
do $$
declare
  loja_a  uuid := '10400000-0000-0000-0000-00000000000a';
  o_os    uuid := '10401111-0000-0000-0000-000000000001';  -- só OS
  o_caixa uuid := '10401111-0000-0000-0000-000000000002';  -- só Caixa
  o_lib   uuid := '10401111-0000-0000-0000-000000000003';  -- OS + liberar_conferencia
  o_adm   uuid := '10401111-0000-0000-0000-000000000004';  -- gerente (corrige OS faturada)
  cliente uuid := '10402222-0000-0000-0000-000000000001';
  carro   uuid := '10403333-0000-0000-0000-000000000001';
begin
  insert into lojas (id, nome, cidade, uf) values (loja_a, 'Loja A (teste 0.5)', 'Araraquara', 'SP')
    on conflict (id) do nothing;
  insert into auth.users (id) values (o_os), (o_caixa), (o_lib), (o_adm) on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_os,    't104_os',    'Só OS',    false, array['painel','ordens_servico','os_faturar'], true),
    (o_caixa, 't104_caixa', 'Só Caixa', false, array['painel','caixa'], true),
    (o_lib,   't104_lib',   'Quem libera', false, array['painel','ordens_servico','os_faturar','liberar_conferencia'], true),
    (o_adm,   't104_adm',   'Gerente',  true,  array['painel'], true)
    on conflict (id) do nothing;
  -- "Preço, desconto e aprovar orçamento" (0122, #1324): a 0105 deu a chave a quem já tinha OS.
  update operadores set permissoes_finas = array_append(permissoes_finas, 'os_comercial')
   where 'ordens_servico' = any (permissoes) and not admin;
  insert into operador_lojas (operador_id, loja_id) values
    (o_os, loja_a), (o_caixa, loja_a), (o_lib, loja_a), (o_adm, loja_a)
    on conflict do nothing;
  insert into clientes (id, nome, tipo_pessoa) values (cliente, 'Cliente Teste Pipa', 'fisica')
    on conflict (id) do nothing;
  insert into veiculos (id, cliente_id, placa, km_atual) values (carro, cliente, 'TST1D20', 1000)
    on conflict (id) do nothing;
end;
$$;

-- Uma OS em andamento com um item só, do valor do total. Tem veículo e km: sem
-- eles a trava das conferências (0101) recusa o faturar (a Parte 5 prova).
create function pg_temp.t104_os(p_total numeric)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  insert into ordens_servico (loja_id, cliente_id, veiculo_id, km_entrada, status)
    values ('10400000-0000-0000-0000-00000000000a', '10402222-0000-0000-0000-000000000001',
            '10403333-0000-0000-0000-000000000001', 1000, 'em_andamento')
    returning id into v;
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario)
    values (v, 'servico', 'Serviço de teste', 1, p_total);
  return v;
end;
$$;

-- A liberação de uma conferência, como "Liberar mesmo assim" grava.
create function pg_temp.t104_liberar(p_ordem uuid, p_regra text)
returns void
language sql
as $$
  insert into liberacoes (ordem_id, regra, motivo, operador_id)
    values (p_ordem, p_regra, 'cortesia', '10401111-0000-0000-0000-000000000003');
$$;

-- ===================================================================
-- Parte 1: paridade com o arquivo de casos
-- ===================================================================
do $$
declare
  loja_a  uuid := '10400000-0000-0000-0000-00000000000a';
  o_os    uuid := '10401111-0000-0000-0000-000000000001';
  caso    jsonb;
  os      uuid;
  ret     jsonb;
  obtido  jsonb;
  taxa    jsonb;
  quantos int := 0;
begin
  -- quem não está logado não chama
  if has_function_privilege('anon', 'faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid)', 'execute')
     or has_function_privilege('public', 'faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid)', 'execute') then
    raise exception 'FALHOU (P0): faturar_ordem é só pra quem está logado (authenticated)';
  end if;

  for caso in select * from jsonb_array_elements(current_setting('t104.casos')::jsonb -> 'casos') loop
    quantos := quantos + 1;
    delete from configuracoes_juros_parcelas where loja_id = loja_a;
    insert into configuracoes_juros_parcelas (loja_id, numero_parcelas, juros_percentual)
      select loja_a, (j->>'numero_parcelas')::int, (j->>'juros_percentual')::numeric
        from jsonb_array_elements(caso->'juros') j;
    delete from configuracoes_taxas_maquininha where loja_id = loja_a;
    insert into configuracoes_taxas_maquininha (loja_id, forma, parcelas, taxa_percentual, prazo_dias, recebe_tudo_de_uma_vez)
      select loja_a, t->>'forma', (t->>'parcelas')::int, (t->>'taxa_percentual')::numeric,
             (t->>'prazo_dias')::int, (t->>'recebe_tudo_de_uma_vez')::boolean
        from jsonb_array_elements(caso->'taxas') t;

    os := pg_temp.t104_os((caso->>'total')::numeric);

    set local role authenticated;
    perform set_config('request.jwt.claim.sub', o_os::text, true);
    ret := faturar_ordem(
      os, caso->'linhas', nullif(caso->>'receber_em', '')::date,
      (caso->>'total')::numeric, (caso->>'dia')::date, 'teste', o_os);
    reset role;

    taxa := coalesce((
      select jsonb_agg(jsonb_build_object(
               'forma', t.forma, 'parcelas', t.parcelas,
               'valor_taxa', t.valor_taxa, 'valor_liquido', t.valor_liquido,
               'recebimentos', (select jsonb_agg(jsonb_build_object(
                                  'numero', r.numero, 'data_prevista', r.data_prevista, 'valor', r.valor)
                                order by r.numero)
                                 from caixa_cartao_a_receber r where r.movimento_id = t.movimento_id))
             order by t.forma, t.parcelas)
        from caixa_taxas_cartao t
        join caixa_movimentos m on m.id = t.movimento_id
       where m.ordem_servico_id = os
    ), '[]'::jsonb);

    obtido := jsonb_build_object(
      'valor_cobrado', ret->'valor_cobrado',
      'caixa', coalesce((select jsonb_agg(jsonb_build_object('forma', forma_pagamento, 'valor', valor)
                                          order by forma_pagamento, valor)
                           from caixa_movimentos where ordem_servico_id = os), '[]'::jsonb),
      'taxas', taxa,
      'conta_receber', (select jsonb_build_object('valor', valor, 'vencimento', vencimento)
                          from contas_receber where ordem_servico_id = os)
    );

    if obtido is distinct from (caso->'esperado') then
      raise exception E'FALHOU (P1) no caso "%":\nesperado %\nobtido   %', caso->>'nome', caso->'esperado', obtido;
    end if;
    if (select status from ordens_servico where id = os) <> 'faturada' then
      raise exception 'FALHOU (P2) no caso "%": a OS não ficou faturada', caso->>'nome';
    end if;
    if (select parcelas from ordens_servico where id = os)
       <> (select max((l->>'parcelas')::int) from jsonb_array_elements(caso->'linhas') l) then
      raise exception 'FALHOU (P6) no caso "%": a OS ficou com % parcelas', caso->>'nome',
        (select parcelas from ordens_servico where id = os);
    end if;
    -- a taxa guardada é uma cópia da linha da loja, sobre o valor que entrou no Caixa
    if exists (
      select 1 from caixa_taxas_cartao t
        join caixa_movimentos m on m.id = t.movimento_id
        left join configuracoes_taxas_maquininha c
          on c.loja_id = loja_a and c.forma = t.forma and c.parcelas = t.parcelas
       where m.ordem_servico_id = os
         and (t.valor_bruto, t.taxa_percentual, t.prazo_dias, t.recebe_tudo_de_uma_vez)
             is distinct from (m.valor, c.taxa_percentual, c.prazo_dias, c.recebe_tudo_de_uma_vez)
    ) then
      raise exception 'FALHOU (P7) no caso "%": a taxa guardada não é a da tabela da loja', caso->>'nome';
    end if;
    if exists (select 1 from caixa_movimentos
                where ordem_servico_id = os
                  and descricao is distinct from 'Faturamento da OS ' || (select numero from ordens_servico where id = os)) then
      raise exception 'FALHOU (P4) no caso "%": a descrição do Caixa não é "Faturamento da OS N"', caso->>'nome';
    end if;
    if exists (select 1 from contas_receber where ordem_servico_id = os
                and descricao is distinct from 'Faturamento da OS ' || (select numero from ordens_servico where id = os)) then
      raise exception 'FALHOU (P5) no caso "%": a descrição da conta a receber não é "Faturamento da OS N"', caso->>'nome';
    end if;
  end loop;
  if quantos < 11 then raise exception 'FALHOU (P3): só % casos lidos do JSON', quantos; end if;
end;
$$;

-- ===================================================================
-- Parte 2: a rede cai NO MEIO: nada fica pela metade
-- ===================================================================
create function pg_temp.t104_falha_no_pix() returns trigger language plpgsql as $$
begin
  if new.forma_pagamento = 'pix' then
    raise exception 'rede caiu (simulado)';
  end if;
  return new;
end;
$$;

do $$
declare
  loja_a  uuid := '10400000-0000-0000-0000-00000000000a';
  o_os    uuid := '10401111-0000-0000-0000-000000000001';
  os      uuid;
  caixa   int;
  a_receber_antes int;
begin
  select count(*) into a_receber_antes from caixa_cartao_a_receber;
  -- a tabela de taxas com a linha do crédito 3x, pra a taxa também entrar no "ou nada"
  delete from configuracoes_juros_parcelas where loja_id = loja_a;
  delete from configuracoes_taxas_maquininha where loja_id = loja_a;
  insert into configuracoes_taxas_maquininha (loja_id, forma, parcelas, taxa_percentual, prazo_dias)
    values (loja_a, 'cartao_credito', 3, 3.5, 30);

  create trigger t104_falha_no_pix before insert on caixa_movimentos
    for each row execute function pg_temp.t104_falha_no_pix();

  os := pg_temp.t104_os(500.00);   -- cartão 3x (lançado ANTES) e Pix (cai)
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', o_os::text, true);
    perform faturar_ordem(os,
      '[{"forma":"cartao_credito","valor":200.00,"parcelas":3},{"forma":"pix","valor":300.00,"parcelas":1}]'::jsonb,
      null, 500.00, '2026-12-16', 'teste', o_os);
    reset role;
    raise exception 'FALHOU (T1): faturou mesmo com a falha no meio';
  exception when others then
    reset role;
    if sqlerrm not like 'rede caiu%' then raise; end if;
  end;

  drop trigger t104_falha_no_pix on caixa_movimentos;

  if (select status from ordens_servico where id = os) <> 'em_andamento' then
    raise exception 'FALHOU (T2): a OS ficou % depois da falha no meio', (select status from ordens_servico where id = os);
  end if;
  select count(*) into caixa from caixa_movimentos where ordem_servico_id = os;
  if caixa <> 0 then raise exception 'FALHOU (T3): sobrou % lançamento(s) no Caixa', caixa; end if;
  if exists (select 1 from caixa_taxas_cartao t join caixa_movimentos m on m.id = t.movimento_id where m.ordem_servico_id = os)
     or (select count(*) from caixa_cartao_a_receber) <> a_receber_antes then
    raise exception 'FALHOU (T4): sobrou taxa ou data de cartão sem o Caixa';
  end if;
  if exists (select 1 from contas_receber where ordem_servico_id = os) then
    raise exception 'FALHOU (T5): sobrou conta a receber';
  end if;
end;
$$;

-- ===================================================================
-- Parte 3: as recusas (e nada é gravado)
-- ===================================================================
do $$
declare
  o_os    uuid := '10401111-0000-0000-0000-000000000001';
  o_caixa uuid := '10401111-0000-0000-0000-000000000002';
  os      uuid;
  codigo  text;
  msg     text;
  tentativas jsonb := '[
    {"nome":"total velho","total_tela":100,"linhas":[{"forma":"pix","valor":150}],"codigo":"SK803"},
    {"nome":"soma não bate","total_tela":150,"linhas":[{"forma":"pix","valor":100},{"forma":"dinheiro","valor":40}],"msg":"precisa bater com o total"},
    {"nome":"forma desconhecida","total_tela":150,"linhas":[{"forma":"cheque","valor":150}],"msg":"Forma de pagamento desconhecida"},
    {"nome":"valor zero","total_tela":150,"linhas":[{"forma":"pix","valor":0},{"forma":"dinheiro","valor":150}],"msg":"maior que zero"},
    {"nome":"sem forma","total_tela":150,"linhas":[],"msg":"Informe como a OS foi paga"},
    {"nome":"13 parcelas","total_tela":150,"linhas":[{"forma":"cartao_credito","valor":150,"parcelas":13}],"msg":"até 12 vezes"}
  ]';
  t jsonb;
begin
  os := pg_temp.t104_os(150.00);
  for t in select * from jsonb_array_elements(tentativas) loop
    begin
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', o_os::text, true);
      perform faturar_ordem(os, t->'linhas', null, (t->>'total_tela')::numeric, '2026-12-16', 'x', o_os);
      reset role;
      raise exception 'FALHOU (R1) "%": devia recusar', t->>'nome';
    exception when others then
      reset role;
      codigo := sqlstate; msg := sqlerrm;
      if msg like 'FALHOU%' then raise; end if;
      if t ? 'codigo' and codigo <> t->>'codigo' then
        raise exception 'FALHOU (R2) "%": código %, esperado %', t->>'nome', codigo, t->>'codigo';
      end if;
      if t ? 'msg' and msg not like '%' || (t->>'msg') || '%' then
        raise exception 'FALHOU (R3) "%": mensagem "%" não tem "%"', t->>'nome', msg, t->>'msg';
      end if;
    end;
    if (select status from ordens_servico where id = os) <> 'em_andamento'
       or exists (select 1 from caixa_movimentos where ordem_servico_id = os) then
      raise exception 'FALHOU (R4) "%": gravou algo apesar de recusar', t->>'nome';
    end if;
  end loop;

  -- quem só tem Caixa não enxerga a OS: não fatura e não grava
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', o_caixa::text, true);
    perform faturar_ordem(os, '[{"forma":"pix","valor":150}]'::jsonb, null, 150, '2026-12-16', 'x', o_caixa);
    reset role;
    raise exception 'FALHOU (R5): quem só tem Caixa faturou a OS';
  exception when others then
    reset role;
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  if (select status from ordens_servico where id = os) <> 'em_andamento' then
    raise exception 'FALHOU (R6): a OS foi faturada por quem só tem Caixa';
  end if;

  -- Meio centavo: 1,5 x 85,35 = 128,025 não fecha com nenhum valor de 2 casas.
  -- A tela aceita diferença menor que 1 centavo; o banco aceita a mesma.
  for t in select * from jsonb_array_elements('[
    {"outro":28.02,"passa":true}, {"outro":28.03,"passa":true},
    {"outro":28.01,"passa":false}, {"outro":28.04,"passa":false}]'::jsonb) loop
    os := pg_temp.t104_os(85.35);
    update ordens_servico_itens set quantidade = 1.5 where ordem_servico_id = os;
    codigo := null; msg := null;
    begin
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', o_os::text, true);
      perform faturar_ordem(os, jsonb_build_array(
        jsonb_build_object('forma', 'pix', 'valor', 100),
        jsonb_build_object('forma', 'dinheiro', 'valor', t->'outro')), null, 128.025, '2026-12-16', 'x', o_os);
      reset role;
    exception when others then
      reset role;
      codigo := sqlstate; msg := sqlerrm;
    end;
    if (codigo is null) <> (t->>'passa')::boolean
       or (codigo is not null and msg not like '%precisa bater com o total%') then
      raise exception 'FALHOU (R9): 100 + % numa OS de 128,025 devia % (veio % %)', t->>'outro',
        case when (t->>'passa')::boolean then 'passar' else 'ser recusado' end, codigo, msg;
    end if;
  end loop;
  os := pg_temp.t104_os(150.00);

  -- faturada uma vez, a segunda é recusada
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  perform faturar_ordem(os, '[{"forma":"pix","valor":150}]'::jsonb, null, 150, '2026-12-16', 'x', o_os);
  begin
    perform faturar_ordem(os, '[{"forma":"pix","valor":150}]'::jsonb, null, 150, '2026-12-16', 'x', o_os);
    reset role;
    raise exception 'FALHOU (R7): faturou duas vezes';
  exception when others then
    reset role;
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%já foi faturada%' then raise; end if;
  end;
  if (select count(*) from caixa_movimentos where ordem_servico_id = os) <> 1 then
    raise exception 'FALHOU (R8): a segunda tentativa lançou no Caixa';
  end if;

end;
$$;

-- ===================================================================
-- Parte 3b: quem faturou vem do login; OS de total zero como hoje
-- ===================================================================
do $$
declare
  o_os    uuid := '10401111-0000-0000-0000-000000000001';
  o_caixa uuid := '10401111-0000-0000-0000-000000000002';
  os      uuid;
  quem    uuid;
begin
  -- `p_operador` de OUTRA pessoa: o gravado é o do login
  os := pg_temp.t104_os(80.00);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  perform faturar_ordem(os, '[{"forma":"pix","valor":80}]'::jsonb, null, 80, '2026-12-16', 'x', o_caixa);
  reset role;
  select atualizado_por_id into quem from ordens_servico where id = os;
  if quem is distinct from o_os then
    raise exception 'FALHOU (Q1): quem faturou ficou % (era pra ser o login %, não o parâmetro %)', quem, o_os, o_caixa;
  end if;

  -- OS de total R$ 0,00 sem nenhuma forma: recusada, e nada muda. Se passasse,
  -- faturaria sem linha no Caixa e o custo dela não sairia do lucro do dia.
  os := pg_temp.t104_os(0);
  perform pg_temp.t104_liberar(os, 'item_zerado');   -- item de R$ 0,00 pede liberação (0101)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  begin
    perform faturar_ordem(os, '[]'::jsonb, null, 0, '2026-12-16', '', o_os);
    reset role;
    raise exception 'FALHOU (Z1): OS de total zero faturou sem nenhuma forma (e sem linha no Caixa)';
  exception when others then
    reset role;
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%Informe como a OS foi paga%' then raise; end if;
  end;
  if (select status from ordens_servico where id = os) <> 'em_andamento'
     or exists (select 1 from caixa_movimentos where ordem_servico_id = os)
     or exists (select 1 from contas_receber where ordem_servico_id = os) then
    raise exception 'FALHOU (Z1b): a recusa da OS de total zero sem forma mudou alguma coisa';
  end if;

  -- Como a tela faz (sempre manda uma forma, também no dividido): fica a linha de R$ 0,00, como
  -- antes da 0106. É por ela que o Caixa e o Início descontam o custo da OS.
  os := pg_temp.t104_os(0);
  perform pg_temp.t104_liberar(os, 'item_zerado');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  perform faturar_ordem(os, '[{"forma":"dinheiro","valor":0}]'::jsonb, null, 0, '2026-12-16', 'Dinheiro', o_os);
  reset role;
  if (select status from ordens_servico where id = os) <> 'faturada'
     or (select array_agg(valor) from caixa_movimentos where ordem_servico_id = os) is distinct from array[0]::numeric[]
     or exists (select 1 from contas_receber where ordem_servico_id = os) then
    raise exception 'FALHOU (Z4): OS de total zero devia deixar uma linha de R$ 0,00 no Caixa, como antes';
  end if;

  -- o mesmo, com "receber depois": a conta de R$ 0,00, como antes
  os := pg_temp.t104_os(0);
  perform pg_temp.t104_liberar(os, 'item_zerado');   -- item de R$ 0,00 pede liberação (0101)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  perform faturar_ordem(os, '[{"forma":"dinheiro","valor":0}]'::jsonb, '2027-01-10', 0, '2026-12-16', 'Dinheiro', o_os);
  reset role;
  if (select status from ordens_servico where id = os) <> 'faturada'
     or exists (select 1 from caixa_movimentos where ordem_servico_id = os)
     or (select array_agg(valor) from contas_receber where ordem_servico_id = os) is distinct from array[0]::numeric[] then
    raise exception 'FALHOU (Z2): OS de total zero a receber devia deixar a conta de R$ 0,00, como antes';
  end if;

  -- total ZERO não abre a porta de um total que não é zero: lista vazia numa OS de 150 segue recusada
  os := pg_temp.t104_os(150);
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', o_os::text, true);
    perform faturar_ordem(os, '[]'::jsonb, null, 150, '2026-12-16', '', o_os);
    reset role;
    raise exception 'FALHOU (Z3): OS de 150 faturou sem nenhuma forma';
  exception when others then
    reset role;
    if sqlerrm like 'FALHOU%' then raise; end if;
    if sqlerrm not like '%Informe como a OS foi paga%' then raise; end if;
  end;
end;
$$;

-- ===================================================================
-- Parte 5: a trava das conferências (0101) dentro do faturar
-- ===================================================================
do $$
declare
  loja_a  uuid := '10400000-0000-0000-0000-00000000000a';
  o_os    uuid := '10401111-0000-0000-0000-000000000001';
  carro   uuid := '10403333-0000-0000-0000-000000000001';
  os      uuid;
  caso    record;
  codigo  text;
  msg     text;
begin
  delete from configuracoes_taxas_maquininha where loja_id = loja_a;
  insert into configuracoes_taxas_maquininha (loja_id, forma, parcelas, taxa_percentual, prazo_dias)
    values (loja_a, 'cartao_credito', 2, 3, 30);

  for caso in
    select * from (values
      ('os_sem_veiculo', null::date),
      ('os_sem_veiculo', '2027-01-10'::date),
      ('km_faltando',    null),
      ('km_faltando',    '2027-01-10')
    ) as c(regra, receber_em)
  loop
    os := pg_temp.t104_os(150);
    if caso.regra = 'os_sem_veiculo' then
      update ordens_servico set veiculo_id = null where id = os;
    else
      update ordens_servico set km_entrada = null where id = os;
    end if;

    codigo := null; msg := null;
    begin
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', o_os::text, true);
      perform faturar_ordem(os,
        '[{"forma":"cartao_credito","valor":100,"parcelas":2},{"forma":"pix","valor":50}]'::jsonb,
        caso.receber_em, 150, '2026-12-16', 'x', o_os);
      reset role;
    exception when others then
      reset role;
      codigo := sqlstate; msg := sqlerrm;
    end;
    if codigo is distinct from 'SK108' or msg is distinct from 'trava_conferencia:' || caso.regra then
      raise exception 'FALHOU (K1) %: devia recusar com SK108, veio % (%)', caso.regra, codigo, msg;
    end if;
    if (select status from ordens_servico where id = os) <> 'em_andamento'
       or exists (select 1 from caixa_movimentos where ordem_servico_id = os)
       or exists (select 1 from contas_receber where ordem_servico_id = os) then
      raise exception 'FALHOU (K2) %: a conferência recusou, mas ficou coisa gravada', caso.regra;
    end if;

    -- liberada, a mesma OS fatura
    perform pg_temp.t104_liberar(os, caso.regra);
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', o_os::text, true);
    perform faturar_ordem(os,
      '[{"forma":"cartao_credito","valor":100,"parcelas":2},{"forma":"pix","valor":50}]'::jsonb,
      caso.receber_em, 150, '2026-12-16', 'x', o_os);
    reset role;
    if (select status from ordens_servico where id = os) <> 'faturada'
       or (select count(*) from caixa_movimentos where ordem_servico_id = os)
          <> (case when caso.receber_em is null then 2 else 0 end)
       or (select count(*) from contas_receber where ordem_servico_id = os)
          <> (case when caso.receber_em is null then 0 else 1 end) then
      raise exception 'FALHOU (K3) %: liberada, a OS devia faturar e lançar tudo', caso.regra;
    end if;
  end loop;

  -- total zero SEM liberação: a exceção do total zero não fura a conferência
  os := pg_temp.t104_os(0);
  codigo := null;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', o_os::text, true);
    perform faturar_ordem(os, '[{"forma":"dinheiro","valor":0}]'::jsonb, null, 0, '2026-12-16', 'Dinheiro', o_os);
    reset role;
  exception when others then
    reset role;
    codigo := sqlstate;
  end;
  if codigo is distinct from 'SK108' or (select status from ordens_servico where id = os) <> 'em_andamento' then
    raise exception 'FALHOU (K4): OS de R$ 0,00 sem liberação devia ser recusada com SK108, veio %', codigo;
  end if;

  -- a km da OS faturada direto (sem passar por concluída) sobe pro veículo
  os := pg_temp.t104_os(10);
  update ordens_servico set km_entrada = 1500 where id = os;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  perform faturar_ordem(os, '[{"forma":"pix","valor":10}]'::jsonb, null, 10, '2026-12-16', 'x', o_os);
  reset role;
  if (select km_atual from veiculos where id = carro) is distinct from 1500 then
    raise exception 'FALHOU (K5): a km da OS não subiu pro veículo (ficou %)', (select km_atual from veiculos where id = carro);
  end if;
end;
$$;

-- ===================================================================
-- Parte 6: OS com item trocado fatura igual ao antes, e dá pra corrigir depois
-- ===================================================================
-- Uma OS com desconto, quantidade quebrada e um item trocado antes de faturar:
-- 1,5 x 80,00 - 20,00 = 100,00, mais 49,90 = 149,90.
create function pg_temp.t104_os_trocada()
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  v := pg_temp.t104_os(999);
  delete from ordens_servico_itens where ordem_servico_id = v;   -- a troca: sai este, entram dois
  insert into ordens_servico_itens (ordem_servico_id, tipo, descricao, quantidade, preco_unitario, desconto) values
    (v, 'servico', 'Alinhamento (trocado)', 1.5, 80, 20),
    (v, 'servico', 'Balanceamento', 1, 49.90, 0);
  return v;
end;
$$;

do $$
declare
  o_os    uuid := '10401111-0000-0000-0000-000000000001';
  o_adm   uuid := '10401111-0000-0000-0000-000000000004';
  antiga  uuid;
  nova    uuid;
  linha_a jsonb;
  linha_n jsonb;
  item    uuid;
begin
  antiga := pg_temp.t104_os_trocada();
  nova   := pg_temp.t104_os_trocada();

  -- a antiga, pelo dono do banco: desde a 0116 (#1325) a API não a chama
  perform marcar_ordem_faturada(antiga, 'Pix', 1, 149.90, o_os);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_os::text, true);
  perform faturar_ordem(nova, '[{"forma":"pix","valor":149.90}]'::jsonb, null, 149.90, '2026-12-16', 'Pix', o_os);
  reset role;

  -- a linha inteira da OS, fora o que é próprio de cada uma (é tudo a mesma
  -- transação: as horas são iguais)
  select to_jsonb(o) - 'id' - 'numero' into linha_a from ordens_servico o where id = antiga;
  select to_jsonb(o) - 'id' - 'numero' into linha_n from ordens_servico o where id = nova;
  if linha_a is distinct from linha_n then
    raise exception E'FALHOU (V1): a OS não ficou igual à do jeito antigo:\nantes %\nagora %', linha_a, linha_n;
  end if;
  if (select array_agg(valor) from caixa_movimentos where ordem_servico_id = nova) is distinct from array[149.90]::numeric[] then
    raise exception 'FALHOU (V2): o Caixa devia ter um lançamento de 149,90';
  end if;

  -- o gerente corrige a OS faturada pela função nova: o Balanceamento vai de 49,90 pra 60,00
  select id into item from ordens_servico_itens where ordem_servico_id = nova and descricao = 'Balanceamento';
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_adm::text, true);
  perform corrigir_os_faturada(nova,
    (select jsonb_agg(case when id = item then jsonb_build_object('id', id, 'preco_unitario', 60)
                           else jsonb_build_object('id', id) end)
       from ordens_servico_itens where ordem_servico_id = nova),
    'preço errado', (now() at time zone 'UTC')::date, 149.90, 'pago_agora', 'pix', null,
    gen_random_uuid(), false, o_adm);
  reset role;
  if (select sum(case tipo when 'entrada' then valor else -valor end)
        from caixa_movimentos where ordem_servico_id = nova) is distinct from 160.00 then
    raise exception 'FALHOU (V3): depois da correção o Caixa da OS devia somar 160,00, soma %',
      (select sum(case tipo when 'entrada' then valor else -valor end) from caixa_movimentos where ordem_servico_id = nova);
  end if;
end;
$$;

-- ===================================================================
-- Parte 4: dois balcões faturando a mesma OS ao mesmo tempo (dblink)
-- ===================================================================
create function pg_temp.t104_abrir(p_nome text, p_operador uuid)
returns int
language plpgsql
as $$
declare
  v_pid int;
begin
  perform dblink_connect(p_nome, format(
    'host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres',
    coalesce(inet_server_port(), 5432), current_database()));
  select p into v_pid from dblink(p_nome, 'select pg_backend_pid()') as t(p int);
  perform dblink_exec(p_nome, 'begin');
  perform dblink_exec(p_nome, 'set local role authenticated');
  perform * from dblink(p_nome, format('select set_config(''request.jwt.claim.sub'', %L, true)', p_operador)) as t(x text);
  return v_pid;
end;
$$;

create function pg_temp.t104_esperando(p_pid int)
returns boolean
language plpgsql
as $$
begin
  for i in 1..100 loop
    if exists (select 1 from pg_locks where pid = p_pid and not granted) then return true; end if;
    perform pg_sleep(0.05);
  end loop;
  return false;
end;
$$;

-- a OS precisa estar gravada de verdade (fora de transação aberta) pras ligações a enxergarem
select set_config('t104.os', pg_temp.t104_os(200.00)::text, false) as _ \gset

do $$
declare
  o_os uuid := '10401111-0000-0000-0000-000000000001';
  os   uuid := current_setting('t104.os')::uuid;
  pid_dois int;
  codigo text;
  msg text;
  sql_faturar text;
begin
  sql_faturar := format(
    'select faturar_ordem(%L, %L::jsonb, null, 200, %L::date, %L, %L)',
    os, '[{"forma":"pix","valor":200}]', '2026-12-16', 'x', o_os);

  perform pg_temp.t104_abrir('um', o_os);
  pid_dois := pg_temp.t104_abrir('dois', o_os);

  perform * from dblink('um', sql_faturar) as r(x jsonb);       -- o um fatura e ainda não terminou
  perform dblink_send_query('dois', sql_faturar);               -- o dois tenta a mesma OS
  if not pg_temp.t104_esperando(pid_dois) then
    raise exception 'FALHOU (D1): o segundo balcão não esperou o primeiro (sem a trava)';
  end if;
  perform dblink_exec('um', 'commit');

  begin
    perform * from dblink_get_result('dois') as t(x jsonb);
    codigo := null;
  exception when others then
    codigo := sqlstate;
    msg := sqlerrm;
  end;
  perform * from dblink_get_result('dois') as t(x jsonb);
  if codigo is null then perform dblink_exec('dois', 'commit'); else perform dblink_exec('dois', 'rollback'); end if;
  perform dblink_disconnect('um');
  perform dblink_disconnect('dois');

  if codigo is null or msg not like '%já foi faturada%' then
    raise exception 'FALHOU (D2): o segundo balcão devia receber "já foi faturada". Veio: % (%)', codigo, msg;
  end if;
  if (select count(*) from caixa_movimentos where ordem_servico_id = os) <> 1
     or (select valor from caixa_movimentos where ordem_servico_id = os) <> 200 then
    raise exception 'FALHOU (D3): o Caixa devia ter 1 lançamento de 200, tem %',
      (select count(*) from caixa_movimentos where ordem_servico_id = os);
  end if;
  if (select status from ordens_servico where id = os) <> 'faturada' then
    raise exception 'FALHOU (D4): a OS devia estar faturada';
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
