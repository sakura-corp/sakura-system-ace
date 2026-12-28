-- Sakura System — AutoCenter Edition
-- RASCUNHO, NÃO é migration: uma nota por OS, garantida pelo banco (#369).
--
-- Mora fora de `supabase/migrations/` de propósito: mesclar uma migration é
-- aplicar nas lojas, e esta espera o sim da dona. Nenhum robô lê esta pasta e
-- nenhum programa chama estas funções. Quem prova é
-- `supabase/scripts/testar-reserva-de-nota.sql`, num banco descartável.
--
-- O QUE FAZ. Antes de mandar a nota, o programa RESERVA a venda. Só cabe uma
-- reserva viva por OS e por tipo, então dois computadores (ou dois cliques)
-- não emitem duas notas da mesma venda: o segundo recebe a frase e para. Se o
-- computador desliga no meio, a reserva fica, com o que identifica a nota pra
-- perguntar à SEFAZ de qualquer computador.
--
-- POR QUE TABELA NOVA, e não um índice em `notas_fiscais_arquivos`: a nota só
-- entra lá DEPOIS de autorizada. Um índice ali recusaria guardar o XML de uma
-- nota que já vale lá fora. E a tabela nova nasce vazia: nota repetida que já
-- exista numa loja não impede a migration de entrar.
--
-- PRA VIRAR MIGRATION falta (nesta ordem):
--   1. o sim da dona pra mudar o fluxo de emissão;
--   2. o cabeçalho (`-- classe: expandir` etc.), o número, `schema_versao`,
--      `VERSAO_ESQUEMA_ESPERADA` e `npm run gerar-instalacao`;
--   3. a linha na matriz de RLS e a exclusão de loja (`testar-excluir-loja`);
--   4. o programa chamar `reservar_nota` antes do envio. A versão anterior não
--      chama: até todos os computadores atualizarem, ela emite sem reserva. Por
--      isso `reservar_nota` também olha as notas já guardadas.
-- Em aberto: guardar o XML assinado pra outro computador poder registrar a
-- NFC-e (hoje ele fica só no computador que enviou).
--
-- Idempotente: seguro rodar de novo.

create table if not exists notas_fiscais_reservas (
  id               uuid primary key default gen_random_uuid(),
  loja_id          uuid not null references lojas (id),
  ordem_servico_id uuid not null references ordens_servico (id),
  tipo             text not null check (tipo in ('nfe', 'nfse')),
  ref              text not null,
  -- A chave da NFC-e ou o Id da DPS. Nulo na Focus: lá quem responde é a `ref`.
  identificador    text,
  -- 'duplicada': a nota saiu depois de solta, e a venda já tinha outra viva. As
  -- duas valem na SEFAZ: alguém precisa cancelar uma.
  situacao         text not null default 'processando'
                   check (situacao in ('processando', 'autorizada', 'recusada', 'cancelada', 'duplicada')),
  motivo           text,
  operador_id      uuid references operadores (id) on delete set null,
  criado_em        timestamptz not null default now(),
  resolvido_em     timestamptz,
  unique (loja_id, ref)
);

comment on table notas_fiscais_reservas is
  '#369. A venda reservada ANTES de a nota ser enviada. Uma reserva viva (processando ou autorizada) por OS e tipo. Só as funções escrevem.';

drop index if exists notas_fiscais_reservas_uma_viva;
create unique index notas_fiscais_reservas_uma_viva
  on notas_fiscais_reservas (ordem_servico_id, tipo)
  where situacao in ('processando', 'autorizada');

alter table notas_fiscais_reservas enable row level security;
revoke insert, update, delete, truncate on notas_fiscais_reservas from anon, authenticated;
drop policy if exists "notas_fiscais_reservas_leitura" on notas_fiscais_reservas;
create policy "notas_fiscais_reservas_leitura" on notas_fiscais_reservas
  for select to authenticated
  using (operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas()));

drop trigger if exists trigger_so_consulta_nao_grava on notas_fiscais_reservas;
create trigger trigger_so_consulta_nao_grava before insert or update or delete on notas_fiscais_reservas
  for each statement execute function so_consulta_nao_grava();
drop trigger if exists trigger_auditoria on notas_fiscais_reservas;
create trigger trigger_auditoria after insert or update or delete on notas_fiscais_reservas
  for each row execute function registrar_auditoria('id');

-- Reserva a venda. Volta em silêncio se deu certo; senão, a frase pra tela. A
-- mesma `ref` de novo não é erro: é a mesma tentativa.
create or replace function reservar_nota(p_ordem uuid, p_tipo text, p_ref text, p_identificador text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loja uuid;
  v_nome text := case p_tipo when 'nfe' then 'NFC-e' when 'nfse' then 'NFS-e' end;
  v_viva notas_fiscais_reservas;
begin
  select loja_id into v_loja from ordens_servico where id = p_ordem;
  -- `coalesce`: OS que não existe responde o mesmo que OS de outra loja.
  if not coalesce(pode_usar_focus_nfe(v_loja, 'emitir'), false) then
    raise exception 'Você não tem permissão para emitir nota fiscal nesta loja.' using errcode = 'insufficient_privilege';
  end if;
  if v_nome is null or coalesce(p_ref, '') = '' then
    raise exception 'Reserva de nota sem o tipo ou sem a referência.' using errcode = 'check_violation';
  end if;

  -- Uma de cada vez por venda: quem chega junto espera, e lê o que o outro gravou.
  perform pg_advisory_xact_lock(hashtextextended('reserva-de-nota:' || p_ordem || ':' || p_tipo, 0));

  select * into v_viva from notas_fiscais_reservas
   where ordem_servico_id = p_ordem and tipo = p_tipo and situacao in ('processando', 'autorizada');
  if v_viva.ref = p_ref and v_viva.situacao = 'processando' then return; end if;
  if v_viva.situacao = 'processando' then
    raise exception 'Esta OS já tem % enviada, esperando resposta (%). Não emita de novo: confira essa.', v_nome, v_viva.ref
      using errcode = 'unique_violation', hint = 'nota_em_andamento';
  end if;
  -- A nota guardada também conta: a versão anterior do programa não reserva. A
  -- enviada à mão (`origem = 'manual'`) fica livre.
  if v_viva.situacao = 'autorizada' or exists (
    select 1 from notas_fiscais_arquivos
     where ordem_servico_id = p_ordem and tipo = p_tipo and origem = 'automatica' and status is distinct from 'cancelado'
  ) then
    raise exception 'Esta OS já tem % emitida e não cancelada.', v_nome
      using errcode = 'unique_violation', hint = 'nota_ja_emitida';
  end if;

  insert into notas_fiscais_reservas (loja_id, ordem_servico_id, tipo, ref, identificador, operador_id)
    values (v_loja, p_ordem, p_tipo, p_ref, p_identificador, auth.uid());
end;
$$;

-- A SEFAZ recusou, ou respondeu que a nota não existe: a venda fica livre. Só
-- solta reserva em espera; nota autorizada só se solta cancelando.
create or replace function soltar_reserva_de_nota(p_loja uuid, p_ref text, p_motivo text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(pode_usar_focus_nfe(p_loja, 'emitir'), false) then
    raise exception 'Você não tem permissão para emitir nota fiscal nesta loja.' using errcode = 'insufficient_privilege';
  end if;
  if length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'Diga por que a nota não saiu.' using errcode = 'check_violation';
  end if;
  update notas_fiscais_reservas set situacao = 'recusada', motivo = left(trim(p_motivo), 1000), resolvido_em = now()
   where loja_id = p_loja and ref = p_ref and situacao = 'processando';
  return found;
end;
$$;

-- Autorizar e cancelar saem da própria nota guardada: a tela não precisa lembrar.
create or replace function reserva_acompanha_a_nota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reserva notas_fiscais_reservas;
  v_nova text;
begin
  select * into v_reserva from notas_fiscais_reservas where loja_id = new.loja_id and ref = new.focus_nfe_ref;
  if not found or v_reserva.situacao = 'cancelada' then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('reserva-de-nota:' || v_reserva.ordem_servico_id || ':' || v_reserva.tipo, 0));
  -- A nota já vale lá fora: guardar não pode falhar por causa da reserva.
  v_nova := case
    when new.status = 'cancelado' then 'cancelada'
    when exists (select 1 from notas_fiscais_reservas
                  where ordem_servico_id = v_reserva.ordem_servico_id and tipo = v_reserva.tipo
                    and id <> v_reserva.id and situacao in ('processando', 'autorizada')) then 'duplicada'
    else 'autorizada'
  end;
  update notas_fiscais_reservas set situacao = v_nova, resolvido_em = now()
   where id = v_reserva.id and situacao <> v_nova;
  return null;
end;
$$;

drop trigger if exists trigger_reserva_acompanha_a_nota on notas_fiscais_arquivos;
create trigger trigger_reserva_acompanha_a_nota
  after insert or update of status on notas_fiscais_arquivos
  for each row when (new.focus_nfe_ref is not null)
  execute function reserva_acompanha_a_nota();

revoke all on function reservar_nota(uuid, text, text, text) from public, anon;
revoke all on function soltar_reserva_de_nota(uuid, text, text) from public, anon;
revoke all on function reserva_acompanha_a_nota() from public, anon, authenticated;
grant execute on function reservar_nota(uuid, text, text, text) to authenticated;
grant execute on function soltar_reserva_de_nota(uuid, text, text) to authenticated;
