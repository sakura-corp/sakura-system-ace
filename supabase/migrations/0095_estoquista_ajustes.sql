-- Sakura System — AutoCenter Edition
-- Migration 0095: os ajustes do Estoquista, por loja e por peça (tarefa
-- #1111, Estoquista 6).
--
-- O PROBLEMA. A sugestão de compra, o dinheiro parado e a alta de preço usam
-- números fixos no programa (prazo de entrega de 7 dias, compra a cada 15,
-- folga por letra A/B/C, 12 semanas de histórico, 90 dias sem saída, 6 meses
-- de sobra, alta a partir de 10%). Cada loja compra de um jeito, e não dá pra
-- dizer que uma peça vem em caixa de 4, que não se repõe mais, ou que tem teto.
--
-- O QUE ESTA MIGRATION CRIA:
--   1. `estoque_config_loja`: uma linha por loja com os números da loja.
--      Coluna vazia (null) = vale o padrão do programa (src/schemas/estoque.ts,
--      REGRAS_PADRAO_DA_LOJA). Loja sem linha = tudo no padrão; nada a semear.
--      O desenho é o das outras configurações por loja (0082, 0094): o
--      `loja_id` é a chave.
--   2. `fornecedores` ganha `prazo_entrega_dias` (vazio = o programa mede pelo
--      histórico) e `pedido_minimo` (vazio = sem mínimo). O fornecedor é da
--      empresa toda, então a RLS dele continua a da 0080 (só com o módulo
--      Fornecedores); nada muda nas policies.
--   3. `pecas_reposicao_loja`: o ajuste de uma peça numa loja (peça × loja):
--      múltiplo da embalagem, "não repor", máximo e mínimo (vazio = vale o
--      `pecas.estoque_minimo`). Sem linha = peça sem ajuste nenhum.
--
-- QUEM LÊ E GRAVA. As duas tabelas novas são do módulo Estoque e da loja: os
-- quatro comandos em policies separadas, cada uma com o módulo E a loja, o
-- mesmo padrão da 0080. Separadas pelo motivo de sempre (0056): uma `for all`
-- sobrevivente reabriria o que a nova fecha, e comando sem policy filtra a
-- zero linhas sem erro (§6 item 15). A função de permissão vai dentro de
-- `(select ...)`: o Postgres a calcula uma vez por consulta, não por linha.
-- GRANT: nenhum à mão, como em toda tabela do projeto (0081, 0082, 0089,
-- 0094): o Supabase já dá acesso às tabelas novas do `public`, e quem tranca
-- é a RLS. As policies são `to authenticated`: o anônimo não lê nem grava.
-- Sem auditoria, como as outras configurações por loja (0082, 0094).
--
-- APAGAR E JUNTAR PEÇA. As duas tabelas novas caem junto (`on delete
-- cascade`) quando a loja ou a peça é apagada: o ajuste não vale nada sem
-- elas. Na JUNÇÃO de peças (`juntar_pecas`, 0067), que esta migration NÃO
-- muda, o que acontece é outra coisa: antes de apagar a peça que sai, a
-- função confere todas as tabelas que apontam pra `pecas` e, se a peça que
-- sai ainda tem linha em `pecas_reposicao_loja`, RECUSA a junção inteira com
-- "A tabela pecas_reposicao_loja ainda tem registro da peça que vai sumir"
-- (a rede de segurança da 0067). Ou seja: o ajuste nunca some calado; quem
-- quiser juntar apaga antes o ajuste da peça que sai (o da peça que fica não
-- é tocado). Ensinar a `juntar_pecas` a levar o ajuste fica pra outra tarefa.
--
-- ORDEM DE SUBIR. Só cria coisa nova e opcional: o programa antigo nem sabe
-- que ela existe. Sobe ANTES da versão do programa, como as outras, e por
-- isso NÃO declara versão mínima do programa. O botão "Atualizar o banco de
-- todas as empresas" aplica em ordem: ela entra depois da 0094.
--
-- Cada trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Os limites são os da tela
-- (src/schemas/estoque.ts). As tabelas novas nascem vazias e as colunas novas
-- de `fornecedores` nascem vazias, então nenhum dado que já existe fica fora
-- da regra. Trava com null passa: vazio é sempre permitido.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. estoque_config_loja: os números de cada loja
-- ===================================================================

create table if not exists estoque_config_loja (
  loja_id uuid primary key references lojas (id) on delete cascade,
  prazo_padrao_dias integer,
  dias_entre_compras integer,
  folga_a integer,
  folga_b integer,
  folga_c integer,
  semanas_historico integer,
  dias_parado integer,
  meses_sobrando integer,
  alta_preco_percentual integer,
  atualizado_em timestamptz not null default now()
);

-- Prazo de entrega padrão (fornecedor sem prazo e sem histórico): 0 a 365
-- dias. Padrão 7.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_prazo_padrao;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_prazo_padrao
  check (prazo_padrao_dias between 0 and 365);

-- De quanto em quanto tempo a loja compra (a cobertura da sugestão): 1 a 365
-- dias. Padrão 15.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_dias_entre_compras;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_dias_entre_compras
  check (dias_entre_compras between 1 and 365);

-- A folga de cada letra da curva (A, B e C), em dias: 0 a 90. Padrão 5/3/0.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_folgas;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_folgas
  check (folga_a between 0 and 90 and folga_b between 0 and 90 and folga_c between 0 and 90);

-- Quantas semanas de histórico medem o ritmo de saída: 4 a 52. Padrão 12.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_semanas_historico;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_semanas_historico
  check (semanas_historico between 4 and 52);

-- Quantos dias sem saída fazem a peça contar como parada: 7 a 3650. Padrão 90.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_dias_parado;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_dias_parado
  check (dias_parado between 7 and 3650);

-- Quantos meses de estoque contam como sobra: 1 a 60 (o programa conta
-- meses × 30 dias). Padrão 6.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_meses_sobrando;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_meses_sobrando
  check (meses_sobrando between 1 and 60);

-- A partir de quantos por cento uma compra mais cara vira aviso de alta de
-- preço: 1 a 100. Padrão 10.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_alta_preco;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_alta_preco
  check (alta_preco_percentual between 1 and 100);

comment on table estoque_config_loja is
  'Os números do Estoquista de cada loja (#1111): prazo padrão, dias entre compras, folga por letra, semanas de histórico, dias parado, meses de sobra e alta de preço. Uma linha por loja; coluna vazia = vale o padrão do programa.';

alter table estoque_config_loja enable row level security;

drop policy if exists "estoque_config_loja_leitura" on estoque_config_loja;
drop policy if exists "estoque_config_loja_insercao" on estoque_config_loja;
drop policy if exists "estoque_config_loja_alteracao" on estoque_config_loja;
drop policy if exists "estoque_config_loja_exclusao" on estoque_config_loja;

create policy "estoque_config_loja_leitura" on estoque_config_loja
  for select to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "estoque_config_loja_insercao" on estoque_config_loja
  for insert to authenticated
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "estoque_config_loja_alteracao" on estoque_config_loja
  for update to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id))
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "estoque_config_loja_exclusao" on estoque_config_loja
  for delete to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

-- ===================================================================
-- 2. fornecedores: prazo de entrega e pedido mínimo
-- ===================================================================

alter table fornecedores add column if not exists prazo_entrega_dias integer;
alter table fornecedores add column if not exists pedido_minimo numeric(12, 2);

-- O prazo que o fornecedor promete, em dias: 0 a 365. Vazio = o programa
-- mede pelo histórico das compras.
alter table fornecedores drop constraint if exists ck_fornecedores_prazo_entrega;
alter table fornecedores
  add constraint ck_fornecedores_prazo_entrega
  check (prazo_entrega_dias between 0 and 365);

-- O valor mínimo de um pedido, maior que zero. Vazio = sem mínimo.
alter table fornecedores drop constraint if exists ck_fornecedores_pedido_minimo;
alter table fornecedores
  add constraint ck_fornecedores_pedido_minimo
  check (pedido_minimo > 0);

comment on column fornecedores.prazo_entrega_dias is
  'Prazo de entrega prometido, em dias (#1111). Vazio = o Estoquista mede pelo histórico das compras.';
comment on column fornecedores.pedido_minimo is
  'Valor mínimo de um pedido pra este fornecedor (#1111). Vazio = sem mínimo.';

-- ===================================================================
-- 3. pecas_reposicao_loja: o ajuste de cada peça em cada loja
-- ===================================================================

create table if not exists pecas_reposicao_loja (
  peca_id uuid not null references pecas (id) on delete cascade,
  loja_id uuid not null references lojas (id) on delete cascade,
  multiplo numeric(12, 2),
  nao_repor boolean not null default false,
  maximo numeric(12, 2),
  minimo numeric(12, 2),
  atualizado_em timestamptz not null default now(),
  primary key (peca_id, loja_id)
);

-- A tela lê os ajustes da loja inteira de uma vez (por `loja_id`); a chave
-- começa pela peça, então a loja ganha um índice próprio.
create index if not exists idx_pecas_reposicao_loja_loja on pecas_reposicao_loja (loja_id);

-- A embalagem: a sugestão compra de tanto em tanto. Maior que zero.
alter table pecas_reposicao_loja drop constraint if exists ck_pecas_reposicao_loja_multiplo;
alter table pecas_reposicao_loja
  add constraint ck_pecas_reposicao_loja_multiplo
  check (multiplo > 0);

-- O teto: a sugestão não passa disso. Zero ou mais.
alter table pecas_reposicao_loja drop constraint if exists ck_pecas_reposicao_loja_maximo;
alter table pecas_reposicao_loja
  add constraint ck_pecas_reposicao_loja_maximo
  check (maximo >= 0);

-- O mínimo desta loja. Zero ou mais. Vazio = vale o `pecas.estoque_minimo`.
alter table pecas_reposicao_loja drop constraint if exists ck_pecas_reposicao_loja_minimo;
alter table pecas_reposicao_loja
  add constraint ck_pecas_reposicao_loja_minimo
  check (minimo >= 0);

comment on table pecas_reposicao_loja is
  'O ajuste de reposição de uma peça numa loja (#1111): múltiplo da embalagem, não repor, máximo e mínimo (vazio = vale pecas.estoque_minimo). Sem linha = peça sem ajuste.';

alter table pecas_reposicao_loja enable row level security;

drop policy if exists "pecas_reposicao_loja_leitura" on pecas_reposicao_loja;
drop policy if exists "pecas_reposicao_loja_insercao" on pecas_reposicao_loja;
drop policy if exists "pecas_reposicao_loja_alteracao" on pecas_reposicao_loja;
drop policy if exists "pecas_reposicao_loja_exclusao" on pecas_reposicao_loja;

create policy "pecas_reposicao_loja_leitura" on pecas_reposicao_loja
  for select to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "pecas_reposicao_loja_insercao" on pecas_reposicao_loja
  for insert to authenticated
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "pecas_reposicao_loja_alteracao" on pecas_reposicao_loja
  for update to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id))
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "pecas_reposicao_loja_exclusao" on pecas_reposicao_loja
  for delete to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

insert into schema_versao (versao) values (95) on conflict do nothing;
