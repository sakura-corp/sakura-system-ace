-- Sakura System — AutoCenter Edition
-- Migration 0121: a liberação de "item por R$ 0,00" vale só pros itens que
-- existiam quando ela foi dada (#1322, Leva 9 · onda 0 · 0.7)
--
-- NUMERAÇÃO. A última da fila, depois da 0120; confirmar o número na hora do merge.
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: ao encerrar com peça sem cadastro a R$ 0,00 ele diz "falta conferir um item", sem o nome da regra; pôr o preço resolve
-- contrato-do-anterior: encerrar-os, liberar-item-zerado
--
-- O PROBLEMA. A 0101 já recusa concluir e faturar com item a R$ 0,00, mas a
-- liberação vale pra OS inteira: liberada uma cortesia, uma peça sem preço
-- lançada depois faturava calada.
--
-- FALTA PREÇO (decisão da dona, 24/12/2026). Peça sem cadastro a R$ 0,00 não é
-- cortesia: é preço esquecido. Ganha uma pendência própria, `falta_preco`, que
-- NINGUÉM libera (a lista de `ck_liberacoes_regra`, da 0101, não a aceita). Só
-- sai pondo o preço, ou ligando a peça ao cadastro. Serviço, peça do cadastro e
-- desconto de 100% sobre um preço posto seguem a regra da liberação.
--
-- O CONSERTO.
--   1. `liberacoes.cobre`: a foto dos itens zerados na hora da liberação (quem
--      preenche é o banco, nunca a tela).
--   2. `liberacao_vale()`: item zerado fora da foto (novo, ou zerado depois),
--      com mais quantidade, com desconto de 100% sobre valor maior, ou trocado
--      por outra coisa, faz a liberação deixar de valer. Pôr preço nele faz ela
--      voltar a valer: nada é apagado, ninguém fica preso.
--   3. A liberação que não vale some da LEITURA. Assim o programa 0.9.69, que
--      não sabe de `cobre`, mostra o "Liberar mesmo assim" outra vez.
--   4. Liberar de novo troca a linha vencida por uma nova, e guarda o motivo e
--      o autor anteriores em `anteriores`.
--
-- Não muda nenhum item. OS faturada não é tocada. Venda de balcão continua fora
-- da trava (decisão da dona de 14/12).
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. O que a liberação cobre
-- ---------------------------------------------------------------------------

alter table liberacoes add column if not exists cobre jsonb;
alter table liberacoes add column if not exists anteriores jsonb;

comment on column liberacoes.cobre is
  '#1322. Só em item_zerado: {id do item: {q: quantidade, b: quantidade x preço, t: tipo, '
  'd: descrição, p: peça}} dos itens a R$ 0,00 na hora. Preenchido pelo banco.';
comment on column liberacoes.anteriores is
  '#1322. Motivo, autor, hora e cobertura das liberações que esta substituiu.';

-- Peça sem cadastro e sem preço (antes do desconto): o "Falta preço".
create or replace function item_sem_preco(p_tipo text, p_peca uuid, p_quantidade numeric, p_preco numeric)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_tipo = 'peca' and p_peca is null and round(p_quantidade * p_preco * 100) <= 0;
$$;

revoke all on function item_sem_preco(text, uuid, numeric, numeric) from public, anon, authenticated;

-- Os itens a R$ 0,00 que dá pra liberar (os sem preço ficam de fora).
-- security definer: quem libera pode não ler os itens pela RLS.
create or replace function itens_zerados_da_ordem(p_ordem uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(i.id, jsonb_build_object(
           'q', i.quantidade, 'b', i.quantidade * i.preco_unitario,
           't', i.tipo, 'd', i.descricao, 'p', i.peca_id)), '{}'::jsonb)
    from ordens_servico_itens i
   where i.ordem_servico_id = p_ordem
     and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0
     and not item_sem_preco(i.tipo, i.peca_id, i.quantidade, i.preco_unitario);
$$;

revoke all on function itens_zerados_da_ordem(uuid) from public, anon, authenticated;

-- A liberação que já existia cobre o que está zerado hoje (ninguém fica preso
-- ao subir). Só preenche o que está vazio: rodar de novo não muda nada.
update liberacoes set cobre = itens_zerados_da_ordem(ordem_id)
 where regra = 'item_zerado' and cobre is null;

-- Recebe as colunas, e não o id: a leitura confere também a linha que acabou de
-- entrar. OS faturada: nada vence (fica como está).
create or replace function liberacao_vale(p_regra text, p_ordem uuid, p_cobre jsonb)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    -- Chamada direta por quem não é da loja da OS não conta nada dos itens dela.
    when auth.uid() is not null and not exists (
      select 1 from ordens_servico o where o.id = p_ordem and operador_tem_acesso_loja(o.loja_id)
    ) then false
    else p_regra <> 'item_zerado'
      or exists (select 1 from ordens_servico o where o.id = p_ordem and o.status = 'faturada')
      or not exists (
        select 1
          from jsonb_each(itens_zerados_da_ordem(p_ordem)) agora
         where not coalesce(
                     (agora.value->>'q')::numeric <= (p_cobre->agora.key->>'q')::numeric
                 and (agora.value->>'b')::numeric <= (p_cobre->agora.key->>'b')::numeric
                 and agora.value->>'t' = p_cobre->agora.key->>'t'
                 and agora.value->>'d' = p_cobre->agora.key->>'d'
                 -- ligar a peça avulsa ao cadastro (null -> peça) não vence; nem
                 -- juntar fichas repetidas (a junção fica na auditoria)
                 and (p_cobre->agora.key->>'p' is null
                      or p_cobre->agora.key->>'p' = agora.value->>'p'
                      or exists (
                            select 1 from auditoria j
                             where j.tabela = 'pecas'
                               and j.registro_id = (agora.value->>'p')::uuid
                               and j.dados_antes->'peca_que_saiu'->>'id' = p_cobre->agora.key->>'p')),
                 false)
      )
    end;
$$;

comment on function liberacao_vale(text, uuid, jsonb) is
  '#1322 (0121). A liberação ainda vale? Só item_zerado vence: quando há item a R$ 0,00 que '
  'ela não cobre, em OS não faturada.';

revoke all on function liberacao_vale(text, uuid, jsonb) from public, anon;
grant execute on function liberacao_vale(text, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Ao liberar (de novo)
-- ---------------------------------------------------------------------------
-- Gatilho BEFORE INSERT: roda antes do "on conflict do nothing" do programa,
-- então a linha vencida sai do caminho. security definer porque não há policy
-- de delete. Se a policy de inserção recusar, a transação desfaz o delete.

create or replace function liberacoes_o_que_cobre()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_velha liberacoes%rowtype;
begin
  new.anteriores := null;
  new.cobre := null;
  if new.regra <> 'item_zerado' then
    return new;
  end if;
  new.cobre := itens_zerados_da_ordem(new.ordem_id);
  -- Só há peça sem preço: não existe cortesia pra registrar.
  if new.cobre = '{}'::jsonb and exists (
    select 1 from ordens_servico_itens i
     where i.ordem_servico_id = new.ordem_id
       and item_sem_preco(i.tipo, i.peca_id, i.quantidade, i.preco_unitario)
  ) then
    raise exception 'Peça sem cadastro e sem preço não se libera: ponha o preço dela, ou ligue ao cadastro.'
      using errcode = 'check_violation', hint = 'falta_preco';
  end if;
  select * into v_velha from liberacoes
   where ordem_id = new.ordem_id and regra = new.regra for update;
  if found and not liberacao_vale(v_velha.regra, v_velha.ordem_id, v_velha.cobre) then
    new.anteriores := coalesce(v_velha.anteriores, '[]'::jsonb) || jsonb_build_object(
      'motivo', v_velha.motivo, 'operador_id', v_velha.operador_id,
      'criado_em', v_velha.criado_em, 'cobre', v_velha.cobre);
    delete from liberacoes where id = v_velha.id;
  end if;
  return new;
end;
$$;

revoke all on function liberacoes_o_que_cobre() from public, anon, authenticated;

drop trigger if exists trigger_liberacoes_o_que_cobre on liberacoes;
create trigger trigger_liberacoes_o_que_cobre
  before insert on liberacoes
  for each row execute function liberacoes_o_que_cobre();

-- ---------------------------------------------------------------------------
-- 3. A leitura: liberação vencida não aparece
-- ---------------------------------------------------------------------------

drop policy if exists "liberacoes_leitura" on liberacoes;
create policy "liberacoes_leitura" on liberacoes
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('liberar_conferencia'))
      or (select operador_tem_permissao('ordens_servico'))
    )
    and liberacao_vale(regra, ordem_id, cobre)
  );

-- ---------------------------------------------------------------------------
-- 4. A trava (a da 0101, agora olhando se a liberação ainda vale)
-- ---------------------------------------------------------------------------

create or replace function trava_conferencia_ao_encerrar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_falta text[] := '{}';
  v_balcao boolean;
begin
  -- Uma OS não vira venda de balcão depois de nascer: o balcão fica fora da
  -- trava, então trocar o tipo antes de encerrar seria um terceiro atalho.
  -- O programa nunca troca o tipo (o balcão, inclusive o orçamento de balcão
  -- da #888, já nasce venda_balcao). O contrário (balcão → OS) só aperta.
  if tg_op = 'UPDATE'
     and coalesce(old.tipo, 'os') <> 'venda_balcao'
     and coalesce(new.tipo, 'os') = 'venda_balcao' then
    raise exception using
      errcode    = 'check_violation',
      message    = 'new row for relation "ordens_servico" violates check constraint "ck_ordens_servico_tipo_balcao"',
      detail     = 'Uma OS não vira venda de balcão depois de criada.',
      table      = 'ordens_servico',
      constraint = 'ck_ordens_servico_tipo_balcao';
  end if;

  -- Quando confere (parecer da dona, 14/12/2026: os dois atalhos pela API):
  --   • INSERT já encerrada: uma OS não nasce concluída nem faturada sem
  --     passar pela conferência (antes, só o update era olhado);
  --   • UPDATE que muda o status PRA concluída ou faturada, inclusive de
  --     concluída pra faturada: concluir certo, depois apagar a km, tirar o
  --     veículo ou zerar um item e faturar não passa mais.
  -- O que já está faturado e não muda de status não é tocado (OS antiga).
  if new.status not in ('concluida', 'faturada') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  -- O INSERT é conferido quando vem de quem está logado (o programa e a API:
  -- auth.uid() preenchido). O dono do banco (migrations, os scripts de teste
  -- e de exemplo que montam OS antigas, o SQL Editor) já passa por cima de
  -- qualquer gatilho e não é atalho de operador; a chave de serviço também
  -- não tem login. O programa nunca insere OS (que não seja venda de balcão)
  -- já encerrada: aqui só chega quem tenta contornar a conferência.
  if tg_op = 'INSERT' and auth.uid() is null then
    return new;
  end if;

  -- Venda de balcão fica FORA da trava (não tem carro, e item de R$ 0,00 no
  -- balcão, inclusive no orçamento de balcão que vira venda, não prende a
  -- venda: achado 3 do parecer de 14/12). No UPDATE vale o tipo de ANTES e o
  -- de depois juntos: trocar uma OS pra "venda_balcao" antes de encerrar não
  -- tira ela da trava.
  if tg_op = 'INSERT' then
    v_balcao := coalesce(new.tipo, 'os') = 'venda_balcao';
  else
    v_balcao := coalesce(old.tipo, 'os') = 'venda_balcao'
            and coalesce(new.tipo, 'os') = 'venda_balcao';
  end if;
  if v_balcao then
    return new;
  end if;

  -- A km é o que prova a garantia; zero não prova nada.
  if new.veiculo_id is not null and coalesce(new.km_entrada, 0) <= 0 then
    v_falta := array_append(v_falta, 'km_faltando');
  end if;
  if new.veiculo_id is null then
    v_falta := array_append(v_falta, 'os_sem_veiculo');
  end if;

  -- A mesma conta do programa (centavosDoItem). No INSERT a OS ainda não
  -- tem itens: o item zerado é pego ao faturar. O sem preço não se libera.
  if exists (
    select 1 from ordens_servico_itens i
     where i.ordem_servico_id = new.id
       and item_sem_preco(i.tipo, i.peca_id, i.quantidade, i.preco_unitario)
  ) then
    v_falta := array_append(v_falta, 'falta_preco');
  end if;
  if itens_zerados_da_ordem(new.id) <> '{}'::jsonb then
    v_falta := array_append(v_falta, 'item_zerado');
  end if;

  -- Tira as que alguém já liberou nesta OS, mantendo a ordem. `falta_preco`
  -- nunca tem liberação: o check da tabela não aceita.
  select coalesce(array_agg(f.regra order by f.posicao), '{}')
    into v_falta
    from unnest(v_falta) with ordinality as f(regra, posicao)
   where not exists (
     select 1 from liberacoes l
      where l.ordem_id = new.id and l.regra = f.regra
        and liberacao_vale(l.regra, l.ordem_id, l.cobre)  -- #1322
   );

  if cardinality(v_falta) > 0 then
    raise exception 'trava_conferencia:%', array_to_string(v_falta, ',')
      using errcode = 'SK108',
            detail  = 'Esta OS não pode ser encerrada sem a liberação de alguém com a permissão "liberar conferência".',
            hint    = 'Abra a OS e use "Liberar mesmo assim" (ou "Pedir liberação").';
  end if;

  return new;
end;
$$;

comment on function trava_conferencia_ao_encerrar() is
  '#1108 (0101), #1322 (0121). Gatilho de ordens_servico: quando a OS passa pra concluída ou '
  'faturada, confere km_faltando, os_sem_veiculo, falta_preco e item_zerado e recusa com '
  '"trava_conferencia:<ids>" (SK108) as que não têm liberação que ainda valha (liberacao_vale). '
  'OS já encerrada que não muda de status não é tocada.';

revoke all on function trava_conferencia_ao_encerrar() from public, anon, authenticated;

insert into schema_versao (versao) values (121) on conflict do nothing;

-- O que aparece no SQL Editor depois do Run: quantos itens a R$ 0,00 há em OS e
-- orçamentos não faturados, e quais são (decisão da dona, 25/12/2026: só os IDs
-- da OS e do item, sem nome de cliente, pra dar pra corrigir; nada foi mudado).
select o.status as situacao_da_os, count(*) as itens_a_zero, count(distinct o.id) as ordens
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
 where o.status not in ('faturada', 'recusado')
   and coalesce(o.tipo, 'os') <> 'venda_balcao'
   and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0
 group by o.status
 order by o.status;

select o.id as ordem_servico_id, i.id as item_id, o.status as situacao_da_os
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
 where o.status not in ('faturada', 'recusado')
   and coalesce(o.tipo, 'os') <> 'venda_balcao'
   and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0
 order by o.status, o.id, i.id;
