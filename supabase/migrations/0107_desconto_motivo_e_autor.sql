-- Sakura System — AutoCenter Edition
-- Migration 0107: o desconto do item ganha motivo e autor, e o limite dele vale
-- em todo banco (Leva 9 · onda 0 · 0.8, #1323)
--
-- NUMERAÇÃO. Provisória: pega o próximo número livre na hora do merge (decisão
-- da dona, 11/12/2026). A 0108 (a exigência do motivo) anda sempre junto, logo
-- depois desta.
--
-- O PROBLEMA. O limite do desconto (`ck_ordens_servico_itens_desconto`, 0060)
-- só foi criado no banco que estava limpo naquele dia; no que tinha item fora
-- da regra ele falta até hoje. E nenhum desconto diz por que foi dado nem por
-- quem.
--
-- O QUE ESTA MIGRATION FAZ (e nada disto atrapalha a versão antiga do programa):
--   1. `ordens_servico_itens` ganha `desconto_motivo`, `desconto_por` (o login)
--      e `desconto_por_nome` (o nome gravado junto, como na auditoria da 0053 e
--      no histórico da 0087: continua certo se o operador mudar ou sair, e a
--      tela mostra sem depender de ler a tabela de operadores).
--   2. Um gatilho no item (`ordens_servico_itens_regra_do_desconto`), pra
--      qualquer caminho (as funções da 0071, o insert direto da OS nova, a
--      correção da OS faturada):
--        • recusa desconto negativo ou maior que quantidade x preço, com o
--          nome da trava da 0060 (a tela já traduz). Vale no banco sem ela;
--        • quem deu o desconto vem do LOGIN, nunca da tela;
--        • sem desconto, o motivo e o autor ficam vazios;
--        • na OS JÁ FATURADA (a correção da 0087/0099, que tem o motivo dela no
--          histórico), o desconto novo ganha um motivo que aponta pro histórico.
--   3. Um gatilho na OS: item com desconto maior que o próprio valor trava o
--      FATURAR (por `faturar_ordem`, por `marcar_ordem_faturada` ou por update
--      direto) até alguém corrigir o item. OS já faturada não é tocada.
--   4. As duas funções de item (0071) passam a gravar o motivo que o programa
--      manda. Mesma assinatura; o resto delas é igual.
--   5. A trava da 0060 é criada se faltava e o banco está limpo hoje. Se não
--      está, a migration LISTA quantos itens há (sem número de OS nem cliente)
--      e NÃO MUDA NADA. Pra ver um a um: `listar-itens-fora-da-regra.sql`.
--
-- POR QUE GATILHO, E NÃO `check ... not valid`. O `not valid` confere a linha
-- velha em QUALQUER update dela. Num banco com item fora da regra, juntar duas
-- peças ou ligar uma peça avulsa ao cadastro (que só mexem no `peca_id`)
-- passaria a falhar por causa de um desconto antigo. O gatilho só olha quem
-- mexe em quantidade, preço ou desconto.
--
-- ORDEM DE SUBIR: ANTES da versão do programa que manda o motivo (senão a OS
-- nova com desconto falha, porque a coluna não existe, e sobra uma OS vazia a
-- cada "Salvar"). Só acrescenta; sem
-- versao-minima-do-programa.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. As colunas
-- ---------------------------------------------------------------------------

alter table ordens_servico_itens add column if not exists desconto_motivo text;
alter table ordens_servico_itens add column if not exists desconto_por uuid;
alter table ordens_servico_itens add column if not exists desconto_por_nome text;

alter table ordens_servico_itens drop constraint if exists ordens_servico_itens_desconto_por_fkey;
alter table ordens_servico_itens add constraint ordens_servico_itens_desconto_por_fkey
  foreign key (desconto_por) references operadores (id) on delete set null;

alter table ordens_servico_itens drop constraint if exists ck_ordens_servico_itens_desconto_motivo;
alter table ordens_servico_itens add constraint ck_ordens_servico_itens_desconto_motivo
  check (desconto_motivo is null or length(desconto_motivo) between 3 and 200);

comment on column ordens_servico_itens.desconto_motivo is
  '#1323. Por que o desconto foi dado. Vazio sem desconto, e nos descontos de antes da 0107.';
comment on column ordens_servico_itens.desconto_por is
  '#1323. O login de quem deu (ou mudou) o desconto. Preenchido pelo gatilho; o que vier da tela é ignorado.';
comment on column ordens_servico_itens.desconto_por_nome is
  '#1323. O nome de quem deu o desconto, gravado na hora.';

-- ---------------------------------------------------------------------------
-- 2. O gatilho do item
-- ---------------------------------------------------------------------------

create or replace function ordens_servico_itens_regra_do_desconto()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_mudou boolean;
begin
  if tg_op = 'UPDATE' then
    -- As funções citam todas as colunas no `set`; se nada disto mudou de valor,
    -- o item antigo fica exatamente como está, mesmo fora da regra.
    v_mudou := (new.quantidade, new.preco_unitario, new.desconto)
               is distinct from (old.quantidade, old.preco_unitario, old.desconto);
  else
    v_mudou := true;
  end if;

  -- O limite: a mesma regra (e o mesmo nome) da 0060, pro banco que não tem a
  -- trava. O `greatest` é o de lá: preço negativo é da trava de preço.
  if v_mudou
     and (new.desconto < 0 or new.desconto > greatest(new.quantidade * new.preco_unitario, 0)) then
    raise exception using
      errcode    = 'check_violation',
      message    = 'new row for relation "ordens_servico_itens" violates check constraint "ck_ordens_servico_itens_desconto"',
      detail     = 'O desconto não pode ser negativo nem maior que quantidade x preço.',
      table      = 'ordens_servico_itens',
      constraint = 'ck_ordens_servico_itens_desconto';
  end if;

  new.desconto_motivo := nullif(btrim(new.desconto_motivo, E' \t\r\n'), '');

  -- Sem desconto não há motivo nem autor.
  if new.desconto is null or new.desconto <= 0 then
    new.desconto_motivo := null;
    new.desconto_por := null;
    new.desconto_por_nome := null;
    return new;
  end if;

  -- OS já faturada: a correção (0087/0099, só do gerente) tem o motivo dela no
  -- histórico. De quem não é gerente a frase seria falsa: não é escrita. Desconto
  -- que não mudou fica como está.
  if (tg_op = 'INSERT' and new.desconto_motivo is null)
     or (tg_op = 'UPDATE'
         and new.desconto is distinct from old.desconto
         and new.desconto_motivo is not distinct from old.desconto_motivo) then
    if exists (
      select 1 from ordens_servico o
       where o.id = new.ordem_servico_id and o.status = 'faturada'
         and operador_e_admin_da_loja(o.loja_id)
    ) then
      new.desconto_motivo := 'Correção depois de faturada (motivo no histórico da OS)';
    end if;
  end if;

  -- Quem deu: o login de quem criou ou mudou o desconto (ou o motivo dele). Se
  -- nenhum dos dois mudou, continua quem era, e não o que veio no pedido.
  if tg_op = 'INSERT'
     or new.desconto is distinct from old.desconto
     or new.desconto_motivo is distinct from old.desconto_motivo then
    select id, nome into new.desconto_por, new.desconto_por_nome
      from operadores where id = auth.uid();
  else
    new.desconto_por_nome := old.desconto_por_nome;
    -- Apagar um operador esvazia o `desconto_por` dele (on delete set null): é o
    -- próprio banco mexendo, e tem que passar (o nome fica). De quem está
    -- logado, o autor não se muda nem se apaga.
    if new.desconto_por is not null or current_user in ('authenticated', 'anon') then
      new.desconto_por := old.desconto_por;
    end if;
  end if;

  return new;
end;
$$;

comment on function ordens_servico_itens_regra_do_desconto() is
  '#1323 (0107). Gatilho do item da OS: recusa desconto negativo ou maior que a linha (nome da '
  'trava da 0060), grava quem deu pelo login e limpa motivo e autor quando não há desconto. Só '
  'dispara pra quem mexe em quantidade, preço, desconto, motivo ou autor.';

revoke all on function ordens_servico_itens_regra_do_desconto() from public, anon, authenticated;

-- O "1" e o "2" (0108) no nome são a ordem: o Postgres roda os gatilhos em
-- ordem alfabética, e a exigência do motivo vem depois desta.
drop trigger if exists trigger_desconto_1_regra on ordens_servico_itens;
create trigger trigger_desconto_1_regra
  before insert or update of quantidade, preco_unitario, desconto,
                             desconto_motivo, desconto_por, desconto_por_nome
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_regra_do_desconto();

-- ---------------------------------------------------------------------------
-- 3. O faturar
-- ---------------------------------------------------------------------------
-- Item a R$ 0,00 não é daqui: quem trava é a conferência `item_zerado` (0101),
-- que alguém pode liberar. Desconto maior que o item não se libera: corrige.

create or replace function ordens_servico_desconto_trava_faturar()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_descricao text;
begin
  if new.status = 'faturada' and old.status is distinct from 'faturada' then
    select descricao into v_descricao
      from ordens_servico_itens
     where ordem_servico_id = new.id
       and (desconto < 0 or desconto > greatest(quantidade * preco_unitario, 0))
     order by id
     limit 1;
    if found then
      raise exception 'O item "%" está com desconto maior que o valor dele. Abra a OS e corrija o item antes de faturar.', v_descricao;
    end if;
  end if;
  return new;
end;
$$;

comment on function ordens_servico_desconto_trava_faturar() is
  '#1323 (0107). Gatilho: a OS não vira faturada com item de desconto maior que o próprio valor '
  '(só existe em banco que não tinha a trava da 0060). OS já faturada não é tocada.';

revoke all on function ordens_servico_desconto_trava_faturar() from public, anon, authenticated;

drop trigger if exists trigger_desconto_trava_faturar on ordens_servico;
create trigger trigger_desconto_trava_faturar
  before update of status on ordens_servico
  for each row
  execute function ordens_servico_desconto_trava_faturar();

-- ---------------------------------------------------------------------------
-- 4. As duas funções de item (0071), agora com o motivo
-- ---------------------------------------------------------------------------
-- Iguais às da 0071, só com `desconto_motivo` a mais (marcado com #1323).
-- `create or replace` com a mesma assinatura: as permissões continuam.

create or replace function adicionar_itens_ordem(
  p_ordem uuid,
  p_itens jsonb,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_pecas ordens_servico_itens[];
  v_deposito uuid;
begin
  -- A trava (decisão 1 do cabeçalho).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  -- OS faturada não aceita item: o pagamento já entrou no Caixa pelo total
  -- de antes. A tela esconde o botão, mas outro computador pode ter faturado
  -- com ela aberta; com a trava, a situação lida aqui é a de verdade.
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador): não dá mais pra acrescentar ou corrigir peça ou serviço nela. Atualize a OS.';
  end if;

  -- p_itens é lido uma vez só: o insert devolve as peças do cadastro que
  -- gravou (já com a quantidade como ficou na tabela), e é delas que sai o
  -- estoque. preco_unitario e desconto têm padrão 0 na tabela; item que não
  -- disser fica com o padrão, como num insert comum.
  with gravados as (
    insert into ordens_servico_itens
      (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao,
       quantidade, preco_unitario, desconto, custo_unitario, desconto_motivo)  -- #1323
    select p_ordem, i.tipo, i.peca_id, i.servico_id, i.tecnico_id, i.descricao,
           i.quantidade, coalesce(i.preco_unitario, 0), coalesce(i.desconto, 0), i.custo_unitario,
           i.desconto_motivo  -- #1323
      from jsonb_populate_recordset(null::ordens_servico_itens, coalesce(p_itens, '[]'::jsonb)) i
    returning *
  )
  select array_agg(g order by g.id) into v_pecas
    from gravados g
   where g.tipo = 'peca' and g.peca_id is not null;

  -- Já é OS: as peças do cadastro saem do estoque agora, um movimento por
  -- item (como o programa sempre fez). Peça avulsa e serviço não mexem.
  if v_ordem.status not in ('orcamento', 'recusado') and v_pecas is not null then
    v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    select i.peca_id, v_deposito, 'saida', i.quantidade, 'uso_em_os',
           nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo),
           v_ordem.loja_id
      from unnest(v_pecas) i;
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = p_ordem;
end;
$$;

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
-- 5. A trava da 0060, onde faltava e dá
-- ---------------------------------------------------------------------------

do $$
declare
  v_fora bigint;
begin
  if exists (
    select 1 from pg_constraint
     where conrelid = 'ordens_servico_itens'::regclass
       and conname = 'ck_ordens_servico_itens_desconto'
  ) then
    return;
  end if;
  select count(*) into v_fora
    from ordens_servico_itens
   where desconto < 0 or desconto > greatest(quantidade * preco_unitario, 0);
  if v_fora > 0 then
    raise notice 'ck_ordens_servico_itens_desconto NÃO criada: % item(ns) antigo(s) fora da regra. Nada foi alterado; o gatilho segura os novos.', v_fora;
    return;
  end if;
  alter table ordens_servico_itens add constraint ck_ordens_servico_itens_desconto
    check (desconto >= 0 and desconto <= greatest(quantidade * preco_unitario, 0));
end;
$$;

insert into schema_versao (versao) values (107) on conflict do nothing;

-- O que aparece no SQL Editor depois do Run: quantos itens antigos estão fora
-- da regra, por situação da OS (nenhuma linha = banco limpo).
select o.status as situacao_da_os, count(*) as itens_com_desconto_maior_que_o_valor
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
 where i.desconto < 0 or i.desconto > greatest(i.quantidade * i.preco_unitario, 0)
 group by o.status
 order by o.status;
