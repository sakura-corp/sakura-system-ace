-- Migration 0105: faturar e receber só com a permissão "Faturar e receber"
-- (Leva 9 · onda 0 · 0.6, #1321)
--
-- ⚠️ NÚMERO PROVISÓRIO: renumerar na hora do merge, decisão da dona. Vem DEPOIS
-- da 0103 (a chave `os_faturar` e o backfill) e da 0104 (`faturar_ordem`): sem o
-- backfill aplicado antes, esta migration trancaria quem fatura hoje.
--
-- Quem não tem `os_faturar` não fatura a OS nem lança no Caixa ou em Contas a
-- Receber pela OS, nem pela API. A regra vale pras DUAS funções de faturar
-- (`marcar_ordem_faturada`, 0086, que ainda existe pro programa antigo, e
-- `faturar_ordem`, 0104) e pra quem tentar o `update` direto: ela mora num
-- gatilho em `ordens_servico` (a transição pra "faturada"), não em cada função,
-- então a função antiga não é uma porta dos fundos.
--   • gatilho: virar `faturada` (UPDATE ou INSERT) exige `os_faturar` (o
--     administrador passa; operador inativo não). Só vale pra conta de API
--     (`authenticated`): SQL direto e função de serviço ficam de fora;
--   • APROVAR o orçamento de BALCÃO (`tipo = 'venda_balcao'`, de orçamento pra
--     em andamento ou adiante) também exige `os_faturar`: aprovar baixa o
--     estoque, e a venda de balcão só termina cobrando. Sem isso o operador só
--     de OS aprovava (estoque baixado) e depois o faturar era recusado: uma
--     venda sem cobrança. A aprovação de orçamento de OS comum segue como está;
--   • as portas da OS no Caixa e em Contas a Receber (0075, e as duas de taxa
--     de cartão da 0099) trocam o módulo Ordens de Serviço por `os_faturar`;
--   • quem tem o módulo Caixa ou Contas a Receber continua igual (vizinho): o
--     backfill da 0103 deu `os_faturar` a quem tem OS, Contas a Receber ou Caixa.
--
-- Idempotente: seguro rodar de novo.

create or replace function ordens_servico_exigir_os_faturar()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and auth.uid() is not null
     and (
       -- virar faturada
       (new.status = 'faturada'
         and (tg_op = 'INSERT' or old.status is distinct from 'faturada'))
       -- aprovar o orçamento de balcão (a venda nasce aqui e só termina cobrando)
       or (tg_op = 'UPDATE'
           and new.tipo = 'venda_balcao'
           and old.status = 'orcamento'
           and new.status in ('em_andamento', 'concluida', 'faturada'))
     )
     and not (select operador_tem_permissao('os_faturar')) then
    raise exception 'Você não tem a permissão "Faturar e receber". Peça a um administrador.'
      using errcode = 'insufficient_privilege',
            hint = 'os_faturar';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_exigir_os_faturar() is
  'Leva 9 / 0.6 (0105). Gatilho: a OS só vira faturada por quem tem a permissão os_faturar (ou é admin), por qualquer caminho da API: faturar_ordem, marcar_ordem_faturada ou update direto.';

drop trigger if exists trigger_ordens_servico_exigir_os_faturar on ordens_servico;
create trigger trigger_ordens_servico_exigir_os_faturar
  before insert or update of status on ordens_servico
  for each row
  execute function ordens_servico_exigir_os_faturar();

-- As portas da OS no Caixa e em Contas a Receber (a 0075, com 'os_faturar' no lugar do módulo OS)
drop policy if exists "caixa_movimentos_insercao" on caixa_movimentos;
create policy "caixa_movimentos_insercao" on caixa_movimentos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('os_faturar'))
        and tipo = 'entrada'
        and ordem_servico_id is not null
        and ordem_servico_da_loja(ordem_servico_id, loja_id)
      )
      or (
        (select operador_tem_permissao('contas_pagar'))
        and tipo = 'saida'
        and ordem_servico_id is null
      )
      or (
        (select operador_tem_permissao('contas_receber'))
        and tipo = 'entrada'
        and (
          ordem_servico_id is null
          or ordem_servico_da_loja(ordem_servico_id, loja_id)
        )
      )
    )
  );

drop policy if exists "contas_receber_insercao" on contas_receber;
create policy "contas_receber_insercao" on contas_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('contas_receber'))
      or (
        (select operador_tem_permissao('os_faturar'))
        and ordem_servico_id is not null
        and ordem_servico_da_loja(ordem_servico_id, loja_id)
      )
    )
  );

-- A taxa do cartão e as datas em que ele cai (a 0099, com 'os_faturar' no lugar do módulo OS)
drop policy if exists "caixa_taxas_cartao_insercao" on caixa_taxas_cartao;
create policy "caixa_taxas_cartao_insercao" on caixa_taxas_cartao
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('os_faturar'))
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
      or (select operador_tem_permissao('os_faturar'))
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

insert into schema_versao (versao) values (105) on conflict do nothing;
