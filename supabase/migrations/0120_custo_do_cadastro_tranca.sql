-- Sakura System — AutoCenter Edition
-- Migration 0120: o custo de peças e de serviços sai da leitura comum (Leva 9 ·
-- onda 0 · 0.13, #1328). Parte 2 de 2: a TRANCA.
--
-- versao-minima-do-programa: 0.9.70
--
-- POR QUE ESPERA OS COMPUTADORES. A versão antiga pede a linha inteira das duas
-- tabelas (`select *`): com esta migration, o Estoque, os Serviços, as Relações
-- e a OS dela dariam erro pra TODO MUNDO, até pro administrador.
--
-- NUMERAÇÃO. Provisória, sempre depois da 0119 (ver o cabeçalho de lá).
--
-- COMO. Privilégio de coluna: `authenticated` lê todas as colunas, menos o
-- custo. O dado NÃO muda de lugar, e gravar continua igual (nota de compra,
-- importação de XML, cadastro à mão): só a leitura de volta é que não existe.
-- Quem vê o custo lê pelas funções da 0119.
--
-- POR QUE AQUI DÁ E NO ITEM DA OS NÃO DEU (0118). Lá, as funções do item leem a
-- linha inteira com os direitos de quem chama. Aqui, medido: as funções que
-- rodam com os direitos de quem chama só leem a `descricao` da peça; as que
-- leem o custo (custo_das_ordens, juntar_pecas...) rodam com os do dono.
--
-- COLUNA NOVA, DAQUI PRA FRENTE. Coluna criada depois em `pecas` ou `servicos`
-- nasce SEM leitura pro programa. A migration que a criar precisa de
-- `grant select (coluna) on pecas to authenticated, anon;`. Quem esquecer é
-- reprovado por `testar-custo-pecas-servicos.sql` (6b).
--
-- CUSTO JÁ GRAVADO SÓ TROCA QUEM VÊ (decisão da dona, 24/12/2026). Quem não vê o
-- custo continua gravando o de cadastro novo, da nota de compra e do XML, e o de
-- um cadastro que ainda não tem custo. Num que já tem, o banco mantém o que
-- estava, venha vazio, zero ou outro número, e o resto da edição salva. É calado
-- de propósito: um erro só quando o número difere deixaria descobrir o custo por
-- tentativa. A tela do programa nem oferece o campo ao editar.
--
-- A ESCRITA EM SERVIÇOS SÓ COM O MÓDULO já está valendo desde a 0102; aqui não
-- muda, só entra no teste.
--
-- Idempotente: seguro rodar de novo.

do $$
declare
  alvo record;
  colunas text;
begin
  for alvo in
    select * from (values ('pecas', 'preco_custo'), ('servicos', 'custo')) as t (tabela, custo)
  loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into colunas
      from information_schema.columns
     where table_schema = 'public' and table_name = alvo.tabela and column_name <> alvo.custo;
    -- O revoke da tabela leva junto os de coluna: sem sobra de uma rodada anterior.
    execute format('revoke select on public.%I from public, anon, authenticated', alvo.tabela);
    -- O anon continua barrado pela RLS, como antes (nenhuma policy é dele).
    execute format('grant select (%s) on public.%I to anon, authenticated', colunas, alvo.tabela);
  end loop;
end $$;

create or replace function pecas_manter_custo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and old.preco_custo > 0
     and new.preco_custo is distinct from old.preco_custo and not operador_ve_custo() then
    new.preco_custo := old.preco_custo;
  end if;
  return new;
end;
$$;

create or replace function servicos_manter_custo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and old.custo > 0
     and new.custo is distinct from old.custo and not operador_ve_custo() then
    new.custo := old.custo;
  end if;
  return new;
end;
$$;

revoke all on function pecas_manter_custo() from public, anon, authenticated;
revoke all on function servicos_manter_custo() from public, anon, authenticated;

-- Sem `of <coluna>`: gatilho preso à coluna impede a 0048 de rodar de novo
-- (ela acerta o tipo do custo) e quebraria a reaplicação da instalação.
drop trigger if exists trigger_manter_custo on pecas;
create trigger trigger_manter_custo
  before update on pecas
  for each row execute function pecas_manter_custo();

drop trigger if exists trigger_manter_custo on servicos;
create trigger trigger_manter_custo
  before update on servicos
  for each row execute function servicos_manter_custo();

insert into schema_versao (versao) values (120) on conflict do nothing;
