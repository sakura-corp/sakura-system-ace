-- Sakura System — AutoCenter Edition
-- Migration 0114: criar a ordem (cabeçalho + itens + baixa de estoque) numa
-- transação só (#1326, item 0.11 da Leva 9, parte 1).
--
-- classe: expandir
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: função nova, que o anterior não chama
-- contrato-do-anterior: os-nova
--
-- NUMERAÇÃO. Vem depois da 0113 (#1411); confirmar o número na hora do merge.
--
-- O problema. O programa gravava a OS, depois os itens, depois a baixa das
-- peças, cada um num pedido. Se o segundo ou o terceiro falhava, sobrava OS sem
-- item (ou item sem baixa), e o "desfazer" do programa apagava a OS (só no
-- orçamento e na venda de balcão). Agora é uma chamada: tudo ou nada.
--
-- A regra de item e estoque NÃO é reescrita: quem grava os itens e baixa é a
-- `adicionar_itens_ordem` (0071/0107), a mesma de acrescentar item depois.
-- Os gatilhos de sempre valem (número, desconto, conferência, origem,
-- auditoria). Ela grava o `atualizado_por` de novo, então a auditoria da ordem
-- ganha uma linha "atualizar" sem mudança logo depois do "criar".
--
-- O cabeçalho vem como jsonb com as MESMAS chaves que o programa mandava no
-- insert: só elas são gravadas (o resto fica com o padrão da tabela), e chave
-- que o banco não conhece dá erro, nunca some calada.
--
-- REPETIR NÃO DUPLICA. O programa manda o `id` da ordem (uma chave por janela
-- aberta). Se a resposta se perdeu e a pessoa repete, a função vê que o id já
-- existe e recusa (SKJAG), dizendo qual foi a ordem gravada.
--
-- Roda como quem chama (`security invoker`): RLS vale igual à de hoje.
--
-- ORDEM DE SUBIR: migration ANTES da versão (o normal). Só acrescenta uma
-- função, então não espera computador. O programa que a chama NÃO cria OS num
-- banco sem ela: publicar só depois de todos os bancos estarem com ela (como a
-- 0106).
--
-- Idempotente: seguro rodar de novo.

drop function if exists criar_ordem(jsonb, jsonb);

create function criar_ordem(p_ordem jsonb, p_itens jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_id uuid := (p_ordem->>'id')::uuid;
  v_colunas text;
  v_ordem ordens_servico%rowtype;
  v_nome text;
begin
  if v_id is null then
    raise exception 'A ordem veio sem identificação. Atualize o programa e tente de novo.';
  end if;

  -- Duas chamadas com a mesma chave ao mesmo tempo: a segunda espera aqui.
  perform pg_advisory_xact_lock(hashtextextended('criar_ordem:' || v_id::text, 0));

  select * into v_ordem from ordens_servico where id = v_id;
  if found then
    v_nome := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo);
    raise exception using
      errcode = 'SKJAG',
      message = case
        when v_ordem.tipo = 'venda_balcao' and v_ordem.status not in ('orcamento', 'recusado') then
          format('A %s já tinha sido gravada (a resposta anterior se perdeu). Nada foi gravado de novo: '
                 'ela está em "Vendas de balcão"; se ainda não foi faturada, fature por lá.', v_nome)
        else
          format('A %s já tinha sido gravada (a resposta anterior se perdeu). Nada foi gravado de novo: '
                 'confira na lista.', v_nome)
      end;
  end if;

  select string_agg(format('%I', chave), ', ') into v_colunas
    from jsonb_object_keys(p_ordem) as chave;

  execute format(
    'insert into ordens_servico (%1$s) '
    'select %1$s from jsonb_populate_record(null::ordens_servico, $1) returning *',
    v_colunas)
    into v_ordem
    using p_ordem;

  if jsonb_array_length(coalesce(p_itens, '[]'::jsonb)) > 0 then
    perform adicionar_itens_ordem(v_id, p_itens, v_ordem.atualizado_por_id);
  end if;

  select * into v_ordem from ordens_servico where id = v_id;
  return to_jsonb(v_ordem);
end;
$$;

comment on function criar_ordem(jsonb, jsonb) is
  '#1326 (0114). Cria a ordem, os itens e a baixa de estoque numa transação (itens e '
  'estoque pela adicionar_itens_ordem). O id vem do programa e não se repete (SKJAG). '
  'Pela RLS de quem chama.';

revoke all on function criar_ordem(jsonb, jsonb) from public, anon;
grant execute on function criar_ordem(jsonb, jsonb) to authenticated;

insert into schema_versao (versao) values (114) on conflict do nothing;
