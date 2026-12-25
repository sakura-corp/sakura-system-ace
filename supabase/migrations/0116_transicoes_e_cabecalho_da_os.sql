-- Sakura System — AutoCenter Edition
-- Migration 0116: a OS só muda de estado pelos caminhos certos, e OS faturada
-- ou recusada não muda por baixo (Leva 9 · onda 0 · 0.10, #1325)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: as telas já não oferecem o que passou a ser recusado; se um computador com a tela velha tentar, a frase diz qual campo está travado
-- contrato-do-anterior: faturar-os, salvar-faturada, encerrar-os, cadastrar-peca-em-faturada
--
-- NUMERAÇÃO. Vem depois da 0115; confirmar o número na hora do merge. Depende da
-- 0113 (a permissão de faturar e "faturada não sai").
--
-- POR QUE SERVE PRO PROGRAMA ANTERIOR. O 0.9.68 e o 0.9.69 já faturam por
-- `faturar_ordem`, e o "Salvar alterações" de uma faturada manda o cabeçalho
-- inteiro com os mesmos valores, que passa. O que for recusado diz o nome do
-- campo na frase, porque essas versões mostram a frase do banco como ela vem.
--
-- O QUE JÁ ERA TRAVADO (não se repete aqui): orçamento só vira OS ou recusado, e
-- recusado só volta pelo "Reabrir" (0091); faturada não sai, e faturar exige a
-- permissão (0113); a conferência ao encerrar (0101).
--
-- O QUE ENTRA, só pra conta de API (`authenticated`; SQL direto e chave de
-- serviço ficam livres):
--   1. OS em andamento ou concluída não vira orçamento nem recusado (o estoque já
--      saiu da prateleira);
--   2. virar faturada (ou nascer faturada) só de dentro de `faturar_ordem`: o
--      `update` direto e a função antiga `marcar_ordem_faturada` (0086) deixavam
--      OS faturada sem Caixa. A antiga fica fechada pra API (o 0.9.69 não a usa);
--   3. faturada: cliente, veículo, loja, tipo, números, pagamento, datas e quem
--      abriu/aprovou não mudam. Ficam livres observação, km e "de onde veio". O
--      vendedor mexe na comissão: só o administrador da loja corrige (decisão da
--      dona, 24/12/2026), e a auditoria guarda quem foi. Veículo apagado do cadastro continua soltando o vínculo;
--   4. recusada: o cabeçalho inteiro fica como está (o "Reabrir" muda o status);
--   5. itens: nada entra, sai ou muda em orçamento recusado e em OS com nota
--      emitida; em OS faturada, só pelas duas funções de correção. A peça
--      do cadastro ligada ao item (`peca_id`) muda o custo e o lucro: só por
--      `cadastrar_peca_do_item` e `juntar_pecas`, que não mexem em mais nada.
--
-- COMO SE SABE QUEM CHAMOU. Pela pilha do PL/pgSQL (`pg_context`), e não por uma
-- marca `set_config` como a da 0091: a marca obrigaria a reescrever aqui as
-- funções (centenas de linhas), e a próxima mudança numa delas que
-- esquecesse a linha quebraria o faturamento. Pela API não dá pra forjar a
-- pilha: ninguém cria função. Só vale a linha do quadro ("PL/pgSQL ... nome("),
-- nunca o texto de um comando, e sem depender do idioma do servidor. Renomear uma
-- dessas funções sem mudar o gatilho reprova em `testar-transicoes-os.sql` (N1).
--
-- Idempotente: seguro rodar de novo.

create or replace function ordens_servico_transicao_e_cabecalho()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pilha text;
  -- o que a faturada e a recusada ainda deixam mudar; todo o resto fica
  v_livres text[] := array['atualizado_por_id'];
  v_antes jsonb;
  v_depois jsonb;
  v_campos text;
begin
  if current_setting('role', true) is distinct from 'authenticated' then
    return new;
  end if;

  if new.status = 'faturada' and (tg_op = 'INSERT' or old.status <> 'faturada') then
    get diagnostics v_pilha = pg_context;
    if v_pilha !~ '(^|\n)[^\n"]*PL/pgSQL[^\n"]* (public\.)?(faturar_ordem)\(' then
      raise exception 'A OS só vira faturada pelo "Faturar e receber", que lança o pagamento junto. Atualize o programa e tente de novo.'
        using errcode = 'check_violation', hint = 'faturar_pela_funcao';
    end if;
  end if;

  if tg_op = 'INSERT' then
    return new;
  end if;

  if old.status in ('em_andamento', 'concluida') and new.status in ('orcamento', 'recusado') then
    raise exception 'Uma OS não volta a ser orçamento: as peças já saíram do estoque. Atualize a lista.'
      using errcode = 'check_violation', hint = 'os_nao_vira_orcamento';
  end if;

  if old.status not in ('faturada', 'recusado') or new.status <> old.status then
    return new;
  end if;

  if old.status = 'faturada' then
    v_livres := v_livres || array['descricao_problema', 'km_entrada', 'origem', 'origem_detalhe',
                                  'liberacao_pedida_em', 'liberacao_pedida_por'];
  end if;
  if old.status = 'faturada' and new.vendedor_id is distinct from old.vendedor_id then
    if operador_e_admin_da_loja(old.loja_id) then
      v_livres := v_livres || array['vendedor_id'];
    elsif old.vendedor_id is null then
      -- O programa até a 0.9.69 preenche sozinho, ao abrir uma faturada sem
      -- vendedor, quem está na tela: fica sem vendedor, e o resto (observação,
      -- km) salva. Recusar aqui travaria esse "Salvar alterações".
      new.vendedor_id := null;
    else
      raise exception 'Esta OS já foi faturada: o vendedor mexe na comissão e só o administrador da loja corrige. Peça a ele.'
        using errcode = 'check_violation', hint = 'os_faturada_vendedor';
    end if;
  end if;
  v_antes := to_jsonb(old) - v_livres;
  v_depois := to_jsonb(new) - v_livres;
  -- o `on delete set null` do veículo passa (o veículo já não existe)
  if new.veiculo_id is null and old.veiculo_id is not null
     and not exists (select 1 from veiculos where id = old.veiculo_id) then
    v_antes := v_antes - 'veiculo_id';
    v_depois := v_depois - 'veiculo_id';
  end if;

  if v_antes is distinct from v_depois then
    -- O nome de cada campo que veio diferente, como a tela o chama. Coluna sem
    -- nome aqui aparece com o nome do banco: melhor que esconder o motivo.
    select string_agg(distinct coalesce(r.rotulo, d.key), ', ' order by coalesce(r.rotulo, d.key)) into v_campos
      from jsonb_each(v_depois) d
      left join (values
        ('cliente_id', 'cliente'), ('veiculo_id', 'veículo'), ('loja_id', 'loja'), ('tipo', 'tipo'),
        ('numero', 'número'), ('numero_orcamento', 'número do orçamento'),
        ('forma_pagamento', 'forma de pagamento'), ('parcelas', 'parcelas'),
        ('data_abertura', 'data de abertura'), ('data_fechamento', 'data do faturamento'),
        ('criado_por_id', 'quem abriu'), ('aprovado_por', 'quem aprovou'), ('aprovado_em', 'data da aprovação'),
        ('orcado_em', 'data do orçamento'), ('validade', 'validade'), ('motivo_recusa', 'motivo da recusa'),
        ('recusado_em', 'data da recusa'), ('descricao_problema', 'observação'), ('km_entrada', 'quilometragem'),
        ('vendedor_id', 'vendedor'), ('origem', 'de onde veio'), ('origem_detalhe', 'de onde veio')
      ) as r (coluna, rotulo) on r.coluna = d.key
     where d.value is distinct from v_antes -> d.key;
    if old.status = 'faturada' then
      raise exception 'Esta OS já foi faturada e não dá mais pra mudar: %. Atualize a lista.', v_campos
        using errcode = 'check_violation', hint = 'os_faturada';
    end if;
    raise exception 'Este orçamento foi recusado e não dá pra mudar: %. Pra mexer, use "Reabrir orçamento".', v_campos
      using errcode = 'check_violation', hint = 'orcamento_recusado';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_transicao_e_cabecalho() is
  '#1325 (0116). Gatilho, só pra conta de API: OS não volta a orçamento; só vira faturada pelas '
  'faturar_ordem; cabeçalho de faturada e recusada travado.';

revoke all on function ordens_servico_transicao_e_cabecalho() from public, anon, authenticated;

-- "z" no nome: os gatilhos rodam em ordem alfabética, e a conferência (0101), o
-- desconto e a permissão dizem o motivo deles antes deste.
drop trigger if exists trigger_z_ordens_servico_transicao on ordens_servico;
create trigger trigger_z_ordens_servico_transicao
  before insert or update on ordens_servico
  for each row
  execute function ordens_servico_transicao_e_cabecalho();

-- ---------------------------------------------------------------------------
-- Itens
-- ---------------------------------------------------------------------------
create or replace function ordens_servico_itens_so_em_os_aberta()
returns trigger
language plpgsql
-- invoker: a RLS de quem grava vale na leitura. Como definer, o erro contaria a
-- situação de uma OS de outra loja antes de a policy recusar.
security invoker
set search_path = public
as $$
declare
  v_ids uuid[];
  v_status text;
  v_id uuid;
  v_pilha text;
begin
  if current_setting('role', true) is distinct from 'authenticated' then
    return coalesce(new, old);
  end if;

  -- o item que muda de OS é conferido nas duas
  v_ids := case tg_op
    when 'INSERT' then array[new.ordem_servico_id]
    when 'DELETE' then array[old.ordem_servico_id]
    else array[old.ordem_servico_id, new.ordem_servico_id]
  end;

  -- Ligar a peça avulsa ao cadastro e juntar fichas repetidas valem em qualquer
  -- estado, desde que só a ligação mude.
  if tg_op = 'UPDATE' and new.peca_id is distinct from old.peca_id
     and to_jsonb(new) - 'peca_id' = to_jsonb(old) - 'peca_id' then
    get diagnostics v_pilha = pg_context;
    if v_pilha ~ '(^|\n)[^\n"]*PL/pgSQL[^\n"]* (public\.)?(cadastrar_peca_do_item|juntar_pecas)\(' then
      return new;
    end if;
  end if;

  foreach v_id in array v_ids loop
    -- `for share`: se outro computador está faturando esta OS, espera ele
    -- terminar e lê o estado que ficou. Sem isso o item entrava por baixo de uma
    -- OS que acabou de virar faturada.
    select status into v_status from ordens_servico where id = v_id for share;
    -- OS já apagada: é a cascata levando os itens junto
    continue when not found;

    if v_status = 'recusado' then
      raise exception 'Este orçamento foi recusado: os itens ficam como estão. Pra mexer, use "Reabrir orçamento".'
        using errcode = 'check_violation', hint = 'orcamento_recusado';
    end if;
    if exists (select 1 from notas_fiscais_arquivos
                where ordem_servico_id = v_id and coalesce(status, '') <> 'cancelado') then
      raise exception 'Esta OS já tem nota fiscal emitida: não dá pra mexer nos itens, porque a nota ficaria diferente da OS. Cancele a nota antes.'
        using errcode = 'check_violation', hint = 'os_com_nota';
    end if;
    if v_status = 'faturada' then
      get diagnostics v_pilha = pg_context;
      if v_pilha !~ '(^|\n)[^\n"]*PL/pgSQL[^\n"]* (public\.)?(corrigir_os_faturada|trocar_itens_os_faturada)\(' then
        raise exception 'Esta OS já foi faturada: peça, serviço e valor só mudam pelo "Corrigir a OS". Atualize a lista.'
          using errcode = 'check_violation', hint = 'os_faturada';
      end if;
    end if;
  end loop;
  return coalesce(new, old);
end;
$$;

comment on function ordens_servico_itens_so_em_os_aberta() is
  '#1325 (0116). Gatilho dos itens, só pra conta de API: nada muda em orçamento recusado nem em OS '
  'com nota não cancelada; em faturada, só pelas funções de correção.';

revoke all on function ordens_servico_itens_so_em_os_aberta() from public, anon, authenticated;

-- "z" no nome: os gatilhos do desconto (motivo obrigatório) falam antes.
-- Sem `desconto_por` na lista (operador apagado).
drop trigger if exists trigger_z_itens_so_em_os_aberta on ordens_servico_itens;
create trigger trigger_z_itens_so_em_os_aberta
  before insert or delete or update of id, ordem_servico_id, tipo, descricao, quantidade, preco_unitario,
                                       desconto, desconto_motivo, servico_id, tecnico_id, custo_unitario,
                                       peca_id
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_so_em_os_aberta();

-- ---------------------------------------------------------------------------
-- A função antiga de faturar (0086) sai da API: faturava sem lançar no Caixa.
-- Fica no banco só pra reaplicar a instalação e pro suporte por SQL direto.
-- ---------------------------------------------------------------------------
revoke all on function marcar_ordem_faturada(uuid, text, integer, numeric, uuid)
  from public, anon, authenticated;

insert into schema_versao (versao) values (116) on conflict do nothing;
