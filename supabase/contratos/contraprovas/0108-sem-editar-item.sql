-- A 0108 sem o editar_item_ordem novo: vale o da 0107, que não diz que o motivo não veio.
-- reprova: 0.9.68 desconto-maior-com-motivo-velho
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
