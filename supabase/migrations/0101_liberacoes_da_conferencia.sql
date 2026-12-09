-- Sakura System — AutoCenter Edition
-- Migration 0101: as conferências da OS que BLOQUEIAM passam a valer também
-- no banco, com a saída "liberar mesmo assim" (tarefa #1108; plano aprovado
-- pela dona em 17/11/2026, leva 8).
--
-- O PROBLEMA. Desde a #1105/#1107 a tela confere, antes de encerrar a OS, três
-- coisas que precisam de alguém assumindo (`BLOQUEIOS_DO_BANCO`, em
-- src/schemas/conferencia.ts): falta a quilometragem (`km_faltando`), a OS
-- está sem veículo (`os_sem_veiculo`) e há item de R$ 0,00 (`item_zerado`).
-- Só na tela, dá pra passar por cima por outro computador, por uma versão
-- velha do programa ou pela API. Aqui o banco recusa também, e guarda quem
-- liberou e por quê.
--
-- O QUE ESTA MIGRATION CRIA:
--   1. A tabela `liberacoes`: uma linha por (OS, regra) liberada, com o motivo
--      (obrigatório, 3 a 200 letras), quem liberou (sempre quem está logado)
--      e quando. É registro: ninguém altera nem apaga (sem policy de update e
--      de delete; sai junto com a OS, on delete cascade). A loja da linha é
--      SEMPRE a da OS: um gatilho preenche antes de gravar, por cima do que
--      vier (security definer, pra achar a OS mesmo de quem não lê OS).
--   2. A permissão `liberar_conferencia`: uma chave a mais em
--      `operadores.permissoes`, lida por operador_tem_permissao() (0054). O
--      admin sempre passa por ela, e por isso "dada por padrão só ao admin" já
--      sai assim, sem mexer em operador nenhum. Não há trava no banco sobre as
--      chaves de `permissoes` (é um text[] livre), então nada a ajustar.
--   3. Quem grava: quem tem `liberar_conferencia`, na loja da OS, e só em nome
--      próprio. Quem lê: quem tem acesso à loja E (`liberar_conferencia` OU o
--      módulo OS). A issue dizia "lê o admin", mas o "Pronto quando" pede que
--      o login só com OS veja o selo "liberada" com o motivo na lista; então a
--      leitura vai pra quem tem o módulo OS (o motivo não é segredo: é o que
--      a loja quer que fique à vista).
--   4. O pedido de liberação: `ordens_servico.liberacao_pedida_em` e
--      `liberacao_pedida_por`. Quem não tem a permissão clica "Pedir
--      liberação" e grava as duas pelo update normal da OS (as policies da
--      0076 já deixam quem tem o módulo OS); a OS ganha o selo "esperando
--      liberação". Só acrescenta colunas; nada é tirado nem renomeado.
--   5. O gatilho `trigger_trava_conferencia_ao_encerrar`, ANTES do update do
--      status: só age quando a OS PASSA pra concluída ou faturada (de
--      qualquer outro status). Assim:
--        • OS já encerrada, inclusive antiga e sem km, não é tocada: pode ser
--          aberta e atualizada noutros campos como sempre (dado antigo);
--        • a venda de balcão nasce concluída (insert, 0064) e depois vai de
--          concluída pra faturada: nunca passa por aqui;
--        • trocar/corrigir itens de OS faturada (0087/0092) não muda o status.
--      Confere as três regras com a MESMA conta do programa (km zero conta
--      como faltando; venda de balcão não tem km nem veículo; item com valor
--      em centavos <= 0, round((quantidade × preço − desconto) × 100)). Cada
--      regra que falha e não tem linha em `liberacoes` entra na lista;
--      sobrando alguma, recusa com `trava_conferencia:<ids>` e o código
--      próprio SK108, que o programa traduz (src/lib/errors.ts).
--   6. O gatilho `trigger_km_do_veiculo_ao_encerrar`, DEPOIS do mesmo update:
--      o `km_atual` do veículo recebe a km da OS, se for maior (nunca desce).
--      security definer porque quem tem só o módulo OS não grava em
--      `veiculos` (0069). Pior caso de abuso pela API: alguém com OS sobe a km
--      de um veículo encerrando uma OS com km alta, o que ele já consegue
--      digitando a km na OS. `veiculos` não tem auditoria (0053); quem mexeu
--      fica na auditoria de `ordens_servico` (a linha do encerramento, com o
--      login e a km), que é de onde o número veio.
--
-- A ORDEM DOS GATILHOS. Gatilhos do mesmo momento rodam em ordem alfabética
-- do nome: `trigger_definir_numero_ordem_servico` (0065/0091) roda ANTES de
-- `trigger_trava_conferencia_ao_encerrar`. Assim orçamento/recusado pulando
-- direto pra concluída continua recusado pela trava de transição de sempre
-- (testar-orcamento.sql confere), e não por esta.
--
-- A FUNÇÃO DE FATURAR (0086). `marcar_ordem_faturada` roda como quem chama e
-- muda o status com um update: de concluída pra faturada (o caminho de
-- sempre) não passa pela trava; de em andamento direto pra faturada passa, e
-- a recusa SK108 sai pela própria função, sem nada gravado (é tudo uma
-- transação). O Caixa só é lançado depois de ela dar certo.
--
-- ORDEM AO SUBIR. Esta migration APERTA uma regra que a versão atual do
-- programa (0.9.61) deixava passar: depois dela, a 0.9.61 encerrando OS sem
-- km, sem veículo ou com item de R$ 0,00 recebe a recusa crua, sem tradução e
-- sem o botão de liberar, e o balcão fica parado. Por isso a linha abaixo: o
-- botão "Atualizar o banco de todas as empresas" espera os computadores em uso
-- chegarem na versão que sabe liberar. Ou seja, AO CONTRÁRIO do normal:
--   1. publicar e liberar a 0.9.62 (com a tela da #1108). Ela precisa
--      funcionar SEM esta migration: lê as liberações à parte e, se a tabela
--      ainda não existe, segue como hoje (src/lib/ordensServico.ts);
--   2. rodar esta (o botão a solta quando todos estão na 0.9.62).
-- versao-minima-do-programa: 0.9.62
--
-- NUMERAÇÃO. Escrita como 0098, depois 0096, e renumerada pra 0101 em
-- 09/12/2026: é o número que a fila do painel reservou pra este PR (a 0096
-- a 0100 são de outros PRs abertos). Até elas entrarem na main, o teste "sem
-- buraco na numeração" reprova de propósito, e esta só é aplicada depois delas.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A tabela das liberações
-- ===================================================================

create table if not exists liberacoes (
  id          uuid primary key default gen_random_uuid(),
  loja_id     uuid not null references lojas (id),
  ordem_id    uuid not null references ordens_servico (id) on delete cascade,
  regra       text not null,
  motivo      text not null,
  operador_id uuid not null default auth.uid() references operadores (id),
  criado_em   timestamptz not null default now()
);

-- Os ids são EXATAMENTE os de BLOQUEIOS_DO_BANCO (src/schemas/conferencia.ts);
-- src/schemas/conferencia.migration.test.ts lê este arquivo e confere.
alter table liberacoes drop constraint if exists ck_liberacoes_regra;
alter table liberacoes add constraint ck_liberacoes_regra
  check (regra in ('km_faltando', 'os_sem_veiculo', 'item_zerado'));

alter table liberacoes drop constraint if exists ck_liberacoes_motivo;
alter table liberacoes add constraint ck_liberacoes_motivo
  check (char_length(trim(motivo)) between 3 and 200);

-- Uma liberação por regra em cada OS: liberar de novo (outro computador, ou
-- dois cliques) não duplica; o programa grava com "on conflict do nothing".
alter table liberacoes drop constraint if exists liberacoes_ordem_regra_unique;
alter table liberacoes add constraint liberacoes_ordem_regra_unique unique (ordem_id, regra);

-- O índice da unique já começa por ordem_id: é ele que a lista de OS e o
-- gatilho usam. Sem índice a mais.

comment on table liberacoes is
  '#1108 (0101). Quem liberou uma conferência que bloqueia o encerramento da OS '
  '(km_faltando, os_sem_veiculo, item_zerado), quando e por quê. Uma linha por '
  '(OS, regra). Grava quem tem a permissão liberar_conferencia (admin sempre), '
  'em nome próprio; lê quem tem a permissão ou o módulo OS, na loja. Ninguém '
  'altera nem apaga: sai junto com a OS.';
comment on column liberacoes.loja_id is
  '#1108. Sempre a loja da OS: o gatilho liberacoes_loja_da_ordem preenche antes de gravar.';
comment on column liberacoes.motivo is
  '#1108. Obrigatório, de 3 a 200 letras. A tela oferece três prontos: '
  '"odômetro quebrado", "carro guinchado" e "cortesia".';

-- ===================================================================
-- 2. A loja da liberação é a da OS
-- ===================================================================
-- security definer: quem tem `liberar_conferencia` sem o módulo OS não lê
-- `ordens_servico` pela RLS, e mesmo assim a loja tem que vir certa. A função
-- só lê a loja de UMA OS, pelo id que já está na linha; não devolve nada a
-- ninguém. OS que não existe: a loja fica nula e o `not null` recusa (a chave
-- estrangeira recusaria do mesmo jeito).

create or replace function liberacoes_loja_da_ordem()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.loja_id := (select o.loja_id from ordens_servico o where o.id = new.ordem_id);
  return new;
end;
$$;

comment on function liberacoes_loja_da_ordem() is
  '#1108 (0101). Gatilho de liberacoes: a loja da linha é sempre a da OS, '
  'por cima do que vier. security definer pra achar a OS mesmo de quem não lê OS.';

-- Função de gatilho não se chama direto; o revoke é a regra da casa (0093).
revoke all on function liberacoes_loja_da_ordem() from public, anon, authenticated;

drop trigger if exists trigger_liberacoes_loja_da_ordem on liberacoes;
create trigger trigger_liberacoes_loja_da_ordem
  before insert on liberacoes
  for each row execute function liberacoes_loja_da_ordem();

-- ===================================================================
-- 3. RLS das liberações
-- ===================================================================
-- Na mesma migration que cria a tabela (docs/licoes.md, item 1). A função de
-- permissão vai dentro de `(select ...)`, calculada uma vez por consulta
-- (item 75); a da loja recebe a coluna, como em todas as policies por loja.
-- Nenhuma delas consulta `liberacoes`: sem risco de recursão (item 13).

alter table liberacoes enable row level security;

drop policy if exists "liberacoes_leitura" on liberacoes;
drop policy if exists "liberacoes_insercao" on liberacoes;

create policy "liberacoes_leitura" on liberacoes
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('liberar_conferencia'))
      or (select operador_tem_permissao('ordens_servico'))
    )
  );

create policy "liberacoes_insercao" on liberacoes
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('liberar_conferencia'))
    and operador_id = (select auth.uid())
  );

-- Sem policy de update nem de delete, de propósito (lacunas-de-proposito.csv):
-- a liberação é registro.

-- ===================================================================
-- 4. O pedido de liberação, na OS
-- ===================================================================

alter table ordens_servico add column if not exists liberacao_pedida_em timestamptz;
alter table ordens_servico
  add column if not exists liberacao_pedida_por uuid references operadores (id);

comment on column ordens_servico.liberacao_pedida_em is
  '#1108 (0101). Quando alguém sem a permissão liberar_conferencia pediu a liberação '
  '(o selo "esperando liberação"). Nulo = ninguém pediu.';
comment on column ordens_servico.liberacao_pedida_por is
  '#1108 (0101). Quem pediu a liberação.';

-- A hora do pedido é a do BANCO, nunca a do computador (revisão da #1108): o
-- selo compara o pedido com `liberacoes.criado_em`, que é o now() daqui, e um
-- computador de balcão com o relógio adiantado deixaria a OS "esperando
-- liberação" mesmo depois de liberada. Quem pede manda qualquer hora (ou
-- nenhuma); vale a do banco.
create or replace function pedido_de_liberacao_no_relogio_do_banco()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.liberacao_pedida_em is not null
     and new.liberacao_pedida_em is distinct from old.liberacao_pedida_em then
    new.liberacao_pedida_em := now();
  end if;
  return new;
end;
$$;

comment on function pedido_de_liberacao_no_relogio_do_banco() is
  '#1108 (0101). Gatilho de ordens_servico: quando o pedido de liberação é gravado, '
  'a hora vira o now() do banco (o selo compara com liberacoes.criado_em).';

revoke all on function pedido_de_liberacao_no_relogio_do_banco() from public, anon, authenticated;

drop trigger if exists trigger_pedido_de_liberacao_no_relogio_do_banco on ordens_servico;
create trigger trigger_pedido_de_liberacao_no_relogio_do_banco
  before update of liberacao_pedida_em on ordens_servico
  for each row execute function pedido_de_liberacao_no_relogio_do_banco();

-- ===================================================================
-- 5. A trava ao encerrar
-- ===================================================================
-- A ordem das regras é a da tabela do programa (REGRAS): km, veículo, item.
-- Cada id entra com um `array_append(v_falta, '<id>')` próprio: é assim que
-- o teste do programa acha os ids deste gatilho.

create or replace function trava_conferencia_ao_encerrar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_falta text[] := '{}';
begin
  -- Só a PASSAGEM pra encerrada. O que já estava encerrado não é tocado.
  if new.status not in ('concluida', 'faturada')
     or old.status in ('concluida', 'faturada') then
    return new;
  end if;

  -- Venda de balcão não tem carro (ehVendaBalcao, no programa).
  if coalesce(new.tipo, 'os') <> 'venda_balcao' then
    -- A km é o que prova a garantia; zero não prova nada.
    if new.veiculo_id is not null and coalesce(new.km_entrada, 0) <= 0 then
      v_falta := array_append(v_falta, 'km_faltando');
    end if;
    if new.veiculo_id is null then
      v_falta := array_append(v_falta, 'os_sem_veiculo');
    end if;
  end if;

  -- Vale pra qualquer tipo, igual ao programa (centavosDoItem).
  if exists (
    select 1 from ordens_servico_itens i
     where i.ordem_servico_id = new.id
       and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0
  ) then
    v_falta := array_append(v_falta, 'item_zerado');
  end if;

  -- Tira as que alguém já liberou nesta OS, mantendo a ordem.
  select coalesce(array_agg(f.regra order by f.posicao), '{}')
    into v_falta
    from unnest(v_falta) with ordinality as f(regra, posicao)
   where not exists (
     select 1 from liberacoes l where l.ordem_id = new.id and l.regra = f.regra
   );

  if cardinality(v_falta) > 0 then
    raise exception 'trava_conferencia:%', array_to_string(v_falta, ',')
      using errcode = 'SK108',
            detail  = 'Esta OS não pode ser encerrada sem a liberação de alguém com a permissão "liberar conferência".',
            hint    = 'Abra a OS e use "Liberar mesmo assim" (ou "Pedir liberação").';
  end if;

  return new;
end;
$$;

comment on function trava_conferencia_ao_encerrar() is
  '#1108 (0101). Gatilho de ordens_servico (antes do update do status): quando a OS '
  'passa pra concluída ou faturada, confere km_faltando, os_sem_veiculo e item_zerado '
  '(a mesma conta de src/schemas/conferencia.ts) e recusa com '
  '"trava_conferencia:<ids>" (SK108) as que não têm linha em liberacoes. OS já '
  'encerrada não é tocada. security definer pra ler liberacoes sem depender da RLS '
  'de quem encerra.';

revoke all on function trava_conferencia_ao_encerrar() from public, anon, authenticated;

drop trigger if exists trigger_trava_conferencia_ao_encerrar on ordens_servico;
create trigger trigger_trava_conferencia_ao_encerrar
  before update of status on ordens_servico
  for each row execute function trava_conferencia_ao_encerrar();

-- ===================================================================
-- 6. A km do veículo ao encerrar
-- ===================================================================

create or replace function km_do_veiculo_ao_encerrar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('concluida', 'faturada')
     and old.status not in ('concluida', 'faturada')
     and new.veiculo_id is not null
     and coalesce(new.km_entrada, 0) > 0 then
    -- Só sobe: uma OS com km menor (odômetro trocado, dígito a menos) não
    -- apaga a km maior que o veículo já tinha.
    update veiculos
       set km_atual = new.km_entrada
     where id = new.veiculo_id
       and (km_atual is null or km_atual < new.km_entrada);
  end if;
  return null;
end;
$$;

comment on function km_do_veiculo_ao_encerrar() is
  '#1108 (0101). Gatilho de ordens_servico (depois do update do status): quando a OS '
  'passa pra concluída ou faturada com km, o km_atual do veículo recebe essa km se '
  'for maior (nunca desce). security definer porque quem tem só o módulo OS não '
  'grava em veiculos (0069).';

revoke all on function km_do_veiculo_ao_encerrar() from public, anon, authenticated;

drop trigger if exists trigger_km_do_veiculo_ao_encerrar on ordens_servico;
create trigger trigger_km_do_veiculo_ao_encerrar
  after update of status on ordens_servico
  for each row execute function km_do_veiculo_ao_encerrar();

insert into schema_versao (versao) values (101) on conflict do nothing;
