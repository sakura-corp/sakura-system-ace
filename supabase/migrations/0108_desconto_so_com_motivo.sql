-- Sakura System — AutoCenter Edition
-- Migration 0108: desconto com motivo, e fila do desconto que veio sem
-- (Leva 9 · onda 0 · 0.8, #1323)
--
-- classe: ponte
-- compativel-com: 0.9.68
-- degradacao-no-anterior: a 0.9.68 não tem o campo do motivo; o desconto dela entra e vira pendência pro administrador da loja, com o login de quem deu
-- contrato-do-anterior: desconto-maior-com-motivo-velho, desconto-na-os-nova, desconto-em-item-novo, desconto-ao-editar, desconto-no-balcao
--
-- A REGRA. Item de OS, de orçamento ou de venda de balcão (decisão da dona,
-- 23/12/2026) com desconto maior que zero, gravado por alguém logado, tem motivo.
--
-- COMO O BANCO SABE QUEM NÃO TEM O CAMPO. O programa a partir da 0.9.69 manda
-- `desconto_motivo` em todo item com desconto, nem que seja texto vazio. O
-- anterior nem manda a chave, e ela chega nula. Então:
--   • texto em branco: é quem tem o campo e não preencheu. Recusa (SKDES);
--   • nulo: é quem não tem o campo. Entra, e nasce uma pendência em
--     `descontos_sem_motivo` com o autor tirado do login;
--   • motivo que já existia não se apaga: a versão antiga, ao editar o item, não
--     mexe nele (a função mantém a coluna), e apagar de propósito é recusado.
--   • mudou o desconto de um item que já tinha motivo, sem mandar o campo: o motivo
--     velho fica, e a pendência nasce do mesmo jeito (ele não explica o novo).
-- Pela API dá pra mandar nulo de propósito: entra na fila do mesmo jeito, com o
-- nome de quem mandou. Quando a 0.9.68 sair da janela suportada, uma migration
-- nova troca a fila pela recusa.
--
-- A PENDÊNCIA SE RESOLVE quando o item ganha motivo ou perde o desconto, ou por
-- `resolver_desconto_sem_motivo()` (administrador da loja), que serve também pra
-- OS já faturada, onde o item não muda mais.
--
-- O QUE FICA DE FORA, de propósito:
--   • OS já faturada, pelo gerente: a correção (0087/0099) tem o motivo dela no
--     histórico; o gatilho da 0107 escreve isso no item;
--   • o item que já estava gravado sem motivo: continua como está;
--   • quem não tem login (SQL Editor, dados de exemplo, chave de serviço).
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. A fila
-- ---------------------------------------------------------------------------

create table if not exists descontos_sem_motivo (
  item_id            uuid primary key references ordens_servico_itens (id) on delete cascade,
  ordem_servico_id   uuid not null references ordens_servico (id) on delete cascade,
  loja_id            uuid not null references lojas (id) on delete cascade,
  desconto           numeric(12, 2) not null,
  operador_id        uuid references operadores (id) on delete set null,
  operador_nome      text,
  criado_em          timestamptz not null default now(),
  motivo             text,
  resolvido_em       timestamptz,
  resolvido_por      uuid references operadores (id) on delete set null,
  resolvido_por_nome text
);

create index if not exists idx_descontos_sem_motivo_abertos
  on descontos_sem_motivo (loja_id, criado_em) where resolvido_em is null;

comment on table descontos_sem_motivo is
  '#1323 (0108). Desconto dado por um programa que não tem o campo do motivo: quem deu (o login), '
  'quanto e quando. Só o administrador da loja lê; quem grava é o gatilho do item.';

alter table descontos_sem_motivo enable row level security;

drop policy if exists "descontos_sem_motivo_leitura" on descontos_sem_motivo;
create policy "descontos_sem_motivo_leitura" on descontos_sem_motivo
  for select to authenticated
  using (operador_e_admin_da_loja(loja_id));

-- ---------------------------------------------------------------------------
-- 2. Quem tem o campo e não preencheu: recusa
-- ---------------------------------------------------------------------------

create or replace function ordens_servico_itens_exigir_motivo()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_em_branco boolean := new.desconto_motivo is not null
                         and btrim(new.desconto_motivo, E' \t\r\n') = '';
  v_apagou boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_apagou := old.desconto_motivo is not null and new.desconto_motivo is null;
  end if;
  if new.desconto > 0 and (v_em_branco or v_apagou) and auth.uid() is not null
     and not exists (
       select 1 from ordens_servico o
        where o.id = new.ordem_servico_id
          and o.status = 'faturada' and operador_e_admin_da_loja(o.loja_id)
     ) then
    raise exception 'Diga o motivo do desconto do item "%" (pelo menos 3 letras).', new.descricao
      using errcode = 'SKDES';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_itens_exigir_motivo() is
  '#1323 (0108). Gatilho do item da OS: motivo em branco num desconto, ou motivo apagado, é recusado '
  '(SKDES). Nulo é o programa que não tem o campo: vira pendência (descontos_sem_motivo).';

revoke all on function ordens_servico_itens_exigir_motivo() from public, anon, authenticated;

-- O "0" no nome: antes do trigger_desconto_1_regra (0107), que troca o texto em
-- branco por nulo e apagaria a diferença entre os dois programas.
drop trigger if exists trigger_desconto_2_motivo on ordens_servico_itens;
drop trigger if exists trigger_desconto_0_motivo on ordens_servico_itens;
create trigger trigger_desconto_0_motivo
  before insert or update of quantidade, preco_unitario, desconto, desconto_motivo,
                             ordem_servico_id
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_exigir_motivo();

-- ---------------------------------------------------------------------------
-- 3. Quem não tem o campo: entra, e a pendência nasce
-- ---------------------------------------------------------------------------
-- Depois de gravar (o item já existe e a 0107 já pôs o autor). security definer:
-- ninguém escreve na fila pela API.

create or replace function ordens_servico_itens_desconto_pendente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_motivo_velho boolean := false;
begin
  if auth.uid() is null then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    v_motivo_velho := new.desconto is distinct from old.desconto
      and new.desconto_motivo is not distinct from old.desconto_motivo
      and current_setting('sakura.item_sem_campo_de_motivo', true) = new.id::text;
  end if;

  if new.desconto > 0 and (new.desconto_motivo is null or v_motivo_velho) then
    -- Item antigo em que só mudou outra coisa não é desconto novo.
    if tg_op = 'UPDATE' then
      if (new.desconto, new.ordem_servico_id) is not distinct from (old.desconto, old.ordem_servico_id) then
        return null;
      end if;
    end if;
    insert into descontos_sem_motivo
      (item_id, ordem_servico_id, loja_id, desconto, operador_id, operador_nome)
    select new.id, o.id, o.loja_id, new.desconto, op.id, op.nome
      from ordens_servico o
      left join operadores op on op.id = auth.uid()
     where o.id = new.ordem_servico_id
    on conflict (item_id) do update
      set ordem_servico_id = excluded.ordem_servico_id, loja_id = excluded.loja_id,
          desconto = excluded.desconto,
          operador_id = excluded.operador_id, operador_nome = excluded.operador_nome,
          criado_em = now(), motivo = null,
          resolvido_em = null, resolvido_por = null, resolvido_por_nome = null;
  -- Editar outra coisa do item não resolve nada: só motivo novo ou desconto novo.
  elsif tg_op = 'UPDATE'
        and (new.desconto, new.desconto_motivo) is distinct from (old.desconto, old.desconto_motivo) then
    update descontos_sem_motivo d
       set motivo = new.desconto_motivo, resolvido_em = now(), resolvido_por = auth.uid(),
           resolvido_por_nome = (select nome from operadores where id = auth.uid())
     where d.item_id = new.id and d.resolvido_em is null;
  end if;
  return null;
end;
$$;

revoke all on function ordens_servico_itens_desconto_pendente() from public, anon, authenticated;

drop trigger if exists trigger_desconto_pendente on ordens_servico_itens;
create trigger trigger_desconto_pendente
  after insert or update of desconto, desconto_motivo, ordem_servico_id
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_desconto_pendente();

-- A da 0107, com uma linha a mais (marcada "0108"). Mesma assinatura: as
-- permissões continuam.
create or replace function editar_item_ordem(
  p_item uuid,
  p_patch jsonb,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem_id uuid;
  v_ordem ordens_servico%rowtype;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_dif record;
begin
  select ordem_servico_id into v_ordem_id from ordens_servico_itens where id = p_item;
  if v_ordem_id is not null then
    -- A trava (decisão 1 do cabeçalho).
    select * into v_ordem from ordens_servico where id = v_ordem_id for update;
  end if;
  if v_ordem_id is null or v_ordem.id is null then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  -- OS faturada não aceita item: o pagamento já entrou no Caixa pelo total
  -- de antes. A tela esconde o botão, mas outro computador pode ter faturado
  -- com ela aberta; com a trava, a situação lida aqui é a de verdade.
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador): não dá mais pra acrescentar ou corrigir peça ou serviço nela. Atualize a OS.';
  end if;

  -- Só agora, com a ordem presa, o item como está. O `for update` do item
  -- cobre também quem mexe nele sem passar por aqui (a versão anterior do
  -- programa): a conta parte sempre da última versão gravada.
  select * into v_original
    from ordens_servico_itens
   where id = p_item and ordem_servico_id = v_ordem_id
     for update;
  if not found then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  v_novo := jsonb_populate_record(v_original, coalesce(p_patch, '{}'::jsonb));
  -- 0108: este programa nem mandou o campo do motivo. O gatilho do item precisa
  -- saber, porque o motivo que já estava lá não é o deste desconto.
  perform set_config('sakura.item_sem_campo_de_motivo',
                     case when coalesce(p_patch, '{}'::jsonb) ? 'desconto_motivo' then '' else p_item::text end, true);

  -- O item vai antes do estoque (tudo na mesma transação de qualquer jeito).
  -- O `returning` traz o que ficou gravado (quantidade já com 2 casas), que
  -- é o que a conta do estoque usa.
  update ordens_servico_itens
     set tipo           = v_novo.tipo,
         peca_id        = v_novo.peca_id,
         servico_id     = v_novo.servico_id,
         tecnico_id     = v_novo.tecnico_id,
         descricao      = v_novo.descricao,
         quantidade     = v_novo.quantidade,
         preco_unitario = v_novo.preco_unitario,
         desconto       = v_novo.desconto,
         custo_unitario = v_novo.custo_unitario,
         desconto_motivo = v_novo.desconto_motivo  -- #1323
   where id = p_item
  returning * into v_novo;

  -- Já é OS: lança só a diferença, peça por peça (a mesma conta de
  -- diferencasDeEstoque em src/lib/ordensServico.ts). Mudou só o preço: nada.
  -- Saiu mais peça: "saida"/"uso_em_os". Voltou peça pra prateleira:
  -- "entrada"/"ajuste" (não existe "des-uso em OS").
  if v_ordem.status not in ('orcamento', 'recusado') then
    for v_dif in
      select d.peca_id, sum(d.quantidade) as diferenca
        from (
          select v_novo.peca_id as peca_id, v_novo.quantidade as quantidade
           where v_novo.tipo = 'peca' and v_novo.peca_id is not null
          union all
          select v_original.peca_id, -v_original.quantidade
           where v_original.tipo = 'peca' and v_original.peca_id is not null
        ) d
       group by d.peca_id
      having sum(d.quantidade) <> 0
       order by d.peca_id
    loop
      if v_deposito is null then
        v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
      end if;
      insert into estoque_movimentos
        (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
      values (
        v_dif.peca_id,
        v_deposito,
        case when v_dif.diferenca > 0 then 'saida' else 'entrada' end,
        abs(v_dif.diferenca),
        case when v_dif.diferenca > 0 then 'uso_em_os' else 'ajuste' end,
        nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo)
          || ' (correção de item)',
        v_ordem.loja_id
      );
    end loop;
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = v_ordem_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Resolver pela fila (o item não muda, nem o autor do desconto)
-- ---------------------------------------------------------------------------

create or replace function resolver_desconto_sem_motivo(p_item uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
begin
  if length(v_motivo) not between 3 and 200 then
    raise exception 'O motivo do desconto precisa ter de 3 a 200 letras.' using errcode = 'SKDES';
  end if;
  update descontos_sem_motivo d
     set motivo = v_motivo, resolvido_em = now(), resolvido_por = auth.uid(),
         resolvido_por_nome = (select nome from operadores where id = auth.uid())
   where d.item_id = p_item and d.resolvido_em is null
     and operador_e_admin_da_loja(d.loja_id);
  if not found then
    raise exception 'Este desconto não está na fila, ou você não administra a loja dele.'
      using errcode = '42501';
  end if;
end;
$$;

comment on function resolver_desconto_sem_motivo(uuid, text) is
  '#1323 (0108). O administrador da loja diz o motivo de um desconto da fila, inclusive em OS já '
  'faturada. O item e o autor do desconto não mudam.';

revoke all on function resolver_desconto_sem_motivo(uuid, text) from public, anon;
grant execute on function resolver_desconto_sem_motivo(uuid, text) to authenticated;

insert into schema_versao (versao) values (108) on conflict do nothing;
