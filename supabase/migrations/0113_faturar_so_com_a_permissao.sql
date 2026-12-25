-- Sakura System — AutoCenter Edition
-- Migration 0113: faturar e receber só com a permissão "Faturar e receber"
-- (Leva 9 · onda 0 · 0.6, #1321)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: quem está sem "Faturar e receber" vê o botão e recebe a frase do banco; quem tem a permissão fatura igual
-- contrato-do-anterior: faturar-os, venda-de-balcao, orcamento-aprovado
--
-- NUMERAÇÃO. Provisória: pega o próximo número livre na hora do merge (decisão
-- da dona, 11/12/2026).
--
-- PRÉ-VOO. Quem tem a permissão não sente nada, em versão nenhuma. O risco é
-- alguém que fatura todo dia e está SEM ela: o balcão dele pararia. Por isso a
-- migration confere antes de apertar: se algum operador ativo faturou, ou gravou
-- venda de balcão, nos últimos 30 dias e está sem "Faturar e receber", ela PARA no
-- ensaio, com quantos são (sem nome: o registro da rodada é público), e nada é
-- aplicado. Só na primeira vez; depois de aplicada, rodar de novo não confere.
--
-- DEPENDE DO BACKFILL DA 0105, que deu `os_faturar` a quem já tinha Ordens de
-- Serviço, Contas a Receber ou Caixa. Quem foi cadastrado DEPOIS dela só tem a
-- permissão se alguém marcou a caixinha: a migration CONTA quantos estão sem (o
-- aviso no fim) e não muda ninguém, porque pode ter sido desmarcada de propósito.
--
-- A REGRA. Quem não tem `os_faturar` não fatura a OS nem lança no Caixa ou em
-- Contas a Receber pela OS, nem pela API:
--   • um gatilho em `ordens_servico`: virar `faturada` exige a permissão. Vale
--     pras duas funções de faturar (`marcar_ordem_faturada`, 0086, que ainda
--     existe pro programa antigo, e `faturar_ordem`, 0106) e pro `update` direto:
--     por morar na tabela, nenhuma delas vira porta dos fundos. Administrador
--     passa; operador inativo não. Só vale pra conta de API (`authenticated`):
--     SQL direto e chave de serviço ficam de fora;
--   • VENDA DE BALCÃO: aprovar o orçamento de balcão, ou gravar a venda direto,
--     também exige. A venda baixa o estoque e só termina cobrando; sem isso
--     sobraria uma venda com a peça fora da prateleira e sem cobrança. Guardar
--     orçamento de balcão e aprovar orçamento de OS seguem como estão;
--   • as portas da OS no Caixa e em Contas a Receber (0075) e as da taxa do
--     cartão (0099) passam a exigir o módulo Ordens de Serviço E `os_faturar`. As
--     duas, e não só a permissão: a 0105 a deu também a quem só tem Caixa, que
--     sem isso ganharia a porta de Contas a Receber, que nunca teve. Quem tem o
--     módulo Caixa ou Contas a Receber continua igual.
--
-- Idempotente: seguro rodar de novo.

do $$
declare
  v_parariam integer;
begin
  if exists (select 1 from pg_trigger
              where tgrelid = 'ordens_servico'::regclass
                and tgname = 'trigger_ordens_servico_exigir_os_faturar') then
    return;
  end if;
  select count(*) into v_parariam
    from operadores o
   where o.ativo and not o.admin
     and 'ordens_servico' = any (o.permissoes)
     and not ('os_faturar' = any (o.permissoes_finas) or 'os_faturar' = any (o.permissoes))
     and exists (
       select 1 from auditoria a
        where a.tabela = 'ordens_servico' and a.operador_id = o.id
          and a.criado_em > now() - interval '30 days'
          and (
            (a.dados_depois->>'status' = 'faturada'
              and a.dados_antes->>'status' is distinct from 'faturada')
            or (a.dados_depois->>'tipo' = 'venda_balcao'
              and a.dados_depois->>'status' in ('em_andamento', 'concluida')
              and coalesce(a.dados_antes->>'status', 'orcamento') in ('orcamento', 'recusado'))
          )
          -- Alguém tirou a permissão dele DEPOIS: foi de propósito, não para nada.
          and not exists (
            select 1 from auditoria t
             where t.tabela = 'operadores' and t.registro_id = o.id and t.criado_em > a.criado_em
               and ((t.dados_antes->'permissoes_finas') ? 'os_faturar' or (t.dados_antes->'permissoes') ? 'os_faturar')
               and not (coalesce((t.dados_depois->'permissoes_finas') ? 'os_faturar', false)
                     or coalesce((t.dados_depois->'permissoes') ? 'os_faturar', false))
          )
     );
  if v_parariam > 0 then
    raise exception 'Pré-voo da 0113: % operador(es) faturaram nos últimos 30 dias e estão sem "Faturar e receber". Marque a permissão deles em Configurações → Operadores (ou confirme que não devem faturar, tirando o módulo Ordens de Serviço) e rode de novo. Nada foi mudado.', v_parariam;
  end if;
end;
$$;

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
       -- a venda de balcão nasce (aprovando o orçamento, ou gravada direto): ela
       -- baixa o estoque e só termina cobrando
       or (new.tipo = 'venda_balcao'
           and new.status in ('em_andamento', 'concluida')
           and (tg_op = 'INSERT' or old.status in ('orcamento', 'recusado')))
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
  'Leva 9 / 0.6 (0113). Gatilho: a OS só vira faturada, e a venda de balcão só nasce, por quem tem a permissão os_faturar (ou é admin), por qualquer caminho da API: faturar_ordem, marcar_ordem_faturada, aprovar_orcamento ou direto na tabela.';

revoke all on function ordens_servico_exigir_os_faturar() from public, anon, authenticated;

drop trigger if exists trigger_ordens_servico_exigir_os_faturar on ordens_servico;
create trigger trigger_ordens_servico_exigir_os_faturar
  before insert or update of status on ordens_servico
  for each row
  execute function ordens_servico_exigir_os_faturar();

-- ----------------------------------------------------------------------------
-- BLOCO À PARTE: faturada não sai (#1325, item 0.10, passo 3, adiantado)
-- ----------------------------------------------------------------------------
-- Nenhuma conta de API tira a OS de 'faturada', nem a do admin: nada estorna o
-- Caixa nem a conta a receber, então refaturar lançaria em dobro. Nenhuma tela
-- desfatura, mas o "Encerrar OS" de um computador aberto antes de o outro
-- faturar gravava 'concluida' por cima. Corrigir valor é `corrigir_os_faturada`,
-- que não troca o status; SQL direto e chave de serviço seguem livres.
create or replace function ordens_servico_faturada_nao_sai()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and old.status = 'faturada'
     and new.status is distinct from 'faturada' then
    raise exception 'Esta OS já foi faturada e não pode voltar atrás. Atualize a lista.'
      using errcode = 'check_violation',
            hint = 'os_faturada';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_faturada_nao_sai() is
  '#1325 (0113). Gatilho: OS faturada não muda de status por nenhuma conta de API.';

revoke all on function ordens_servico_faturada_nao_sai() from public, anon, authenticated;

drop trigger if exists trigger_ordens_servico_faturada_nao_sai on ordens_servico;
create trigger trigger_ordens_servico_faturada_nao_sai
  before update of status on ordens_servico
  for each row
  execute function ordens_servico_faturada_nao_sai();
-- ---- fim do bloco ----------------------------------------------------------

-- As portas da OS no Caixa e em Contas a Receber (a 0075, com 'os_faturar' junto do módulo OS)
drop policy if exists "caixa_movimentos_insercao" on caixa_movimentos;
create policy "caixa_movimentos_insercao" on caixa_movimentos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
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
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
        and ordem_servico_id is not null
        and ordem_servico_da_loja(ordem_servico_id, loja_id)
      )
    )
  );

-- A taxa do cartão e as datas em que ele cai (a 0099, com 'os_faturar' junto do módulo OS)
drop policy if exists "caixa_taxas_cartao_insercao" on caixa_taxas_cartao;
create policy "caixa_taxas_cartao_insercao" on caixa_taxas_cartao
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
      )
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
      or (
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
      )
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

comment on table caixa_taxas_cartao is
  'A taxa da maquininha de cada lançamento de cartão do Caixa (#387), como estava no dia da venda. Nunca muda; some junto com o lançamento. Lê quem tem Caixa ou Relações; grava quem tem Caixa, quem tem OS com "Faturar e receber" (0113) ou, no recebimento de uma conta, Contas a Receber.';
comment on table caixa_cartao_a_receber is
  'O que a maquininha vai depositar de cada lançamento de cartão (#387), uma linha por data. Nunca muda; some junto com o lançamento. Lê quem tem Caixa ou Relações; grava quem tem Caixa, quem tem OS com "Faturar e receber" (0113) ou, no recebimento de uma conta, Contas a Receber.';

-- Só conta (sem nome): quem usa Ordens de Serviço e está sem a permissão (quem
-- só tem Caixa ou Contas a Receber não precisa dela pras portas do módulo).
-- Conferir em Configurações se foi de propósito.
do $$
declare
  v_sem integer;
begin
  select count(*) into v_sem
    from operadores
   where ativo and not admin
     and 'ordens_servico' = any (permissoes)
     and not ('os_faturar' = any (permissoes_finas) or 'os_faturar' = any (permissoes));
  if v_sem > 0 then
    raise notice '% operador(es) ativo(s) com Ordens de Serviço estão SEM "Faturar e receber". Nada foi alterado; conferir em Configurações.', v_sem;
  end if;
end;
$$;

insert into schema_versao (versao) values (113) on conflict do nothing;
