-- Migration 0106: faturar a OS numa transação só — OS, Caixa, taxa da maquininha
-- e Contas a Receber juntos ou nada (Leva 9 · onda 0 · 0.5, #1320)
--
-- NUMERAÇÃO. Escrita como 0104 e renumerada pra 0106 (a 0104 e a 0105 entraram
-- na main antes). Se outra entrar na frente, renumerar de novo no merge.
--
-- O problema. Hoje o programa chama `marcar_ordem_faturada` (0086) e SÓ DEPOIS
-- lança o Caixa, a taxa da maquininha e a conta a receber, em chamadas soltas
-- (`faturarOrdem`, src/lib/ordensServico.ts). Se a rede cai no meio, a OS
-- fica faturada sem Caixa, e ninguém é avisado.
--
-- A regra do dinheiro (recomendação da coordenação): o SQL é a ÚNICA fonte da
-- verdade. O programa manda só os FATOS (cada forma de pagamento, quanto o
-- cliente combinou pagar nela antes dos juros, em quantas parcelas, o dia e se
-- é pra receber depois) e esta função calcula: o juro do parcelamento (tabela
-- `configuracoes_juros_parcelas`, da loja da OS), o valor cobrado de cada forma, o total, a
-- taxa da maquininha (`configuracoes_taxas_maquininha`), o líquido e as datas
-- em que o cartão cai. O que a tela mostra antes de confirmar é só prévia, e o
-- teste de paridade (`supabase/scripts/casos-faturamento.json`, o mesmo arquivo
-- lido pelo vitest e por `testar-faturar-ordem-transacao.sql`) impede as duas
-- contas de divergir. Valor já calculado vindo do cliente NÃO é aceito.
--
-- Convivência. `marcar_ordem_faturada` (0086) continua existindo, sem mudança,
-- pra versão do programa que ainda não conhece a função nova. Quando todas as
-- lojas estiverem na versão nova, a função antiga sai (item 0.10).
--
-- ORDEM DE SUBIR. Esta migration só ACRESCENTA uma função: nada muda pra quem
-- está na 0.9.67 ou antes. Mas o botão "Atualizar o banco de todas as empresas"
-- segura tudo que vem depois da 0105 até os computadores chegarem na 0.9.67,
-- esta inclusive. A linha abaixo só deixa isso escrito, pro aviso "o banco está
-- atrasado" não acender nas lojas durante essa espera (#757; o caso da 0077).
-- ATENÇÃO: o programa que chama `faturar_ordem` (a versão seguinte à 0.9.67)
-- NÃO fatura num banco sem esta migration. Então:
--   1. todos os computadores na 0.9.67;
--   2. aplicar a 0105 e esta;
--   3. só depois PUBLICAR e liberar a versão que traz a função nova (publicar já
--      entrega a versão pro computador do canal de teste).
-- versao-minima-do-programa: 0.9.67
--
-- Arredondamento: o SQL arredonda meio centavo EXATO pra cima (numeric); o
-- programa, em ponto flutuante, pode cair um fio abaixo (`dinheiro.ts`, "1,005
-- vira 1,00"). Só aparece em conta que cai em meio centavo exato; o valor
-- gravado é sempre o do SQL.
--
-- Quem faturou vem do LOGIN (`auth.uid()`), nunca da tela: `p_operador` fica na
-- assinatura só pra não mudar a função, e é IGNORADO (mesmo parecer do #1280).
--
-- OS de total R$ 0,00: mantido como hoje. A função aceita zero formas (ou formas
-- de valor zero) SÓ quando o total dos itens é zero. Com uma forma (é o que a
-- tela manda, fora o pagamento dividido), fica a linha de R$ 0,00 no Caixa, ou a conta de R$ 0,00, como o
-- programa sempre gravou: é por essa linha que o Caixa e o Início descontam o
-- custo da OS do lucro do dia (`resumirMovimentos`). A regra de cortesia (item
-- de graça de propósito, com motivo) é da 0.7 (#1322), decisão da dona.
--
-- A soma das formas fecha com o total com a MESMA folga da tela (menos de 1
-- centavo, `FaturamentoCard.tsx`): 1,5 x 85,35 = 128,025 não fecha exato com
-- nenhum pagamento dividido em valores de 2 casas.
--
-- Juros mudados com a janela aberta: vale a tabela da hora de gravar. O programa
-- compara o `valor_cobrado` devolvido com o que a tela mostrou e avisa.
--
-- Segurança: roda COMO QUEM CHAMA (`security invoker`): a RLS do Caixa, da taxa
-- e de Contas a Receber vale como se a pessoa gravasse cada linha à mão.
--
-- Idempotente: seguro rodar de novo.

drop function if exists faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid);

create or replace function faturar_ordem(
  p_ordem uuid,
  -- [{"forma":"pix","valor":300.00,"parcelas":1}, ...]: `valor` é o que o cliente
  -- combinou pagar naquela forma ANTES dos juros; `parcelas` só vale no crédito.
  p_linhas jsonb,
  -- null = recebido agora (lança no Caixa); uma data = receber depois (conta a receber).
  p_receber_em date,
  -- O "Total dos itens" que a tela mostrou: o banco confere e recusa se a OS mudou (SK803).
  p_total_da_tela numeric,
  -- O dia de calendário do faturamento (hojeLocal() do programa): serve de base
  -- pras datas em que o cartão cai. Calendário, sem fuso.
  p_dia date,
  -- O texto da lista de OS ("Pix + Cartão de crédito"): só exibição.
  p_forma_resumo text,
  -- IGNORADO: quem faturou é o login (auth.uid()). Fica só pra não mudar a assinatura.
  p_operador uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_total_do_banco numeric;
  v_zero boolean;
  v_nome text;
  v_linha jsonb;
  v_forma text;
  v_base numeric;
  v_parcelas integer;
  v_juros numeric;
  v_cobrado_linha numeric;
  v_soma_base numeric := 0;
  v_soma_cobrado numeric := 0;
  v_parcelas_os integer := 1;
  v_calculadas jsonb := '[]'::jsonb;
  v_mov uuid;
  v_taxa configuracoes_taxas_maquininha%rowtype;
  v_valor_taxa numeric;
  v_liquido numeric;
  v_quantas integer;
  v_centavos bigint;
  v_base_parcela bigint;
  v_sobra bigint;
  i integer;
begin
  -- A trava (mesma da 0086): a OS presa até o fim da transação.
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;
  if v_ordem.status in ('orcamento', 'recusado') then
    raise exception 'Orçamento não é faturado: aprove o orçamento antes (ele vira OS).';
  end if;
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador). Atualize a lista.';
  end if;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0)
    into v_total_do_banco
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;
  if p_total_da_tela is null or abs(v_total_do_banco - p_total_da_tela) > 0.005 then
    raise exception 'Esta OS mudou em outro computador. Atualize a tela e fature de novo.'
      using errcode = 'SK803';
  end if;

  -- As formas de pagamento: valida e calcula o cobrado de cada uma. OS de total
  -- zero não tem o que pagar: aceita lista vazia e valor zero.
  v_zero := abs(v_total_do_banco) < 0.005;
  if p_linhas is null or jsonb_typeof(p_linhas) <> 'array'
     or (jsonb_array_length(p_linhas) = 0 and not v_zero) then
    raise exception 'Informe como a OS foi paga.';
  end if;
  for v_linha in select * from jsonb_array_elements(p_linhas) loop
    v_forma := btrim(coalesce(v_linha->>'forma', ''));
    if v_forma not in ('dinheiro', 'pix', 'cartao_debito', 'cartao_credito') then
      raise exception 'Forma de pagamento desconhecida: "%".', v_forma;
    end if;
    v_base := (v_linha->>'valor')::numeric;
    if v_base is null or v_base < 0 or (v_base = 0 and not v_zero) then
      raise exception 'Cada forma de pagamento precisa ter um valor maior que zero.';
    end if;
    v_parcelas := case
      when v_forma = 'cartao_credito' then greatest(coalesce((v_linha->>'parcelas')::integer, 1), 1)
      else 1
    end;
    if v_parcelas > 12 then
      raise exception 'O cartão de crédito parcela em até 12 vezes.';
    end if;
    v_juros := case
      when v_parcelas > 1 then coalesce(
        (select juros_percentual from configuracoes_juros_parcelas
          where loja_id = v_ordem.loja_id and numero_parcelas = v_parcelas), 0)
      else 0
    end;
    v_cobrado_linha := round(v_base * (1 + v_juros / 100), 2);

    v_soma_base := v_soma_base + v_base;
    v_soma_cobrado := v_soma_cobrado + v_cobrado_linha;
    v_parcelas_os := greatest(v_parcelas_os, v_parcelas);
    v_calculadas := v_calculadas || jsonb_build_object(
      'forma', v_forma, 'base', v_base, 'parcelas', v_parcelas,
      'juros', v_juros, 'cobrado', v_cobrado_linha);
  end loop;

  -- A soma do que o cliente combinou pagar fecha com o total da OS (a folga da tela).
  if abs(v_soma_base - v_total_do_banco) >= 0.01 then
    raise exception 'A soma das formas de pagamento (R$ %) precisa bater com o total dos itens (R$ %).',
      to_char(v_soma_base, 'FM999999990.00'), to_char(v_total_do_banco, 'FM999999990.00');
  end if;

  v_nome := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo);

  update ordens_servico
     set status = 'faturada',
         forma_pagamento = p_forma_resumo,
         parcelas = v_parcelas_os,
         data_fechamento = now(),
         atualizado_por_id = auth.uid()   -- quem faturou vem do login, não da tela
   where id = v_ordem.id;
  -- Defesa barata (como na 0086): se a RLS deixasse travar e ler mas não gravar,
  -- o update passaria calado e o Caixa seria lançado de uma OS que não faturou.
  if not found then
    raise exception 'Você não tem permissão pra faturar esta OS.';
  end if;

  if p_receber_em is null then
    -- Recebido agora: um lançamento no Caixa por forma, e a taxa de cada cartão.
    for v_linha in select * from jsonb_array_elements(v_calculadas) loop
      v_forma := v_linha->>'forma';
      v_parcelas := (v_linha->>'parcelas')::integer;
      v_cobrado_linha := (v_linha->>'cobrado')::numeric;

      v_mov := gen_random_uuid();
      insert into caixa_movimentos (id, ordem_servico_id, tipo, forma_pagamento, valor, descricao, loja_id)
      values (v_mov, v_ordem.id, 'entrada', v_forma, v_cobrado_linha,
              'Faturamento da ' || v_nome, v_ordem.loja_id);

      if v_forma in ('cartao_debito', 'cartao_credito') then
        -- Sem a linha na tabela da loja = taxa "não informada": não grava nada.
        select * into v_taxa
          from configuracoes_taxas_maquininha
         where loja_id = v_ordem.loja_id and forma = v_forma and parcelas = v_parcelas;
        if found then
          v_valor_taxa := round(v_cobrado_linha * v_taxa.taxa_percentual / 100, 2);
          v_liquido := v_cobrado_linha - v_valor_taxa;
          v_quantas := case when v_taxa.recebe_tudo_de_uma_vez then 1 else v_parcelas end;

          insert into caixa_taxas_cartao (
            movimento_id, loja_id, forma, parcelas, taxa_percentual, prazo_dias,
            recebe_tudo_de_uma_vez, valor_bruto, valor_taxa, valor_liquido
          ) values (
            v_mov, v_ordem.loja_id, v_forma, v_parcelas, v_taxa.taxa_percentual, v_taxa.prazo_dias,
            v_taxa.recebe_tudo_de_uma_vez, v_cobrado_linha, v_valor_taxa, v_liquido
          );

          -- O líquido em partes iguais, em centavos; o que sobra vai uma a uma
          -- pras últimas parcelas (a mesma regra de `repartirEmCentavos`).
          v_centavos := round(v_liquido * 100);
          v_base_parcela := v_centavos / v_quantas;
          v_sobra := v_centavos - v_base_parcela * v_quantas;
          for i in 1 .. v_quantas loop
            insert into caixa_cartao_a_receber (movimento_id, loja_id, numero, data_prevista, valor)
            values (
              v_mov, v_ordem.loja_id, i, p_dia + (v_taxa.prazo_dias * i),
              (v_base_parcela + case when i > v_quantas - v_sobra then 1 else 0 end)::numeric / 100
            );
          end loop;
        end if;
      end if;
    end loop;
  else
    -- Receber depois: uma conta a receber com o total cobrado (juros incluídos).
    insert into contas_receber (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento)
    values (v_ordem.loja_id, v_ordem.cliente_id, v_ordem.id, 'Faturamento da ' || v_nome,
            v_soma_cobrado, p_receber_em);
  end if;

  return jsonb_build_object(
    'total_dos_itens', v_total_do_banco,
    'valor_cobrado', v_soma_cobrado,
    'juros', v_soma_cobrado - v_total_do_banco
  );
end;
$$;

comment on function faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid) is
  'Leva 9 / 0.5 (0106). Fatura a OS, lança o Caixa por forma de pagamento (com a taxa da maquininha e as datas do cartão) ou a conta a receber, TUDO NUMA TRANSAÇÃO. Juros, taxa e totais são calculados aqui; o programa manda só as formas, o dia e o total da tela (SK803 se a OS mudou). Pela RLS de quem chama.';

revoke all on function faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid) from public, anon;
grant execute on function faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid) to authenticated;

insert into schema_versao (versao) values (106) on conflict do nothing;
