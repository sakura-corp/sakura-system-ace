-- A 0120 como era: a leitura da coluna do custo é tirada de todo mundo.
-- reprova: 0.9.68 estoque-le-e-grava, servicos-le-e-grava, peca-da-nota, juntar-pecas
-- reprova: 0.9.69 estoque-le-e-grava, servicos-le-e-grava, peca-da-nota, juntar-pecas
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
