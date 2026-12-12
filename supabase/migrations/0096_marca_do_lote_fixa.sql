-- Sakura System — AutoCenter Edition
-- Migration 0096: a marca do lote de importação não muda, e o histórico do
-- lote fica fixo (tarefa #993, achado na revisão do PR #985).
--
-- O PROBLEMA. A importação por planilha (0083, #457) marca cada cliente e
-- veículo importado com o lote de onde veio (`importacao_lote_id`), e o
-- "Desfazer" apaga o que tem a marca. Só que a marca era uma coluna comum:
-- quem tem o módulo Clientes, mesmo sem ser administrador, conseguia gravar a
-- marca de um lote num cliente cadastrado à mão — e o próximo "Desfazer"
-- APAGARIA esse cliente. Só com má-fé, mas apaga dado de cliente. E o
-- histórico do lote (quem importou, quando, se foi desfeito) também podia ser
-- reescrito por um update direto.
--
-- O DESENHO (decisões da Sofia na #993).
--   • A marca do lote só nasce junto com o registro (no insert da
--     importação) e NUNCA muda: nem pra outro lote, nem de vazio pra
--     preenchido, nem pra vazio. Gatilho em `clientes` e em `veiculos`.
--   • O histórico do lote é fixo. Em `importacao_lotes` só mudam os números
--     (total de linhas, clientes e veículos criados) e a marca de "desfeito";
--     `operador_id`, `criado_em`, `tipo` e `nome_arquivo` nunca. Gatilho em
--     `importacao_lotes`, que também faz o lote nascer com a data de agora e
--     sem estar desfeito (achado na revisão desta tarefa).
--   • O "Desfazer" continua igual: ele APAGA o que tem a marca, não muda a
--     marca.
--
-- POR QUE GATILHO, E NÃO POLICY POR COLUNA. RLS não sabe olhar coluna: a
-- policy de update de `clientes` (0069) decide QUAIS linhas, não QUAIS
-- colunas. O caminho por coluna seria `revoke update` + `grant update (col,
-- ...)` — e um `grant all` futuro (o Supabase dá isso por padrão a tabela
-- nova) reabriria calado. O gatilho vale pra qualquer papel e não depende de
-- grant. Pelo mesmo motivo o lote ficou com gatilho em vez de virar função:
-- a policy de alteração continua decidindo QUEM (só admin com Clientes), e o
-- gatilho decide O QUÊ. Bônus: o programa não muda (ele nunca mexe na marca e,
-- no lote, só grava os números), então não há janela entre banco e versão.
--
-- AS DUAS EXCEÇÕES, AS CHAVES `on delete set null`. O banco mesmo zera a
-- coluna quando o que ela aponta é apagado:
--   • apagar um lote (só pelo SQL Editor: não há policy de delete) zera a
--     marca dos clientes e veículos dele — é o que a 0083 quer ("o cliente
--     fica, perde só a marca");
--   • apagar um operador zera `operador_id` e `desfeito_por` do lote.
-- Os gatilhos deixam passar ESSE caso, e só ele: a coluna vira vazia E a
-- linha que ela apontava não existe mais. Pra conferir isso eles são
-- `security definer`: quem só tem o módulo Clientes não enxerga os lotes
-- (RLS da 0083), e com `security invoker` o lote pareceria "não existir" — o
-- que deixaria apagar a marca.
--
-- A MARCA DE "DESFEITO". A decisão diz que o programa pode marcar desfeito.
-- O gatilho só exige que seja de uma vez e de verdade: na hora (`now()`, não
-- uma data inventada), em nome de quem está logado, e depois disso o lote não
-- muda mais (nem "desdesfazer", nem número novo). É exatamente o que a
-- `desfazer_importacao` (0083) faz.
--
-- ORDEM DE SUBIR. Só soma gatilho; o programa de hoje nunca faz o que eles
-- recusam. Por isso NÃO declara versão mínima do programa, e sobe antes da
-- versão, como as outras.
--
-- Idempotente: seguro rodar de novo (dropa os gatilhos e as funções pelo nome
-- final antes de criar).

-- ===================================================================
-- 1. a marca do lote em clientes e veículos não muda
-- ===================================================================

drop trigger if exists trigger_clientes_marca_do_lote_fixa on clientes;
drop trigger if exists trigger_veiculos_marca_do_lote_fixa on veiculos;
drop function if exists marca_do_lote_fixa();

create function marca_do_lote_fixa()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- a chave `on delete set null`: o lote foi apagado e o banco limpa a marca
  if new.importacao_lote_id is null
     and not exists (select 1 from importacao_lotes where id = old.importacao_lote_id) then
    return new;
  end if;
  raise exception 'A marca da importação não pode ser mudada: ela nasce junto com o cadastro, na importação, e fica como nasceu.'
    using errcode = '42501';
end;
$$;

comment on function marca_do_lote_fixa() is
  '#993 (0096). Recusa mudar importacao_lote_id em clientes e veiculos, menos '
  'o on delete set null de um lote apagado. security definer pra enxergar o lote '
  'mesmo quando quem grava não lê importacao_lotes.';

-- Função de gatilho: ninguém chama direto (o gatilho roda mesmo sem execute).
revoke execute on function marca_do_lote_fixa() from public, anon, authenticated;

-- O `when` deixa o gatilho de fora de todo update que não mexe na marca (o
-- formulário do cliente, a junção de cadastros...): custo zero pra eles.
create trigger trigger_clientes_marca_do_lote_fixa
  before update on clientes
  for each row
  when (old.importacao_lote_id is distinct from new.importacao_lote_id)
  execute function marca_do_lote_fixa();

create trigger trigger_veiculos_marca_do_lote_fixa
  before update on veiculos
  for each row
  when (old.importacao_lote_id is distinct from new.importacao_lote_id)
  execute function marca_do_lote_fixa();

-- ===================================================================
-- 2. o histórico do lote fica fixo
-- ===================================================================

drop trigger if exists trigger_importacao_lote_historico_fixo on importacao_lotes;
drop function if exists importacao_lote_historico_fixo();

create function importacao_lote_historico_fixo()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  operador_sumiu boolean;
  desfazedor_sumiu boolean;
begin
  -- 2.0 o nascimento: o lote nasce agora e sem estar desfeito. Sem isso, um
  -- admin criaria pelo PostgREST um lote com data inventada, ou já "desfeito"
  -- (a policy de insert da 0083 só confere quem importou). O programa não
  -- manda nenhum dos três campos, então nada muda pra ele.
  if tg_op = 'INSERT' then
    if new.desfeito_em is not null or new.desfeito_por is not null then
      raise exception 'Uma importação nasce sem estar desfeita.'
        using errcode = '42501';
    end if;
    new.criado_em := now();
    return new;
  end if;

  -- 2a. o que nunca muda
  if new.id is distinct from old.id
     or new.tipo is distinct from old.tipo
     or new.nome_arquivo is distinct from old.nome_arquivo
     or new.criado_em is distinct from old.criado_em then
    raise exception 'O histórico da importação não pode ser mudado: quando foi, o tipo e o arquivo ficam como nasceram.'
      using errcode = '42501';
  end if;

  -- 2b. quem importou: só vira vazio se o operador foi apagado (a chave)
  operador_sumiu := new.operador_id is null
    and not exists (select 1 from operadores where id = old.operador_id);
  if new.operador_id is distinct from old.operador_id and not operador_sumiu then
    raise exception 'O histórico da importação não pode ser mudado: quem importou fica como nasceu.'
      using errcode = '42501';
  end if;

  desfazedor_sumiu := new.desfeito_por is null
    and not exists (select 1 from operadores where id = old.desfeito_por);

  if old.desfeito_em is not null then
    -- 2c. já desfeito: nada muda mais (só o operador apagado, pela chave)
    if new.desfeito_em is distinct from old.desfeito_em
       or new.total_linhas is distinct from old.total_linhas
       or new.clientes_criados is distinct from old.clientes_criados
       or new.veiculos_criados is distinct from old.veiculos_criados
       or (new.desfeito_por is distinct from old.desfeito_por and not desfazedor_sumiu) then
      raise exception 'Essa importação já foi desfeita: o histórico dela não muda mais.'
        using errcode = '42501';
    end if;
  elsif new.desfeito_em is not null then
    -- 2d. marcar desfeito: na hora e em nome de quem está logado
    if new.desfeito_em <> now() or new.desfeito_por is distinct from auth.uid() then
      raise exception 'Uma importação só fica marcada como desfeita na hora em que é desfeita, em nome de quem desfez.'
        using errcode = '42501';
    end if;
  elsif new.desfeito_por is distinct from old.desfeito_por then
    -- "desfeito por" sem "desfeito em"
    raise exception 'Uma importação só fica marcada como desfeita na hora em que é desfeita, em nome de quem desfez.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

comment on function importacao_lote_historico_fixo() is
  '#993 (0096). O lote nasce agora e sem desfeito; depois, '
  'em importacao_lotes só mudam os números e a marca de desfeito '
  '(uma vez, na hora, por quem está logado); depois de desfeito, nada. '
  'security definer pra conferir se o operador apontado ainda existe.';

-- Função de gatilho: ninguém chama direto (o gatilho roda mesmo sem execute).
revoke execute on function importacao_lote_historico_fixo() from public, anon, authenticated;

create trigger trigger_importacao_lote_historico_fixo
  before insert or update on importacao_lotes
  for each row
  execute function importacao_lote_historico_fixo();

insert into schema_versao (versao) values (96) on conflict do nothing;
