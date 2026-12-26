-- Sakura System — AutoCenter Edition
-- Migration 0122: preço, desconto e resposta do orçamento só com a permissão
-- "Preço, desconto e aprovar orçamento" (Leva 9 · onda 0 · 0.9, #1324)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: quem está sem a permissão vê os botões e recebe a recusa em português; ao recusar orçamento, a frase é a geral de falta de permissão. Quem tem a permissão não nota nada
-- contrato-do-anterior: sem-permissao-comercial, orcamento-aprovado, os-nova, desconto-ao-editar
--
-- NUMERAÇÃO. Provisória: o próximo número livre na hora do merge (decisão da
-- dona, 11/12/2026).
--
-- A REGRA, só pra conta de API sem `os_comercial` (administrador passa; SQL
-- direto e chave de serviço ficam livres):
--   1. ITEM (gatilho em `ordens_servico_itens`). Entra pelo preço do cadastro
--      (`pecas.preco_venda`, `servicos.preco_padrao`; cadastro sem preço vale
--      zero) e sem desconto. Peça ou serviço sem cadastro entra sem preço, e a
--      peça vira a pendência `falta_preco` (0121). Ao editar, o preço só é
--      comparado quando ele muda, ou quando o item passa a ser outra peça ou
--      outro serviço: se o cadastro subiu depois, mudar a quantidade passa. O
--      desconto que outra pessoa deu fica como está (o motivo também), e pode ser
--      tirado. Com desconto no item, a quantidade não diminui (o desconto é um valor
--      fixo: 10 unidades virando 3 deixavam a linha quase a zero); aumentar e manter
--      passam. Decisão da dona, 25/12/2026 22:38.
--      A PEÇA CADASTRADA NA HORA: `cadastrar_peca_rapida` (0073) aceita quem só
--      tem OS e gravava o preço que viesse; bastava criar uma peça de R$ 1 pra
--      lançar "pelo cadastro". De quem não tem Estoque, Fornecedores nem a
--      permissão, ela agora nasce sem preço, sem erro (não trava a nota).
--   2. APROVAR E REABRIR (gatilho em `ordens_servico`): orçamento → OS e
--      recusado → orçamento.
--   3. RECUSAR: função nova `recusar_orcamento()`, igual a aprovar e reabrir
--      (decisão da dona). A policy de alteração também não aceita gravar
--      `recusado` sem a permissão, nem a de inserção criar uma já recusada: sem
--      isso o caminho direto continuaria aberto. Consequência aceita: numa ordem
--      que CONTINUA recusada, quem não tem a permissão não grava mais nada (a 0116
--      já travava o cabeçalho e os itens).
--
-- POR QUE GATILHO EM 1 E 2, E NÃO DENTRO DAS FUNÇÕES. O mesmo motivo da 0113: a
-- policy deixa quem tem OS gravar direto na tabela. Com a regra só em
-- `adicionar_itens_ordem`, `editar_item_ordem` e `aprovar_orcamento`, o `insert` e
-- o `update` pela API seriam a porta dos fundos. Na tabela vale pra elas, pra
-- `criar_ordem` e pro caminho direto, sem reescrever nenhuma.
--
-- A frase do erro não diz o preço do cadastro: o mecânico não vê preço (dona).
--
-- O PROGRAMA ANTERIOR continua recusando orçamento por `update` direto: passa pra
-- quem tem a permissão. O backfill da 0105 deu a permissão a quem já tinha OS.
--
-- Não muda dado nenhum; no fim, conta (sem nome) quem usa OS e está sem a permissão.
-- É só aviso, na página da rodada: nunca segura a loja (decisão da dona, 25/12/2026 22:38).
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. O item
-- ---------------------------------------------------------------------------
-- security definer: o preço do cadastro é lido inteiro, com RLS ou não.

create or replace function ordens_servico_itens_preco_de_tabela()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outro boolean := true;  -- item novo, ou que passou a ser outra coisa
  v_tabela numeric;
  v_pilha text;
begin
  if current_setting('role', true) is distinct from 'authenticated'
     or operador_tem_permissao('os_comercial') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Ligar a peça avulsa ao cadastro: só a ligação muda, e o preço que alguém pôs
    -- fica (a 0116 reconhece a função do mesmo jeito). Juntar fichas é só do admin.
    if to_jsonb(new) - 'peca_id' = to_jsonb(old) - 'peca_id' then
      get diagnostics v_pilha = pg_context;
      if v_pilha ~ '(^|\n)[^\n"]*PL/pgSQL[^\n"]* (public\.)?cadastrar_peca_do_item\(' then
        return new;
      end if;
    end if;
    v_outro := (new.ordem_servico_id, new.tipo, new.peca_id, new.servico_id)
               is distinct from (old.ordem_servico_id, old.tipo, old.peca_id, old.servico_id);
  end if;

  if new.desconto <> 0 and (v_outro or new.desconto is distinct from old.desconto) then
    raise exception 'Você não tem a permissão "Preço, desconto e aprovar orçamento": o item entra sem desconto. Peça a um administrador.'
      using errcode = 'insufficient_privilege', hint = 'os_comercial';
  end if;

  -- Vazio → texto passa: a 0108 pede o motivo do desconto antigo ao editar.
  if tg_op = 'UPDATE' and new.desconto <> 0 and old.desconto_motivo is not null
     and new.desconto_motivo is distinct from old.desconto_motivo then
    raise exception 'Você não tem a permissão "Preço, desconto e aprovar orçamento": o motivo do desconto fica como está. Peça a um administrador.'
      using errcode = 'insufficient_privilege', hint = 'os_comercial';
  end if;

  -- O desconto é um valor fixo: com menos quantidade, ele pesa mais em cada unidade.
  if tg_op = 'UPDATE' and new.desconto <> 0 and new.quantidade < old.quantidade then
    raise exception 'Você não tem a permissão "Preço, desconto e aprovar orçamento": não dá pra diminuir a quantidade de um item com desconto. Peça a alguém com essa permissão.'
      using errcode = 'insufficient_privilege', hint = 'os_comercial';
  end if;

  if v_outro or new.preco_unitario is distinct from old.preco_unitario then
    if new.tipo = 'peca' then
      select preco_venda into v_tabela from pecas where id = new.peca_id;
    else
      select preco_padrao into v_tabela from servicos where id = new.servico_id;
    end if;
    if new.preco_unitario is distinct from coalesce(v_tabela, 0) then
      if (new.tipo = 'peca' and new.peca_id is null) or (new.tipo <> 'peca' and new.servico_id is null) then
        raise exception 'Você não tem a permissão "Preço, desconto e aprovar orçamento": item sem cadastro entra sem preço (R$ 0,00), e quem tem a permissão põe o preço depois.'
          using errcode = 'insufficient_privilege', hint = 'os_comercial';
      end if;
      raise exception 'Você não tem a permissão "Preço, desconto e aprovar orçamento": o item só entra pelo preço do cadastro. Se o preço mudou agora, atualize a tela e escolha o item de novo.'
        using errcode = 'insufficient_privilege', hint = 'os_comercial';
    end if;
  end if;
  return new;
end;
$$;

comment on function ordens_servico_itens_preco_de_tabela() is
  '#1324 (0122). Gatilho do item, só pra conta de API sem os_comercial: preço do cadastro (zero se não '
  'há) e sem desconto. Ao editar, só confere o que mudou; item com desconto não diminui de quantidade.';

revoke all on function ordens_servico_itens_preco_de_tabela() from public, anon, authenticated;

-- "c" de comercial: roda antes dos gatilhos do desconto (0107/0108), senão a
-- frase pediria o motivo de um desconto que a pessoa nem pode dar.
drop trigger if exists trigger_comercial_preco_de_tabela on ordens_servico_itens;
create trigger trigger_comercial_preco_de_tabela
  before insert or update of ordem_servico_id, tipo, peca_id, servico_id, quantidade, preco_unitario,
                             desconto, desconto_motivo
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_preco_de_tabela();

-- A peça cadastrada na hora por quem só tem OS.
create or replace function pecas_preco_so_de_quem_pode()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and not (operador_tem_permissao('estoque') or operador_tem_permissao('fornecedores')
              or operador_tem_permissao('os_comercial')) then
    new.preco_venda := null;
  end if;
  return new;
end;
$$;

comment on function pecas_preco_so_de_quem_pode() is
  '#1324 (0122). Gatilho: peça criada pela API por quem não tem Estoque, Fornecedores nem os_comercial '
  '(cadastrar_peca_rapida) nasce sem preço de venda.';

revoke all on function pecas_preco_so_de_quem_pode() from public, anon, authenticated;

drop trigger if exists trigger_pecas_preco_so_de_quem_pode on pecas;
create trigger trigger_pecas_preco_so_de_quem_pode
  before insert on pecas
  for each row
  execute function pecas_preco_so_de_quem_pode();

-- ---------------------------------------------------------------------------
-- 2. Aprovar e reabrir
-- ---------------------------------------------------------------------------

create or replace function ordens_servico_orcamento_so_comercial()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and ((old.status = 'orcamento' and new.status not in ('orcamento', 'recusado'))
          or (old.status = 'recusado' and new.status <> 'recusado'))
     and not operador_tem_permissao('os_comercial') then
    raise exception 'Você não tem a permissão "Preço, desconto e aprovar orçamento": não dá pra % este orçamento. Peça a um administrador.',
      case old.status when 'recusado' then 'reabrir' else 'aprovar' end
      using errcode = 'insufficient_privilege', hint = 'os_comercial';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_orcamento_so_comercial() is
  '#1324 (0122). Gatilho, só pra conta de API: aprovar e reabrir orçamento exige os_comercial, pelas '
  'funções ou por update direto. Recusar está em recusar_orcamento() e na policy de alteração.';

revoke all on function ordens_servico_orcamento_so_comercial() from public, anon, authenticated;

-- Depois do trigger_ordens_servico_exigir_os_faturar (0113) na ordem alfabética.
drop trigger if exists trigger_ordens_servico_orcamento_so_comercial on ordens_servico;
create trigger trigger_ordens_servico_orcamento_so_comercial
  before update of status on ordens_servico
  for each row
  execute function ordens_servico_orcamento_so_comercial();

-- ---------------------------------------------------------------------------
-- 3. Recusar
-- ---------------------------------------------------------------------------
-- Devolve false se a ordem não existe (ou a pessoa não enxerga) ou já não é
-- orçamento, como a aprovar_orcamento devolve null: nada muda.

drop function if exists recusar_orcamento(uuid, text, uuid);

create function recusar_orcamento(p_ordem uuid, p_motivo text, p_operador uuid)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_status text;
begin
  if not operador_tem_permissao('os_comercial') then
    raise exception 'Você não tem a permissão "Preço, desconto e aprovar orçamento": não dá pra recusar este orçamento. Peça a um administrador.'
      using errcode = 'insufficient_privilege', hint = 'os_comercial';
  end if;

  -- A trava (decisão 1 da 0071): quem aprova ao mesmo tempo espera, ou é esperado.
  select status into v_status from ordens_servico where id = p_ordem for update;
  if not found or v_status <> 'orcamento' then
    return false;
  end if;

  update ordens_servico
     set status            = 'recusado',
         motivo_recusa     = p_motivo,
         recusado_em       = now(),
         atualizado_por_id = coalesce(auth.uid(), p_operador)  -- o login, não a tela
   where id = p_ordem;
  return found;
end;
$$;

comment on function recusar_orcamento(uuid, text, uuid) is
  '#1324 (0122). Recusa o orçamento (motivo opcional). Exige os_comercial. Devolve false se não achou '
  'ou já não é orçamento. Pela RLS de quem chama.';

revoke all on function recusar_orcamento(uuid, text, uuid) from public, anon;
grant execute on function recusar_orcamento(uuid, text, uuid) to authenticated;

-- As duas policies da 0076, com a última linha a mais.
drop policy if exists "ordens_servico_insercao" on ordens_servico;
create policy "ordens_servico_insercao" on ordens_servico
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
    and (status <> 'recusado' or (select operador_tem_permissao('os_comercial')))
  );

drop policy if exists "ordens_servico_alteracao" on ordens_servico;
create policy "ordens_servico_alteracao" on ordens_servico
  for update to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
  )
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
    and (status <> 'recusado' or (select operador_tem_permissao('os_comercial')))
  );

comment on function reabrir_orcamento(uuid, text, date, uuid) is
  '#1181. Reabre um orçamento RECUSADO: volta pra orcamento com o mesmo número, limpa a '
  'recusa, grava a validade nova e uma linha tipo reabertura no histórico '
  '(ordens_servico_trocas). Quem tem o módulo OS na loja e os_comercial (0122, pelo gatilho); motivo '
  'obrigatório. Única saída de recusado (o gatilho recusa o update direto). Pela RLS de quem chama.';

-- Só conta (sem nome): quem foi cadastrado depois da 0105 só tem a permissão se
-- alguém marcou a caixinha. Pode ser de propósito; conferir em Configurações.
do $$
declare
  v_sem integer;
begin
  select count(*) into v_sem
    from operadores
   where ativo and not admin
     and 'ordens_servico' = any (permissoes)
     and not ('os_comercial' = any (permissoes_finas) or 'os_comercial' = any (permissoes));
  if v_sem > 0 then
    raise notice '% operador(es) ativo(s) com Ordens de Serviço estão SEM "Preço, desconto e aprovar orçamento". Nada foi alterado; conferir em Configurações.', v_sem;
  end if;
end;
$$;

insert into schema_versao (versao) values (122) on conflict do nothing;
