-- Sakura System — AutoCenter Edition
-- LISTA os itens de OS que estão fora da regra de desconto e de preço
-- (Leva 9, onda 0, item 0.8, parte da issue 1323). NÃO é migration e NÃO muda nada:
-- só LÊ. Roda em transação somente-leitura, então mesmo um engano de colar no
-- lugar errado não grava nem apaga linha.
--
-- Pra que serve: a decisão do plano é "a migration lista e não muda sozinha;
-- OS faturada fica como está; OS aberta com item assim trava o faturar até o
-- balcão corrigir". Antes de qualquer migration da 0.8 chegar a um banco, este
-- script mostra, naquele banco, o tamanho do problema.
--
-- Como rodar: SQL Editor do Supabase de TESTE (ou da empresa, por quem aplica
-- banco), colar tudo e executar. São 4 resultados, nesta ordem:
--   1. a trava de desconto existe neste banco? (a 0060 só a cria se o banco
--      estiver limpo; se aparecer "NÃO EXISTE", há linha fora da regra aqui)
--   2. resumo: quantos itens fora da regra, por situação da OS
--   3. itens com desconto maior que a própria linha (quantidade x preço)
--   4. itens a R$ 0,00 (preço zero ou linha que zera sem desconto)
-- Cada lista mostra o número da OS, a situação e os valores. Nenhum nome de
-- cliente, de operador, nem CNPJ/placa sai daqui.

begin read only;

-- 1. A trava existe neste banco?
select
  'ck_ordens_servico_itens_desconto' as trava,
  case when exists (
    select 1
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
     where t.relname = 'ordens_servico_itens'
       and c.conname = 'ck_ordens_servico_itens_desconto'
  ) then 'existe' else 'NÃO EXISTE' end as situacao;

-- 2. Resumo por situação da OS.
select
  o.status as situacao_da_os,
  count(*) filter (
    where i.desconto > greatest(i.quantidade * i.preco_unitario, 0)
  ) as desconto_maior_que_a_linha,
  count(*) filter (
    where i.preco_unitario = 0
  ) as preco_zero,
  count(*) filter (
    where i.preco_unitario > 0
      and i.desconto = i.quantidade * i.preco_unitario
  ) as linha_zerada_por_desconto
from ordens_servico_itens i
join ordens_servico o on o.id = i.ordem_servico_id
group by o.status
order by o.status;

-- 3. Desconto maior que a própria linha.
select
  o.loja_id,
  coalesce(o.numero, o.numero_orcamento) as numero_da_os,
  o.status as situacao_da_os,
  i.tipo,
  i.quantidade,
  i.preco_unitario,
  i.desconto,
  round(i.desconto - greatest(i.quantidade * i.preco_unitario, 0), 2) as excesso
from ordens_servico_itens i
join ordens_servico o on o.id = i.ordem_servico_id
where i.desconto > greatest(i.quantidade * i.preco_unitario, 0)
order by o.loja_id, numero_da_os;

-- 4. Itens a R$ 0,00 (a OS faturada fica como está; a aberta trava o faturar).
select
  o.loja_id,
  coalesce(o.numero, o.numero_orcamento) as numero_da_os,
  o.status as situacao_da_os,
  i.tipo,
  i.quantidade,
  i.preco_unitario,
  i.desconto,
  (i.peca_id is null and i.tipo <> 'servico') as peca_sem_cadastro
from ordens_servico_itens i
join ordens_servico o on o.id = i.ordem_servico_id
where i.preco_unitario = 0
   or i.quantidade * i.preco_unitario - i.desconto = 0
order by o.loja_id, numero_da_os;

rollback;
