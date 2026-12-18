-- Sakura System — AutoCenter Edition
-- Migration 0099: a correção de valor mais firme (tarefa #1195; detalhes da
-- #1182, decisões da dona em 25/11/2026). Nenhuma regra de acerto da 0092
-- muda (abater, devolver, conta em aberto, "Manter o total").
--
-- O QUE ESTA MIGRATION FAZ:
--   1. A marca da correção deixa de ser o começo do texto (decisão 5):
--      `caixa_movimentos.correcao_id` liga a Entrada e a Devolução da correção
--      (e a Entrada de quando a diferença "fica a receber" é recebida) à linha
--      do histórico (`ordens_servico_trocas`). `contas_receber.correcao_id`
--      liga a conta nova da diferença à correção que a criou: é por ela que o
--      "Receber" sabe ligar a Entrada. O Caixa e o Painel reconhecem por essa
--      coluna. As duas chaves estrangeiras são conferidas só no FIM da
--      transação (`deferrable initially deferred`): a correção lança primeiro
--      e grava a linha do histórico por último, já com o id combinado.
--   2. O histórico guarda TODAS as contas que a correção mexeu (decisão 4):
--      `ordens_servico_trocas.contas_receber_ids`. A `conta_receber_id` fica
--      (a mais nova, como antes): a versão anterior do programa lê ela.
--   3. `corrigir_os_faturada` (mesma assinatura da 0092) passa a gravar as
--      ligações acima e só aceita as formas de pagamento que o programa
--      conhece (decisão 2): dinheiro, pix, cartao_debito, cartao_credito.
--   4. `receber_conta_receber(...)` (decisão 3): o "Receber" de Contas a
--      Receber numa transação só. Trava a conta (`for update`), confere que
--      ela ainda está pendente e com o valor que a tela mostrou, lança a
--      Entrada (ligada à correção, se a conta veio de uma) e marca a conta
--      recebida; tudo ou nada. Se uma correção mudou o valor ou zerou a conta
--      no meio, recusa (SKMUD) pedindo pra atualizar a tela. Antes, a tela
--      lançava no Caixa e depois marcava a conta, em dois passos e sem
--      conferir nada.
--   5. Preenche as ligações do que já existe (o que a 0092 já gravou): a
--      Entrada/Devolução apontada pelo histórico, a conta nova de cada
--      "fica a receber" e a Entrada de quando ela foi recebida.
--   6. (Parecer de 14/12/2026) O "Receber" a menos ou a mais nunca
--      encerra a conta em silêncio:
--      • a menos, "o restante fica a receber": a própria conta continua
--        pendente com o saldo, e a parte recebida vira uma linha recebida
--        (`origem = 'recebimento_parcial'`, `parcial_de_id` = a conta), com
--        a Entrada dela. A conta do faturamento continua uma só por OS;
--      • a menos, "abater o restante": só com a escolha explícita da tela; a
--        conta fecha com o que entrou, e o abatimento fica nela (quanto:
--        `valor_abatido`; quem: `abatido_por_id`, do login; quando:
--        `abatido_em`);
--      • a mais: só com o excedente confirmado; fica em `valor_excedente`.
--      Na conta recebida, `valor` passa a ser o que entrou no Caixa (igual à
--      Entrada); o valor que ela tinha é `valor + valor_abatido -
--      valor_excedente`.
--      Forma de pagamento: só as que a janela do Receber oferece (dinheiro,
--      pix, cartao_debito, cartao_credito, transferencia, outro); vazia ou
--      outra, recusa.
--      Quem recebeu (e quem corrigiu a OS) vem do login (`auth.uid()`),
--      nunca de um parâmetro: o `p_operador` da correção fica só pra manter
--      a assinatura da 0092 e é ignorado.
--   7. Taxa da maquininha no "Receber" no cartão: quem só tem Contas a
--      Receber lê a tabela de taxas e grava a taxa da Entrada de uma conta
--      a receber (policies da 0089 ganham esse caso; quem não tem o módulo
--      continua sem conseguir). O programa grava, como no faturamento.
--
-- A taxa da maquininha da diferença "paga agora" no cartão (decisão 1) é
-- gravada pelo programa depois da correção, pela `registrar_taxa_do_cartao`
-- da 0089, exatamente como no faturamento: nada muda no banco pra ela.
--
-- RODA COMO QUEM CHAMA (`security invoker`), como a 0092. Quem tem Contas a
-- Receber já pode lançar a Entrada, marcar a conta e criar a linha da parte
-- recebida (0061/0062/0075); o "Receber" pela função pede o mesmo. As únicas
-- policies que mudam são as três da taxa da maquininha (passo 7).
--
-- ORDEM AO SUBIR: migration ANTES da versão do programa (a versão nova chama
-- `receber_conta_receber`). Só acrescenta colunas com padrão e uma função; a
-- versão anterior continua funcionando igual. NÃO tem a linha de versão
-- mínima do programa. Uma Entrada recebida pela versão ANTERIOR do programa
-- (que lança sem a função) não ganha a ligação: rodar esta migration de novo
-- depois que todas as lojas atualizarem preenche essas também (passo 5).
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. As ligações com a linha do histórico
-- ---------------------------------------------------------------------------

alter table caixa_movimentos add column if not exists correcao_id uuid;
alter table caixa_movimentos drop constraint if exists caixa_movimentos_correcao_id_fkey;
alter table caixa_movimentos add constraint caixa_movimentos_correcao_id_fkey
  foreign key (correcao_id) references ordens_servico_trocas (id)
  on delete set null deferrable initially deferred;
drop index if exists caixa_movimentos_correcao_idx;
create index caixa_movimentos_correcao_idx
  on caixa_movimentos (correcao_id) where correcao_id is not null;

comment on column caixa_movimentos.correcao_id is
  '#1195. A linha do histórico (ordens_servico_trocas) da correção de OS faturada que este '
  'lançamento acerta: a Entrada da diferença, a Devolução, ou a Entrada de quando a diferença '
  'que ficou a receber foi recebida. O Caixa e o Painel reconhecem o acerto por ela (lucro e '
  'custo zero), não pelo texto. Nulo nos outros lançamentos.';

alter table contas_receber add column if not exists correcao_id uuid;
alter table contas_receber drop constraint if exists contas_receber_correcao_id_fkey;
alter table contas_receber add constraint contas_receber_correcao_id_fkey
  foreign key (correcao_id) references ordens_servico_trocas (id)
  on delete set null deferrable initially deferred;

comment on column contas_receber.correcao_id is
  '#1195. Na conta da diferença que ficou a receber (origem correcao): a correção que a '
  'criou. O "Receber" copia pra Entrada do Caixa.';

-- ---------------------------------------------------------------------------
-- 2. O histórico guarda todas as contas mexidas
-- ---------------------------------------------------------------------------

alter table ordens_servico_trocas
  add column if not exists contas_receber_ids uuid[] not null default '{}';

comment on column ordens_servico_trocas.contas_receber_ids is
  '#1195. Todas as contas a receber que a correção criou ou mudou (as abatidas, a do '
  'faturamento que mudou de valor, a conta nova da diferença). conta_receber_id continua '
  'sendo a mais nova, pra versão anterior do programa.';

-- ---------------------------------------------------------------------------
-- 5. O que a 0092 já gravou ganha as ligações (só o que ainda não tem)
-- ---------------------------------------------------------------------------

update ordens_servico_trocas
   set contas_receber_ids = array[conta_receber_id]
 where conta_receber_id is not null
   and contas_receber_ids = '{}';

update caixa_movimentos m
   set correcao_id = t.id
  from ordens_servico_trocas t
 where t.caixa_movimento_id = m.id
   and m.correcao_id is null;

update contas_receber c
   set correcao_id = t.id
  from ordens_servico_trocas t
 where t.acerto = 'a_receber'
   and t.conta_receber_id = c.id
   and c.origem = 'correcao'
   and c.correcao_id is null;

update caixa_movimentos m
   set correcao_id = c.correcao_id
  from contas_receber c
 where c.caixa_movimento_id = m.id
   and c.correcao_id is not null
   and m.correcao_id is null;

-- Os updates do passo 5 mexem nas colunas das chaves estrangeiras
-- conferidas só no fim da transação (`deferrable initially deferred`,
-- passo 1): dentro de uma transação só (SQL Editor, botão de atualizar
-- os bancos), isso deixa evento de gatilho pendente, e o Postgres recusa
-- o `alter table` do passo 6 na mesma transação (erro 55006, visto no
-- banco de teste em 17/12/2026). Conferir as chaves agora descarrega o
-- pendente; o resto da migration não grava nada que dependa da
-- conferência adiada, e a próxima transação volta ao adiado normal.
set constraints all immediate;

-- ---------------------------------------------------------------------------
-- 6. O recebimento a menos ou a mais deixa rastro
-- ---------------------------------------------------------------------------

alter table contas_receber drop constraint if exists ck_contas_receber_origem;
alter table contas_receber add constraint ck_contas_receber_origem
  check (origem in ('faturamento', 'correcao', 'recebimento_parcial'));

comment on column contas_receber.origem is
  '#1182/#1195. faturamento: a conta criada ao faturar a OS "a receber depois" (uma só por OS). '
  'correcao: a diferença de uma correção de OS faturada que ficou a receber (pode haver várias). '
  'recebimento_parcial: a parte recebida de uma conta que ficou com saldo pendente '
  '(parcial_de_id aponta a conta; nasce recebida, com a Entrada dela).';

alter table contas_receber add column if not exists parcial_de_id uuid;
alter table contas_receber drop constraint if exists contas_receber_parcial_de_id_fkey;
alter table contas_receber add constraint contas_receber_parcial_de_id_fkey
  foreign key (parcial_de_id) references contas_receber (id) on delete set null;
drop index if exists contas_receber_parcial_de_idx;
create index contas_receber_parcial_de_idx
  on contas_receber (parcial_de_id) where parcial_de_id is not null;

alter table contas_receber add column if not exists valor_abatido numeric(12, 2);
alter table contas_receber add column if not exists abatido_por_id uuid;
alter table contas_receber drop constraint if exists contas_receber_abatido_por_id_fkey;
alter table contas_receber add constraint contas_receber_abatido_por_id_fkey
  foreign key (abatido_por_id) references operadores (id) on delete set null;
alter table contas_receber add column if not exists abatido_em timestamptz;
alter table contas_receber add column if not exists valor_excedente numeric(12, 2);

alter table contas_receber drop constraint if exists ck_contas_receber_abatimento;
alter table contas_receber add constraint ck_contas_receber_abatimento
  check (valor_abatido is null or (valor_abatido > 0 and abatido_em is not null));
alter table contas_receber drop constraint if exists ck_contas_receber_excedente;
alter table contas_receber add constraint ck_contas_receber_excedente
  check (valor_excedente is null or valor_excedente > 0);

comment on column contas_receber.parcial_de_id is
  '#1195 (parecer de 14/12). Na linha de origem recebimento_parcial: a conta que foi recebida '
  'em parte e continua pendente com o saldo.';
comment on column contas_receber.valor_abatido is
  '#1195 (parecer de 14/12). O que foi perdoado no recebimento a menos, com a escolha explícita '
  'de abater na tela. A conta fecha com valor = o que entrou no Caixa.';
comment on column contas_receber.abatido_por_id is
  '#1195. Quem abateu (do login, nunca da tela).';
comment on column contas_receber.abatido_em is
  '#1195. Quando abateu.';
comment on column contas_receber.valor_excedente is
  '#1195 (parecer de 14/12). O que entrou a mais que a conta, com o excedente confirmado na '
  'tela. A conta fecha com valor = o que entrou no Caixa.';

-- ---------------------------------------------------------------------------
-- 7. A taxa da maquininha no "Receber" (policies da 0089)
-- ---------------------------------------------------------------------------
-- Quem só tem Contas a Receber: lê a tabela de taxas (pra calcular) e grava
-- a taxa SÓ de uma Entrada ligada a uma conta a receber da loja. Os outros
-- casos ficam iguais aos da 0089.

drop policy if exists "configuracoes_taxas_maquininha_leitura" on configuracoes_taxas_maquininha;
create policy "configuracoes_taxas_maquininha_leitura" on configuracoes_taxas_maquininha
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('relatorios'))
      or (select operador_tem_permissao('ordens_servico'))
      or (select operador_tem_permissao('contas_receber'))
    )
  );

drop policy if exists "caixa_taxas_cartao_insercao" on caixa_taxas_cartao;
create policy "caixa_taxas_cartao_insercao" on caixa_taxas_cartao
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('ordens_servico'))
      or (
        (select operador_tem_permissao('contas_receber'))
        and caixa_movimento_de_conta_receber(movimento_id, loja_id)
      )
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_taxas_cartao.movimento_id
         and m.loja_id = caixa_taxas_cartao.loja_id
         and m.tipo = 'entrada'
    )
  );

drop policy if exists "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber;
create policy "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('ordens_servico'))
      or (
        (select operador_tem_permissao('contas_receber'))
        and caixa_movimento_de_conta_receber(movimento_id, loja_id)
      )
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_cartao_a_receber.movimento_id
         and m.loja_id = caixa_cartao_a_receber.loja_id
         and m.tipo = 'entrada'
    )
  );

-- ---------------------------------------------------------------------------
-- 3. A correção (a da 0092, com as ligações e a forma conferida)
-- ---------------------------------------------------------------------------

drop function if exists corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid);

create or replace function corrigir_os_faturada(
  p_ordem uuid,
  p_itens jsonb,
  p_motivo text,
  p_hoje date,
  p_total_faturado numeric,
  p_acerto text,
  p_forma_pagamento text,
  p_vencimento date,
  p_chave uuid,
  p_aceita_estoque_negativo boolean,
  p_operador uuid
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_forma text := nullif(trim(coalesce(p_forma_pagamento, '')), '');
  v_nome text;
  v_existente record;
  v_antes jsonb;
  v_depois jsonb;
  v_total_antes numeric;
  v_total_depois numeric;
  v_diferenca numeric(12,2);
  v_ids_lista uuid[];
  v_item jsonb;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_referencia text;
  v_dif record;
  v_negativas text;
  v_conta contas_receber%rowtype;
  v_conta_em_aberto boolean;
  v_pendente_correcao numeric := 0;
  v_resto numeric;
  v_abate numeric;
  v_c record;
  v_acerto_vale boolean;
  v_categoria uuid;
  v_movimento uuid;
  v_conta_id uuid;
  v_linha uuid;
  v_contas uuid[] := '{}';
begin
  if p_chave is null then
    raise exception 'Faltou a identificação desta correção. Feche a janela, abra de novo e tente outra vez.';
  end if;

  -- 1. A trava (decisão 1 da 0071).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  -- 2. Só o gerente (admin da loja da OS).
  if not operador_e_admin_da_loja(v_ordem.loja_id) then
    raise exception 'Só quem é gerente (administrador da loja) pode corrigir uma OS já faturada.';
  end if;

  -- 3. A mesma correção de novo (clique duplo, ou a resposta se perdeu):
  -- devolve a linha que já foi gravada e não faz mais nada. Vem DEPOIS da
  -- trava: uma segunda chamada simultânea espera a primeira terminar e então
  -- enxerga a linha dela.
  select id, ordem_servico_id into v_existente
    from ordens_servico_trocas
   where chave = p_chave;
  if found then
    if v_existente.ordem_servico_id <> v_ordem.id then
      raise exception 'Esta correção já foi usada em outra OS. Feche a janela, abra de novo e tente outra vez.';
    end if;
    return v_existente.id;
  end if;

  -- #1195: o id da linha do histórico nasce AGORA, pra Entrada, Devolução e
  -- conta nova da diferença já nascerem ligadas a ela (a chave estrangeira
  -- só confere no fim da transação, quando a linha já existe).
  v_linha := gen_random_uuid();

  -- 4. Só OS faturada: as outras corrigem item pelo caminho comum.
  if v_ordem.status <> 'faturada' then
    raise exception 'Esta OS ainda não foi faturada: corrija os itens direto na OS.';
  end if;

  -- 5. Nota fiscal emitida (não cancelada) bloqueia: a nota ficaria
  -- diferente da OS. A tela leva à janela de cancelar a nota.
  if exists (
    select 1 from notas_fiscais_arquivos
     where ordem_servico_id = v_ordem.id
       and coalesce(status, '') <> 'cancelado'
  ) then
    raise exception 'Esta OS já tem nota fiscal emitida: não dá pra corrigir, porque a nota ficaria diferente da OS. Cancele a nota antes (o cancelamento tem prazo) e depois corrija.'
      using errcode = 'SKNOT';
  end if;

  -- 6. O caixa de HOJE (o dia no relógio da loja) fechado bloqueia: a
  -- diferença entraria nele. O do dia da fatura não trava mais.
  if p_hoje is null
     or abs(p_hoje - (now() at time zone 'UTC')::date) > 1 then
    raise exception 'Não deu pra saber o dia de hoje (confira a data e a hora deste computador) e tente de novo.';
  end if;
  if exists (
    select 1 from fechamentos_caixa
     where loja_id = v_ordem.loja_id and data = p_hoje
  ) then
    raise exception 'O caixa de hoje já foi fechado: desfaça o fechamento de hoje no Caixa antes de corrigir a OS.'
      using errcode = 'SKCXH';
  end if;

  -- 7. O motivo.
  if length(v_motivo) < 3 then
    raise exception 'Diga o motivo da correção (por exemplo: "faltou lançar o alinhamento").';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A OS precisa continuar com pelo menos um item.';
  end if;

  if p_acerto is not null
     and p_acerto not in ('conta_aberta', 'pago_agora', 'a_receber', 'devolvido') then
    raise exception 'Jeito de acertar a diferença desconhecido. Atualize o programa e tente de novo.';
  end if;

  -- 8. Os itens como estão AGORA no banco (presos até o fim), e o total
  -- faturado que a tela mostrou tem que ser este (a folga de meio centavo da
  -- 0086).
  perform 1 from ordens_servico_itens where ordem_servico_id = v_ordem.id for update;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_antes, v_antes
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  if p_total_faturado is null or abs(v_total_antes - p_total_faturado) > 0.005 then
    raise exception 'A OS mudou em outro computador. Atualize e tente de novo.'
      using errcode = 'SKMUD';
  end if;

  -- Os ids da lista precisam ser desta OS, e cada um uma vez só.
  select coalesce(array_agg((e ->> 'id')::uuid), '{}')
    into v_ids_lista
    from jsonb_array_elements(p_itens) e
   where nullif(e ->> 'id', '') is not null;
  if (select count(distinct x) from unnest(v_ids_lista) x) <> coalesce(array_length(v_ids_lista, 1), 0) then
    raise exception 'A lista de itens veio com um item repetido. Atualize a OS e tente de novo.';
  end if;
  if exists (
    select 1 from unnest(v_ids_lista) x
     where not exists (select 1 from ordens_servico_itens i where i.id = x and i.ordem_servico_id = v_ordem.id)
  ) then
    raise exception 'Um dos itens não é mais desta OS (talvez tenha mudado em outro computador). Atualize a OS e tente de novo.';
  end if;

  -- 9. Sai o que não está na lista; corrige os que ficam e grava os novos
  -- (igual à 0087).
  delete from ordens_servico_itens
   where ordem_servico_id = v_ordem.id
     and not (id = any (v_ids_lista));

  for v_item in select e from jsonb_array_elements(p_itens) e loop
    if nullif(v_item ->> 'id', '') is not null then
      select * into v_original from ordens_servico_itens where id = (v_item ->> 'id')::uuid;
      v_novo := jsonb_populate_record(v_original, v_item - 'id' - 'ordem_servico_id');
      update ordens_servico_itens
         set tipo           = v_novo.tipo,
             peca_id        = v_novo.peca_id,
             servico_id     = v_novo.servico_id,
             tecnico_id     = v_novo.tecnico_id,
             descricao      = v_novo.descricao,
             quantidade     = v_novo.quantidade,
             preco_unitario = v_novo.preco_unitario,
             desconto       = v_novo.desconto,
             custo_unitario = v_novo.custo_unitario
       where id = v_original.id;
    else
      v_novo := jsonb_populate_record(null::ordens_servico_itens, v_item - 'id');
      insert into ordens_servico_itens
        (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao,
         quantidade, preco_unitario, desconto, custo_unitario)
      values
        (v_ordem.id, v_novo.tipo, v_novo.peca_id, v_novo.servico_id, v_novo.tecnico_id, v_novo.descricao,
         v_novo.quantidade, coalesce(v_novo.preco_unitario, 0), coalesce(v_novo.desconto, 0), v_novo.custo_unitario);
    end if;
  end loop;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_depois, v_depois
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  -- Peça sem cadastro (avulsa, 0066) só se já estava na OS assim (igual à 0087).
  if exists (
    select 1 from jsonb_array_elements(v_depois) d
     where d ->> 'tipo' = 'peca' and nullif(d ->> 'peca_id', '') is null
       and not exists (
         select 1 from jsonb_array_elements(v_antes) a
          where a ->> 'id' = d ->> 'id' and a ->> 'tipo' = 'peca' and nullif(a ->> 'peca_id', '') is null
       )
  ) then
    raise exception 'Escolha a peça do cadastro em cada linha de peça.';
  end if;

  -- 10. A diferença, no centavo (até meio centavo é zero, como na 0086), e o
  -- acerto que vale pro caso, decidido AQUI com a conta do faturamento presa.
  if abs(v_total_depois - v_total_antes) <= 0.005 then
    v_diferenca := 0;
  else
    v_diferenca := round(v_total_depois - v_total_antes, 2);
  end if;

  select * into v_conta
    from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'faturamento'
   for update;
  v_conta_em_aberto := found and v_conta.status = 'pendente';

  -- O que ainda falta receber de correções ANTERIORES ("fica a receber").
  -- Quando o total desce, isso é abatido antes de qualquer devolução: senão
  -- sairia do Caixa um dinheiro que o cliente nunca pagou, e a conta da
  -- diferença continuaria em aberto.
  perform 1 from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente'
   for update;
  select coalesce(sum(valor), 0) into v_pendente_correcao
    from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente';

  if v_diferenca = 0 then
    v_acerto_vale := p_acerto is null;
  elsif v_conta_em_aberto then
    v_acerto_vale := p_acerto = 'conta_aberta';
  elsif v_diferenca > 0 then
    v_acerto_vale := p_acerto in ('pago_agora', 'a_receber');
  elsif v_pendente_correcao >= -v_diferenca then
    -- Desce e cabe no que ainda falta receber das correções: abate a(s)
    -- conta(s), nada sai do Caixa.
    v_acerto_vale := p_acerto = 'conta_aberta';
  else
    -- Desce mais do que falta receber (ou não falta nada): devolve. O que
    -- ainda faltava receber das correções é abatido antes, no passo 12, e só
    -- o excesso sai do Caixa (a dona, 24/11/2026: numa correção só).
    v_acerto_vale := p_acerto = 'devolvido';
  end if;
  if not coalesce(v_acerto_vale, false) then
    raise exception 'A situação desta OS mudou (o total, ou a conta a receber dela, mudou em outro computador). Atualize e tente de novo.'
      using errcode = 'SKMUD';
  end if;

  -- O que cada acerto precisa, antes de mexer em estoque e dinheiro.
  if p_acerto in ('pago_agora', 'devolvido') and v_forma is null then
    raise exception 'Escolha a forma de pagamento.';
  end if;
  -- #1195, decisão 2: só as formas que o programa conhece (src/types/os.ts,
  -- FORMA_PAGAMENTO_LABEL). Antes só a tela restringia.
  if p_acerto in ('pago_agora', 'devolvido')
     and v_forma not in ('dinheiro', 'pix', 'cartao_debito', 'cartao_credito') then
    raise exception 'Forma de pagamento desconhecida (%). Atualize o programa e tente de novo.', v_forma;
  end if;
  if p_acerto = 'a_receber' then
    if p_vencimento is null then
      raise exception 'Informe o vencimento da diferença.';
    end if;
    if p_vencimento < p_hoje then
      raise exception 'O vencimento não pode ser antes de hoje.';
    end if;
  end if;

  -- 11. O estoque, pela diferença de cada peça do cadastro (igual à 0087).
  v_nome := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo);
  v_referencia := v_nome || ' (correção depois de faturada)';
  for v_dif in
    select d.peca_id, sum(d.quantidade) as diferenca
      from (
        select (e ->> 'peca_id')::uuid as peca_id, (e ->> 'quantidade')::numeric as quantidade
          from jsonb_array_elements(v_depois) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
        union all
        select (e ->> 'peca_id')::uuid, -(e ->> 'quantidade')::numeric
          from jsonb_array_elements(v_antes) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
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
      v_referencia,
      v_ordem.loja_id
    );

    -- Peça que baixou e ficou negativa, sem a pessoa ter confirmado.
    if v_dif.diferenca > 0 and not coalesce(p_aceita_estoque_negativo, false) then
      if (select coalesce(sum(case tipo when 'entrada' then quantidade else -quantidade end), 0)
            from estoque_movimentos
           where peca_id = v_dif.peca_id and loja_id = v_ordem.loja_id) < 0 then
        v_negativas := concat_ws(', ', v_negativas,
          (select descricao from pecas where id = v_dif.peca_id));
      end if;
    end if;
  end loop;

  if v_negativas is not null then
    raise exception 'O estoque ficaria negativo: %. Confira e confirme de novo se quiser seguir assim.', v_negativas
      using errcode = 'SKNEG';
  end if;

  -- 12. O dinheiro. `now()` é o momento de agora, que no relógio da loja é
  -- `p_hoje`: a diferença cai no Caixa de hoje, nunca no dia da fatura.
  -- Desceu sem a conta do faturamento em aberto: primeiro abate o que falta
  -- receber das correções anteriores, da mais nova pra mais velha. A conta
  -- que zera NÃO é apagada (a dona, 24/11/2026): fica encerrada ("recebido",
  -- valor zero, sem lançamento no Caixa), e o histórico guarda a ligação. O
  -- que passar do abatido (v_resto) é devolvido no 'devolvido', abaixo.
  v_resto := 0;
  if v_diferenca < 0 and not v_conta_em_aberto and p_acerto in ('conta_aberta', 'devolvido') then
    v_resto := -v_diferenca;
    for v_c in
      select id, valor from contas_receber
       where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente'
       order by criado_em desc, id desc
    loop
      exit when v_resto <= 0;
      v_abate := least(v_c.valor, v_resto);
      if v_c.valor - v_abate <= 0 then
        update contas_receber
           set valor = 0,
               status = 'recebido',
               data_recebimento = now(),
               descricao = descricao || ' (abatida na correção)'
         where id = v_c.id;
      else
        update contas_receber set valor = v_c.valor - v_abate where id = v_c.id;
      end if;
      if not found then
        raise exception 'Você não tem permissão pra mudar a conta a receber desta OS.';
      end if;
      -- A primeira mexida (a mais nova) é a que `conta_receber_id` aponta (a
      -- versão anterior do programa lê ela); TODAS vão em `contas_receber_ids`
      -- (#1195, decisão 4).
      v_conta_id := coalesce(v_conta_id, v_c.id);
      v_contas := v_contas || v_c.id;
      v_resto := round(v_resto - v_abate, 2);
    end loop;
  end if;

  if p_acerto = 'conta_aberta' and not v_conta_em_aberto then
    -- Já abatido acima: cabia inteiro no que faltava receber.
    if v_resto > 0 then
      raise exception 'A situação desta OS mudou (a conta a receber dela mudou em outro computador). Atualize e tente de novo.'
        using errcode = 'SKMUD';
    end if;

  elsif p_acerto = 'conta_aberta' then
    if v_conta.valor + v_diferenca < 0 then
      raise exception 'A conta a receber desta OS ficaria negativa (% + %). Confira os itens.',
        dinheiro_br(v_conta.valor), dinheiro_br(v_diferenca);
    end if;
    update contas_receber
       set valor = v_conta.valor + v_diferenca
     where id = v_conta.id;
    if not found then
      raise exception 'Você não tem permissão pra mudar a conta a receber desta OS.';
    end if;
    v_conta_id := v_conta.id;
    v_contas := v_contas || v_conta.id;

  elsif p_acerto = 'pago_agora' then
    insert into caixa_movimentos
      (loja_id, data, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id, correcao_id)
    values
      (v_ordem.loja_id, now(), v_ordem.id, 'entrada', v_forma, v_diferenca,
       'Correção da ' || v_nome, null, v_linha)
    returning id into v_movimento;

  elsif p_acerto = 'a_receber' then
    insert into contas_receber
      (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, status, origem, correcao_id)
    values
      (v_ordem.loja_id, v_ordem.cliente_id, v_ordem.id, 'Diferença da correção da ' || v_nome,
       v_diferenca, p_vencimento, 'pendente', 'correcao', v_linha)
    returning id into v_conta_id;
    v_contas := v_contas || v_conta_id;

  elsif p_acerto = 'devolvido' then
    select id into v_categoria
      from categorias_caixa
     where nome = 'Devolução ao cliente' and tipo = 'saida';
    if v_categoria is null then
      -- A primeira devolução cria a categoria, "a classificar" (0088: o grupo
      -- do DRE é a loja que escolhe; nada é classificado sozinho).
      insert into categorias_caixa (nome, tipo, grupo)
      values ('Devolução ao cliente', 'saida', 'a_classificar')
      on conflict (nome, tipo) do nothing
      returning id into v_categoria;
      if v_categoria is null then
        select id into v_categoria
          from categorias_caixa
         where nome = 'Devolução ao cliente' and tipo = 'saida';
      end if;
    end if;
    -- LIGADA à OS (a dona, 24/11/2026): é "recebido a menos" daquela OS. O
    -- programa trata a saída ligada a uma OS assim: desconta do recebido nas
    -- Relações (não é despesa), aparece nas Saídas do Caixa (é dinheiro que
    -- saiu da gaveta) e fica fora dos pagamentos da OS (NFC-e, garantia).
    -- Só o que passou do abatido (sem correção a receber: a diferença toda).
    insert into caixa_movimentos
      (loja_id, data, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id, correcao_id)
    values
      (v_ordem.loja_id, now(), v_ordem.id, 'saida', v_forma, v_resto,
       'Devolução da correção da ' || v_nome, v_categoria, v_linha)
    returning id into v_movimento;
  end if;

  -- 13. O histórico, e quem mexeu por último.
  insert into ordens_servico_trocas
    (id, ordem_servico_id, loja_id, tipo, operador_id, operador_nome, motivo, itens_antes, itens_depois,
     total, total_antes, total_depois, acerto, caixa_movimento_id, conta_receber_id, contas_receber_ids, chave)
  values (
    v_linha, v_ordem.id, v_ordem.loja_id,
    case when v_diferenca = 0 then 'troca' else 'correcao_valor' end,
    auth.uid(),
    (select nome from operadores where id = auth.uid()),
    v_motivo, v_antes, v_depois,
    round(v_total_depois, 2), round(v_total_antes, 2), round(v_total_depois, 2),
    case when v_diferenca = 0 then null else p_acerto end,
    v_movimento, v_conta_id, v_contas, p_chave
  )
  returning id into v_linha;

  -- Quem mexeu vem do login, nunca da tela (parecer de 14/12): o
  -- `p_operador` fica só pra manter a assinatura da 0092 e é ignorado.
  update ordens_servico set atualizado_por_id = auth.uid() where id = v_ordem.id;

  return v_linha;
end;
$$;

comment on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) is
  '#1182/#1195. Corrige peça, serviço e valor de uma OS FATURADA, com a OS travada, numa '
  'transação só. Só admin da loja; nota fiscal não cancelada (SKNOT), caixa de hoje '
  'fechado (SKCXH) e sem motivo recusam; total faturado diferente do banco ou acerto que '
  'não vale pro caso: SKMUD; estoque negativo sem confirmação: SKNEG. A diferença: conta '
  'do faturamento em aberto muda de valor; senão Entrada no Caixa de hoje, conta nova só '
  'da diferença, ou Saída "Devolução ao cliente". Mesma p_chave de novo devolve a mesma '
  'linha sem lançar nada. Grava o histórico em ordens_servico_trocas (todas as contas mexidas '
  'em contas_receber_ids) e liga a Entrada, a Devolução e a conta nova a ele (correcao_id). '
  'Só as formas dinheiro, pix, cartao_debito e cartao_credito. Pela RLS de quem chama.';

revoke all on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) from public, anon;
grant execute on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. O "Receber" de Contas a Receber, numa transação só
-- ---------------------------------------------------------------------------
-- p_valor_esperado: o valor da conta que a tela mostrou.
-- p_valor_recebido: o que o cliente pagou.
-- p_diferenca: o que fazer quando o recebido não é o valor da conta (a tela
--   pergunta; nunca implícito, parecer de 14/12/2026):
--     'fica_pendente' (a menos): a conta continua pendente com o saldo;
--     'abater'        (a menos): perdoa o restante, registrado na conta;
--     'excedente'     (a mais):  o cliente pagou a mais, registrado na conta.
--   Recebido igual à conta: ignorado.
-- Quem recebeu vem do login (auth.uid()), nunca da tela.
-- Devolve o id da Entrada lançada no Caixa.

-- A assinatura de antes (com p_operador) nunca chegou a uma loja, mas sai
-- pelo nome certo se esta migration rodar de novo por cima de um ensaio.
drop function if exists receber_conta_receber(uuid, numeric, numeric, text, uuid);
drop function if exists receber_conta_receber(uuid, numeric, numeric, text, text);

create or replace function receber_conta_receber(
  p_conta uuid,
  p_valor_esperado numeric,
  p_valor_recebido numeric,
  p_forma_pagamento text,
  p_diferenca text default null
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_conta contas_receber%rowtype;
  v_forma text := nullif(trim(coalesce(p_forma_pagamento, '')), '');
  v_movimento uuid := gen_random_uuid();
  v_operador uuid := auth.uid();
  v_recebido numeric := round(coalesce(p_valor_recebido, 0), 2);
  v_falta numeric;
begin
  if v_operador is null then
    raise exception 'Entre de novo no programa e tente outra vez.';
  end if;
  if v_recebido <= 0 then
    raise exception 'Informe o valor recebido (maior que zero).';
  end if;
  -- As formas que a janela do Receber oferece (src/schemas/caixa.ts,
  -- FORMAS_DO_LANCAMENTO). Vazia não vale: a janela sempre manda uma.
  if v_forma is null then
    raise exception 'Escolha a forma de pagamento.';
  end if;
  if v_forma not in ('dinheiro', 'pix', 'cartao_debito', 'cartao_credito', 'transferencia', 'outro') then
    raise exception 'Forma de pagamento desconhecida (%). Atualize o programa e tente de novo.', v_forma;
  end if;

  -- A trava: uma correção da OS (ou outro computador recebendo a mesma conta)
  -- espera este recebimento terminar, e vice-versa.
  select * into v_conta from contas_receber where id = p_conta for update;
  if not found then
    raise exception 'Esta conta não foi encontrada (talvez tenha sido apagada em outro computador, ou você não tem acesso a ela). Atualize a tela.';
  end if;

  if v_conta.status <> 'pendente' then
    raise exception 'Esta conta já foi recebida (ou foi abatida numa correção da OS) em outro computador. Atualize a tela.'
      using errcode = 'SKMUD';
  end if;

  -- O valor que a tela mostrou tem que ser o de agora (a folga de meio
  -- centavo da 0086).
  if p_valor_esperado is null or abs(v_conta.valor - p_valor_esperado) > 0.005 then
    raise exception 'O valor desta conta mudou em outro computador (uma correção da OS mexeu nela): agora é %. Atualize a tela e confira antes de receber.',
      dinheiro_br(v_conta.valor)
      using errcode = 'SKMUD';
  end if;

  -- A menos ou a mais: só com a escolha explícita, nunca em silêncio.
  v_falta := round(v_conta.valor - v_recebido, 2);
  if v_falta > 0 and p_diferenca is distinct from 'fica_pendente' and p_diferenca is distinct from 'abater' then
    raise exception 'Foram recebidos % de uma conta de %: escolha se o restante (%) fica a receber ou é abatido.',
      dinheiro_br(v_recebido), dinheiro_br(v_conta.valor), dinheiro_br(v_falta);
  end if;
  if v_falta < 0 and p_diferenca is distinct from 'excedente' then
    raise exception 'Foram recebidos % de uma conta de % (% a mais): confirme o valor a mais antes de receber.',
      dinheiro_br(v_recebido), dinheiro_br(v_conta.valor), dinheiro_br(-v_falta);
  end if;

  -- Sem `data`: o padrão é agora, como a tela fazia.
  insert into caixa_movimentos
    (id, loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id, correcao_id)
  values
    (v_movimento, v_conta.loja_id, v_conta.ordem_servico_id, 'entrada', v_forma,
     v_recebido, v_conta.descricao, null, v_conta.correcao_id);

  if v_falta > 0 and p_diferenca = 'fica_pendente' then
    -- A parte recebida vira uma linha recebida (com a Entrada); a própria
    -- conta continua pendente com o saldo, visível na lista e na ficha. A
    -- conta do faturamento continua uma só por OS (a linha nova é de outra
    -- origem), e a correção da OS segue mexendo nela.
    insert into contas_receber
      (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, status, origem,
       correcao_id, parcial_de_id, data_recebimento, caixa_movimento_id, operador_id)
    values
      (v_conta.loja_id, v_conta.cliente_id, v_conta.ordem_servico_id,
       v_conta.descricao || ' (parte recebida)', v_recebido, v_conta.vencimento, 'recebido',
       'recebimento_parcial', v_conta.correcao_id, v_conta.id, now(), v_movimento, v_operador);
    update contas_receber set valor = v_falta where id = v_conta.id;
  else
    -- Recebida: `valor` passa a ser o que entrou (igual à Entrada); o
    -- abatimento ou o excedente ficam registrados na própria conta.
    update contas_receber
       set status = 'recebido',
           data_recebimento = now(),
           caixa_movimento_id = v_movimento,
           operador_id = v_operador,
           valor = v_recebido,
           valor_abatido = case when v_falta > 0 then v_falta end,
           abatido_por_id = case when v_falta > 0 then v_operador end,
           abatido_em = case when v_falta > 0 then now() end,
           valor_excedente = case when v_falta < 0 then -v_falta end
     where id = v_conta.id;
  end if;
  if not found then
    raise exception 'Você não tem permissão pra marcar esta conta como recebida.';
  end if;

  return v_movimento;
end;
$$;

comment on function receber_conta_receber(uuid, numeric, numeric, text, text) is
  '#1195. Recebe uma conta a receber numa transação só: trava a conta, confere que ainda '
  'está pendente e com o valor que a tela mostrou (senão SKMUD, sem lançar nada), lança a '
  'Entrada no Caixa (ligada à correção da OS, se a conta veio de uma) e marca a conta '
  'recebida. A menos: o restante fica pendente na conta (a parte recebida vira linha '
  'recebimento_parcial) ou é abatido com registro; a mais: só confirmado, com registro. '
  'Só as formas da janela; quem recebeu vem do login. Pela RLS de quem chama.';

revoke all on function receber_conta_receber(uuid, numeric, numeric, text, text) from public, anon;
grant execute on function receber_conta_receber(uuid, numeric, numeric, text, text) to authenticated;

insert into schema_versao (versao) values (99) on conflict do nothing;
