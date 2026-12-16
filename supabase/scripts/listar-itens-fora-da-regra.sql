-- Sakura System — AutoCenter Edition
-- LISTA os itens de OS que estão fora da regra de desconto e de preço
-- (Leva 9, onda 0, item 0.8, parte da issue 1323). NÃO é migration e NÃO muda
-- nada: só LÊ. Roda em transação somente-leitura, então mesmo um engano de colar
-- no lugar errado não grava nem apaga linha.
--
-- Pra que serve: a decisão do plano é "a migration lista e não muda sozinha;
-- OS faturada fica como está; OS aberta com item assim trava o faturar até o
-- balcão corrigir". Antes de qualquer migration da 0.8 chegar a um banco, este
-- script mostra, naquele banco, o tamanho do problema.
--
-- Como rodar: SQL Editor do Supabase de TESTE (ou da empresa, por quem aplica
-- banco), colar tudo e executar. O SQL Editor mostra só o resultado do ÚLTIMO
-- comando, por isso o script termina num único `select` com a coluna `bloco`:
--   bloco 1  a trava de desconto da 0060 existe neste banco? (ela só é criada
--            se o banco estava limpo; "NÃO EXISTE" = há linha fora da regra)
--   bloco 2  resumo: quantos itens fora da regra, por situação da OS
--   bloco 3  itens com desconto maior que a própria linha (quantidade x preço)
--   bloco 4  itens a R$ 0,00 (preço zero ou linha que zera)
-- Colunas que não se aplicam a um bloco vêm vazias (null). Nenhum nome de
-- cliente, de operador, nem CNPJ/placa sai daqui.
-- Desconto ou preço NEGATIVO não entra: a trava da 0060 (ck_ordens_servico_itens_preco
-- e ck_ordens_servico_itens_desconto, `>= 0`) já os barra.
--
-- Sem `rollback;` no fim de propósito: o último comando tem que ser o `select`.
-- A transação somente-leitura termina sozinha quando a sessão acaba.

begin read only;

select
  bloco,
  descricao,
  situacao_da_os,
  loja_id,
  numero_da_os,
  tipo,
  quantidade,
  preco_unitario,
  desconto,
  excesso,
  peca_sem_cadastro,
  qtde_itens
from (
  -- bloco 1: a trava existe neste banco?
  select
    1 as bloco,
    'ck_ordens_servico_itens_desconto: ' || case when exists (
      select 1
        from pg_constraint c
        join pg_class t on t.oid = c.conrelid
       where t.relname = 'ordens_servico_itens'
         and c.conname = 'ck_ordens_servico_itens_desconto'
    ) then 'existe' else 'NÃO EXISTE' end as descricao,
    null::text as situacao_da_os,
    null::uuid as loja_id,
    null::int as numero_da_os,
    null::text as tipo,
    null::numeric as quantidade,
    null::numeric as preco_unitario,
    null::numeric as desconto,
    null::numeric as excesso,
    null::boolean as peca_sem_cadastro,
    null::bigint as qtde_itens

  union all

  -- bloco 2: resumo por situação da OS (uma linha por situação e tipo de problema)
  select
    2,
    r.problema,
    o.status,
    null, null, null, null, null, null, null, null,
    count(*)
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
  cross join lateral (values
    ('desconto maior que a linha',
       i.desconto > greatest(i.quantidade * i.preco_unitario, 0)),
    ('preço zero',
       i.preco_unitario = 0),
    ('linha zerada por desconto',
       i.preco_unitario > 0 and i.desconto = i.quantidade * i.preco_unitario)
  ) as r(problema, vale)
  where r.vale
  group by r.problema, o.status

  union all

  -- bloco 3: desconto maior que a própria linha
  select
    3,
    'desconto maior que a linha',
    o.status,
    o.loja_id,
    coalesce(o.numero, o.numero_orcamento),
    i.tipo,
    i.quantidade,
    i.preco_unitario,
    i.desconto,
    round(i.desconto - greatest(i.quantidade * i.preco_unitario, 0), 2),
    null,
    null
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
  where i.desconto > greatest(i.quantidade * i.preco_unitario, 0)

  union all

  -- bloco 4: itens a R$ 0,00 (a OS faturada fica como está; a aberta trava o faturar)
  select
    4,
    'item a R$ 0,00',
    o.status,
    o.loja_id,
    coalesce(o.numero, o.numero_orcamento),
    i.tipo,
    i.quantidade,
    i.preco_unitario,
    i.desconto,
    null,
    (i.peca_id is null and i.tipo <> 'servico'),
    null
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
  where i.preco_unitario = 0
     or i.quantidade * i.preco_unitario - i.desconto = 0
) t
order by bloco, loja_id, numero_da_os, descricao, situacao_da_os;
