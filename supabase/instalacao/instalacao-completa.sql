-- ===================================================================
-- Sakura System — AutoCenter Edition
-- INSTALAÇÃO COMPLETA DO BANCO (empresa nova)
-- ===================================================================
--
-- ARQUIVO GERADO AUTOMATICAMENTE — não editar à mão.
-- Para regerar: npm run gerar-instalacao
--
-- Contém as 123 migrations de supabase/migrations/, na ordem.
--
-- Como usar: painel do Supabase → SQL Editor → New query → colar TUDO
-- deste arquivo → Run. Leva alguns segundos.
--
-- Seguro rodar de novo num banco que já tem tudo (todas as migrations são
-- idempotentes) — não apaga nem duplica nada.
--
-- Isto é SÓ a parte do banco. O passo a passo completo de instalar uma
-- loja nova (Auth, primeiro admin, app) está em
-- supabase/instalacao/INSTALAR-LOJA-NOVA.md
-- ===================================================================

-- -------------------------------------------------------------------
-- 0001_clientes_veiculos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0001: clientes e veículos

create extension if not exists "pgcrypto";

create table if not exists clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cpf_cnpj text,
  telefone text,
  email text,
  cep text,
  rua text,
  numero text,
  bairro text,
  cidade text,
  uf text,
  criado_em timestamptz not null default now()
);

create table if not exists veiculos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes (id) on delete cascade,
  placa text not null,
  marca text,
  modelo text,
  ano int,
  cor text,
  km_atual int,
  criado_em timestamptz not null default now()
);

create index if not exists veiculos_cliente_id_idx on veiculos (cliente_id);


-- -------------------------------------------------------------------
-- 0002_rls_temporario.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0002: libera acesso às tabelas de clientes/veículos
--
-- TEMPORÁRIO: o app ainda não tem login de usuário, então liberamos acesso
-- total pela chave pública (anon/publishable). Quando a autenticação for
-- implementada, substituir estas policies por regras que checam o usuário
-- logado (e, no futuro, a loja/tenant do usuário).

alter table clientes enable row level security;
alter table veiculos enable row level security;

drop policy if exists "clientes_acesso_temporario" on clientes;
create policy "clientes_acesso_temporario" on clientes
  for all
  using (true)
  with check (true);

drop policy if exists "veiculos_acesso_temporario" on veiculos;
create policy "veiculos_acesso_temporario" on veiculos
  for all
  using (true)
  with check (true);


-- -------------------------------------------------------------------
-- 0003_pecas.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0003: peças/produtos (com dados fiscais)

create table if not exists pecas (
  id uuid primary key default gen_random_uuid(),
  codigo_interno text,
  descricao text not null,
  unidade text,
  preco_custo numeric(12, 2),
  preco_venda numeric(12, 2),
  ncm text,
  cfop_padrao text,
  cst_ou_csosn text,
  aliquota_icms numeric(5, 2),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- TEMPORÁRIO: mesma lógica da migration 0002 — libera acesso pela chave
-- pública até a autenticação de usuário ser implementada.
alter table pecas enable row level security;

drop policy if exists "pecas_acesso_temporario" on pecas;
create policy "pecas_acesso_temporario" on pecas
  for all
  using (true)
  with check (true);


-- -------------------------------------------------------------------
-- 0004_estoque_movimentos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0004: movimentações de estoque (entrada/saída)

create table if not exists estoque_movimentos (
  id uuid primary key default gen_random_uuid(),
  peca_id uuid not null references pecas (id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'saida')),
  quantidade numeric(12, 2) not null check (quantidade > 0),
  motivo text not null check (motivo in ('compra', 'venda', 'ajuste', 'uso_em_os')),
  referencia text,
  criado_em timestamptz not null default now()
);

create index if not exists estoque_movimentos_peca_id_idx on estoque_movimentos (peca_id);

-- TEMPORÁRIO: mesma lógica das migrations anteriores — libera acesso pela
-- chave pública até a autenticação de usuário ser implementada.
alter table estoque_movimentos enable row level security;

drop policy if exists "estoque_movimentos_acesso_temporario" on estoque_movimentos;
create policy "estoque_movimentos_acesso_temporario" on estoque_movimentos
  for all
  using (true)
  with check (true);


-- -------------------------------------------------------------------
-- 0005_ordens_servico.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0005: ordens de serviço e seus itens (peças e serviços)

create table if not exists ordens_servico (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes (id) on delete restrict,
  veiculo_id uuid references veiculos (id) on delete set null,
  status text not null default 'aberta'
    check (status in ('aberta', 'em_andamento', 'concluida', 'faturada')),
  km_entrada int,
  descricao_problema text,
  forma_pagamento text,
  data_abertura timestamptz not null default now(),
  data_fechamento timestamptz
);

create index if not exists ordens_servico_cliente_id_idx on ordens_servico (cliente_id);

create table if not exists ordens_servico_itens (
  id uuid primary key default gen_random_uuid(),
  ordem_servico_id uuid not null references ordens_servico (id) on delete cascade,
  tipo text not null check (tipo in ('peca', 'servico')),
  peca_id uuid references pecas (id),
  descricao text not null,
  quantidade numeric(12, 2) not null check (quantidade > 0),
  preco_unitario numeric(12, 2) not null default 0,
  desconto numeric(12, 2) not null default 0
);

create index if not exists ordens_servico_itens_ordem_id_idx
  on ordens_servico_itens (ordem_servico_id);

-- TEMPORÁRIO: mesma lógica das migrations anteriores — libera acesso pela
-- chave pública até a autenticação de usuário ser implementada.
alter table ordens_servico enable row level security;
alter table ordens_servico_itens enable row level security;

drop policy if exists "ordens_servico_acesso_temporario" on ordens_servico;
create policy "ordens_servico_acesso_temporario" on ordens_servico
  for all
  using (true)
  with check (true);

drop policy if exists "ordens_servico_itens_acesso_temporario" on ordens_servico_itens;
create policy "ordens_servico_itens_acesso_temporario" on ordens_servico_itens
  for all
  using (true)
  with check (true);


-- -------------------------------------------------------------------
-- 0006_caixa_movimentos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0006: caixa diário (nasce das OS faturadas + lançamentos manuais)

create table if not exists caixa_movimentos (
  id uuid primary key default gen_random_uuid(),
  data timestamptz not null default now(),
  ordem_servico_id uuid references ordens_servico (id),
  tipo text not null check (tipo in ('entrada', 'saida')),
  forma_pagamento text,
  valor numeric(12, 2) not null check (valor >= 0),
  descricao text,
  constraint caixa_movimentos_ordem_id_idx_unique unique (ordem_servico_id)
);

-- TEMPORÁRIO: mesma lógica das migrations anteriores — libera acesso pela
-- chave pública até a autenticação de usuário ser implementada.
alter table caixa_movimentos enable row level security;

drop policy if exists "caixa_movimentos_acesso_temporario" on caixa_movimentos;
create policy "caixa_movimentos_acesso_temporario" on caixa_movimentos
  for all
  using (true)
  with check (true);


-- -------------------------------------------------------------------
-- 0007_operadores.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0007: operadores (login com usuário/senha + permissões por módulo)
--
-- Login usa Supabase Auth (e-mail/senha), mas o operador só digita um "usuário"
-- curto — o app monta um e-mail interno (usuario@sakura.local) por baixo dos
-- panos. Esta tabela guarda o perfil (nome, permissões) de cada usuário do
-- Supabase Auth, ligado por id.
--
-- Diferente das outras tabelas (que ainda têm RLS totalmente aberto, ver
-- PROJETO_STATUS.md seção 6.1), esta tabela JÁ tem RLS de verdade baseada em
-- quem está logado, porque ela é a raiz de confiança do sistema de permissões
-- — não faria sentido proteger o resto só na interface se qualquer um pudesse
-- se auto-promover a admin direto pela API.

create table if not exists operadores (
  id uuid primary key references auth.users (id) on delete cascade,
  usuario text not null unique,
  nome text not null,
  admin boolean not null default false,
  permissoes text[] not null default '{}',
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

alter table operadores enable row level security;

-- Qualquer pessoa logada pode ler a lista de operadores (necessário pra cada
-- um buscar o próprio perfil ao logar, e pro admin listar todo mundo na tela
-- de Configurações).
drop policy if exists "operadores_leitura_autenticados" on operadores;
create policy "operadores_leitura_autenticados" on operadores
  for select
  using (auth.uid() is not null);

-- Só um operador marcado como admin (e ativo) pode criar, editar ou remover
-- outros operadores.
drop policy if exists "operadores_escrita_admins" on operadores;
create policy "operadores_escrita_admins" on operadores
  for all
  using (
    exists (
      select 1 from operadores admin_atual
      where admin_atual.id = auth.uid()
        and admin_atual.admin = true
        and admin_atual.ativo = true
    )
  )
  with check (
    exists (
      select 1 from operadores admin_atual
      where admin_atual.id = auth.uid()
        and admin_atual.admin = true
        and admin_atual.ativo = true
    )
  );

-- Bootstrap do primeiro admin (rodar manualmente, uma vez, pelo SQL Editor do
-- Supabase — não pelo app, porque a policy acima exige que já exista um admin
-- pra criar outro operador):
--
-- 1. Crie o usuário em Authentication → Users → Add user, com e-mail
--    "SEU_USUARIO@sakura.local" e a senha que quiser. Copie o "User UID".
-- 2. Rode, trocando os valores:
--
-- insert into operadores (id, usuario, nome, admin, permissoes, ativo)
-- values ('COLE_O_USER_UID_AQUI', 'SEU_USUARIO', 'Seu Nome', true, '{}', true);
--
-- insert into operador_lojas (operador_id, loja_id)
-- values ('COLE_O_USER_UID_AQUI', '00000000-0000-0000-0000-000000000001');
--
-- ⚠️  O SEGUNDO insert é obrigatório desde a migration 0031 (multi-loja) e é
-- fácil de esquecer, porque esta migration é bem anterior a ela. Sem o vínculo
-- em `operador_lojas`, o admin entra no sistema mas não enxerga NADA que seja
-- por loja — depósito, configurações do Início, dados fiscais, OS, caixa, tudo
-- vazio — e ninguém consegue nem editar esse operador depois (ver
-- PROJETO_STATUS.md, seção 6, item 23). O backfill da 0031 só cobre operadores
-- que já existiam quando ela rodou, então num banco novo, criado do zero, o
-- primeiro admin sempre precisa deste insert à mão.
--
-- O UUID acima é o da "Loja 1", criada pela própria migration 0031 com id fixo.
-- Passo a passo completo de instalar uma empresa nova:
-- supabase/instalacao/INSTALAR-LOJA-NOVA.md


-- -------------------------------------------------------------------
-- 0008_operadores_fix_rls_recursiva.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0008: corrige recursão infinita na policy de escrita de `operadores`
--
-- A policy "operadores_escrita_admins" (migration 0007) verifica se quem está
-- logado é admin consultando a própria tabela `operadores` — isso faz o
-- Postgres reavaliar a mesma policy dentro da subconsulta, entrando num loop
-- ("infinite recursion detected in policy for relation operadores").
--
-- A correção padrão é fazer essa verificação dentro de uma função
-- `security definer`: ela roda com privilégio de dono da função, então a
-- consulta interna não passa pela RLS de novo, e a recursão para de existir.

create or replace function operador_atual_e_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
    where id = auth.uid()
      and admin = true
      and ativo = true
  );
$$;

drop policy if exists "operadores_escrita_admins" on operadores;
create policy "operadores_escrita_admins" on operadores
  for all
  using (operador_atual_e_admin())
  with check (operador_atual_e_admin());


-- -------------------------------------------------------------------
-- 0009_clientes_data_nascimento.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0009: data de nascimento do cliente (usada no calendário do Início,
-- pra marcar aniversário de cliente no mês). Idempotente: seguro rodar de novo.

alter table clientes
  add column if not exists data_nascimento date;


-- -------------------------------------------------------------------
-- 0010_pecas_campos_cadastro_completo.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0010: campos novos no cadastro de produto (código de barras,
-- marca, modelo, aplicação e os campos fiscais C.E.S.T. e origem da
-- mercadoria). Idempotente: seguro rodar de novo.

alter table pecas
  add column if not exists codigo_barras text,
  add column if not exists marca text,
  add column if not exists modelo text,
  add column if not exists aplicacao text,
  add column if not exists cest text,
  add column if not exists origem text;


-- -------------------------------------------------------------------
-- 0011_servicos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0011: catálogo de serviços (nome + preço padrão). Usado no
-- módulo "Serviços" e selecionável nos itens de Ordem de Serviço, no lugar
-- de digitar o serviço na mão toda vez.

create table if not exists servicos (
  id uuid primary key default gen_random_uuid(),
  codigo_interno text,
  descricao text not null,
  preco_padrao numeric(12, 2),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- TEMPORÁRIO: mesma lógica das migrations anteriores (0002, 0003...) —
-- libera acesso pela chave pública; permissão de verdade fica na interface
-- (ver seção 6 do PROJETO_STATUS.md).
alter table servicos enable row level security;

drop policy if exists "servicos_acesso_temporario" on servicos;
create policy "servicos_acesso_temporario" on servicos
  for all
  using (true)
  with check (true);


-- -------------------------------------------------------------------
-- 0012_ordens_servico_campos_avancados.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0012: campos novos na Ordem de Serviço, pro redesenho da tela
-- (prazos de previsão/retorno, checklist básico do veículo nesta OS,
-- vendedor responsável e autoria de quem criou/alterou) e um vínculo direto
-- entre item de OS e o catálogo de serviços (migration 0011). Idempotente:
-- seguro rodar de novo.

alter table ordens_servico
  add column if not exists previsao_entrega timestamptz,
  add column if not exists data_retorno timestamptz,
  add column if not exists checklist_direcao_hidraulica boolean not null default false,
  add column if not exists checklist_ar_condicionado boolean not null default false,
  add column if not exists checklist_direcao_eletrica boolean not null default false,
  add column if not exists vendedor_id uuid references operadores (id),
  add column if not exists criado_por_id uuid references operadores (id),
  add column if not exists atualizado_por_id uuid references operadores (id);

alter table ordens_servico_itens
  add column if not exists servico_id uuid references servicos (id);


-- -------------------------------------------------------------------
-- 0013_os_tecnico_parcelas_juros.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0013: ajustes na tela de Ordem de Serviço a pedido do usuário —
-- remove o checklist do veículo (não vingou), adiciona técnico responsável
-- por item (peça/serviço), número de parcelas na OS faturada, e uma tabela
-- de configuração de juros por quantidade de parcelas (editável só pelo
-- admin em Configurações). Idempotente: seguro rodar de novo.

alter table ordens_servico
  drop column if exists checklist_direcao_hidraulica,
  drop column if exists checklist_ar_condicionado,
  drop column if exists checklist_direcao_eletrica;

alter table ordens_servico
  add column if not exists parcelas int not null default 1;

alter table ordens_servico_itens
  add column if not exists tecnico_id uuid references operadores (id);

create table if not exists configuracoes_juros_parcelas (
  numero_parcelas int primary key check (numero_parcelas between 2 and 12),
  juros_percentual numeric(6, 2) not null default 0
);

-- TEMPORÁRIO: mesma lógica das migrations anteriores — libera acesso pela
-- chave pública; permissão de verdade fica na interface (ver seção 6 do
-- PROJETO_STATUS.md). Só admin edita essa tela, mas isso é checado no app.
alter table configuracoes_juros_parcelas enable row level security;

drop policy if exists "configuracoes_juros_parcelas_acesso_temporario" on configuracoes_juros_parcelas;
create policy "configuracoes_juros_parcelas_acesso_temporario" on configuracoes_juros_parcelas
  for all
  using (true)
  with check (true);


-- -------------------------------------------------------------------
-- 0014_os_remove_prazos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0014: remove o card "Prazos" da tela de Ordem de Serviço a
-- pedido do usuário — não vingou. Idempotente: seguro rodar de novo.

alter table ordens_servico
  drop column if exists previsao_entrega,
  drop column if exists data_retorno;


-- -------------------------------------------------------------------
-- 0015_rls_exige_login.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0015: fecha o buraco de segurança documentado desde a migration
-- 0002 — as tabelas de negócio estavam com "using (true)" (qualquer um com a
-- chave anon, mesmo sem logar, lê/escreve tudo pela API do Supabase). Agora
-- todas exigem uma sessão autenticada (auth.uid() is not null). Continua sem
-- reforçar permissão por módulo aqui — isso segue checado só na interface,
-- decisão explícita do usuário (ver PROJETO_STATUS.md, item 1 da seção 6).
-- Idempotente: seguro rodar de novo.

drop policy if exists "clientes_acesso_temporario" on clientes;
drop policy if exists "clientes_acesso_autenticados" on clientes;
create policy "clientes_acesso_autenticados" on clientes
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "veiculos_acesso_temporario" on veiculos;
drop policy if exists "veiculos_acesso_autenticados" on veiculos;
create policy "veiculos_acesso_autenticados" on veiculos
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "pecas_acesso_temporario" on pecas;
drop policy if exists "pecas_acesso_autenticados" on pecas;
create policy "pecas_acesso_autenticados" on pecas
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "estoque_movimentos_acesso_temporario" on estoque_movimentos;
drop policy if exists "estoque_movimentos_acesso_autenticados" on estoque_movimentos;
create policy "estoque_movimentos_acesso_autenticados" on estoque_movimentos
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "servicos_acesso_temporario" on servicos;
drop policy if exists "servicos_acesso_autenticados" on servicos;
create policy "servicos_acesso_autenticados" on servicos
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "ordens_servico_acesso_temporario" on ordens_servico;
drop policy if exists "ordens_servico_acesso_autenticados" on ordens_servico;
create policy "ordens_servico_acesso_autenticados" on ordens_servico
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "ordens_servico_itens_acesso_temporario" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_acesso_autenticados" on ordens_servico_itens;
create policy "ordens_servico_itens_acesso_autenticados" on ordens_servico_itens
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "caixa_movimentos_acesso_temporario" on caixa_movimentos;
drop policy if exists "caixa_movimentos_acesso_autenticados" on caixa_movimentos;
create policy "caixa_movimentos_acesso_autenticados" on caixa_movimentos
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "configuracoes_juros_parcelas_acesso_temporario" on configuracoes_juros_parcelas;
drop policy if exists "configuracoes_juros_parcelas_acesso_autenticados" on configuracoes_juros_parcelas;
create policy "configuracoes_juros_parcelas_acesso_autenticados" on configuracoes_juros_parcelas
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0016_categorias_e_garantia.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0016: categoria de produto (tabela própria, reutilizável entre
-- peças — evita erro de digitação e permite renomear uma categoria e
-- refletir em todas as peças de uma vez) e prazo de garantia por peça
-- (usado na tela de Garantias; a garantia em si não vira tabela nova —
-- é calculada a partir da data de fechamento da OS + este prazo).
-- Idempotente: seguro rodar de novo.

create table if not exists categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  criado_em timestamptz not null default now()
);

alter table categorias enable row level security;

drop policy if exists "categorias_acesso_autenticados" on categorias;
create policy "categorias_acesso_autenticados" on categorias
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

alter table pecas add column if not exists categoria_id uuid references categorias (id) on delete set null;
alter table pecas add column if not exists prazo_garantia_dias integer;


-- -------------------------------------------------------------------
-- 0017_contagens_estoque.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0017: contagem/inventário físico de estoque — registra a
-- contagem manual de um produto, o saldo que o sistema calculava no
-- momento e a diferença encontrada. O app gera automaticamente um
-- lançamento de ajuste em estoque_movimentos quando há diferença (mesmo
-- padrão que "Qtde. estoque inicial" já usa no cadastro de produto).
-- Idempotente: seguro rodar de novo.

create table if not exists contagens_estoque (
  id uuid primary key default gen_random_uuid(),
  peca_id uuid not null references pecas (id) on delete cascade,
  quantidade_contada numeric(12, 2) not null,
  saldo_sistema numeric(12, 2) not null,
  diferenca numeric(12, 2) not null,
  observacao text,
  operador_id uuid references operadores (id),
  criado_em timestamptz not null default now()
);

create index if not exists contagens_estoque_peca_id_idx on contagens_estoque (peca_id);

alter table contagens_estoque enable row level security;

drop policy if exists "contagens_estoque_acesso_autenticados" on contagens_estoque;
create policy "contagens_estoque_acesso_autenticados" on contagens_estoque
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0018_configuracoes_garantia.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0018: texto de garantia configurável, usado pelos botões
-- "Imprimir garantia"/"Baixar garantia" na aba Fechamento da OS. Loja única
-- (não multi-loja) — por isso uma tabela "singleton" (1 linha só, id fixo),
-- editável só pelo admin em Configurações. Ver PROJETO_STATUS.md seção 8.1.
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_garantia (
  id smallint primary key default 1,
  texto text not null,
  constraint configuracoes_garantia_singleton check (id = 1)
);

-- A linha padrão abaixo só faz sentido enquanto esta tabela é "singleton"
-- (coluna `id`). A partir da migration 0033 ela vira uma linha POR LOJA
-- (`loja_id`), e a própria 0033 cria as linhas de cada loja. Sem esta guarda,
-- reexecutar a sequência inteira num banco já atualizado quebraria aqui, com
-- "column id does not exist" — ver PROJETO_STATUS.md, seção 6, item 12.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'configuracoes_garantia'
      and column_name = 'id'
  ) then
    insert into configuracoes_garantia (id, texto)
    values (
      1,
      E'Certificado de Garantia\n\n' ||
      E'Cliente: {cliente}\n' ||
      E'Veículo: {veiculo}\n' ||
      E'Data de fechamento: {data}\n\n' ||
      E'Itens cobertos por esta garantia:\n{itens}\n\n' ||
      E'Esta garantia cobre defeitos de fabricação e instalação nos itens acima, ' ||
      E'conforme o prazo de garantia informado no momento da venda de cada peça/serviço.'
    )
    on conflict (id) do nothing;
  end if;
end
$$;

alter table configuracoes_garantia enable row level security;

drop policy if exists "configuracoes_garantia_acesso_autenticados" on configuracoes_garantia;
create policy "configuracoes_garantia_acesso_autenticados" on configuracoes_garantia
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0019_funcionarios.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0019: funcionarios — cadastro leve (nome, cargo, ativo) para
-- pessoal que não precisa de login no sistema, mas precisa ser selecionável
-- como técnico numa peça/serviço da OS ou como vendedor/atendente da OS.
--
-- Todo operador (quem loga no sistema) também é um funcionário por trás dos
-- panos: ao criar/editar um operador, um gatilho espelha automaticamente o
-- registro em funcionarios (ligado por operador_id), então o seletor de
-- técnico/vendedor sempre junta os dois grupos sem exigir cadastro duplicado.
--
-- tecnico_id (ordens_servico_itens) e vendedor_id (ordens_servico) passam a
-- apontar pra funcionarios em vez de operadores — criado_por_id/
-- atualizado_por_id continuam em operadores, porque esses são sobre quem
-- de fato mexeu no sistema (auditoria), não sobre quem presta o serviço.
--
-- Idempotente: seguro rodar de novo.

create table if not exists funcionarios (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cargo text,
  operador_id uuid unique references operadores (id) on delete set null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

alter table funcionarios enable row level security;

drop policy if exists "funcionarios_acesso_autenticados" on funcionarios;
create policy "funcionarios_acesso_autenticados" on funcionarios
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

-- Espelha todo operador já existente (não duplica se a migration rodar de novo).
insert into funcionarios (nome, operador_id, ativo)
select o.nome, o.id, o.ativo
from operadores o
where not exists (select 1 from funcionarios f where f.operador_id = o.id);

-- Mantém o espelho em dia quando um operador é criado ou tem nome/status alterado.
create or replace function sincroniza_funcionario_operador()
returns trigger as $$
begin
  insert into funcionarios (nome, operador_id, ativo)
  values (new.nome, new.id, new.ativo)
  on conflict (operador_id) do update
    set nome = excluded.nome, ativo = excluded.ativo;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_sincroniza_funcionario_operador on operadores;
create trigger trg_sincroniza_funcionario_operador
  after insert or update of nome, ativo on operadores
  for each row execute function sincroniza_funcionario_operador();

-- Repontar ordens_servico_itens.tecnico_id de operadores(id) pra funcionarios(id).
-- Guardado por uma checagem do FK atual: se já foi migrado numa execução
-- anterior, o nome do constraint muda e a condição abaixo não bate de novo.
do $$
declare
  fk_target text;
begin
  select confrelid::regclass::text into fk_target
  from pg_constraint
  where conrelid = 'ordens_servico_itens'::regclass
    and conname = 'ordens_servico_itens_tecnico_id_fkey';

  if fk_target = 'operadores' then
    alter table ordens_servico_itens
      add column tecnico_funcionario_id uuid references funcionarios (id);

    update ordens_servico_itens i
    set tecnico_funcionario_id = f.id
    from funcionarios f
    where f.operador_id = i.tecnico_id;

    alter table ordens_servico_itens drop column tecnico_id;
    alter table ordens_servico_itens rename column tecnico_funcionario_id to tecnico_id;
    alter table ordens_servico_itens
      rename constraint ordens_servico_itens_tecnico_funcionario_id_fkey
      to ordens_servico_itens_tecnico_id_fkey;
  end if;
end $$;

-- Mesma coisa para ordens_servico.vendedor_id.
do $$
declare
  fk_target text;
begin
  select confrelid::regclass::text into fk_target
  from pg_constraint
  where conrelid = 'ordens_servico'::regclass
    and conname = 'ordens_servico_vendedor_id_fkey';

  if fk_target = 'operadores' then
    alter table ordens_servico
      add column vendedor_funcionario_id uuid references funcionarios (id);

    update ordens_servico o
    set vendedor_funcionario_id = f.id
    from funcionarios f
    where f.operador_id = o.vendedor_id;

    alter table ordens_servico drop column vendedor_id;
    alter table ordens_servico rename column vendedor_funcionario_id to vendedor_id;
    alter table ordens_servico
      rename constraint ordens_servico_vendedor_funcionario_id_fkey
      to ordens_servico_vendedor_id_fkey;
  end if;
end $$;


-- -------------------------------------------------------------------
-- 0020_categorias_caixa.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0020: categorias de caixa (aluguel, mercado, limpeza, sucata...)
-- pra classificar lançamentos manuais de entrada/saída no Caixa — usadas
-- pelas abas novas "Entradas" e "Saídas" dentro do módulo Caixa Diário.
-- Idempotente: seguro rodar de novo.

create table if not exists categorias_caixa (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null check (tipo in ('entrada', 'saida')),
  criado_em timestamptz not null default now(),
  unique (nome, tipo)
);

alter table categorias_caixa enable row level security;

drop policy if exists "categorias_caixa_acesso_autenticados" on categorias_caixa;
create policy "categorias_caixa_acesso_autenticados" on categorias_caixa
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

alter table caixa_movimentos
  add column if not exists categoria_id uuid references categorias_caixa (id) on delete set null;


-- -------------------------------------------------------------------
-- 0021_clientes_tipo_pessoa.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0021: tipo de pessoa (física/jurídica) no cadastro de cliente —
-- pedido da usuária pra diferenciar cliente pessoa física (CPF) de pessoa
-- jurídica/empresa (CNPJ). Idempotente: seguro rodar de novo.

alter table clientes
  add column if not exists tipo_pessoa text not null default 'fisica'
  check (tipo_pessoa in ('fisica', 'juridica'));


-- -------------------------------------------------------------------
-- 0022_funcionarios_dados_completos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0022: amplia o cadastro de Funcionários com os campos de RH que a
-- usuária pediu depois de ver o cadastro de um sistema de referência
-- (documentos, endereço/contato, cargo/admissão, família) — dados de saúde
-- (enfermidades/medicamentos) ficaram de fora por escolha explícita dela
-- (dado sensível, mais cuidado de LGPD). Idempotente: seguro rodar de novo.

alter table funcionarios
  -- Documentos e dados pessoais
  add column if not exists cpf text,
  add column if not exists rg text,
  add column if not exists cnh_categoria text,
  add column if not exists cnh_numero text,
  add column if not exists data_nascimento date,
  add column if not exists estado_civil text,
  add column if not exists tipo_sanguineo text,
  -- Endereço e contato
  add column if not exists cep text,
  add column if not exists endereco text,
  add column if not exists numero text,
  add column if not exists bairro text,
  add column if not exists cidade text,
  add column if not exists estado text,
  add column if not exists complemento text,
  add column if not exists telefone text,
  add column if not exists celular text,
  add column if not exists email text,
  -- Cargo e admissão (cargo em si já existia)
  add column if not exists pis text,
  add column if not exists codigo_registro text,
  add column if not exists cbo text,
  add column if not exists salario numeric,
  add column if not exists comissao numeric,
  add column if not exists admissao date,
  add column if not exists data_ferias date,
  -- Família: filiação e cônjuge
  add column if not exists pai text,
  add column if not exists mae text,
  add column if not exists naturalidade text,
  add column if not exists sexo text,
  add column if not exists conjuge_nome text,
  add column if not exists conjuge_nascimento date,
  add column if not exists data_casamento date,
  add column if not exists conjuge_telefone text,
  add column if not exists conjuge_celular text;

-- Família: filhos (lista, um funcionário pode ter vários).
create table if not exists funcionario_filhos (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references funcionarios (id) on delete cascade,
  nome text not null,
  data_nascimento date,
  criado_em timestamptz not null default now()
);

alter table funcionario_filhos enable row level security;

drop policy if exists "funcionario_filhos_acesso_autenticados" on funcionario_filhos;
create policy "funcionario_filhos_acesso_autenticados" on funcionario_filhos
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0023_notas_fiscais_xml.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0023: módulo "Notas Fiscais" — guarda os arquivos XML de NFe/NFS-e
-- organizados por mês, com vínculo opcional a uma Ordem de Serviço. A emissão
-- fiscal automática ainda não existe (ver PROJETO_STATUS.md), então por
-- enquanto o upload é manual: a usuária sobe o XML da nota que já emite por
-- fora. Quando a emissão automática for construída, ela pode gravar direto
-- nessa mesma tabela/bucket em vez do upload manual.
--
-- Primeira vez que este projeto usa o Supabase Storage — cria um bucket
-- privado ("notas-fiscais") além da tabela de metadados de sempre.
-- Idempotente: seguro rodar de novo.

insert into storage.buckets (id, name, public)
values ('notas-fiscais', 'notas-fiscais', false)
on conflict (id) do nothing;

drop policy if exists "notas_fiscais_storage_acesso_autenticados" on storage.objects;
create policy "notas_fiscais_storage_acesso_autenticados" on storage.objects
  for all
  using (bucket_id = 'notas-fiscais' and auth.uid() is not null)
  with check (bucket_id = 'notas-fiscais' and auth.uid() is not null);

create table if not exists notas_fiscais_arquivos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('nfe', 'nfse')),
  competencia date not null,
  nome_arquivo text not null,
  storage_path text not null,
  ordem_servico_id uuid references ordens_servico (id) on delete set null,
  operador_id uuid references operadores (id) on delete set null,
  criado_em timestamptz not null default now()
);

alter table notas_fiscais_arquivos enable row level security;

drop policy if exists "notas_fiscais_arquivos_acesso_autenticados" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_acesso_autenticados" on notas_fiscais_arquivos
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0024_configuracoes_fiscais_loja.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0024: dados fiscais da loja + preparação para emissão automática
-- de nota fiscal via Focus NFe (ainda não habilitada — falta a usuária
-- assinar um plano e colar o token aqui). Loja única (não multi-loja), por
-- isso uma tabela "singleton" (1 linha só, id fixo), editável só pelo admin
-- em Configurações. Ver PROJETO_STATUS.md seção 8, item 1.
--
-- Também prepara `notas_fiscais_arquivos` (migration 0023) para guardar
-- documentos emitidos automaticamente, não só upload manual de XML — mesma
-- tabela/bucket, só com campos novos pra registrar o retorno do provedor
-- fiscal (número, chave de acesso, status).
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_fiscais_loja (
  id smallint primary key default 1,
  cnpj text,
  razao_social text,
  nome_fantasia text,
  inscricao_estadual text,
  inscricao_municipal text,
  regime_tributario text check (regime_tributario in ('simples_nacional', 'lucro_presumido', 'lucro_real')),
  cep text,
  rua text,
  numero text,
  bairro text,
  cidade text,
  uf text,
  telefone text,
  email text,
  focus_nfe_token text,
  focus_nfe_ambiente text not null default 'homologacao' check (focus_nfe_ambiente in ('homologacao', 'producao')),
  atualizado_em timestamptz not null default now(),
  constraint configuracoes_fiscais_loja_singleton check (id = 1)
);

-- A linha padrão abaixo só faz sentido enquanto esta tabela é "singleton"
-- (coluna `id`). A partir da migration 0033 ela vira uma linha POR LOJA
-- (`loja_id`), e a própria 0033 cria as linhas de cada loja. Sem esta guarda,
-- reexecutar a sequência inteira num banco já atualizado quebraria aqui, com
-- "column id does not exist" — ver PROJETO_STATUS.md, seção 6, item 12.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'configuracoes_fiscais_loja'
      and column_name = 'id'
  ) then
    insert into configuracoes_fiscais_loja (id)
    values (1)
    on conflict (id) do nothing;
  end if;
end
$$;

alter table configuracoes_fiscais_loja enable row level security;

drop policy if exists "configuracoes_fiscais_loja_acesso_autenticados" on configuracoes_fiscais_loja;
create policy "configuracoes_fiscais_loja_acesso_autenticados" on configuracoes_fiscais_loja
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

alter table notas_fiscais_arquivos
  add column if not exists origem text not null default 'manual'
  check (origem in ('manual', 'automatica'));

alter table notas_fiscais_arquivos add column if not exists numero text;
alter table notas_fiscais_arquivos add column if not exists chave_acesso text;
alter table notas_fiscais_arquivos add column if not exists status text;


-- -------------------------------------------------------------------
-- 0025_contas_pagar.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0025: módulo "Contas a Pagar" — contas mensais (aluguel, etc.)
-- com data de vencimento, diferente das Entradas/Saídas manuais do Caixa
-- (que só registram dinheiro que já saiu). Ao marcar uma conta como paga, o
-- app gera automaticamente uma Saída em caixa_movimentos (mesmo padrão do
-- faturamento de OS) e, se a conta for recorrente, já cria a próxima
-- ocorrência (mesmo valor, vencimento um mês depois). Ver PROJETO_STATUS.md.
-- Idempotente: seguro rodar de novo.

create table if not exists contas_pagar (
  id uuid primary key default gen_random_uuid(),
  descricao text not null,
  valor numeric not null,
  vencimento date not null,
  categoria_id uuid references categorias_caixa (id) on delete set null,
  recorrente boolean not null default false,
  status text not null default 'pendente' check (status in ('pendente', 'paga')),
  data_pagamento timestamptz,
  caixa_movimento_id uuid references caixa_movimentos (id) on delete set null,
  operador_id uuid references operadores (id) on delete set null,
  criado_em timestamptz not null default now()
);

alter table contas_pagar enable row level security;

drop policy if exists "contas_pagar_acesso_autenticados" on contas_pagar;
create policy "contas_pagar_acesso_autenticados" on contas_pagar
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0026_configuracoes_painel_inicio.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0026: quais 3 indicadores aparecem nos cartões de tendência da
-- tela Início. Ajuste único pra loja inteira (não por operador) — decisão da
-- usuária: mais simples, todo mundo vê os mesmos cartões. Loja única, por
-- isso tabela "singleton" (1 linha só, id fixo), editável só pelo admin em
-- Configurações. Ver PROJETO_STATUS.md.
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_painel_inicio (
  id smallint primary key default 1,
  cartoes text[] not null default array['vendas_mes', 'lucro_mes', 'ticket_medio_mes'],
  constraint configuracoes_painel_inicio_singleton check (id = 1)
);

-- A linha padrão abaixo só faz sentido enquanto esta tabela é "singleton"
-- (coluna `id`). A partir da migration 0033 ela vira uma linha POR LOJA
-- (`loja_id`), e a própria 0033 cria as linhas de cada loja. Sem esta guarda,
-- reexecutar a sequência inteira num banco já atualizado quebraria aqui, com
-- "column id does not exist" — ver PROJETO_STATUS.md, seção 6, item 12.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'configuracoes_painel_inicio'
      and column_name = 'id'
  ) then
    insert into configuracoes_painel_inicio (id, cartoes)
    values (1, array['vendas_mes', 'lucro_mes', 'ticket_medio_mes'])
    on conflict (id) do nothing;
  end if;
end
$$;

alter table configuracoes_painel_inicio enable row level security;

drop policy if exists "configuracoes_painel_inicio_acesso_autenticados" on configuracoes_painel_inicio;
create policy "configuracoes_painel_inicio_acesso_autenticados" on configuracoes_painel_inicio
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0027_veiculos_tipo.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0027: tipo de veículo (usado pra escolher o ícone certo na seção
-- "Veículos no pátio" do Início). Conjunto simplificado de propósito — carro
-- em 4 carrocerias (hatch/sedã/SUV/picape) + moto como um ícone só (a
-- usuária confirmou que não vale a pena detalhar tipos de moto, já que quase
-- não aparece moto na borracharia). Nenhum veículo já cadastrado quebra:
-- coluna opcional, sem valor default forçado (fica null até alguém escolher
-- ao editar/cadastrar de novo).
-- Idempotente: seguro rodar de novo.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_name = 'veiculos' and column_name = 'tipo'
  ) then
    alter table veiculos add column tipo text;
  end if;
end $$;

alter table veiculos drop constraint if exists veiculos_tipo_check;
alter table veiculos add constraint veiculos_tipo_check
  check (tipo is null or tipo in ('hatch', 'sedan', 'suv', 'picape', 'moto'));


-- -------------------------------------------------------------------
-- 0028_merge_relatorios_lucratividade.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0028: o módulo "Lucratividade" foi absorvido dentro de "Relações"
-- (agora com abas Gráficos/Lucratividade, mesmo padrão de Estoque e Caixa
-- Diário). A chave "lucratividade" deixou de existir em MODULOS
-- (src/types/operador.ts) — quem tinha só essa permissão liberada (sem ter
-- "relatorios") precisa ganhar "relatorios" pra não perder acesso.
-- Idempotente: seguro rodar de novo.

update operadores
set permissoes = array_append(permissoes, 'relatorios')
where 'lucratividade' = any(permissoes)
  and not ('relatorios' = any(permissoes));

update operadores
set permissoes = array_remove(permissoes, 'lucratividade')
where 'lucratividade' = any(permissoes);


-- -------------------------------------------------------------------
-- 0029_categorias_servicos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0029: categoria de serviço (tabela própria, mesmo padrão de
-- "categorias" pra peças) — agrupa o catálogo de serviços por área do
-- veículo (Pneus, Suspensão, Amortecedores, Freios, Alinhamento...),
-- selecionável no cadastro de serviço em Configurações → "Categorias de
-- serviço". Tabela separada de "categorias" (que é só pra produtos) —
-- o conceito é diferente, mesmo padrão já usado com "categorias_caixa".
-- Idempotente: seguro rodar de novo.

create table if not exists categorias_servicos (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  criado_em timestamptz not null default now()
);

alter table categorias_servicos enable row level security;

drop policy if exists "categorias_servicos_acesso_autenticados" on categorias_servicos;
create policy "categorias_servicos_acesso_autenticados" on categorias_servicos
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

alter table servicos
  add column if not exists categoria_id uuid references categorias_servicos (id) on delete set null;


-- -------------------------------------------------------------------
-- 0030_categorias_e_servicos_padrao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0030: categorias de peça, categorias de serviço e um catálogo
-- inicial de serviços — baseado na organização de uma ficha de orçamento de
-- referência (autocenter de pneus/mecânica), só como ponto de partida.
-- Nenhum preço vem preenchido (a usuária define os valores reais depois) e
-- nenhuma "peça" (produto) é criada aqui — cadastrar peça exige dados
-- fiscais (NCM/CFOP/CST-CSOSN/ICMS) reais, que não dá pra adivinhar com
-- segurança a partir de uma ficha de outra loja.
-- Idempotente: seguro rodar de novo (usa "on conflict do nothing" e
-- "where not exists").

insert into categorias (nome) values
  ('Pneus'),
  ('Suspensão'),
  ('Amortecedores'),
  ('Freios'),
  ('Outras Peças')
on conflict (nome) do nothing;

insert into categorias_servicos (nome) values
  ('Pneus'),
  ('Suspensão'),
  ('Amortecedores'),
  ('Freios'),
  ('Alinhamento'),
  ('Outros Serviços')
on conflict (nome) do nothing;

insert into servicos (descricao, categoria_id, preco_padrao, ativo)
select v.descricao, cs.id, null, true
from (
  values
    ('Alinhamento Dianteiro', 'Pneus'),
    ('Balanceamento', 'Pneus'),
    ('Montagem de Pneu', 'Pneus'),
    ('Rodízio de Pneus', 'Pneus'),
    ('Serviço técnico – Suspensão', 'Suspensão'),
    ('Serviço técnico – Amortecedores', 'Amortecedores'),
    ('Retífica de Disco de Freio', 'Freios'),
    ('Higienização de Freio', 'Freios'),
    ('Sangria de Freio', 'Freios'),
    ('Serviço técnico – Freios', 'Freios'),
    ('Alinhamento Traseiro', 'Alinhamento'),
    ('Cambagem Dianteira Direita', 'Alinhamento'),
    ('Cambagem Dianteira Esquerda', 'Alinhamento'),
    ('Caster Dianteiro Direito', 'Alinhamento'),
    ('Caster Dianteiro Esquerdo', 'Alinhamento'),
    ('Eixo Traseiro Completo', 'Alinhamento'),
    ('Serviço técnico – Outros', 'Outros Serviços')
) as v(descricao, categoria_nome)
join categorias_servicos cs on cs.nome = v.categoria_nome
where not exists (
  select 1 from servicos s where s.descricao = v.descricao
);


-- -------------------------------------------------------------------
-- 0031_lojas_e_operador_lojas.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0031: fundação multi-loja, parte 1 — tabela `lojas`, vínculo
-- many-to-many `operador_lojas` (um operador pode ter acesso a mais de uma
-- loja — ex: o dono vendo as duas lojas, um balconista só a dele) e as
-- funções de apoio pra RLS por loja.
--
-- A loja em uso hoje (produção, dados reais) vira a "loja 1", com um UUID
-- fixo e conhecido (não gerado na hora) — assim o backfill é sempre
-- idempotente, mesmo rodando a migration de novo.
--
-- `operadores.admin` continua sendo um único boolean por operador (não uma
-- flag por loja): um "admin só da loja A" é um operador com admin=true e
-- 1 linha em operador_lojas; o dono que administra as duas lojas é um
-- operador com admin=true e 2 linhas. Ver PROJETO_STATUS.md seção 3/6.
--
-- Migrations 0032 e 0033 continuam essa fundação (loja_id nas tabelas
-- operacionais, e as tabelas de configuração viram "1 linha por loja"). A
-- ordem entre as três importa: esta migration precisa rodar inteira antes,
-- porque as próximas dependem das funções e da tabela operador_lojas já
-- populada.
-- Idempotente: seguro rodar de novo.

create table if not exists lojas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cidade text,
  uf text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Loja 1 = a loja única que já existe hoje. UUID fixo de propósito (não
-- gen_random_uuid()) pra todo o resto desta migration e das próximas poder
-- referenciar essa loja de forma previsível no backfill.
insert into lojas (id, nome)
values ('00000000-0000-0000-0000-000000000001', 'Loja 1')
on conflict (id) do nothing;

alter table lojas enable row level security;

drop policy if exists "lojas_leitura_autenticados" on lojas;
create policy "lojas_leitura_autenticados" on lojas
  for select
  using (auth.uid() is not null);

create table if not exists operador_lojas (
  operador_id uuid not null references operadores (id) on delete cascade,
  loja_id uuid not null references lojas (id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (operador_id, loja_id)
);

-- Dá acesso à loja 1 pra todo operador já existente — sem isso, assim que a
-- RLS por loja entrar em vigor (migrations 0032/0033), ninguém conseguiria
-- ver nada.
insert into operador_lojas (operador_id, loja_id)
select o.id, '00000000-0000-0000-0000-000000000001'
from operadores o
where not exists (
  select 1 from operador_lojas ol
  where ol.operador_id = o.id and ol.loja_id = '00000000-0000-0000-0000-000000000001'
);

alter table operador_lojas enable row level security;

drop policy if exists "operador_lojas_leitura_autenticados" on operador_lojas;
create policy "operador_lojas_leitura_autenticados" on operador_lojas
  for select
  using (auth.uid() is not null);

-- As funções abaixo são `security definer` — a consulta interna não passa
-- pela RLS de novo, então checar a própria tabela `operadores`/
-- `operador_lojas` dentro delas não causa recursão infinita. Mesmo motivo
-- documentado na migration 0008 pra `operador_atual_e_admin()`.

-- O operador logado tem acesso (admin ou não) a essa loja?
create or replace function operador_tem_acesso_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operador_lojas
    where operador_id = auth.uid() and loja_id = p_loja_id
  );
$$;

-- O operador logado é admin especificamente dessa loja?
create or replace function operador_e_admin_da_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from operador_lojas ol
    join operadores o on o.id = ol.operador_id
    where ol.operador_id = auth.uid()
      and ol.loja_id = p_loja_id
      and o.admin = true
      and o.ativo = true
  );
$$;

-- O operador logado é admin de QUALQUER loja (usado só em INSERT, onde
-- ainda não existe vínculo operador_lojas com o alvo que está sendo criado).
create or replace function operador_atual_e_admin_de_alguma_loja()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from operador_lojas ol
    join operadores o on o.id = ol.operador_id
    where ol.operador_id = auth.uid()
      and o.admin = true
      and o.ativo = true
  );
$$;

-- O operador logado administra o operador-alvo (ou seja: é admin em pelo
-- menos uma loja que o alvo também tem acesso)?
create or replace function operador_administra(p_operador_alvo_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from operador_lojas ol_admin
    join operadores admin_atual on admin_atual.id = ol_admin.operador_id
    join operador_lojas ol_alvo on ol_alvo.loja_id = ol_admin.loja_id
    where ol_admin.operador_id = auth.uid()
      and admin_atual.admin = true
      and admin_atual.ativo = true
      and ol_alvo.operador_id = p_operador_alvo_id
  );
$$;

-- INSERT em lojas: precisa ser admin de pelo menos uma loja (não dá pra
-- exigir "admin daquela loja" porque ela ainda não existe nesse momento).
drop policy if exists "lojas_insercao_admins" on lojas;
create policy "lojas_insercao_admins" on lojas
  for insert
  with check (operador_atual_e_admin_de_alguma_loja());

drop policy if exists "lojas_atualizacao_admins" on lojas;
create policy "lojas_atualizacao_admins" on lojas
  for update
  using (operador_e_admin_da_loja(id))
  with check (operador_e_admin_da_loja(id));

-- Escrita em operador_lojas: só quem já é admin daquela loja específica pode
-- dar/tirar acesso de alguém a ela — é aqui, e não no INSERT de `operadores`,
-- que o limite "admin da loja A não dá acesso à loja B" é reforçado.
drop policy if exists "operador_lojas_escrita_admins" on operador_lojas;
create policy "operador_lojas_escrita_admins" on operador_lojas
  for all
  using (operador_e_admin_da_loja(loja_id))
  with check (operador_e_admin_da_loja(loja_id));

-- `operadores`: leitura continua igual (qualquer logado lê a lista inteira,
-- de todas as lojas — decisão deliberada, ver PROJETO_STATUS.md seção 6).
-- Escrita passa a ser loja-aware: criar exige ser admin de alguma loja;
-- editar/excluir exige administrar especificamente aquele operador-alvo
-- (compartilhar uma loja onde quem está logado é admin).
drop policy if exists "operadores_escrita_admins" on operadores;

drop policy if exists "operadores_insercao_admins" on operadores;
create policy "operadores_insercao_admins" on operadores
  for insert
  with check (operador_atual_e_admin_de_alguma_loja());

drop policy if exists "operadores_atualizacao_admins" on operadores;
create policy "operadores_atualizacao_admins" on operadores
  for update
  using (operador_administra(id))
  with check (operador_administra(id));

drop policy if exists "operadores_exclusao_admins" on operadores;
create policy "operadores_exclusao_admins" on operadores
  for delete
  using (operador_administra(id));


-- -------------------------------------------------------------------
-- 0032_loja_id_tabelas_por_loja.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0032: fundação multi-loja, parte 2 — adiciona `loja_id` nas
-- tabelas operacionais (o que é fisicamente/operacionalmente de uma loja só:
-- estoque, contagem, OS, caixa, contas a pagar, notas fiscais, funcionários)
-- e reescreve a RLS delas pra checar acesso à loja, não só login.
--
-- O que continua compartilhado entre as lojas (clientes, veículos, peças,
-- serviços, categorias) NÃO muda nesta migration — decisão explícita da
-- usuária, ver PROJETO_STATUS.md.
--
-- Toda coluna nova segue nullable → backfill pra loja 1 → not null, nessa
-- ordem, pra nunca deixar a produção real inacessível no meio do caminho.
-- Depende da migration 0031 já ter rodado (funções de apoio + operador_lojas
-- populada). Idempotente: seguro rodar de novo.

-- estoque_movimentos
alter table estoque_movimentos add column if not exists loja_id uuid references lojas (id);
update estoque_movimentos set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;
alter table estoque_movimentos alter column loja_id set not null;
create index if not exists estoque_movimentos_loja_id_idx on estoque_movimentos (loja_id);

drop policy if exists "estoque_movimentos_acesso_autenticados" on estoque_movimentos;
drop policy if exists "estoque_movimentos_acesso_por_loja" on estoque_movimentos;
create policy "estoque_movimentos_acesso_por_loja" on estoque_movimentos
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- contagens_estoque
alter table contagens_estoque add column if not exists loja_id uuid references lojas (id);
update contagens_estoque set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;
alter table contagens_estoque alter column loja_id set not null;
create index if not exists contagens_estoque_loja_id_idx on contagens_estoque (loja_id);

drop policy if exists "contagens_estoque_acesso_autenticados" on contagens_estoque;
drop policy if exists "contagens_estoque_acesso_por_loja" on contagens_estoque;
create policy "contagens_estoque_acesso_por_loja" on contagens_estoque
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- ordens_servico
alter table ordens_servico add column if not exists loja_id uuid references lojas (id);
update ordens_servico set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;
alter table ordens_servico alter column loja_id set not null;
create index if not exists ordens_servico_loja_id_idx on ordens_servico (loja_id);

drop policy if exists "ordens_servico_acesso_autenticados" on ordens_servico;
drop policy if exists "ordens_servico_acesso_por_loja" on ordens_servico;
create policy "ordens_servico_acesso_por_loja" on ordens_servico
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- ordens_servico_itens: não ganha loja_id próprio, herda via ordens_servico.
drop policy if exists "ordens_servico_itens_acesso_autenticados" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_acesso_por_loja" on ordens_servico_itens;
create policy "ordens_servico_itens_acesso_por_loja" on ordens_servico_itens
  for all
  using (
    exists (
      select 1 from ordens_servico os
      where os.id = ordens_servico_itens.ordem_servico_id
        and operador_tem_acesso_loja(os.loja_id)
    )
  )
  with check (
    exists (
      select 1 from ordens_servico os
      where os.id = ordens_servico_itens.ordem_servico_id
        and operador_tem_acesso_loja(os.loja_id)
    )
  );

-- caixa_movimentos: não dá pra herdar de ordens_servico porque existem
-- lançamentos manuais (Entradas/Saídas) sem ordem_servico_id.
alter table caixa_movimentos add column if not exists loja_id uuid references lojas (id);
update caixa_movimentos set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;
alter table caixa_movimentos alter column loja_id set not null;
create index if not exists caixa_movimentos_loja_id_idx on caixa_movimentos (loja_id);

drop policy if exists "caixa_movimentos_acesso_autenticados" on caixa_movimentos;
drop policy if exists "caixa_movimentos_acesso_por_loja" on caixa_movimentos;
create policy "caixa_movimentos_acesso_por_loja" on caixa_movimentos
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- contas_pagar
alter table contas_pagar add column if not exists loja_id uuid references lojas (id);
update contas_pagar set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;
alter table contas_pagar alter column loja_id set not null;
create index if not exists contas_pagar_loja_id_idx on contas_pagar (loja_id);

drop policy if exists "contas_pagar_acesso_autenticados" on contas_pagar;
drop policy if exists "contas_pagar_acesso_por_loja" on contas_pagar;
create policy "contas_pagar_acesso_por_loja" on contas_pagar
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- notas_fiscais_arquivos (o bucket de Storage em si continua sem segmentação
-- por loja — decisão de escopo documentada no PROJETO_STATUS.md; a tabela de
-- metadados, que é por onde o app sempre lê, já fica isolada corretamente)
alter table notas_fiscais_arquivos add column if not exists loja_id uuid references lojas (id);
update notas_fiscais_arquivos set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;
alter table notas_fiscais_arquivos alter column loja_id set not null;
create index if not exists notas_fiscais_arquivos_loja_id_idx on notas_fiscais_arquivos (loja_id);

drop policy if exists "notas_fiscais_arquivos_acesso_autenticados" on notas_fiscais_arquivos;
drop policy if exists "notas_fiscais_arquivos_acesso_por_loja" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_acesso_por_loja" on notas_fiscais_arquivos
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- funcionarios: EXCEÇÃO — loja_id fica nullable de propósito. O gatilho
-- trg_sincroniza_funcionario_operador (migration 0019) cria a linha em
-- funcionarios no momento do INSERT em operadores, antes do app inserir as
-- linhas em operador_lojas daquele operador novo (isso só acontece depois,
-- na mesma função de criação) — se loja_id fosse not null, o gatilho
-- quebraria. src/lib/operadores.ts preenche loja_id logo em seguida, via
-- UPDATE, assim que operador_lojas é populada. Enquanto loja_id está nulo, o
-- funcionário fica invisível pra todo mundo via RLS (comportamento seguro
-- por padrão, não é bug). Funcionários sem login (mecânico sem operador_id)
-- recebem loja_id direto no cadastro pela tela de Funcionários.
alter table funcionarios add column if not exists loja_id uuid references lojas (id);
update funcionarios set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;
create index if not exists funcionarios_loja_id_idx on funcionarios (loja_id);

drop policy if exists "funcionarios_acesso_autenticados" on funcionarios;
drop policy if exists "funcionarios_acesso_por_loja" on funcionarios;
create policy "funcionarios_acesso_por_loja" on funcionarios
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- funcionario_filhos: não ganha loja_id próprio, herda via funcionarios.
drop policy if exists "funcionario_filhos_acesso_autenticados" on funcionario_filhos;
drop policy if exists "funcionario_filhos_acesso_por_loja" on funcionario_filhos;
create policy "funcionario_filhos_acesso_por_loja" on funcionario_filhos
  for all
  using (
    exists (
      select 1 from funcionarios f
      where f.id = funcionario_filhos.funcionario_id
        and operador_tem_acesso_loja(f.loja_id)
    )
  )
  with check (
    exists (
      select 1 from funcionarios f
      where f.id = funcionario_filhos.funcionario_id
        and operador_tem_acesso_loja(f.loja_id)
    )
  );


-- -------------------------------------------------------------------
-- 0033_configuracoes_por_loja.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0033: fundação multi-loja, parte 3 — as tabelas de configuração
-- que hoje são "singleton" (1 linha só, id fixo em 1: configuracoes_garantia,
-- configuracoes_fiscais_loja, configuracoes_painel_inicio) passam a ter
-- 1 linha POR LOJA, trocando a PK de `id smallint` pra `loja_id uuid`.
-- `configuracoes_juros_parcelas` não é singleton (1 linha por
-- numero_parcelas, 2 a 12) — a PK vira composta (loja_id, numero_parcelas).
--
-- Troca de PK não é uma mudança aditiva, então cada tabela usa um bloco
-- guardado (checa o estado atual antes de alterar) pra continuar
-- idempotente — mesmo padrão usado na migration 0019 ao repontar FKs de
-- tecnico_id/vendedor_id. Depende das migrations 0031/0032 já terem
-- rodado. Idempotente: seguro rodar de novo.

-- configuracoes_garantia
alter table configuracoes_garantia add column if not exists loja_id uuid references lojas (id);
update configuracoes_garantia set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'configuracoes_garantia' and column_name = 'id'
  ) then
    alter table configuracoes_garantia alter column loja_id set not null;
    alter table configuracoes_garantia drop constraint configuracoes_garantia_pkey;
    alter table configuracoes_garantia drop constraint if exists configuracoes_garantia_singleton;
    alter table configuracoes_garantia add constraint configuracoes_garantia_pkey primary key (loja_id);
    alter table configuracoes_garantia drop column id;
  end if;
end $$;

drop policy if exists "configuracoes_garantia_acesso_autenticados" on configuracoes_garantia;
drop policy if exists "configuracoes_garantia_acesso_por_loja" on configuracoes_garantia;
create policy "configuracoes_garantia_acesso_por_loja" on configuracoes_garantia
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- configuracoes_fiscais_loja
alter table configuracoes_fiscais_loja add column if not exists loja_id uuid references lojas (id);
update configuracoes_fiscais_loja set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'configuracoes_fiscais_loja' and column_name = 'id'
  ) then
    alter table configuracoes_fiscais_loja alter column loja_id set not null;
    alter table configuracoes_fiscais_loja drop constraint configuracoes_fiscais_loja_pkey;
    alter table configuracoes_fiscais_loja drop constraint if exists configuracoes_fiscais_loja_singleton;
    alter table configuracoes_fiscais_loja add constraint configuracoes_fiscais_loja_pkey primary key (loja_id);
    alter table configuracoes_fiscais_loja drop column id;
  end if;
end $$;

drop policy if exists "configuracoes_fiscais_loja_acesso_autenticados" on configuracoes_fiscais_loja;
drop policy if exists "configuracoes_fiscais_loja_acesso_por_loja" on configuracoes_fiscais_loja;
create policy "configuracoes_fiscais_loja_acesso_por_loja" on configuracoes_fiscais_loja
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- configuracoes_painel_inicio
alter table configuracoes_painel_inicio add column if not exists loja_id uuid references lojas (id);
update configuracoes_painel_inicio set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'configuracoes_painel_inicio' and column_name = 'id'
  ) then
    alter table configuracoes_painel_inicio alter column loja_id set not null;
    alter table configuracoes_painel_inicio drop constraint configuracoes_painel_inicio_pkey;
    alter table configuracoes_painel_inicio drop constraint if exists configuracoes_painel_inicio_singleton;
    alter table configuracoes_painel_inicio add constraint configuracoes_painel_inicio_pkey primary key (loja_id);
    alter table configuracoes_painel_inicio drop column id;
  end if;
end $$;

drop policy if exists "configuracoes_painel_inicio_acesso_autenticados" on configuracoes_painel_inicio;
drop policy if exists "configuracoes_painel_inicio_acesso_por_loja" on configuracoes_painel_inicio;
create policy "configuracoes_painel_inicio_acesso_por_loja" on configuracoes_painel_inicio
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- configuracoes_juros_parcelas: não é singleton — PK vira composta
-- (loja_id, numero_parcelas) em vez de só numero_parcelas.
alter table configuracoes_juros_parcelas add column if not exists loja_id uuid references lojas (id);
update configuracoes_juros_parcelas set loja_id = '00000000-0000-0000-0000-000000000001' where loja_id is null;

do $$
begin
  if not exists (
    select 1 from information_schema.key_column_usage
    where table_name = 'configuracoes_juros_parcelas'
      and column_name = 'loja_id'
      and constraint_name = 'configuracoes_juros_parcelas_pkey'
  ) then
    alter table configuracoes_juros_parcelas alter column loja_id set not null;
    alter table configuracoes_juros_parcelas drop constraint configuracoes_juros_parcelas_pkey;
    alter table configuracoes_juros_parcelas add constraint configuracoes_juros_parcelas_pkey
      primary key (loja_id, numero_parcelas);
  end if;
end $$;

drop policy if exists "configuracoes_juros_parcelas_acesso_autenticados" on configuracoes_juros_parcelas;
drop policy if exists "configuracoes_juros_parcelas_acesso_por_loja" on configuracoes_juros_parcelas;
create policy "configuracoes_juros_parcelas_acesso_por_loja" on configuracoes_juros_parcelas
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));


-- -------------------------------------------------------------------
-- 0034_corrige_rls_criacao_loja.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0034: corrige um bug real de RLS que impedia criar uma loja nova
-- pelo app.
--
-- O que acontecia: `criarLoja()` (src/lib/lojas.ts) faz dois inserts — 1) a
-- loja em si, 2) o vínculo do operador criador em `operador_lojas` (senão
-- ele ficaria sem acesso à loja que acabou de criar). O primeiro insert
-- sempre funcionava (a policy `lojas_insercao_admins` só exige ser admin de
-- QUALQUER loja). O segundo insert sempre FALHAVA: a policy
-- `operador_lojas_escrita_admins` (migration 0031) exigia
-- `operador_e_admin_da_loja(loja_id)`, que checa se já existe uma linha em
-- `operador_lojas` ligando esse operador a essa loja — só que essa é
-- exatamente a linha que o insert está tentando criar (problema do
-- "ovo e a galinha"). Resultado: a loja nova ficava criada (órfã, sem
-- ninguém vinculado a ela) e o app mostrava um erro no segundo passo.
--
-- Correção: divide a policy "for all" em duas (insert vs. update/delete).
-- A de insert ganha um caminho de bootstrap — o próprio operador pode se
-- vincular a uma loja que AINDA não tem ninguém vinculado, desde que ele já
-- seja admin de alguma outra loja (mesma função usada pra permitir o insert
-- em `lojas`). Isso preserva o isolamento entre lojas: só funciona enquanto
-- a loja alvo está "zerada"; depois que ela já tem algum vínculo, só quem já
-- é admin especificamente dela pode mexer (igual antes).
-- Idempotente: seguro rodar de novo.

drop policy if exists "operador_lojas_escrita_admins" on operador_lojas;
drop policy if exists "operador_lojas_insercao" on operador_lojas;
drop policy if exists "operador_lojas_atualizacao" on operador_lojas;
drop policy if exists "operador_lojas_exclusao" on operador_lojas;

create policy "operador_lojas_insercao" on operador_lojas
  for insert
  with check (
    (
      operador_id = auth.uid()
      and operador_atual_e_admin_de_alguma_loja()
      and not exists (
        select 1 from operador_lojas ol_existente
        where ol_existente.loja_id = operador_lojas.loja_id
      )
    )
    or operador_e_admin_da_loja(loja_id)
  );

create policy "operador_lojas_atualizacao" on operador_lojas
  for update
  using (operador_e_admin_da_loja(loja_id))
  with check (operador_e_admin_da_loja(loja_id));

create policy "operador_lojas_exclusao" on operador_lojas
  for delete
  using (operador_e_admin_da_loja(loja_id));

-- Conserta o estrago que o bug acima já pode ter deixado: qualquer loja que
-- ficou "órfã" (criada, mas sem ninguém vinculado, porque o segundo insert
-- sempre falhava) fica invisível pro LojaSwitcher e ninguém consegue nem
-- inativá-la pelo app (a policy de update também exige já ser admin dela).
-- Vincula toda loja órfã a todo admin ativo — mesmo padrão de backfill já
-- usado pra "Loja 1" na migration 0031.
insert into operador_lojas (operador_id, loja_id)
select o.id, l.id
from lojas l
cross join operadores o
where o.admin = true
  and o.ativo = true
  and not exists (
    select 1 from operador_lojas ol where ol.loja_id = l.id
  );


-- -------------------------------------------------------------------
-- 0035_custo_servico.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0035: adiciona custo (ex: mão de obra) ao catálogo de serviços,
-- mesmo padrão já usado em `pecas.preco_custo`. Sem isso, a aba
-- Lucratividade (Relações) calculava a margem de peça certinha, mas
-- considerava o custo de todo item de serviço como zero — subestimando o
-- custo real da loja.
-- Idempotente: seguro rodar de novo.

alter table servicos add column if not exists custo numeric;


-- -------------------------------------------------------------------
-- 0036_contas_receber.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0036: módulo "Contas a Receber" — permite faturar uma OS sem o
-- cliente pagar tudo na hora, controlando o que ainda falta receber
-- (espelha o "Contas a Pagar" que já existe, só que do lado do que a loja
-- tem a receber, não do que ela deve). Ao faturar uma OS escolhendo "a
-- receber" em vez de "recebido agora", o app não lança a Entrada no Caixa
-- na hora — em vez disso cria uma linha aqui, pendente. Marcar como
-- recebido gera a Entrada no Caixa nesse momento (mesmo padrão de
-- `pagarConta`/Contas a Pagar). Criada depois da fundação multi-loja, então
-- já nasce com `loja_id` obrigatório, sem precisar de backfill.
-- Idempotente: seguro rodar de novo.

create table if not exists contas_receber (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references lojas (id),
  cliente_id uuid not null references clientes (id),
  ordem_servico_id uuid references ordens_servico (id) on delete set null,
  descricao text not null,
  valor numeric not null,
  vencimento date not null,
  status text not null default 'pendente' check (status in ('pendente', 'recebido')),
  data_recebimento timestamptz,
  caixa_movimento_id uuid references caixa_movimentos (id) on delete set null,
  operador_id uuid references operadores (id) on delete set null,
  criado_em timestamptz not null default now(),
  constraint contas_receber_ordem_id_unique unique (ordem_servico_id)
);

create index if not exists contas_receber_loja_id_idx on contas_receber (loja_id);

alter table contas_receber enable row level security;

drop policy if exists "contas_receber_acesso_por_loja" on contas_receber;
create policy "contas_receber_acesso_por_loja" on contas_receber
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));


-- -------------------------------------------------------------------
-- 0037_numero_os_status_e_pagamento_split.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0037: três mudanças pedidas pela usuária depois de usar o
-- sistema na prática:
--
-- 1) Ordens de Serviço ganham um número sequencial por loja (1, 2, 3...),
--    em vez de só o UUID (que aparecia como "OS #a0270a6e" — grande e sem
--    sentido pra ela). Numerado por loja via trigger (cada loja começa do 1).
--
-- 2) Simplifica o status da OS: remove "aberta" como estado distinto de
--    "em_andamento" — toda OS nova já nasce "em_andamento" diretamente. As
--    OS que ainda estavam com status "aberta" viram "em_andamento" no
--    backfill. Status possíveis agora: em_andamento, concluida, faturada.
--
-- 3) Permite faturar uma OS em mais de uma forma de pagamento (ex: metade
--    Pix, metade cartão) — remove a trava de "1 lançamento de Caixa por OS"
--    (`caixa_movimentos_ordem_id_idx_unique`), já que agora pode haver um
--    lançamento por forma de pagamento usada.
--
-- 4) Bug real encontrado testando a exclusão de loja pelo app: a migration
--    0031 nunca criou uma policy de RLS pra DELETE em `lojas` (só
--    select/insert/update) — sem policy nenhuma cobrindo o comando, o
--    Postgres simplesmente não deixa nenhuma linha visível pra excluir, e o
--    delete "funciona" sem erro nenhum, mas apaga 0 linhas (nem a loja some,
--    nem aparece mensagem de erro — silencioso, o pior tipo de bug). Cria a
--    policy que faltava, mesma regra de quem pode editar (admin da loja).
--
-- Idempotente: seguro rodar de novo.

-- 1) Número sequencial por loja -----------------------------------------
alter table ordens_servico add column if not exists numero integer;

-- Guarda (docs/licoes.md, item 36): a 0065 (orçamento) muda tudo isto
-- depois — orçamento fica com `numero` vazio, ganha dois status e um gatilho
-- novo. Reaplicando a instalação inteira num banco que já tem orçamento,
-- este trecho numeraria o orçamento, trocaria o gatilho pelo antigo e
-- refaria a trava de status com 3 status, e quebraria. Então ele só roda
-- antes da 0065 existir (sem a coluna `numero_orcamento`).
do $guarda$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ordens_servico'
      and column_name = 'numero_orcamento'
  ) then
    create or replace function definir_numero_ordem_servico()
    returns trigger
    language plpgsql
    as $$
    begin
      if new.numero is null then
        select coalesce(max(numero), 0) + 1 into new.numero
        from ordens_servico
        where loja_id = new.loja_id;
      end if;
      return new;
    end;
    $$;

    drop trigger if exists trigger_definir_numero_ordem_servico on ordens_servico;
    create trigger trigger_definir_numero_ordem_servico
      before insert on ordens_servico
      for each row
      execute function definir_numero_ordem_servico();

    -- Backfill: numera as OS que já existem, por loja, na ordem em que foram
    -- abertas (só toca quem ainda está com numero nulo — seguro rodar de novo).
    with numeradas as (
      select id, row_number() over (partition by loja_id order by data_abertura) as rn
      from ordens_servico
      where numero is null
    )
    update ordens_servico o
    set numero = numeradas.rn
    from numeradas
    where o.id = numeradas.id;

    alter table ordens_servico alter column numero set not null;
  end if;
end $guarda$;

create unique index if not exists ordens_servico_loja_numero_unique
  on ordens_servico (loja_id, numero);

-- 2) Simplifica o status --------------------------------------------------
update ordens_servico set status = 'em_andamento' where status = 'aberta';

-- Mesma guarda: depois da 0065 a trava tem 5 status, não 3.
do $guarda$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ordens_servico'
      and column_name = 'numero_orcamento'
  ) then
    alter table ordens_servico drop constraint if exists ordens_servico_status_check;
    alter table ordens_servico add constraint ordens_servico_status_check
      check (status in ('em_andamento', 'concluida', 'faturada'));
  end if;
end $guarda$;

alter table ordens_servico alter column status set default 'em_andamento';

-- 3) Permite mais de um lançamento de Caixa por OS (split de pagamento) --
alter table caixa_movimentos drop constraint if exists caixa_movimentos_ordem_id_idx_unique;

-- 4) Policy de DELETE que faltava em `lojas` --------------------------------
drop policy if exists "lojas_exclusao_admins" on lojas;
create policy "lojas_exclusao_admins" on lojas
  for delete
  using (operador_e_admin_da_loja(id));


-- -------------------------------------------------------------------
-- 0038_deve_trocar_senha.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0038: redefinição de senha de operador esquecida.
--
-- Como os operadores não têm e-mail de verdade (o login usa só "usuário",
-- o e-mail é inventado por baixo dos panos — ver src/lib/auth.ts), o fluxo
-- padrão de "esqueci minha senha" do Supabase Auth (link por e-mail) não
-- funciona aqui. Em vez disso: um admin gera uma senha temporária pra outro
-- operador (via Edge Function `redefinir-senha-operador`, que usa a service
-- role key — nunca fica no app instalado) e essa coluna marca que, no
-- próximo login, o sistema exige trocar a senha antes de liberar o app.
--
-- Idempotente: seguro rodar de novo.

alter table operadores add column if not exists deve_trocar_senha boolean not null default false;


-- -------------------------------------------------------------------
-- 0039_fornecedores_pedidos_compra.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0039: módulo de Fornecedores + Pedido de Compra.
--
-- `fornecedores` é catálogo compartilhado entre lojas (mesmo padrão de
-- `clientes`/`pecas`/`servicos` — um fornecedor pode entregar pra mais de
-- uma loja da empresa). `pedidos_compra`/`pedidos_compra_itens` são por
-- loja (cada loja faz os próprios pedidos), mesmo padrão de
-- `ordens_servico`/`ordens_servico_itens`: número sequencial por loja via
-- trigger, itens sem `loja_id` próprio (herdam via `pedido_compra_id`).
--
-- "Receber pedido" (dar entrada no estoque) é feito pelo app conferindo as
-- quantidades chegadas contra o pedido — não é importação de XML de nota
-- fiscal do fornecedor (isso é bem mais complexo, fica pra uma etapa futura
-- separada se um dia for pedida).
--
-- Nota: uma versão anterior e mais simples de `fornecedores` (sem endereço)
-- chegou a ser publicada numa sessão separada — as colunas de endereço são
-- adicionadas via `alter table ... add column if not exists`, não só no
-- `create table`, pra funcionar tanto num banco novo quanto num banco que
-- já tinha essa versão simples.
--
-- Idempotente: seguro rodar de novo.

create table if not exists fornecedores (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cnpj text,
  telefone text,
  email text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Colunas de endereço, adicionadas via `alter` (não só no `create table`
-- acima) porque uma versão mais simples desta tabela — sem endereço — pode
-- já ter sido criada antes desta migration existir; `create table if not
-- exists` sozinho não adicionaria essas colunas num banco que já tem a
-- tabela.
alter table fornecedores add column if not exists cep text;
alter table fornecedores add column if not exists rua text;
alter table fornecedores add column if not exists numero text;
alter table fornecedores add column if not exists bairro text;
alter table fornecedores add column if not exists cidade text;
alter table fornecedores add column if not exists uf text;

alter table fornecedores enable row level security;
drop policy if exists "fornecedores_acesso_autenticados" on fornecedores;
create policy "fornecedores_acesso_autenticados" on fornecedores
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create table if not exists pedidos_compra (
  id uuid primary key default gen_random_uuid(),
  numero integer,
  loja_id uuid not null references lojas (id),
  fornecedor_id uuid not null references fornecedores (id),
  status text not null default 'pendente'
    check (status in ('pendente', 'parcial', 'recebido', 'cancelado')),
  data_pedido date not null default current_date,
  observacao text,
  operador_id uuid references operadores (id),
  criado_em timestamptz not null default now()
);

create index if not exists pedidos_compra_loja_id_idx on pedidos_compra (loja_id);
create index if not exists pedidos_compra_fornecedor_id_idx on pedidos_compra (fornecedor_id);

create or replace function definir_numero_pedido_compra()
returns trigger
language plpgsql
as $$
begin
  if new.numero is null then
    select coalesce(max(numero), 0) + 1 into new.numero
    from pedidos_compra
    where loja_id = new.loja_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trigger_definir_numero_pedido_compra on pedidos_compra;
create trigger trigger_definir_numero_pedido_compra
  before insert on pedidos_compra
  for each row
  execute function definir_numero_pedido_compra();

create unique index if not exists pedidos_compra_loja_numero_unique
  on pedidos_compra (loja_id, numero);

alter table pedidos_compra enable row level security;
drop policy if exists "pedidos_compra_acesso_por_loja" on pedidos_compra;
create policy "pedidos_compra_acesso_por_loja" on pedidos_compra
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

create table if not exists pedidos_compra_itens (
  id uuid primary key default gen_random_uuid(),
  pedido_compra_id uuid not null references pedidos_compra (id) on delete cascade,
  peca_id uuid not null references pecas (id),
  quantidade_pedida numeric(12, 2) not null check (quantidade_pedida > 0),
  preco_unitario numeric(12, 2),
  quantidade_recebida numeric(12, 2) not null default 0
);

create index if not exists pedidos_compra_itens_pedido_id_idx
  on pedidos_compra_itens (pedido_compra_id);

alter table pedidos_compra_itens enable row level security;
drop policy if exists "pedidos_compra_itens_acesso_por_loja" on pedidos_compra_itens;
create policy "pedidos_compra_itens_acesso_por_loja" on pedidos_compra_itens
  for all
  using (
    exists (
      select 1 from pedidos_compra pc
      where pc.id = pedidos_compra_itens.pedido_compra_id
        and operador_tem_acesso_loja(pc.loja_id)
    )
  )
  with check (
    exists (
      select 1 from pedidos_compra pc
      where pc.id = pedidos_compra_itens.pedido_compra_id
        and operador_tem_acesso_loja(pc.loja_id)
    )
  );


-- -------------------------------------------------------------------
-- 0040_auditoria.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0040: trilha de auditoria — "quem mexeu em quê".
--
-- Uma tabela genérica (`auditoria`) recebe uma linha toda vez que um
-- registro é **editado** ou **excluído** numa tabela sensível — via trigger
-- de banco, não chamada manual do app. Isso importa: um trigger pega
-- qualquer alteração não importa por onde ela veio (tela do app, um bug
-- futuro, até uma edição manual pelo SQL Editor do Supabase), diferente de
-- logar "na mão" dentro de cada função do `lib/`, que exigiria lembrar de
-- adicionar em todo lugar e vazaria silenciosamente em qualquer um
-- esquecido.
--
-- Escopo desta primeira leva (dá pra estender depois, é só repetir o bloco
-- de trigger pra outra tabela): `operadores`, `pecas`, `servicos`,
-- `caixa_movimentos`, `contas_pagar`, `contas_receber`, `ordens_servico`,
-- `clientes`, `fornecedores`, `pedidos_compra`, `lojas`. Só
-- **UPDATE/DELETE** (não INSERT) — a criação de um registro já fica
-- registrada nele mesmo (a maioria das tabelas já tem `criado_em`, várias
-- também têm `operador_id`/`criado_por_id`); o que faltava era saber quem
-- mudou ou apagou algo depois de criado, que é o que este módulo cobre.
--
-- Leitura só pra admin (`operador_atual_e_admin()`, já existe desde a
-- migration 0008). Escrita só acontece pelo trigger (função `security
-- definer`, roda com o dono da função — por isso não precisa de policy de
-- insert aqui, um operador comum não consegue gravar direto nesta tabela).
--
-- Idempotente: seguro rodar de novo.

create table if not exists auditoria (
  id uuid primary key default gen_random_uuid(),
  tabela text not null,
  registro_id uuid not null,
  acao text not null check (acao in ('atualizar', 'excluir')),
  operador_id uuid references operadores (id),
  dados_antes jsonb,
  dados_depois jsonb,
  criado_em timestamptz not null default now()
);

create index if not exists auditoria_tabela_registro_idx on auditoria (tabela, registro_id);
create index if not exists auditoria_criado_em_idx on auditoria (criado_em desc);
create index if not exists auditoria_operador_id_idx on auditoria (operador_id);

alter table auditoria enable row level security;
drop policy if exists "auditoria_leitura_admins" on auditoria;
create policy "auditoria_leitura_admins" on auditoria
  for select
  using (operador_atual_e_admin());

create or replace function registrar_auditoria()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'UPDATE') then
    insert into auditoria (tabela, registro_id, acao, operador_id, dados_antes, dados_depois)
    values (tg_table_name, new.id, 'atualizar', auth.uid(), to_jsonb(old), to_jsonb(new));
    return new;
  elsif (tg_op = 'DELETE') then
    insert into auditoria (tabela, registro_id, acao, operador_id, dados_antes, dados_depois)
    values (tg_table_name, old.id, 'excluir', auth.uid(), to_jsonb(old), null);
    return old;
  end if;
  return null;
end;
$$;

do $$
declare
  tabela_alvo text;
begin
  foreach tabela_alvo in array array[
    'operadores', 'pecas', 'servicos', 'caixa_movimentos', 'contas_pagar',
    'contas_receber', 'ordens_servico', 'clientes', 'fornecedores',
    'pedidos_compra', 'lojas'
  ]
  loop
    execute format('drop trigger if exists trigger_auditoria on %I', tabela_alvo);
    execute format(
      'create trigger trigger_auditoria after update or delete on %I ' ||
      'for each row execute function registrar_auditoria()',
      tabela_alvo
    );
  end loop;
end;
$$;


-- -------------------------------------------------------------------
-- 0041_depositos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0041: cadastro de Depósito — locais físicos de estoque dentro de
-- uma loja (ex: "Depósito Principal", "Fundos"). Toda loja (já existente ou
-- criada depois desta migration) ganha automaticamente um depósito padrão —
-- nada muda pra quem usa um só lugar físico; só quem criar um depósito
-- extra passa a escolher entre eles.
--
-- `estoque_movimentos` e `contagens_estoque` ganham `deposito_id` (mesmo
-- padrão nullable → backfill → not null das migrations 0031-0033 pra
-- loja_id). O saldo por peça continua sendo a soma de todos os depósitos da
-- loja (calcularSaldoPorPeca, sem mudança) — o saldo por depósito é um
-- cálculo novo (calcularSaldoPorPecaEDeposito), usado na Contagem.
--
-- Idempotente: seguro rodar de novo.

create table if not exists depositos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references lojas (id),
  nome text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create index if not exists depositos_loja_id_idx on depositos (loja_id);

-- Toda loja que ainda não tem nenhum depósito ganha um "Depósito Principal"
-- — cobre o backfill de lojas já existentes. Lojas novas passam a ganhar o
-- depósito padrão direto pelo app (lib/lojas.ts → criarLoja()), mas rodar
-- esta migration de novo também cobre qualquer loja criada fora do app.
insert into depositos (loja_id, nome)
select l.id, 'Depósito Principal'
from lojas l
where not exists (select 1 from depositos d where d.loja_id = l.id);

alter table depositos enable row level security;

drop policy if exists "depositos_leitura_por_loja" on depositos;
create policy "depositos_leitura_por_loja" on depositos
  for select
  using (operador_tem_acesso_loja(loja_id));

drop policy if exists "depositos_insercao_admins" on depositos;
create policy "depositos_insercao_admins" on depositos
  for insert
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "depositos_atualizacao_admins" on depositos;
create policy "depositos_atualizacao_admins" on depositos
  for update
  using (operador_e_admin_da_loja(loja_id))
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "depositos_exclusao_admins" on depositos;
create policy "depositos_exclusao_admins" on depositos
  for delete
  using (operador_e_admin_da_loja(loja_id));

-- estoque_movimentos
alter table estoque_movimentos add column if not exists deposito_id uuid references depositos (id);
update estoque_movimentos em
set deposito_id = (
  select d.id from depositos d
  where d.loja_id = em.loja_id
  order by d.criado_em asc
  limit 1
)
where deposito_id is null;
alter table estoque_movimentos alter column deposito_id set not null;
create index if not exists estoque_movimentos_deposito_id_idx on estoque_movimentos (deposito_id);

-- contagens_estoque
alter table contagens_estoque add column if not exists deposito_id uuid references depositos (id);
update contagens_estoque ce
set deposito_id = (
  select d.id from depositos d
  where d.loja_id = ce.loja_id
  order by d.criado_em asc
  limit 1
)
where deposito_id is null;
alter table contagens_estoque alter column deposito_id set not null;
create index if not exists contagens_estoque_deposito_id_idx on contagens_estoque (deposito_id);


-- -------------------------------------------------------------------
-- 0042_cotacoes_pecas.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0042: cotação de peças por fornecedor — histórico de preço
-- (peça, fornecedor, preço, data) pra comparar antes de decidir onde
-- comprar. Compartilhado entre lojas, mesmo padrão de `pecas`/`fornecedores`
-- (o catálogo é único pra empresa toda).
--
-- Tabela só de histórico (insert-only pelo app): toda vez que um Pedido de
-- Compra é criado com preço numa peça, uma linha nova é gravada aqui
-- sozinha (src/lib/pedidosCompra.ts → criarPedido()) — sem formulário
-- próprio pra preencher. A tela de Pedido de Compra usa
-- melhorCotacaoPorFornecedor() (src/lib/cotacoesPecas.ts) pra mostrar só a
-- cotação mais recente de cada fornecedor.
--
-- Idempotente: seguro rodar de novo.

create table if not exists cotacoes_pecas (
  id uuid primary key default gen_random_uuid(),
  peca_id uuid not null references pecas (id),
  fornecedor_id uuid not null references fornecedores (id),
  preco numeric(12, 2) not null check (preco > 0),
  criado_em timestamptz not null default now()
);

create index if not exists cotacoes_pecas_peca_id_idx on cotacoes_pecas (peca_id);
create index if not exists cotacoes_pecas_fornecedor_id_idx on cotacoes_pecas (fornecedor_id);

alter table cotacoes_pecas enable row level security;
drop policy if exists "cotacoes_pecas_acesso_autenticados" on cotacoes_pecas;
create policy "cotacoes_pecas_acesso_autenticados" on cotacoes_pecas
  for all
  using (auth.uid() is not null)
  with check (auth.uid() is not null);


-- -------------------------------------------------------------------
-- 0043_contas_pagar_recorrente_ate.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0043: fim opcional pra recorrência de Contas a Pagar
-- `contas_pagar.recorrente` já existia (liga/desliga a criação automática da
-- próxima ocorrência ao pagar), mas não tinha como dizer "isso vai só até tal
-- mês" — a conta recorria pra sempre. `recorrente_ate` é opcional: nulo
-- continua recorrendo sem fim (comportamento de sempre); preenchido, para de
-- criar a próxima ocorrência quando o próximo vencimento passar dessa data
-- (ver pagarConta() em src/lib/contasPagar.ts). Ver PROJETO_STATUS.md.
-- Idempotente: seguro rodar de novo.

alter table contas_pagar add column if not exists recorrente_ate date;


-- -------------------------------------------------------------------
-- 0044_dados_fiscais_nfse.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0044: campos extras em configuracoes_fiscais_loja pra emissão de
-- NFS-e (serviço) via Focus NFe — código IBGE do município da loja (exigido
-- pela API como "prestador.codigo_municipio"), código do serviço na lista da
-- LC 116/2003 (item_lista_servico — "14.01", usado como padrão pro app: cobre
-- "manutenção e conservação de veículos", a atividade principal de um
-- autocenter/borracharia), alíquota do ISS e o código tributário do serviço
-- específico do município (varia de cidade pra cidade, opcional — só alguns
-- municípios exigem). Nenhum desses bloqueia a emissão de NFC-e (peças), que
-- não usa nenhum deles. Ver PROJETO_STATUS.md seção 8, item 1.
-- Idempotente: seguro rodar de novo.

alter table configuracoes_fiscais_loja
  add column if not exists codigo_municipio text,
  add column if not exists item_lista_servico text default '14.01',
  add column if not exists aliquota_iss numeric,
  add column if not exists codigo_tributario_municipio text;


-- -------------------------------------------------------------------
-- 0045_clientes_codigo_municipio.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0045: coluna codigo_municipio (IBGE) em clientes, só usada na
-- emissão de NFS-e (identifica o município do tomador do serviço). Antes
-- disso o operador precisava digitar esse código manualmente toda vez que
-- emitia uma NFS-e — agora é preenchido sozinho junto com o resto do
-- endereço, quando o CEP é buscado (o ViaCEP já devolve o código IBGE de
-- graça, ver lib/viaCep.ts), e fica salvo no cadastro do cliente pra não
-- precisar digitar de novo nas próximas emissões pra esse mesmo cliente.
-- Idempotente: seguro rodar de novo.

alter table clientes
  add column if not exists codigo_municipio text;


-- -------------------------------------------------------------------
-- 0046_notas_fiscais_focus_nfe_ref.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0046: coluna focus_nfe_ref em notas_fiscais_arquivos — guarda a
-- referência (`ref`) que a Focus NFe usa pra identificar a nota, gerada na
-- hora da emissão automática (ver montarRefNota() em src/lib/focusNfe.ts).
-- Sem isso salvo, não tinha como cancelar uma nota emitida automaticamente
-- depois — cancelarNFCe()/cancelarNFSe() (lib/focusNfe.ts) exigem esse `ref`,
-- que nunca foi persistido em lugar nenhum antes desta migration. Só
-- preenchida pra notas com origem="automatica"; upload manual de XML não usa.
-- Idempotente: seguro rodar de novo.

alter table notas_fiscais_arquivos
  add column if not exists focus_nfe_ref text;


-- -------------------------------------------------------------------
-- 0047_configuracoes_fiscais_codigo_cnae.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0047: coluna codigo_cnae em configuracoes_fiscais_loja — só usada
-- na emissão de NFS-e. Descoberta testando a emissão de verdade em produção:
-- O portal da prefeitura rejeitou a nota com "Preencher a tag cnae e envie novamente" —
-- campo `codigo_cnae` (documentado pela Focus NFe como obrigatório pra NFS-e)
-- que o Sakura System ainda não pedia nem mandava. Vem do Cartão CNPJ da
-- empresa ("Atividade econômica principal"). Idempotente: seguro rodar de novo.

alter table configuracoes_fiscais_loja
  add column if not exists codigo_cnae text;


-- -------------------------------------------------------------------
-- 0048_precisao_das_colunas_de_dinheiro.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0048: declara a precisão das colunas de valor que estavam como
-- `numeric` "solto" (sem precisão nem casas decimais).
--
-- Por que isto importa. Uma auditoria do esquema (guia de melhorias, TR-05.3)
-- confirmou a parte boa: NENHUMA coluna de dinheiro deste banco é
-- `double precision`/`real`, então o erro de ponto flutuante nunca entrou pelo
-- armazenamento. Mas cinco colunas eram `numeric` sem precisão declarada, e
-- `numeric` solto guarda exatamente o que mandarem — inclusive uma cauda de
-- centavo vinda de conta feita em JavaScript, tipo 1234.5600000000002.
--
-- Isso não era teórico: o valor gravado em `contas_receber.valor` ao faturar
-- uma OS vinha de uma soma de pagamentos sem arredondamento
-- (`src/lib/ordensServico.ts`), e somar números já arredondados ainda pode
-- produzir cauda (0.1 + 0.2 dá 0.30000000000000004). O lado do aplicativo foi
-- corrigido junto com esta migration; a coluna passa a ser a segunda linha de
-- defesa, arredondando na entrada mesmo que uma conta nova erre no futuro.
--
-- As casas seguem o que o resto do banco já usa: dinheiro `numeric(12,2)`
-- (igual `pecas.preco_venda`, `caixa_movimentos.valor`, `cotacoes_pecas.preco`)
-- e percentual `numeric(5,2)` (igual `pecas.aliquota_icms`).
--
-- Efeito em dado já gravado: valores com até 2 casas decimais não mudam em
-- nada. Um valor que estivesse com cauda é arredondado pro centavo — que é o
-- que já aparecia na tela de qualquer forma, porque a exibição formata em 2
-- casas. Nenhum valor é truncado: `numeric(12,2)` comporta até
-- 9.999.999.999,99.
--
-- Idempotente: `alter ... type` para o mesmo tipo é aceito sem erro pelo
-- Postgres, então é seguro rodar de novo. A guarda `if exists` cobre um banco
-- que ainda não tenha a coluna.

do $$
begin
  -- Dinheiro: 12 dígitos no total, 2 deles decimais.
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'contas_pagar'
               and column_name = 'valor') then
    alter table contas_pagar alter column valor type numeric(12,2);
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'contas_receber'
               and column_name = 'valor') then
    alter table contas_receber alter column valor type numeric(12,2);
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'funcionarios'
               and column_name = 'salario') then
    alter table funcionarios alter column salario type numeric(12,2);
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'servicos'
               and column_name = 'custo') then
    alter table servicos alter column custo type numeric(12,2);
  end if;

  -- Percentual: 5 dígitos no total, 2 deles decimais (até 999,99%).
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'configuracoes_fiscais_loja'
               and column_name = 'aliquota_iss') then
    alter table configuracoes_fiscais_loja alter column aliquota_iss type numeric(5,2);
  end if;
end $$;


-- -------------------------------------------------------------------
-- 0049_lembrete_aliquota_competencia.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0049: lembrete da alíquota da competência (NFS-e).
--
-- Toda primeira NFS-e do mês é recusada pela prefeitura enquanto a alíquota
-- daquela competência não for cadastrada no portal dela ("Por gentileza,
-- conclua o cadastro de todas as alíquotas referentes à competência
-- vigente"). É tarefa recorrente do lojista, não do sistema — e já custou uma
-- manhã de trabalho (PROJETO_STATUS.md, seção 8, item 1). As duas colunas
-- abaixo deixam o sistema avisar ANTES de a nota ser recusada:
--
--   competencia_aliquota_confirmada — o mês (sempre no dia 1º, igual à
--   competência da nota fiscal) cuja alíquota já foi cadastrada no portal.
--   Enquanto for diferente do mês corrente, o Início mostra o aviso. É
--   preenchida pelo botão "Já cadastrei" e, sozinha, por toda NFS-e que a
--   prefeitura autorizar no mês (se autorizou, a alíquota está lá).
--
--   aliquota_passo_a_passo — o caminho dentro do portal, em texto editável,
--   porque isso muda de município pra município. Em branco, o app usa o
--   passo a passo do portal da prefeitura (Giap) que está no código.
--
-- Idempotente: seguro rodar de novo.

alter table configuracoes_fiscais_loja
  add column if not exists competencia_aliquota_confirmada date,
  add column if not exists aliquota_passo_a_passo text;


-- -------------------------------------------------------------------
-- 0050_categoria_caixa_outros.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0050: semeia a categoria "Outros" em categorias_caixa.
--
-- A categoria do lançamento manual de caixa passou a ser OBRIGATÓRIA no
-- formulário (item TL-27 do guia de melhorias). O motivo está na própria tela
-- de Saídas: como era opcional, ninguém preenchia, e o bloco "Por categoria"
-- virou um balde só — "Sem categoria: R$ 31.000,00", todas as despesas do mês
-- juntas. Categoria opcional é, na prática, relatório por categoria que não
-- existe.
--
-- Por que semear aqui, e por que isso NÃO é detalhe:
--
--   `categorias_caixa` (migration 0020) nunca foi semeada por migration
--   nenhuma — diferente de `categorias` e `categorias_servicos`, que a 0030
--   semeia. Ou seja, um banco recém-instalado tem ZERO categorias de caixa.
--   Exigir a categoria sem garantir que exista pelo menos uma opção deixaria
--   o operador sem conseguir lançar nada no caixa, sem saída pela tela — é a
--   lição do item 33 da seção 6 (validação de que não se tem certeza serve de
--   aviso, nunca de tranca, ainda mais quando guarda a porta de entrada).
--
--   "Outros" é o mínimo pra regra obrigatória ser sempre cumprível: quem não
--   souber onde encaixar um lançamento escolhe "Outros" em vez de ficar
--   travado. As categorias de verdade (Aluguel, Sucata, Mercado...) continuam
--   sendo criadas por quem usa, em Configurações → Categorias de caixa.
--
-- Uma para cada tipo, porque `categorias_caixa` separa entrada de saída e o
-- formulário só oferece as do tipo escolhido — uma "Outros" só de saída
-- deixaria a entrada travada do mesmo jeito.
--
-- NÃO torna a coluna `caixa_movimentos.categoria_id` NOT NULL, de propósito:
-- os lançamentos AUTOMÁTICOS legitimamente não têm categoria (o faturamento
-- de uma OS entra no caixa sem categoria nenhuma, e é assim que deve ser), e
-- o histórico já gravado sem categoria não pode ser recusado pelo banco. A
-- obrigatoriedade é do formulário manual, não da tabela.
--
-- Idempotente: seguro rodar de novo (a tabela tem `unique (nome, tipo)`, e o
-- `on conflict` abaixo só ignora a linha que já existir).

insert into categorias_caixa (nome, tipo)
values ('Outros', 'entrada'),
       ('Outros', 'saida')
on conflict (nome, tipo) do nothing;


-- -------------------------------------------------------------------
-- 0051_pecas_estoque_minimo_e_pneu.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0051: quatro colunas opcionais em `pecas` — o estoque mínimo
-- (item TL-11 do guia de melhorias) e o bloco de pneu (item TL-12).
--
-- 1) estoque_minimo
--
--    É o campo que falta pro sistema responder "o que eu preciso comprar?".
--    Hoje a lista de Produtos mostra o saldo como um número neutro: dá pra
--    ver que sobrou 1, mas não dá pra saber se 1 é pouco. Num autocenter,
--    peça em falta é venda perdida na hora, com o carro parado no pátio —
--    é a pergunta que mais dá dinheiro, e a única que o cadastro não sabia
--    responder.
--
--    numeric(12,2), e não (12,3) como o guia sugeria: TODA quantidade deste
--    banco é numeric(12,2) (estoque_movimentos.quantidade,
--    contagens_estoque.quantidade_contada, ordens_servico_itens.quantidade,
--    pedidos_compra_itens). Um mínimo com três casas decimais compararia
--    com saldos de duas e só criaria uma diferença sem motivo.
--
--    Fica NULL por padrão de propósito: NULL quer dizer "essa peça não tem
--    mínimo definido" e não entra no filtro "abaixo do mínimo" — diferente
--    de zero, que é um mínimo de verdade ("não pode faltar nenhuma"). Zerar
--    todo o catálogo no backfill transformaria cada peça sem saldo num
--    alarme, e alarme que toca pra tudo é alarme que ninguém olha.
--
-- 2) medida / indice_carga_velocidade / dot
--
--    O bloco de pneu. É a peça que essa loja mais vende, o dado está escrito
--    na lateral do pneu, e hoje ele só existe afogado na descrição em texto
--    livre — o que impede responder "tem 175/70 R14?" sem ler peça por peça.
--    Três campos de texto simples, todos opcionais, mostrados na tela só
--    quando a categoria da peça for a de Pneus (a tela decide, não o banco:
--    a categoria é uma linha de `categorias`, que cada empresa nomeia como
--    quiser, então prender isso numa constraint aqui quebraria quem chamar a
--    categoria de outra coisa).
--
--    `medida` guarda o formato da lateral (ex: "175/70 R14"),
--    `indice_carga_velocidade` o índice de carga e velocidade (ex: "84T") e
--    `dot` a semana/ano de fabricação (ex: "3823" = 38ª semana de 2023), que
--    é o que diz se o pneu está velho no estoque.
--
-- `pecas` é compartilhada entre as lojas da mesma empresa (não tem loja_id),
-- então nada aqui precisa de backfill por loja nem de policy nova — a RLS de
-- `pecas` já cobre estas colunas, porque é por tabela, não por coluna.
--
-- Idempotente: seguro rodar de novo (`add column if not exists`).

alter table pecas
  add column if not exists estoque_minimo numeric(12, 2),
  add column if not exists medida text,
  add column if not exists indice_carga_velocidade text,
  add column if not exists dot text;

-- Mínimo negativo não quer dizer nada, e deixar passar viraria uma peça
-- eternamente "abaixo do mínimo" (ou nunca) sem explicação na tela.
do $$
begin
  if not exists (
    select 1 from information_schema.constraint_column_usage
    where table_name = 'pecas' and constraint_name = 'pecas_estoque_minimo_nao_negativo'
  ) then
    alter table pecas
      add constraint pecas_estoque_minimo_nao_negativo
      check (estoque_minimo is null or estoque_minimo >= 0);
  end if;
end $$;


-- -------------------------------------------------------------------
-- 0052_modelos_whatsapp.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0052: `configuracoes_whatsapp` — os modelos de mensagem que o
-- sistema abre no WhatsApp (item FN-03 do guia de melhorias).
--
-- Por que existe: o WhatsApp já é o canal por onde essa operação funciona —
-- é por lá que o pai dela manda foto de nota, que ela fala com a
-- contabilidade e com o suporte, e que a senha temporária de um operador é
-- repassada. O sistema era a única parte do fluxo que ignorava isso, e quem
-- precisava cobrar um cliente copiava valor e data na mão, de uma tela pra
-- outra, todo dia.
--
-- Por que os textos ficam no BANCO e não no código: cada loja fala do seu
-- jeito, e o texto que o dono manda pro cliente dele é decisão dele, não
-- minha. É o mesmo caminho já percorrido pelo texto de garantia
-- (`configuracoes_garantia`, migration 0018) — que também nasceu fixo e
-- precisou virar editável.
--
-- Por que uma linha por modelo, e não uma coluna por modelo: assim um modelo
-- novo (orçamento, lembrete de revisão — os dois já previstos no guia) é uma
-- linha, não uma migration. É exatamente a forma de `configuracoes_juros_parcelas`
-- (migration 0033): per-loja, PK composta, várias linhas.
--
-- A linha só existe depois que alguém edita o texto naquela loja: enquanto
-- não existir, vale o modelo padrão que está em `src/schemas/whatsapp.ts`.
-- Ou seja, nada aqui precisa ser semeado, e uma loja recém-instalada já
-- manda mensagem — ao contrário do que aconteceu com as categorias de caixa
-- na migration 0050, onde a tabela vazia deixava a tela sem saída.
--
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_whatsapp (
  loja_id uuid not null references lojas (id),
  chave text not null,
  texto text not null,
  atualizado_em timestamptz not null default now(),
  primary key (loja_id, chave)
);

alter table configuracoes_whatsapp enable row level security;

-- Mesma regra das outras configurações por loja (migration 0033): quem tem
-- acesso à loja lê e grava. O reforço de "só admin edita" é da tela, como no
-- resto de Configurações.
drop policy if exists "configuracoes_whatsapp_acesso_por_loja" on configuracoes_whatsapp;
create policy "configuracoes_whatsapp_acesso_por_loja" on configuracoes_whatsapp
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

-- Registro de que uma mensagem foi ABERTA — nunca "enviada".
--
-- A diferença não é preciosismo: o sistema abre a conversa no WhatsApp com o
-- texto pronto, e daí em diante quem decide é a pessoa (pode editar, pode
-- fechar sem mandar). Gravar "enviada" seria afirmar uma coisa que este
-- sistema não tem como saber, e um dia alguém tomaria uma decisão de cobrança
-- em cima dessa mentira.
--
-- O que isso responde, na prática: "já cobrei esse cliente?". Hoje a resposta
-- mora só na memória de quem cobrou.
--
-- `referencia` é o id do que motivou a mensagem (a conta a receber, a OS, o
-- pedido de compra) — texto e sem FK de propósito, porque aponta pra tabelas
-- diferentes conforme a `chave`, e uma FK por destino faria esta tabela
-- crescer a cada modelo novo.
create table if not exists whatsapp_mensagens (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references lojas (id),
  chave text not null,
  referencia text,
  destino text,
  operador_id uuid references operadores (id),
  criado_em timestamptz not null default now()
);

create index if not exists whatsapp_mensagens_referencia_idx
  on whatsapp_mensagens (loja_id, chave, referencia);

alter table whatsapp_mensagens enable row level security;

drop policy if exists "whatsapp_mensagens_acesso_por_loja" on whatsapp_mensagens;
create policy "whatsapp_mensagens_acesso_por_loja" on whatsapp_mensagens
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));


-- -------------------------------------------------------------------
-- 0053_auditoria_completa.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0053: a trilha de auditoria passa a cobrir o que escapava.
--
-- A migration 0040 criou a trilha, mas com três buracos:
--
-- 1. **Só UPDATE/DELETE.** "Quem cadastrou este cliente com esse CPF?" é uma
--    pergunta tão legítima quanto "quem editou", e não tinha resposta.
-- 2. **Cinco tabelas de fora**, sendo a mais grave `ordens_servico_itens`:
--    desde a v0.9.28 dá pra mudar o VALOR de um item de uma OS pela tela, e
--    essa alteração não deixava rastro nenhum. Junto vêm
--    `notas_fiscais_arquivos` (excluir nota é ação séria),
--    `configuracoes_fiscais_loja` e `configuracoes_juros_parcelas` (mexer
--    aqui muda documento fiscal e o que o cliente paga) e `operador_lojas`
--    (dar acesso de alguém a uma loja).
-- 3. **Segredo em texto claro.** `configuracoes_fiscais_loja` guarda o token
--    da Focus NFe. Sem máscara, auditar essa tabela transformaria a própria
--    trilha no lugar novo onde o token fica legível — o contrário do que ela
--    existe pra fazer.
--
-- ATENÇÃO, detalhe que quebraria tudo em silêncio: a função da 0040 grava
-- `new.id`, e TRÊS das tabelas novas NÃO TÊM coluna `id` —
-- `configuracoes_fiscais_loja` tem PK `loja_id` (a 0033 derrubou o `id`),
-- `configuracoes_juros_parcelas` tem PK composta (`loja_id`,
-- `numero_parcelas`) e `operador_lojas` tem PK composta (`operador_id`,
-- `loja_id`). Por isso a função passa a receber, como argumento do trigger,
-- QUAL coluna usar como `registro_id` (padrão: `id`). O resto da chave
-- composta não se perde: a linha inteira continua indo em
-- `dados_antes`/`dados_depois`.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. `acao` passa a aceitar 'criar'
-- ---------------------------------------------------------------------------

alter table auditoria drop constraint if exists auditoria_acao_check;
alter table auditoria add constraint auditoria_acao_check
  check (acao in ('criar', 'atualizar', 'excluir'));

-- ---------------------------------------------------------------------------
-- 2. O operador da trilha deixa de travar a exclusão dele mesmo
--
-- `auditoria.operador_id` referencia `operadores (id)` sem `on delete`, ou
-- seja NO ACTION: enquanto existir uma linha de auditoria apontando pra um
-- operador, esse operador não pode ser excluído — nem pelo painel do
-- Supabase, que é justamente como o PROJETO_STATUS (seção 6, item 23) manda
-- excluir operador órfão. Até aqui isso quase nunca mordia, porque só quem
-- editava ou excluía algo aparecia na trilha. A partir desta migration TODA
-- criação também aparece, então na prática todo operador ativo passa a ter
-- linha aqui — e o caminho de exclusão documentado quebraria.
--
-- `on delete set null` NÃO resolve, e vale saber por quê antes de alguém
-- tentar: a linha de auditoria da exclusão é gravada DEPOIS que o operador
-- some, então um admin que exclui a própria conta faz a gravação estourar na
-- FK — testado, não suposto.
--
-- Então a FK sai. Trilha append-only não deve ter chave estrangeira capaz de
-- bloquear ou reescrever o passado: o dia em que o cadastro muda, o registro
-- histórico tem que continuar contando o que era verdade naquele dia. O
-- "quem" passa a viver em `operador_nome`, gravado no momento do fato — e
-- `operador_id` continua ali, sem FK, porque é por ele que a tela filtra.
-- ---------------------------------------------------------------------------

alter table auditoria add column if not exists operador_nome text;
alter table auditoria drop constraint if exists auditoria_operador_id_fkey;

-- As linhas que já existem (gravadas pela 0040) não têm o nome; como o
-- operador delas ainda está cadastrado, dá pra preencher uma vez.
update auditoria a
  set operador_nome = o.nome
  from operadores o
  where a.operador_id = o.id and a.operador_nome is null;

-- ---------------------------------------------------------------------------
-- 3. Índice que a tela usa (ela filtra por tabela e ordena por data) — a
--    auditoria só cresce, então vale ter antes de precisar.
--    O índice de `criado_em desc` sozinho já existe desde a 0040.
-- ---------------------------------------------------------------------------

create index if not exists auditoria_tabela_criado_em_idx on auditoria (tabela, criado_em desc);

-- ---------------------------------------------------------------------------
-- 4. Máscara de segredo
--
-- Mascara por NOME DE COLUNA, não por tabela: se um dia outra tabela ganhar
-- uma coluna com um desses nomes, ela já nasce protegida. Só substitui o que
-- existe e não é nulo — um token vazio continua aparecendo como vazio, que é
-- informação útil ("estava em branco") e não é segredo nenhum.
-- ---------------------------------------------------------------------------

create or replace function mascarar_segredos(dados jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  chave text;
  resultado jsonb := dados;
begin
  if resultado is null then
    return null;
  end if;

  foreach chave in array array['focus_nfe_token'] loop
    if resultado ? chave and jsonb_typeof(resultado -> chave) <> 'null' then
      resultado := jsonb_set(resultado, array[chave], to_jsonb('***'::text));
    end if;
  end loop;

  return resultado;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. A função do trigger, agora com INSERT e com a coluna-chave parametrizada
-- ---------------------------------------------------------------------------

create or replace function registrar_auditoria()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  coluna_chave text := coalesce(tg_argv[0], 'id');
  antes jsonb;
  depois jsonb;
  alvo uuid;
  quem uuid := auth.uid();
  quem_nome text;
begin
  select nome into quem_nome from operadores where id = quem;
  if tg_op <> 'INSERT' then
    antes := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    depois := to_jsonb(new);
  end if;

  alvo := (coalesce(depois, antes) ->> coluna_chave)::uuid;

  insert into auditoria
    (tabela, registro_id, acao, operador_id, operador_nome, dados_antes, dados_depois)
  values (
    tg_table_name,
    alvo,
    case tg_op
      when 'INSERT' then 'criar'
      when 'UPDATE' then 'atualizar'
      else 'excluir'
    end,
    quem,
    quem_nome,
    mascarar_segredos(antes),
    mascarar_segredos(depois)
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Os triggers — as 11 tabelas da 0040 mais as 5 novas.
--    Segundo valor de cada par: a coluna que vira `registro_id`.
-- ---------------------------------------------------------------------------

do $$
declare
  alvo text[];
begin
  foreach alvo slice 1 in array array[
    ['operadores', 'id'],
    ['pecas', 'id'],
    ['servicos', 'id'],
    ['caixa_movimentos', 'id'],
    ['contas_pagar', 'id'],
    ['contas_receber', 'id'],
    ['ordens_servico', 'id'],
    ['clientes', 'id'],
    ['fornecedores', 'id'],
    ['pedidos_compra', 'id'],
    ['lojas', 'id'],
    -- novas nesta migration
    ['ordens_servico_itens', 'id'],
    ['notas_fiscais_arquivos', 'id'],
    ['configuracoes_fiscais_loja', 'loja_id'],
    ['configuracoes_juros_parcelas', 'loja_id'],
    ['operador_lojas', 'operador_id']
  ]
  loop
    execute format('drop trigger if exists trigger_auditoria on %I', alvo[1]);
    execute format(
      'create trigger trigger_auditoria after insert or update or delete on %I ' ||
      'for each row execute function registrar_auditoria(%L)',
      alvo[1], alvo[2]
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Expurgo — trilha de auditoria sem expurgo é a tabela que estoura o
--    banco primeiro, e a partir desta migration ela cresce bem mais rápido
--    (toda criação de registro passa a gerar uma linha).
--
-- NÃO roda sozinha, de propósito: apagar histórico é decisão da dona do
-- sistema, não efeito colateral de uma migration. O padrão sugerido é 24
-- meses; o mínimo que a função aceita é 6, pra um dedo escorregado não
-- levar a trilha inteira junto.
--
-- O `revoke` abaixo é a trava que importa: sem ele, `security definer` +
-- permissão padrão do Postgres deixaria QUALQUER operador logado chamar
-- esta função pela API e apagar a própria pegada. Depois do revoke, só quem
-- tem acesso de dono ao banco (ou seja, o SQL Editor do Supabase) consegue.
--
--   select expurgar_auditoria(24);   -- devolve quantas linhas apagou
-- ---------------------------------------------------------------------------

create or replace function expurgar_auditoria(meses int default 24)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  apagadas bigint;
begin
  if meses is null or meses < 6 then
    raise exception 'Retenção mínima de 6 meses (foi pedido: %)', meses;
  end if;

  delete from auditoria where criado_em < now() - make_interval(months => meses);
  get diagnostics apagadas = row_count;
  return apagadas;
end;
$$;

revoke all on function expurgar_auditoria(int) from public;


-- -------------------------------------------------------------------
-- 0054_operador_tem_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0054: a função que o banco vai usar pra checar permissão de
-- módulo. ETAPA 1 de 3 do item TR-04.1 — só a função, NENHUMA policy usa
-- ela ainda. Nada muda de comportamento ao rodar esta migration.
--
-- O problema que a série inteira resolve: hoje a permissão de módulo é
-- checada só na TELA. Um balconista com permissão só de "Caixa" não vê o
-- menu Clientes — mas a chave `anon` está no computador dele, a sessão é
-- válida, e um `select * from clientes` pela API responde a lista inteira.
-- A RLS exige estar logado e ter acesso à loja; não exige a permissão do
-- módulo. É a diferença entre esconder e proteger (seção 6, item 1).
--
-- Enquanto quem opera é o pai dela e os funcionários da loja dele, isso é
-- risco teórico, e o PROJETO_STATUS sempre foi honesto sobre isso. Quando o
-- operador for funcionário de uma empresa que só comprou o sistema, deixa de
-- ser: dá pra exportar o cadastro de clientes inteiro — e o de TODAS as
-- lojas da mesma empresa, já que `clientes` e `pecas` são compartilhados —
-- sem deixar rastro, porque a auditoria registra escrita, nunca leitura.
--
-- Por que `security definer`: esta função consulta `operadores`, e vai ser
-- chamada de dentro de policies. Sem `security definer` ela reagiria à
-- própria RLS e daria `infinite recursion detected in policy` (42P17) — é o
-- item 13 da seção 6, e o mesmo motivo de `operador_atual_e_admin()`
-- (migration 0008) ser assim.
--
-- Como usar na etapa 2, quando ela chegar — as duas regras não são estilo,
-- são desempenho medido e documentado pelo Supabase:
--
--   create policy "clientes_leitura" on clientes
--     for select
--     to authenticated                              -- não avalia pra anônimo
--     using ((select operador_tem_permissao('clientes')));   -- avalia UMA vez
--
-- O `select` em volta faz o planejador tratar como `initPlan` e rodar a
-- função uma vez por consulta, em vez de uma vez por linha.
--
-- Idempotente: seguro rodar de novo.

create or replace function operador_tem_permissao(modulo text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
    where id = auth.uid()
      and ativo = true
      and (admin = true or modulo = any (permissoes))
  );
$$;

comment on function operador_tem_permissao(text) is
  'TR-04.1 etapa 1. Verdadeiro se quem está logado é admin ativo, ou se o '
  'módulo está em operadores.permissoes. As chaves válidas são as de MODULOS '
  'em src/types/operador.ts. Usar sempre como (select operador_tem_permissao(...)) '
  'dentro de policy, e com TO authenticated.';


-- -------------------------------------------------------------------
-- 0055_schema_versao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0055: o banco passa a dizer em que versão ele está (item TR-05.7).
--
-- O PROBLEMA. O app instalado não tinha como saber se o banco daquela empresa
-- já recebeu as migrations que a versão nova precisa. Hoje isso funciona por
-- combinação: ela roda o SQL no Editor e só então publica a tag, nessa ordem.
-- Já houve descompasso (a `0046`/`0047` ficaram "ainda não rodadas" por um
-- tempo), e com mais de uma empresa isso deixa de ser exceção e vira rotina:
-- o auto-update chega em todas as lojas no mesmo minuto, e a migration é
-- manual, um projeto Supabase por vez.
--
-- O app novo contra o banco velho falha do pior jeito possível: `column ...
-- does not exist`, numa tela qualquer, sem dizer a ninguém o que fazer.
-- Com esta tabela o app abre, compara e avisa em português qual arquivo falta
-- rodar. É AVISO, nunca tranca (regra do item 33 da seção 6 do PROJETO_STATUS).
--
-- DUAS COISAS QUE VALEM SABER ANTES DE MEXER AQUI:
--
-- 1. A TABELA NÃO É ESCRITA PELO APP. Não existe policy de insert/update/
--    delete pra ninguém, de propósito — mesma decisão da trilha de auditoria.
--    Quem grava é a própria migration, rodando no SQL Editor (dono do banco).
--    Um app capaz de escrever "estou em dia" sobre si mesmo não serviria de
--    nada: bastaria o bug que ele deveria denunciar pra ele mentir.
--
-- 2. O BACKFILL ASSUME O ÓBVIO: quem chegou nesta migration rodou as 54
--    anteriores, porque elas rodam em ordem — e o arquivo de instalação única
--    (`supabase/instalacao/instalacao-completa.sql`) é justamente a ordem
--    inteira, de uma vez. Por isso ele registra de 1 a 55, e não só a 55.
--
-- A PARTIR DAQUI, TODA MIGRATION NOVA REGISTRA A PRÓPRIA LINHA, no final:
--
--     insert into schema_versao (versao) values (56) on conflict do nothing;
--
-- Não é estilo nem capricho: sem essa linha o aviso do app MENTE, dizendo que
-- o banco está atrasado quando ele está em dia — e aviso que mente é pior que
-- aviso nenhum, porque ensina quem usa a ignorar. O `npm test` reprova a
-- migration que esquecer (scripts/gerar-instalacao-completa.test.ts).
--
-- Idempotente: seguro rodar de novo.

create table if not exists schema_versao (
  versao      int primary key,
  aplicada_em timestamptz not null default now()
);

comment on table schema_versao is
  'TR-05.7. Uma linha por migration já aplicada neste banco. O app compara o '
  'maior número daqui com a versão que a build dele exige, e avisa quando o '
  'banco está atrás. Escrita só pelo dono do banco (SQL Editor): não existe '
  'policy de insert/update/delete pra ninguém.';

alter table schema_versao enable row level security;

-- Leitura liberada pra qualquer um logado, inclusive operador sem loja
-- nenhuma: o aviso precisa aparecer antes de qualquer tela, e o número da
-- versão do esquema não é dado de pessoa nenhuma.
drop policy if exists "schema_versao_leitura" on schema_versao;
create policy "schema_versao_leitura"
  on schema_versao
  for select
  to authenticated
  using (true);

-- O backfill descrito no item 2 do cabeçalho.
insert into schema_versao (versao)
select generate_series(1, 55)
on conflict (versao) do nothing;


-- -------------------------------------------------------------------
-- 0056_rh_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0056: dado de RH só pra quem tem o módulo — item TR-04.3, e a
-- PRIMEIRA tabela da etapa 2 do TR-04.1 (a função de permissão da 0054
-- finalmente sendo usada por uma policy).
--
-- O problema. `funcionarios` guarda salário, comissão, CPF, RG, CNH,
-- filiação, nome do cônjuge — e `funcionario_filhos` guarda nome e
-- nascimento de criança. A TELA esconde tudo isso de quem não tem a
-- permissão "Funcionários"; a RLS não escondia nada: qualquer operador
-- logado com acesso à loja podia pedir a tabela inteira pela API, com a
-- chave que está no computador dele. Salário de colega circulando na loja é
-- briga na hora; CPF/RG/filiação é dado pessoal de terceiro sob a LGPD.
-- Deixar dado de saúde de fora do cadastro (decisão antiga do projeto) só
-- faz sentido se o resto também estiver fechado.
--
-- O que NÃO pode quebrar junto. Todo mundo que abre uma OS precisa escolher
-- técnico e vendedor, e precisa ver o nome do técnico num item já lançado —
-- inclusive o balconista que não tem o módulo. Ou seja: `nome` é público,
-- `salario` não, e a mesma tabela tem os dois.
--
-- Como fica, então:
--   • a TABELA `funcionarios` passa a exigir a permissão do módulo, nos
--     quatro comandos;
--   • a VIEW `funcionarios_publico` entrega só id/nome/cargo/ativo/loja_id/
--     operador_id pra qualquer operador com acesso à loja. É por ela que os
--     seletores de técnico e vendedor passam a ler.
--
-- ⚠️  A RECEITA DO GUIA ESTÁ ERRADA, e vale saber por quê antes de
--     "consertar" isto. O item TR-04.3 pede uma view com
--     `security_invoker = true`. Medido num Postgres 16: com a tabela base
--     fechada pro invocador, a view `security_invoker = true` devolve ZERO
--     linhas — ela obedece à RLS da base, que é justamente o que se quer
--     contornar aqui. Só `security_invoker = false` (o padrão) atravessa,
--     porque aí a view roda com os direitos do dono, que é o dono da tabela
--     e não reage a RLS.
--
--     A consequência disso é a regra desta migration: como a view passa por
--     cima da RLS, **o filtro de loja tem que estar escrito dentro dela**.
--     Sem o `where operador_tem_acesso_loja(...)` abaixo, ela entregaria os
--     funcionários de TODAS as lojas da empresa pra qualquer um.
--
-- Por que os quatro comandos viram policies separadas, e não uma `for all`:
-- policies são permissivas, então uma `for all` sobrevivente daria `select`
-- a quem a nova policy quer barrar. E toda vez que uma tabela ganha comando
-- sem policy, o efeito é filtrar a zero linhas **sem erro nenhum** (§6 item
-- 15) — por isso os quatro estão escritos aqui, um a um, e a matriz de RLS
-- (`npm run test:rls`) reprova se algum sumir.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A tabela base: só com a permissão do módulo
-- ===================================================================
-- O `(select ...)` em volta da função não é estilo: faz o planejador rodar a
-- checagem uma vez por consulta em vez de uma vez por linha (é o que o
-- cabeçalho da 0054 explica).

drop policy if exists "funcionarios_acesso_autenticados" on funcionarios;
drop policy if exists "funcionarios_acesso_por_loja" on funcionarios;
drop policy if exists "funcionarios_leitura" on funcionarios;
drop policy if exists "funcionarios_insercao" on funcionarios;
drop policy if exists "funcionarios_alteracao" on funcionarios;
drop policy if exists "funcionarios_exclusao" on funcionarios;

create policy "funcionarios_leitura" on funcionarios
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('funcionarios'))
  );

create policy "funcionarios_insercao" on funcionarios
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('funcionarios'))
  );

create policy "funcionarios_alteracao" on funcionarios
  for update to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('funcionarios'))
  )
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('funcionarios'))
  );

create policy "funcionarios_exclusao" on funcionarios
  for delete to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('funcionarios'))
  );

-- O gatilho que espelha operador → funcionário (migration 0019) é
-- `security definer`, então continua gravando por cima destas policies: criar
-- um operador novo não passa a exigir o módulo Funcionários. Já o `update`
-- que `criarOperador()` faz em seguida (pra preencher a loja) passa, e isso
-- está certo: só admin cria operador, e admin satisfaz a função de permissão.

-- ===================================================================
-- 2. Os filhos: mesma regra, herdando a loja pelo funcionário
-- ===================================================================
-- Aqui não existe "parte pública": nome e nascimento de filho de funcionário
-- não servem pra nenhuma tela fora do módulo.

drop policy if exists "funcionario_filhos_acesso_autenticados" on funcionario_filhos;
drop policy if exists "funcionario_filhos_acesso_por_loja" on funcionario_filhos;
drop policy if exists "funcionario_filhos_acesso" on funcionario_filhos;

create policy "funcionario_filhos_acesso" on funcionario_filhos
  for all to authenticated
  using (
    (select operador_tem_permissao('funcionarios'))
    and exists (
      select 1 from funcionarios f
      where f.id = funcionario_filhos.funcionario_id
        and operador_tem_acesso_loja(f.loja_id)
    )
  )
  with check (
    (select operador_tem_permissao('funcionarios'))
    and exists (
      select 1 from funcionarios f
      where f.id = funcionario_filhos.funcionario_id
        and operador_tem_acesso_loja(f.loja_id)
    )
  );

-- O `exists` acima consulta `funcionarios`, que agora tem RLS mais apertada.
-- Não vira recursão nem bloqueio extra: quem passa na primeira condição
-- (tem o módulo) também passa na policy de leitura de `funcionarios`.

-- ===================================================================
-- 3. A janela pública: nome e cargo, e mais nada
-- ===================================================================

drop view if exists funcionarios_publico;

create view funcionarios_publico
with (security_invoker = false, security_barrier = true)
as
  select f.id,
         f.loja_id,
         f.nome,
         f.cargo,
         f.operador_id,
         f.ativo
    from funcionarios f
   where operador_tem_acesso_loja(f.loja_id);

comment on view funcionarios_publico is
  'TR-04.3. A parte de `funcionarios` que qualquer operador com acesso à loja '
  'pode ver: o necessário pra escolher técnico e vendedor numa OS. Roda com os '
  'direitos do dono (security_invoker = false), então NÃO reage à RLS da '
  'tabela base — é o where daqui que isola a loja, e tirá-lo abre o cadastro '
  'da empresa inteira. security_barrier impede que um filtro do chamador seja '
  'avaliado antes desse where. Só SELECT é concedido: ela é auto-atualizável, '
  'e sem o revoke abaixo daria pra escrever na tabela base por dentro dela, '
  'passando por cima das policies.';

-- O Supabase concede os quatro comandos sozinho em tudo que nasce no schema
-- public (`alter default privileges`). Sem este revoke, a view viraria uma
-- porta de escrita sem RLS — e uma porta de leitura pro `anon`.
revoke all on funcionarios_publico from anon, authenticated;
grant select on funcionarios_publico to authenticated;

insert into schema_versao (versao) values (56) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0057_cofre_token_focus_nfe.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0057: o token da Focus NFe sai do alcance do operador — item
-- TR-04.2, parte 1 de 2.
--
-- O problema. `configuracoes_fiscais_loja.focus_nfe_token` é uma coluna
-- comum: qualquer operador com acesso à loja — balconista incluído — lê
-- essa coluna pela API, com a chave que está no computador dele. E esse
-- token EMITE E CANCELA NOTA FISCAL NO CNPJ DA LOJA. Nas mãos erradas ele
-- não vaza dado: produz documento fiscal falso ou cancela documento
-- verdadeiro, com consequência tributária pro dono da loja. Era o segredo
-- mais sensível do sistema guardado com menos cuidado que a chave da
-- Anthropic.
--
-- Como fica:
--   • o token passa a morar em `segredos_fiscais_loja`, uma tabela SEM
--     POLICY NENHUMA: nenhum operador lê, nem admin, nem o próprio app. Só
--     a service role (que existe apenas dentro das Edge Functions) enxerga;
--   • quem usa o token é o "porteiro" — a Edge Function `focus-nfe` —, que
--     confere quem está pedindo antes de repassar à Focus NFe;
--   • o admin continua trocando o token pela tela de Configurações, por
--     `definir_token_focus_nfe()`: dá pra ESCREVER, nunca ler de volta;
--   • a tela só precisa saber "esta loja tem token?", e isso é tudo que
--     `loja_tem_token_focus_nfe()` responde.
--
-- ⚠️  POR QUE A COLUNA ANTIGA NÃO SOME AQUI. A regra do projeto (seção 9,
--     "Voltar uma versão"): migration nunca tira coluna em uso na mesma
--     versão que passa a usar a nova. Se a versão do porteiro sair ruim e
--     for preciso voltar pra v0.9.40, aquela versão lê o token da coluna
--     antiga — e emitir nota não pode parar por causa de um rollback.
--     A parte 2 (uma migration seguinte) limpa a coluna antiga, SÓ depois
--     de uma nota emitida e uma cancelada de verdade pelo porteiro. Até lá
--     o token continua copiado lá, legível como sempre foi: a proteção de
--     verdade chega com a parte 2.
--
-- Por que tabela nova, e não um secret da Edge Function como o guia
-- sugeria (decidido com a usuária em 25/09/2026): um secret é um por projeto
-- Supabase, ou seja, um por EMPRESA — e uma empresa com duas lojas em CNPJs
-- diferentes precisaria de dois tokens, a menos que um token da Focus NFe
-- sirva pros dois CNPJs, o que não deu pra confirmar. A tabela guarda um
-- por loja, e continua funcionando se um dia a conta da Focus NFe for
-- unificada: é o mesmo token colado em cada loja.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. O cofre
-- ===================================================================

create table if not exists segredos_fiscais_loja (
  loja_id         uuid primary key references lojas(id) on delete cascade,
  focus_nfe_token text not null,
  atualizado_em   timestamptz not null default now()
);

comment on table segredos_fiscais_loja is
  'TR-04.2. O token da Focus NFe de cada loja. SEM POLICY NENHUMA de '
  'propósito: nenhum operador lê nem escreve aqui pela API. Quem lê é a Edge '
  'Function focus-nfe (service role); quem escreve é '
  'definir_token_focus_nfe(), só admin da loja. Não criar policy de select '
  'aqui — é o que transformaria o cofre de volta numa coluna comum.';

alter table segredos_fiscais_loja enable row level security;

-- Nenhuma policy. Os quatro comandos estão declarados como lacuna
-- proposital em supabase/testes-rls/lacunas-de-proposito.csv, e a matriz de
-- RLS reprova se alguém criar uma.

-- ===================================================================
-- 2. Copiar o token que já existe (pra ninguém precisar colar de novo)
-- ===================================================================
-- `do nothing` no conflito: rodando esta migration de novo depois de o
-- admin ter trocado o token pelo cofre, a cópia antiga não pode passar por
-- cima da nova.

insert into segredos_fiscais_loja (loja_id, focus_nfe_token)
select loja_id, btrim(focus_nfe_token)
  from configuracoes_fiscais_loja
 where focus_nfe_token is not null
   and btrim(focus_nfe_token) <> ''
on conflict (loja_id) do nothing;

-- ===================================================================
-- 3. Escrever sem poder ler: só admin da loja
-- ===================================================================

create or replace function definir_token_focus_nfe(p_loja_id uuid, p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not operador_e_admin_da_loja(p_loja_id) then
    raise exception 'Só um administrador desta loja pode trocar o token da Focus NFe.'
      using errcode = '42501';
  end if;
  if p_token is null or btrim(p_token) = '' then
    raise exception 'O token da Focus NFe não pode ficar em branco.'
      using errcode = '22023';
  end if;

  insert into segredos_fiscais_loja (loja_id, focus_nfe_token, atualizado_em)
  values (p_loja_id, btrim(p_token), now())
  on conflict (loja_id) do update
    set focus_nfe_token = excluded.focus_nfe_token,
        atualizado_em   = now();
end;
$$;

comment on function definir_token_focus_nfe(uuid, text) is
  'TR-04.2. Grava (ou troca) o token da Focus NFe da loja. Só admin ativo da '
  'loja. Não devolve nada — o token não sai do banco por aqui.';

-- ===================================================================
-- 4. A tela só precisa de "tem token?"
-- ===================================================================

create or replace function loja_tem_token_focus_nfe(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_tem_acesso_loja(p_loja_id)
     and exists (
       select 1 from segredos_fiscais_loja
        where loja_id = p_loja_id
          and btrim(focus_nfe_token) <> ''
     );
$$;

comment on function loja_tem_token_focus_nfe(uuid) is
  'TR-04.2. Verdadeiro se a loja tem token da Focus NFe no cofre. Só '
  'responde a quem tem acesso à loja; pra qualquer outro, falso.';

-- ===================================================================
-- 5. Quem pode usar o porteiro, e pra quê
-- ===================================================================
-- A regra mora aqui, e não dentro da Edge Function, pra existir num lugar
-- só e poder ser testada num Postgres local (testar-porteiro-focus-nfe.sql).
-- O porteiro chama esta função COMO O OPERADOR que pediu, então o
-- `auth.uid()` lá dentro é quem está no balcão.
--
-- A regra copia o que a tela já permite hoje, pra ninguém perder nada:
--   • emitir, consultar e baixar o PDF/XML: quem abre a aba Fechamento da OS
--     (módulo Ordens de Serviço) ou a tela de Notas Fiscais;
--   • cancelar: só quem tem Notas Fiscais — é a única tela que cancela.
-- Admin ativo passa em tudo (é o que operador_tem_permissao já faz).

create or replace function pode_usar_focus_nfe(p_loja_id uuid, p_acao text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_tem_acesso_loja(p_loja_id)
     and case p_acao
           when 'cancelar' then operador_tem_permissao('notas_fiscais')
           when 'emitir'   then operador_tem_permissao('ordens_servico')
                             or operador_tem_permissao('notas_fiscais')
           when 'consultar' then operador_tem_permissao('ordens_servico')
                             or operador_tem_permissao('notas_fiscais')
           when 'baixar'   then operador_tem_permissao('ordens_servico')
                             or operador_tem_permissao('notas_fiscais')
           else false
         end;
$$;

comment on function pode_usar_focus_nfe(uuid, text) is
  'TR-04.2. A regra do porteiro da Focus NFe. Ações: emitir, consultar, '
  'baixar, cancelar. Qualquer outra resposta é falso.';

-- As três funções são `security definer`. Sem estes revokes, o Postgres dá
-- EXECUTE a PUBLIC e o Supabase dá ao `anon` — e quem não está logado
-- conseguiria ao menos perguntar. Com eles, só quem está logado chama.
revoke all on function definir_token_focus_nfe(uuid, text) from public, anon;
revoke all on function loja_tem_token_focus_nfe(uuid)      from public, anon;
revoke all on function pode_usar_focus_nfe(uuid, text)     from public, anon;
grant execute on function definir_token_focus_nfe(uuid, text) to authenticated;
grant execute on function loja_tem_token_focus_nfe(uuid)      to authenticated;
grant execute on function pode_usar_focus_nfe(uuid, text)     to authenticated;

-- ===================================================================
-- 6. Auditoria: quem trocou o token, e quando — sem o token
-- ===================================================================
-- A máscara da 0053 é por NOME DE COLUNA, e a coluna aqui se chama
-- focus_nfe_token de propósito: o valor sai como '***' na trilha.

drop trigger if exists trigger_auditoria on segredos_fiscais_loja;
create trigger trigger_auditoria
  after insert or update or delete on segredos_fiscais_loja
  for each row execute function registrar_auditoria('loja_id');

insert into schema_versao (versao) values (57) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0058_fechamento_caixa.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0058: fechamento de caixa do dia (item TR-06.4 do guia).
--
-- O PROBLEMA. O Caixa Diário mostrava o movimento do dia, mas não existia o
-- gesto de FECHAR o dia: contar o dinheiro da gaveta, comparar com o que o
-- sistema diz e registrar a diferença. Sem isso, um erro de troco só aparece
-- olhando extrato no fim do mês, quando ninguém lembra do dia — e "faltou
-- dinheiro no caixa hoje?" é uma das perguntas que mais fazem uma loja querer
-- um sistema.
--
-- O DESENHO espelha a Contagem de Estoque, que já funciona e ela já entende:
--   • uma linha por loja por dia, com o que o sistema esperava, o que foi
--     contado e a diferença;
--   • a diferença vira um lançamento de caixa de verdade ("Quebra de caixa"
--     quando falta, "Sobra de caixa" quando sobra), em dinheiro — igual a
--     Contagem gera o ajuste de estoque. Nunca "sumir" com a diferença. E,
--     como o lançamento é em dinheiro, depois de fechado o esperado passa a
--     bater com o contado sozinho;
--   • a CONTA do esperado não mora aqui: ela é de src/schemas/fechamentoCaixa.ts,
--     função pura testada (regra 8 do guia — é a sexta vez que este projeto
--     teria a mesma conta de dinheiro em dois lugares). O banco só guarda o
--     número e a subtração contado − esperado.
--
-- QUATRO DECISÕES QUE VALEM SABER ANTES DE MEXER AQUI:
--
-- 1. FECHAR É UMA FUNÇÃO (`fechar_caixa`), não dois inserts do app. O
--    lançamento da diferença e o registro do fechamento entram na MESMA
--    transação: se o segundo falhar (dois computadores fechando o mesmo dia,
--    por exemplo), o primeiro some junto. Feito pelo app em dois pedidos, uma
--    falha no meio deixaria uma "quebra de caixa" órfã, lançada e sem
--    fechamento. A função é `security invoker`: a RLS das duas tabelas vale
--    como se o próprio operador tivesse feito cada insert.
--
-- 2. NINGUÉM ALTERA um fechamento. Não existe policy de update, de propósito
--    (a matriz de RLS declara isso em lacunas-de-proposito.csv). Contou
--    errado? Desfaz e fecha de novo.
--
-- 3. DESFAZER É SÓ DE ADMIN DA LOJA. Se quem fecha pudesse desfazer, bastaria
--    fechar com falta, desfazer e fechar de novo com o valor "certo" pra a
--    falta sumir. Desfazer apaga o lançamento da diferença junto (mesma
--    transação, `desfazer_fechamento_caixa`), e a trilha de auditoria guarda
--    os dois — quem fechou, com quanto, e quem desfez.
--
-- 4. FECHAR EXIGE A PERMISSÃO DO MÓDULO CAIXA no banco, e não só a tela — a
--    etapa 2 do TR-04.1 aplicada desde o nascimento. Tabela nova não tem
--    comportamento antigo pra quebrar, então não há o que decidir com ela.
--
-- Idempotente: seguro rodar de novo.

create table if not exists fechamentos_caixa (
  id                 uuid primary key default gen_random_uuid(),
  loja_id            uuid not null references lojas(id),
  data               date not null,
  -- o dinheiro que já estava na gaveta ao abrir (o "troco"). Guardado pra
  -- que o próximo fechamento já venha com ele preenchido.
  fundo_troco        numeric(12,2) not null default 0,
  -- o que o sistema esperava encontrar em ESPÉCIE: fundo + entradas em
  -- dinheiro − saídas em dinheiro. Congelado no momento do fechamento.
  saldo_sistema      numeric(12,2) not null,
  valor_contado      numeric(12,2) not null,
  diferenca          numeric(12,2) not null,
  -- Pix, cartão e o resto, pra conferência do extrato — só registro.
  totais_por_forma   jsonb not null default '{}'::jsonb,
  observacao         text,
  caixa_movimento_id uuid references caixa_movimentos(id) on delete set null,
  operador_id        uuid references operadores(id) on delete set null,
  criado_em          timestamptz not null default now(),
  constraint fechamentos_caixa_loja_data_unique unique (loja_id, data),
  constraint ck_fechamentos_caixa_valores check (
    fundo_troco >= 0 and valor_contado >= 0 and diferenca = valor_contado - saldo_sistema
  )
);

comment on table fechamentos_caixa is
  'TR-06.4. Um fechamento por loja por dia: esperado em espécie, contado e a '
  'diferença, que vira um lançamento de caixa (Quebra/Sobra de caixa). Gravado '
  'só por fechar_caixa(); ninguém altera; desfazer é só de admin da loja.';

create index if not exists fechamentos_caixa_loja_data_idx
  on fechamentos_caixa (loja_id, data desc);

alter table fechamentos_caixa enable row level security;

drop policy if exists "fechamentos_caixa_leitura" on fechamentos_caixa;
drop policy if exists "fechamentos_caixa_insercao" on fechamentos_caixa;
drop policy if exists "fechamentos_caixa_exclusao" on fechamentos_caixa;

create policy "fechamentos_caixa_leitura" on fechamentos_caixa
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('caixa'))
  );

create policy "fechamentos_caixa_insercao" on fechamentos_caixa
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('caixa'))
  );

create policy "fechamentos_caixa_exclusao" on fechamentos_caixa
  for delete to authenticated
  using (operador_e_admin_da_loja(loja_id));

-- As duas categorias da diferença. Semeadas aqui pelo mesmo motivo da 0050:
-- `categorias_caixa` nasce vazia num banco novo, e o lançamento da diferença
-- precisa de categoria pra não cair no balde "sem categoria".
insert into categorias_caixa (nome, tipo)
values ('Quebra de caixa', 'saida'),
       ('Sobra de caixa', 'entrada')
on conflict (nome, tipo) do nothing;

-- ---------------------------------------------------------------------------
-- fechar_caixa — registra o fechamento e o lançamento da diferença juntos.
--
-- p_momento: quando o lançamento da diferença entra no caixa. Nulo = agora
-- (fechando o dia de hoje). Fechando um dia passado, o app manda o fim
-- daquele dia no fuso de quem usa — o banco não sabe o fuso da loja, e o
-- lançamento precisa cair no dia que está sendo fechado.
-- ---------------------------------------------------------------------------
create or replace function fechar_caixa(
  p_loja_id     uuid,
  p_data        date,
  p_fundo_troco numeric,
  p_esperado    numeric,
  p_contado     numeric,
  p_totais      jsonb,
  p_observacao  text,
  p_momento     timestamptz default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_diferenca  numeric(12,2);
  v_movimento  uuid;
  v_categoria  uuid;
  v_fechamento uuid;
  v_dia        text := to_char(p_data, 'DD/MM/YYYY');
begin
  if p_contado is null or p_contado < 0 then
    raise exception 'O valor contado na gaveta precisa ser zero ou mais.';
  end if;
  if p_fundo_troco is null or p_fundo_troco < 0 then
    raise exception 'O fundo de troco precisa ser zero ou mais.';
  end if;
  if exists (select 1 from fechamentos_caixa where loja_id = p_loja_id and data = p_data) then
    raise exception 'O caixa do dia % já foi fechado.', v_dia;
  end if;

  v_diferenca := round(p_contado, 2) - round(p_esperado, 2);

  if v_diferenca <> 0 then
    select id into v_categoria
      from categorias_caixa
     where nome = case when v_diferenca < 0 then 'Quebra de caixa' else 'Sobra de caixa' end
       and tipo = case when v_diferenca < 0 then 'saida' else 'entrada' end;

    insert into caixa_movimentos (loja_id, data, tipo, forma_pagamento, valor, descricao, categoria_id)
    values (
      p_loja_id,
      coalesce(p_momento, now()),
      case when v_diferenca < 0 then 'saida' else 'entrada' end,
      'dinheiro',
      abs(v_diferenca),
      case when v_diferenca < 0
        then 'Quebra de caixa — fechamento de ' || v_dia
        else 'Sobra de caixa — fechamento de ' || v_dia
      end,
      v_categoria
    )
    returning id into v_movimento;
  end if;

  insert into fechamentos_caixa (
    loja_id, data, fundo_troco, saldo_sistema, valor_contado, diferenca,
    totais_por_forma, observacao, caixa_movimento_id, operador_id
  )
  values (
    p_loja_id, p_data, round(p_fundo_troco, 2), round(p_esperado, 2), round(p_contado, 2),
    v_diferenca, coalesce(p_totais, '{}'::jsonb), nullif(trim(p_observacao), ''),
    v_movimento, auth.uid()
  )
  returning id into v_fechamento;

  return v_fechamento;
end;
$$;

-- ---------------------------------------------------------------------------
-- desfazer_fechamento_caixa — apaga o fechamento e o lançamento da diferença
-- juntos. Só admin da loja consegue, pela policy de delete (a função é
-- security invoker). Sem linha apagada = sem permissão, e isso vira erro em
-- vez de "não fez nada" (§6 item 15 do PROJETO_STATUS).
-- ---------------------------------------------------------------------------
create or replace function desfazer_fechamento_caixa(p_fechamento_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_movimento uuid;
begin
  delete from fechamentos_caixa
   where id = p_fechamento_id
  returning caixa_movimento_id into v_movimento;

  if not found then
    raise exception 'Só um administrador desta loja pode desfazer um fechamento de caixa.';
  end if;

  if v_movimento is not null then
    delete from caixa_movimentos where id = v_movimento;
  end if;
end;
$$;

revoke all on function fechar_caixa(uuid, date, numeric, numeric, numeric, jsonb, text, timestamptz) from public, anon;
revoke all on function desfazer_fechamento_caixa(uuid) from public, anon;
grant execute on function fechar_caixa(uuid, date, numeric, numeric, numeric, jsonb, text, timestamptz) to authenticated;
grant execute on function desfazer_fechamento_caixa(uuid) to authenticated;

-- Auditado desde o nascimento: fechar e desfazer são exatamente o tipo de
-- coisa que alguém vai querer saber quem fez.
drop trigger if exists trigger_auditoria on fechamentos_caixa;
create trigger trigger_auditoria
  after insert or update or delete on fechamentos_caixa
  for each row execute function registrar_auditoria('id');

insert into schema_versao (versao) values (58) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0059_comissoes_fechamentos.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0059: comissão paga fica registrada e congelada (item TL-46.1).
--
-- O PROBLEMA. A comissão de cada funcionário é sempre RECALCULADA a partir
-- das OS. Desde a v0.9.28 dá pra corrigir o valor de um item de OS já
-- lançado — então uma correção numa OS antiga muda, retroativamente, uma
-- comissão que já foi paga. E ninguém fica sabendo: a tela simplesmente
-- mostra outro número.
--
-- O DESENHO. Registrar um pagamento grava, junto com o valor pago, um
-- RETRATO das OS que formaram aquele número (`snapshot`). Daí em diante a
-- tela compara o recálculo de hoje com o retrato, e quando divergir MOSTRA
-- (nunca esconde) — é o sinal de que alguém editou uma OS depois do
-- pagamento. O retrato também é o que permite avisar quando uma OS de um
-- período novo já foi paga num período anterior que cruza com ele.
--
-- TRÊS DECISÕES QUE VALEM SABER:
--
-- 1. O NOME do funcionário é gravado junto, e não só o id: registro de
--    pagamento é histórico, e precisa continuar dizendo pra quem foi mesmo se
--    o cadastro mudar ou sair (mesmo motivo do `operador_nome` da auditoria,
--    migration 0053).
-- 2. NINGUÉM ALTERA um registro de pagamento (não existe policy de update,
--    declarado na matriz de RLS). Registrou errado? Um admin da loja desfaz e
--    registra de novo — e a trilha de auditoria guarda os dois.
-- 3. LER E REGISTRAR EXIGEM O MÓDULO FUNCIONÁRIOS no banco — é onde a tela de
--    Comissões mora, e a tabela `funcionarios` já exige o mesmo desde a 0056.
--    Tabela nova não tem comportamento antigo pra quebrar.
--
-- Não lança nada no Caixa, de propósito: comissão costuma sair junto do
-- salário, por Pix ou em dinheiro, e cada loja faz de um jeito. Se for pago
-- em dinheiro da gaveta, é um lançamento manual de saída, como sempre foi.
--
-- Idempotente: seguro rodar de novo.

create table if not exists comissoes_fechamentos (
  id               uuid primary key default gen_random_uuid(),
  loja_id          uuid not null references lojas(id),
  funcionario_id   uuid references funcionarios(id) on delete set null,
  funcionario_nome text not null,
  periodo_inicio   date not null,
  periodo_fim      date not null,
  percentual       numeric(5,2),
  -- o que a tela calculou no momento do pagamento (pode ser negativo: lucro
  -- negativo dá comissão negativa, e isso precisa aparecer, não sumir)
  valor_calculado  numeric(12,2) not null,
  valor_pago       numeric(12,2) not null,
  data_pagamento   date not null,
  observacao       text,
  -- [{ "ordemId", "numero", "papel": "vendedor"|"tecnico", "comissao" }]
  snapshot         jsonb not null default '[]'::jsonb,
  operador_id      uuid references operadores(id) on delete set null,
  criado_em        timestamptz not null default now(),
  constraint comissoes_fechamentos_periodo_unico unique (funcionario_id, periodo_inicio, periodo_fim),
  constraint ck_comissoes_fechamentos_valores check (
    periodo_fim >= periodo_inicio and valor_pago >= 0
  )
);

comment on table comissoes_fechamentos is
  'TL-46.1. Um pagamento de comissão por funcionário por período, com o retrato '
  'das OS que formaram o valor. A tela compara o recálculo com o retrato e avisa '
  'quando uma OS foi editada depois do pagamento. Sem update; desfazer é de admin.';

create index if not exists comissoes_fechamentos_loja_idx
  on comissoes_fechamentos (loja_id, periodo_fim desc);

alter table comissoes_fechamentos enable row level security;

drop policy if exists "comissoes_fechamentos_leitura" on comissoes_fechamentos;
drop policy if exists "comissoes_fechamentos_insercao" on comissoes_fechamentos;
drop policy if exists "comissoes_fechamentos_exclusao" on comissoes_fechamentos;

create policy "comissoes_fechamentos_leitura" on comissoes_fechamentos
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('funcionarios'))
  );

create policy "comissoes_fechamentos_insercao" on comissoes_fechamentos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('funcionarios'))
  );

create policy "comissoes_fechamentos_exclusao" on comissoes_fechamentos
  for delete to authenticated
  using (operador_e_admin_da_loja(loja_id));

drop trigger if exists trigger_auditoria on comissoes_fechamentos;
create trigger trigger_auditoria
  after insert or update or delete on comissoes_fechamentos
  for each row execute function registrar_auditoria('id');

insert into schema_versao (versao) values (59) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0060_travas_de_dado.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0060: travas que impedem dado impossível (item TR-05.1 do guia).
--
-- O PROBLEMA. O banco aceitava preço negativo, desconto maior que o item,
-- alíquota de 300%, CNPJ pela metade. A validação existia só no formulário,
-- que é a camada que dá pra contornar — e que não vale pro dado que entra por
-- importação de XML, por SQL Editor ou por uma versão velha do app numa loja
-- que não atualizou. Um `check` custa nada e não deixa o impossível existir.
--
-- A DECISÃO QUE MAIS IMPORTA AQUI: CADA TRAVA SÓ É CRIADA SE O DADO QUE JÁ
-- EXISTE DEIXAR. O guia manda conferir, antes de cada trava, se o banco real
-- já tem linha que a violaria — e o que fazer com esse dado é conversa com a
-- dona do sistema, não decisão de migration. Só que este banco é de empresas
-- diferentes, e nenhuma consulta daqui alcança o de verdade. Então a
-- migration faz a conferência sozinha, trava por trava:
--
--   • nenhuma linha fora da regra → a trava é criada;
--   • alguma linha fora da regra → a trava NÃO é criada, nada é alterado, e
--     a migration avisa qual e quantas linhas (raise notice), e mostra tudo
--     numa tabelinha no fim — é o que aparece no SQL Editor depois do Run.
--
-- Ou seja: rodar esta migration NUNCA falha por causa do dado de uma loja, e
-- NUNCA mexe em dado nenhum. O pior caso é "essa trava ficou pra depois".
-- Rodar de novo depois de corrigir o dado cria o que faltou (é idempotente).
--
-- AS DUAS REGRAS QUE O GUIA PEDIA E AQUI SAÍRAM DIFERENTES, DE PROPÓSITO:
--
--   1. Valor de conta a pagar/receber é ">= 0", não "> 0". Uma OS de garantia
--      (retorno, serviço sem cobrança) tem total zero; faturada como "a
--      receber depois", ela cria uma conta a receber de valor zero. Com "> 0",
--      faturar essa OS passaria a dar erro — e isso não dá pra descartar
--      daqui. Negativo, que é o que importa barrar, continua barrado.
--      (`caixa_movimentos.valor >= 0` já existe desde a 0006.)
--
--   2. Data de fechamento da OS pode ser até UM DIA antes da abertura, não
--      "maior ou igual". A abertura é gravada com o relógio do servidor e o
--      faturamento com o relógio do computador da loja; um Windows atrasado
--      alguns minutos, faturando logo depois de abrir, bateria na trava. O que
--      se quer barrar é o absurdo (fechar anos antes de abrir), não o relógio.
--
-- E UMA QUE EXIGIU CUIDADO: CNPJ. Desde julho de 2026 a Receita emite CNPJ
-- ALFANUMÉRICO (letras nas 12 primeiras posições). Por isso a trava conta
-- letras e números, e não só dígitos — uma regra de "14 dígitos" recusaria o
-- CNPJ de toda empresa aberta de julho pra cá.
--
-- Os nomes seguem `ck_<tabela>_<regra>` porque a tela traduz cada um numa
-- frase em português (src/lib/errors.ts). Nome novo aqui = frase nova lá.

-- A conferência "só crie se o dado deixar". Função temporária (pg_temp): some
-- sozinha no fim da sessão, não fica no banco nem pode ser chamada pela API.
create or replace function pg_temp.criar_trava(p_tabela text, p_nome text, p_regra text)
returns text
language plpgsql
as $$
declare
  v_fora bigint;
begin
  if exists (
    select 1 from pg_constraint c
      join pg_class t on t.oid = c.conrelid
     where t.relname = p_tabela and c.conname = p_nome
  ) then
    return 'já existia';
  end if;

  -- Linha em que a regra dá FALSO. Regra que dá nulo (coluna vazia) passa,
  -- que é exatamente como o `check` do Postgres trata.
  execute format('select count(*) from %I where (%s) is false', p_tabela, p_regra) into v_fora;

  if v_fora > 0 then
    raise notice 'trava % NÃO criada: % linha(s) de % estão fora da regra (%). Nada foi alterado.',
      p_nome, v_fora, p_tabela, p_regra;
    return format('NÃO criada — %s linha(s) fora da regra', v_fora);
  end if;

  execute format('alter table %I add constraint %I check (%s)', p_tabela, p_nome, p_regra);
  return 'criada';
end;
$$;

-- (o `client_min_messages` só cala o aviso técnico "table does not exist,
-- skipping" da primeira rodada; os avisos de "NÃO criada" vêm depois e aparecem)
set client_min_messages = warning;
drop table if exists pg_temp.travas_resultado;
create temp table travas_resultado (tabela text, trava text, regra text, resultado text);
reset client_min_messages;

insert into travas_resultado (tabela, trava, regra, resultado)
select t.tabela, t.trava, t.regra, pg_temp.criar_trava(t.tabela, t.trava, t.regra)
from (values
  -- item de OS: preço e desconto nunca negativos, e o desconto nunca maior
  -- que a própria linha (uma linha negativa derruba a nota — §6 item 60)
  ('ordens_servico_itens', 'ck_ordens_servico_itens_preco',      'preco_unitario >= 0'),
  -- (o `greatest` é pra esta não disparar junto com a de preço quando o preço
  -- é que está negativo — a mensagem na tela tem que apontar o campo certo)
  ('ordens_servico_itens', 'ck_ordens_servico_itens_desconto',   'desconto >= 0 and desconto <= greatest(quantidade * preco_unitario, 0)'),
  -- catálogo
  ('pecas',    'ck_pecas_preco_custo',      'preco_custo >= 0'),
  ('pecas',    'ck_pecas_preco_venda',      'preco_venda >= 0'),
  ('pecas',    'ck_pecas_prazo_garantia',   'prazo_garantia_dias >= 0'),
  ('pecas',    'ck_pecas_aliquota_icms',    'aliquota_icms between 0 and 100'),
  ('servicos', 'ck_servicos_preco_padrao',  'preco_padrao >= 0'),
  ('servicos', 'ck_servicos_custo',         'custo >= 0'),
  -- dinheiro a pagar/receber (>= 0: ver o item 1 do cabeçalho)
  ('contas_pagar',   'ck_contas_pagar_valor',   'valor >= 0'),
  ('contas_receber', 'ck_contas_receber_valor', 'valor >= 0'),
  -- pedido de compra
  ('pedidos_compra_itens', 'ck_pedidos_compra_itens_preco',    'preco_unitario >= 0'),
  ('pedidos_compra_itens', 'ck_pedidos_compra_itens_recebida', 'quantidade_recebida >= 0'),
  -- datas da OS (tolerância de um dia: ver o item 2 do cabeçalho)
  ('ordens_servico', 'ck_ordens_servico_datas', 'data_fechamento is null or data_fechamento >= data_abertura - interval ''1 day'''),
  -- configurações
  ('configuracoes_juros_parcelas', 'ck_juros_percentual', 'juros_percentual between 0 and 100'),
  -- ISS é limitado a 5% por lei; a folga até 10 é proposital
  ('configuracoes_fiscais_loja', 'ck_config_fiscal_aliquota_iss', 'aliquota_iss between 0 and 10'),
  ('configuracoes_fiscais_loja', 'ck_config_fiscal_cnpj',
     'cnpj is null or btrim(cnpj) = '''' or length(regexp_replace(upper(cnpj), ''[^0-9A-Z]'', '''', ''g'')) = 14'),
  -- cliente pessoa jurídica: CNPJ inteiro ou nenhum — nunca pela metade, que
  -- faz a SEFAZ recusar a nota inteira
  ('clientes', 'ck_clientes_cnpj_juridica',
     'tipo_pessoa is distinct from ''juridica'' or cpf_cnpj is null or btrim(cpf_cnpj) = '''' or length(regexp_replace(upper(cpf_cnpj), ''[^0-9A-Z]'', '''', ''g'')) = 14')
) as t(tabela, trava, regra);

insert into schema_versao (versao) values (60) on conflict do nothing;

-- O que aparece no SQL Editor depois do Run: uma linha por trava, com o
-- resultado. Se alguma disser "NÃO criada", o dado dela precisa ser olhado —
-- e é pra mandar o print, não pra forçar.
select tabela, trava, resultado from travas_resultado order by (resultado like 'NÃO%') desc, tabela, trava;


-- -------------------------------------------------------------------
-- 0061_contas_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0061: Contas a Pagar e Contas a Receber só pra quem tem o
-- módulo — o segundo lote da etapa 2 do TR-04.1 (o primeiro foi o RH, na
-- 0056).
--
-- O problema. A TELA escondia as duas listas de quem não tem a permissão;
-- a RLS só exigia acesso à loja. Então um balconista com permissão só de
-- Caixa, usando a chave que está no computador dele, podia pedir pela API a
-- lista inteira do que a loja deve (fornecedor, aluguel, valor, vencimento)
-- e de quem deve pra loja (cliente, valor) — e também criar, pagar ou
-- apagar conta. É a diferença entre esconder e proteger (§6 item 1).
--
-- O que NÃO pode quebrar junto — e foi por isso que o desenho levou mais
-- tempo que a policy. Conferido tela por tela antes de escrever:
--
--   • FATURAR UMA OS "A RECEBER DEPOIS" (módulo Ordens de Serviço) cria a
--     conta a receber. Quem fatura OS pode não ter o módulo Contas a
--     Receber — e faturar não pode parar de funcionar por isso. Então quem
--     tem Ordens de Serviço pode INSERIR, mas só uma conta amarrada a uma OS
--     desta mesma loja: é exatamente o caminho do faturamento, e nada além.
--     Uma cobrança avulsa (sem OS) continua sendo só do módulo.
--     O insert do faturamento não pede a linha de volta (`returning`) — e
--     isso importa: com `returning`, a policy de LEITURA também teria de
--     deixar, e quem só fatura não lê a lista (lição da 0058).
--
--   • A ABA COMISSÕES (módulo Funcionários) lê as contas a receber pra
--     avisar "esta comissão vem de OS que o cliente ainda não pagou". Então
--     quem tem Funcionários também LÊ. Só lê: não cria, não recebe.
--     Janela menor (uma view só com "OS pendente sim/não", como a da 0056)
--     foi considerada e deixada pra quando `ordens_servico` for fechada: hoje
--     a lista de OS, com cliente e valor, continua aberta a qualquer um
--     logado, então a view não esconderia nada que já não esteja à vista.
--
--   • O INÍCIO lê Contas a Pagar pro cartão "Contas a pagar vencendo" e pro
--     calendário. Decisão dela (26/09/2026): quem não tem o módulo NÃO vê —
--     o programa passa a mostrar "—" no cartão, com a explicação, em vez de
--     um R$ 0,00 que parece verdade. Isso é do lado do app; aqui não há
--     exceção nenhuma pro Início.
--
--   • PAGAR / RECEBER lançam no Caixa. Isso continua funcionando porque
--     `caixa_movimentos` ainda não foi fechada. QUANDO FOR (próximo lote),
--     quem tem Contas a Pagar e Contas a Receber precisa continuar podendo
--     lançar ali — anotado aqui pra não virar surpresa.
--
-- Os quatro comandos em policies separadas, pelo mesmo motivo da 0056: uma
-- `for all` sobrevivente daria `select` a quem a policy nova quer barrar, e
-- comando sem policy filtra a zero linhas sem erro nenhum (§6 item 15).
--
-- O `(select ...)` em volta da função faz o planejador avaliá-la uma vez por
-- consulta, não por linha (cabeçalho da 0054). O índice em `loja_id`, que a
-- outra metade da policy usa, já existe nas duas tabelas (0032 e 0036).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. Contas a Pagar: só o módulo, nos quatro comandos
-- ===================================================================

drop policy if exists "contas_pagar_acesso_autenticados" on contas_pagar;
drop policy if exists "contas_pagar_acesso_por_loja" on contas_pagar;
drop policy if exists "contas_pagar_leitura" on contas_pagar;
drop policy if exists "contas_pagar_insercao" on contas_pagar;
drop policy if exists "contas_pagar_alteracao" on contas_pagar;
drop policy if exists "contas_pagar_exclusao" on contas_pagar;

create policy "contas_pagar_leitura" on contas_pagar
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_pagar'))
  );

create policy "contas_pagar_insercao" on contas_pagar
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_pagar'))
  );

create policy "contas_pagar_alteracao" on contas_pagar
  for update to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_pagar'))
  )
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_pagar'))
  );

create policy "contas_pagar_exclusao" on contas_pagar
  for delete to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_pagar'))
  );

-- ===================================================================
-- 2. Contas a Receber: o módulo, mais as duas portas estreitas
-- ===================================================================

drop policy if exists "contas_receber_acesso_por_loja" on contas_receber;
drop policy if exists "contas_receber_leitura" on contas_receber;
drop policy if exists "contas_receber_insercao" on contas_receber;
drop policy if exists "contas_receber_alteracao" on contas_receber;
drop policy if exists "contas_receber_exclusao" on contas_receber;

-- Lê: o módulo, ou Funcionários (a aba Comissões).
create policy "contas_receber_leitura" on contas_receber
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('contas_receber'))
      or (select operador_tem_permissao('funcionarios'))
    )
  );

-- Cria: o módulo; ou Ordens de Serviço, e aí SÓ amarrada a uma OS desta
-- mesma loja (o faturamento "a receber depois"). O `exists` consulta
-- `ordens_servico` com os direitos de quem pede — quem fatura enxerga a OS
-- que está faturando.
create policy "contas_receber_insercao" on contas_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('contas_receber'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and ordem_servico_id is not null
        and exists (
          select 1 from ordens_servico o
           where o.id = contas_receber.ordem_servico_id
             and o.loja_id = contas_receber.loja_id
        )
      )
    )
  );

-- Recebe (marca como recebido): só o módulo.
create policy "contas_receber_alteracao" on contas_receber
  for update to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_receber'))
  )
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_receber'))
  );

-- Apaga: só o módulo. (Hoje nenhuma tela apaga conta a receber; a policy
-- existe pra que o comando não fique sem dono — §6 item 15.)
create policy "contas_receber_exclusao" on contas_receber
  for delete to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('contas_receber'))
  );

insert into schema_versao (versao) values (61) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0062_caixa_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0062: os lançamentos do Caixa só pra quem tem o módulo — o
-- terceiro lote da etapa 2 do TR-04.1 (0056 foi o RH, 0061 as contas).
--
-- O problema. `caixa_movimentos` é o dinheiro da loja: cada venda, cada
-- saída, a quebra de caixa do fechamento. A TELA do Caixa só abre pra quem
-- tem a permissão; a RLS só exigia acesso à loja. Então qualquer operador
-- logado, com a chave que está no computador dele, podia pedir a lista
-- inteira pela API — e também lançar, editar e apagar.
--
-- O que NÃO pode quebrar — mapeado tela por tela em 26/09/2026. O Caixa é a
-- tabela mais "atravessada" até aqui: quatro outros módulos gravam ou leem
-- nele, e cada um ganha uma porta ESTREITA, do tamanho do que faz:
--
--   • RELAÇÕES (os gráficos de vendas, custos e lucro) LÊ tudo. Decisão
--     dela (26/09/2026): quem recebe o relatório do dinheiro recebe pra ver
--     esses números. Só lê.
--
--   • ORDENS DE SERVIÇO: faturar "recebido agora" LANÇA a entrada da OS; e a
--     emissão da NFC-e (rateio do pagamento) e o documento de garantia (a
--     forma de pagamento) LEEM os lançamentos da OS. Então quem tem OS lê só
--     os lançamentos ligados a uma OS — os mesmos valores e formas que a
--     lista de OS já mostra — e lança só entrada amarrada a uma OS da mesma
--     loja. Nunca vê aluguel, sangria nem quebra de caixa.
--
--   • CONTAS A PAGAR: pagar LANÇA a saída; "desfazer pagamento" APAGA essa
--     saída. Quem tem o módulo lança saída sem OS, e lê/apaga só o
--     lançamento que está ligado a uma conta a pagar.
--
--   • CONTAS A RECEBER: receber LANÇA a entrada. Quem tem o módulo lança
--     entrada (se ligada a uma OS, da mesma loja) e lê só o lançamento
--     ligado a uma conta a receber.
--
-- O INÍCIO não ganha exceção nenhuma (decisão dela): os cartões Vendas,
-- Custos, Lucro e Ticket médio mostram "—" pra quem não tem Caixa nem
-- Relações. Isso é do lado do app.
--
-- Duas mudanças no app vieram junto, e sem elas as portas acima não
-- bastariam — as duas por causa da mesma regra do Postgres: um comando que
-- pede a linha de volta (`returning`) ou que filtra por coluna passa também
-- pela policy de LEITURA.
--   1. Lançar no Caixa não pede mais a linha de volta: o programa gera o id
--      antes de gravar. Senão quem só paga conta seria barrado ao lançar a
--      saída, porque ainda não "enxerga" a linha que acabou de criar (ela só
--      fica ligada à conta no passo seguinte).
--   2. "Desfazer pagamento" apaga o lançamento ANTES de desligá-lo da conta
--      (a chave estrangeira desliga sozinha, `on delete set null`). Na ordem
--      antiga, a conta era desligada primeiro — e aí quem só tem Contas a
--      Pagar perdia de vista o lançamento e o `delete` apagava zero linhas,
--      em silêncio, deixando uma saída órfã no Caixa (§6 item 15).
--
-- ⚠️ ORDEM AO SUBIR — AO CONTRÁRIO DO DE SEMPRE: a versão do programa que
-- traz essas duas mudanças (0.9.43) chega nos computadores ANTES desta
-- migration rodar. A versão nova funciona com o banco antigo; o contrário
-- não: com esta migration rodada e a v0.9.42 ainda instalada, quem não tem o
-- Caixa e paga ou recebe uma conta leva erro de permissão, e "desfazer
-- pagamento" deixa a saída órfã. (Admin não é afetado — tem todos os
-- módulos.) Entre uma coisa e outra, a faixa "banco desatualizado" aparece;
-- é aviso, nada quebra.
--
-- A linha abaixo foi acrescentada depois (migration 0063): é ela que faz o
-- botão "Atualizar o banco de todas as empresas" esperar os computadores que
-- ainda estão numa versão mais antiga — o que em 26/09/2026 foi conferido à
-- mão. Ela só muda o comportamento do botão; o SQL desta migration é o mesmo.
-- versao-minima-do-programa: 0.9.43
--
-- O fechamento de caixa (0058) continua igual: `fechar_caixa()` já exige o
-- módulo Caixa, e `desfazer_fechamento_caixa()` é de admin.
--
-- Os quatro comandos em policies separadas, pelo motivo de sempre (0056):
-- uma `for all` sobrevivente reabriria o que a nova fecha, e comando sem
-- policy filtra a zero linhas sem erro nenhum.
--
-- Idempotente: seguro rodar de novo.

-- As portas de Contas a Pagar e a Receber perguntam "este lançamento é o de
-- uma conta?", procurando pela coluna de ligação. Sem índice, cada pergunta
-- varreria a tabela de contas inteira.
create index if not exists contas_pagar_caixa_movimento_idx
  on contas_pagar (caixa_movimento_id);
create index if not exists contas_receber_caixa_movimento_idx
  on contas_receber (caixa_movimento_id);

-- A pergunta mora numa função, e não num `exists` escrito dentro da policy,
-- por DESEMPENHO — medido, não suposto. Com o `exists` direto, o planejador
-- somava o custo da RLS das contas em cada linha do Caixa, estimava a lista
-- 30 vezes mais cara, passava do limite do JIT e gastava ~16 ms compilando
-- a consulta a cada abertura da tela (20 mil lançamentos: 76 → 110 ms, pra
-- quem TEM o Caixa, que nem usa essa porta). Com a função: 76 → 78 ms.
--
-- `security definer` pelo motivo de sempre (§6 item 13) — e por isso ela
-- mesma confere que a conta é DA MESMA LOJA do lançamento, o que o `exists`
-- herdava da RLS das contas. Devolve só sim/não, nunca a conta.
create or replace function caixa_movimento_de_conta_pagar(movimento_id uuid, loja uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from contas_pagar
     where caixa_movimento_id = movimento_id
       and loja_id = loja
  );
$$;

create or replace function caixa_movimento_de_conta_receber(movimento_id uuid, loja uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from contas_receber
     where caixa_movimento_id = movimento_id
       and loja_id = loja
  );
$$;

-- Sem os revokes, `security definer` + a permissão padrão do Postgres
-- deixariam quem não está logado perguntar (mesma tranca da 0057).
revoke all on function caixa_movimento_de_conta_pagar(uuid, uuid) from public, anon;
revoke all on function caixa_movimento_de_conta_receber(uuid, uuid) from public, anon;
grant execute on function caixa_movimento_de_conta_pagar(uuid, uuid) to authenticated;
grant execute on function caixa_movimento_de_conta_receber(uuid, uuid) to authenticated;

drop policy if exists "caixa_movimentos_acesso_temporario" on caixa_movimentos;
drop policy if exists "caixa_movimentos_acesso_autenticados" on caixa_movimentos;
drop policy if exists "caixa_movimentos_acesso_por_loja" on caixa_movimentos;
drop policy if exists "caixa_movimentos_leitura" on caixa_movimentos;
drop policy if exists "caixa_movimentos_insercao" on caixa_movimentos;
drop policy if exists "caixa_movimentos_alteracao" on caixa_movimentos;
drop policy if exists "caixa_movimentos_exclusao" on caixa_movimentos;

-- Lê: Caixa ou Relações (tudo); OS (só o que é de OS); Contas a Pagar e a
-- Receber (só o lançamento ligado a uma conta delas).
create policy "caixa_movimentos_leitura" on caixa_movimentos
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('relatorios'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and ordem_servico_id is not null
      )
      or (
        (select operador_tem_permissao('contas_pagar'))
        and caixa_movimento_de_conta_pagar(id, loja_id)
      )
      or (
        (select operador_tem_permissao('contas_receber'))
        and caixa_movimento_de_conta_receber(id, loja_id)
      )
    )
  );

-- Lança: Caixa (qualquer lançamento); OS (entrada de uma OS da mesma loja);
-- Contas a Pagar (saída sem OS); Contas a Receber (entrada — se de uma OS,
-- da mesma loja).
create policy "caixa_movimentos_insercao" on caixa_movimentos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and tipo = 'entrada'
        and ordem_servico_id is not null
        and exists (
          select 1 from ordens_servico o
           where o.id = caixa_movimentos.ordem_servico_id
             and o.loja_id = caixa_movimentos.loja_id
        )
      )
      or (
        (select operador_tem_permissao('contas_pagar'))
        and tipo = 'saida'
        and ordem_servico_id is null
      )
      or (
        (select operador_tem_permissao('contas_receber'))
        and tipo = 'entrada'
        and (
          ordem_servico_id is null
          or exists (
            select 1 from ordens_servico o
             where o.id = caixa_movimentos.ordem_servico_id
               and o.loja_id = caixa_movimentos.loja_id
          )
        )
      )
    )
  );

-- Edita (hoje: categorizar lançamentos em lote): só o Caixa.
create policy "caixa_movimentos_alteracao" on caixa_movimentos
  for update to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('caixa'))
  )
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('caixa'))
  );

-- Apaga: o Caixa; e Contas a Pagar, só a saída que ainda está ligada a uma
-- conta dela (o "desfazer pagamento").
create policy "caixa_movimentos_exclusao" on caixa_movimentos
  for delete to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('contas_pagar'))
        and caixa_movimento_de_conta_pagar(id, loja_id)
      )
    )
  );

insert into schema_versao (versao) values (62) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0063_computadores.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0063: cada computador diz ao banco em que versão está.
--
-- O problema. Até aqui, "em que versão está cada computador da loja?" não
-- tinha resposta. O programa se atualiza sozinho, mas só quando é fechado e
-- aberto de novo — e um computador que ficou ligado três dias, ou um notebook
-- que só abre de vez em quando, fica pra trás sem ninguém saber. Isso já
-- pesou uma vez: a migration 0062 quebraria a v0.9.42 pra quem paga conta sem
-- ter o Caixa, e a única saída foi conferir À MÃO que não havia operador
-- daquele perfil na loja. Com lojas de outras empresas, conferir à mão deixa
-- de ser possível.
--
-- Como fica:
--   • cada computador ganha uma identidade própria, criada por ele mesmo na
--     primeira vez que abre (um arquivo `computador.json` na pasta de dados
--     do app) — é o `id` desta tabela;
--   • a cada login, o programa grava aqui a versão dele, o canal de
--     atualização, o sistema operacional, a loja e quem entrou — pela função
--     `registrar_computador()`, nunca direto na tabela;
--   • o admin vê a lista em Configurações → "Computadores desta empresa",
--     dá um apelido pra cada um ("Balcão", "Notebook da Carol") e pode
--     "esquecer" um computador que não existe mais;
--   • o botão "Atualizar o banco de todas as empresas" lê esta tabela antes
--     de aplicar uma migration que exige uma versão mínima do programa, e
--     espera os computadores atrasados (ver scripts/atualizar-bancos.mjs).
--
-- O que esta tabela NÃO guarda, de propósito: nada de negócio — nenhum
-- valor, nenhum cliente, nenhuma OS. É o carimbo "este computador, nesta
-- versão, foi visto em tal dia". O nome da máquina é o nome que o Windows dá
-- a ela (ex: "DESKTOP-7GH2K1"), que já aparece na rede da loja.
--
-- Limite conhecido, aceito: um operador logado que descubra o `id` de outro
-- computador consegue gravar por cima da linha dele. O `id` é um UUID
-- aleatório que só o admin enxerga, e o estrago possível é mentir a versão de
-- um computador — nenhum dado da loja fica exposto por isso.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A tabela
-- ===================================================================

create table if not exists computadores (
  id              uuid primary key,
  nome_maquina    text not null default '',
  apelido         text,
  versao_app      text not null,
  canal           text not null default 'normal',
  sistema         text,
  loja_id         uuid references lojas(id) on delete set null,
  operador_id     uuid references operadores(id) on delete set null,
  primeiro_acesso timestamptz not null default now(),
  visto_em        timestamptz not null default now()
);

comment on table computadores is
  'Um computador por linha, com a versão do programa em que ele estava da '
  'última vez que alguém entrou nele. Gravado só por registrar_computador(). '
  'Lido pelo admin (Configurações) e pelo botão de atualizar os bancos, que '
  'espera os computadores atrasados antes de uma migration que exige versão '
  'mínima.';

-- As travas moram em blocos `do` pra rodar de novo sem erro de "já existe".
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ck_computadores_versao') then
    -- Só "números.números.números": é o que deixa comparar versão no banco
    -- (`string_to_array(versao_app, '.')::int[]`) sem um texto qualquer
    -- estourar a consulta do botão de atualizar os bancos.
    alter table computadores add constraint ck_computadores_versao
      check (versao_app ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ck_computadores_canal') then
    alter table computadores add constraint ck_computadores_canal
      check (canal in ('normal', 'teste'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ck_computadores_tamanhos') then
    -- Quem grava aqui é qualquer operador logado (pela função). Sem limite de
    -- tamanho, dava pra encher a tabela com um texto de megabytes.
    alter table computadores add constraint ck_computadores_tamanhos
      check (char_length(nome_maquina) <= 100
             and (apelido is null or char_length(apelido) <= 60)
             and (sistema is null or char_length(sistema) <= 200));
  end if;
end;
$$;

create index if not exists computadores_visto_em_idx on computadores (visto_em desc);

alter table computadores enable row level security;

-- ===================================================================
-- 2. Quem enxerga e quem esquece: o admin da loja em que o computador
--    foi visto por último
-- ===================================================================
-- Computador sem loja (a loja foi excluída, ou ele nunca chegou a entrar
-- numa) fica visível pra qualquer admin — senão viraria uma linha que
-- ninguém consegue ver nem apagar, o beco do §6 item 23.
--
-- INSERT e UPDATE não têm policy, de propósito: gravar é só por
-- registrar_computador() e trocar o apelido é só por
-- definir_apelido_computador(). Os dois estão declarados como lacuna em
-- supabase/testes-rls/lacunas-de-proposito.csv.

drop policy if exists computadores_select on computadores;
create policy computadores_select on computadores
  for select to authenticated
  using (
    operador_e_admin_da_loja(loja_id)
    or (loja_id is null and operador_atual_e_admin_de_alguma_loja())
  );

drop policy if exists computadores_delete on computadores;
create policy computadores_delete on computadores
  for delete to authenticated
  using (
    operador_e_admin_da_loja(loja_id)
    or (loja_id is null and operador_atual_e_admin_de_alguma_loja())
  );

-- ===================================================================
-- 3. Registrar: qualquer operador logado, sobre o computador em que está
-- ===================================================================
-- Chamado pelo programa logo depois do login. `security definer` porque o
-- balconista precisa gravar a linha do computador dele sem poder LER a
-- tabela (a lista de computadores é assunto de admin).
--
-- O apelido e o primeiro acesso nunca são tocados aqui: o apelido é do admin,
-- e o primeiro acesso é o que diz há quanto tempo aquele computador existe.

create or replace function registrar_computador(
  p_id           uuid,
  p_nome_maquina text,
  p_versao       text,
  p_canal        text,
  p_sistema      text,
  p_loja_id      uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
     or not exists (select 1 from operadores where id = auth.uid() and ativo) then
    raise exception 'Só um operador ativo, logado, registra o computador.'
      using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'O computador precisa de uma identidade.' using errcode = '22023';
  end if;
  if p_loja_id is not null and not operador_tem_acesso_loja(p_loja_id) then
    raise exception 'Você não tem acesso a esta loja.' using errcode = '42501';
  end if;

  insert into computadores as c
    (id, nome_maquina, versao_app, canal, sistema, loja_id, operador_id, visto_em)
  values
    (p_id,
     left(coalesce(btrim(p_nome_maquina), ''), 100),
     btrim(p_versao),
     coalesce(p_canal, 'normal'),
     left(nullif(btrim(p_sistema), ''), 200),
     p_loja_id,
     auth.uid(),
     now())
  on conflict (id) do update
    set nome_maquina = excluded.nome_maquina,
        versao_app   = excluded.versao_app,
        canal        = excluded.canal,
        sistema      = excluded.sistema,
        loja_id      = excluded.loja_id,
        operador_id  = excluded.operador_id,
        visto_em     = now();
end;
$$;

comment on function registrar_computador(uuid, text, text, text, text, uuid) is
  'Grava (ou atualiza) a linha deste computador: versão, canal, sistema, '
  'loja e quem entrou. Chamado pelo programa a cada login. Não devolve nada.';

-- ===================================================================
-- 4. Apelido: só quem enxerga o computador
-- ===================================================================

create or replace function definir_apelido_computador(p_id uuid, p_apelido text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loja uuid;
begin
  select loja_id into v_loja from computadores where id = p_id;
  if not found then
    raise exception 'Computador não encontrado.' using errcode = '22023';
  end if;
  if not (operador_e_admin_da_loja(v_loja)
          or (v_loja is null and operador_atual_e_admin_de_alguma_loja())) then
    raise exception 'Só um administrador da loja dá nome aos computadores.'
      using errcode = '42501';
  end if;

  update computadores
     set apelido = left(nullif(btrim(p_apelido), ''), 60)
   where id = p_id;
end;
$$;

comment on function definir_apelido_computador(uuid, text) is
  'Dá (ou tira, com texto em branco) o apelido de um computador. Só admin da '
  'loja em que ele foi visto por último.';

-- As duas funções são `security definer`. Sem estes revokes, o Postgres dá
-- EXECUTE a PUBLIC e o Supabase dá ao `anon` — e quem não está logado
-- conseguiria ao menos chamar (a própria função recusaria, mas a porta não
-- precisa existir).
revoke all on function registrar_computador(uuid, text, text, text, text, uuid) from public, anon;
revoke all on function definir_apelido_computador(uuid, text) from public, anon;
grant execute on function registrar_computador(uuid, text, text, text, text, uuid) to authenticated;
grant execute on function definir_apelido_computador(uuid, text) to authenticated;

-- Sem auditoria, de propósito: esta linha muda a CADA login, e a trilha
-- ficaria cheia de "atualizou computador" escondendo o que importa.

insert into schema_versao (versao) values (63) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0064_venda_balcao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0064: venda de balcão (item FN-09 do guia de melhorias).
--
-- O problema. Tudo passava por ordem de serviço, e uma OS exige cliente e
-- nasce "em andamento". Vender um pneu, uma bateria ou um par de palhetas pra
-- quem não vai deixar o carro obrigava a abrir uma OS de mentira (poluindo a
-- lista de OS e o ticket médio), lançar direto no caixa (sem baixar estoque e
-- sem NFC-e) ou não registrar.
--
-- O caminho escolhido NÃO é um módulo de PDV à parte: a venda de balcão é uma
-- ordem de serviço marcada com `tipo = 'venda_balcao'`. Assim, baixa de
-- estoque, caixa, contas a receber, NFC-e, garantia e comissão continuam
-- funcionando exatamente como já funcionam — nada disso foi reescrito. O que
-- muda é só o que a tela faz com a marca: a venda tem uma tela própria, curta,
-- e aparece separada das OS na lista e fora do ticket médio.
--
-- Duas decisões que valem saber:
--
--   • O NÚMERO é o mesmo contador das OS (o gatilho da migration 0037 não
--     muda). Uma venda pode ser a "Venda 17" entre a "OS 16" e a "OS 18".
--     A alternativa — um contador próprio — deixaria dois documentos com o
--     mesmo número na mesma loja ("OS 3" e "Venda 3"), e esse número aparece
--     sozinho em lugares que não dizem o tipo (movimentação de estoque,
--     referência de nota, conversa com a contabilidade). Número único vale
--     mais que número sem pulo.
--
--   • Cliente que não se identifica vira o cliente fixo "Consumidor" (decisão
--     dela, 26/09/2026, entre "Consumidor fixo" e "cliente opcional"). Tornar
--     `cliente_id` opcional mexeria em umas 20 telas e quebraria os
--     computadores ainda na versão anterior ao abrir uma venda sem cliente.
--     Com o Consumidor, a regra em uso não muda. O programa esconde esse
--     cliente do cadastro e das listas de escolha, e NUNCA manda documento
--     dele na NFC-e — mesmo que alguém grave um CPF nele pela API.
--
-- Rodar antes ou depois da versão nova do programa: tanto faz pra quem já
-- está usando. A versão anterior continua funcionando (só mostra a venda como
-- se fosse uma OS); a versão nova sem esta migration funciona em tudo, menos
-- em registrar uma venda de balcão (e a faixa de "banco desatualizado" avisa).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A marca: OS ou venda de balcão
-- ===================================================================

alter table ordens_servico
  add column if not exists tipo text not null default 'os';

alter table ordens_servico drop constraint if exists ck_ordens_servico_tipo;
alter table ordens_servico
  add constraint ck_ordens_servico_tipo check (tipo in ('os', 'venda_balcao'));

comment on column ordens_servico.tipo is
  '''os'' = ordem de serviço de sempre; ''venda_balcao'' = venda de peça no '
  'balcão, sem veículo, que nasce concluída e é faturada na mesma tela. As '
  'duas usam o mesmo contador de número por loja.';

-- ===================================================================
-- 2. O cliente "Consumidor"
-- ===================================================================
-- UUID fixo, no mesmo espírito da "Loja 1" (migration 0031): é assim que o
-- programa sabe qual é ele sem precisar procurar pelo nome. `clientes` é
-- compartilhada entre as lojas da empresa, então é um Consumidor só.

insert into clientes (id, nome, tipo_pessoa)
values ('00000000-0000-0000-0000-00000000c000', 'Consumidor', 'fisica')
on conflict (id) do nothing;

insert into schema_versao (versao) values (64) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0065_orcamento.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0065: o orçamento como etapa da ordem de serviço (tarefa #379).
--
-- O problema. Hoje a loja passa o preço pro cliente "de cabeça" ou abre uma
-- OS só pra mostrar o valor. Se o cliente não volta, fica uma OS de mentira
-- na lista, ocupando um número e — pior — com as peças já baixadas do
-- estoque. Não dá pra saber quantos orçamentos foram feitos nem por que
-- foram recusados.
--
-- O caminho escolhido NÃO é uma tabela de orçamentos à parte: o orçamento é
-- uma ordem de serviço num estado anterior, `status = 'orcamento'`. Quando o
-- cliente aprova, a MESMA linha vira OS (`em_andamento`), com os mesmos
-- itens; quando recusa, vira `recusado` e fica guardada pra consulta. Assim
-- o orçamento aproveita a tela, a impressão e o WhatsApp da OS, sem copiar
-- item de um lado pro outro.
--
-- Três decisões que valem saber:
--
--   • O NÚMERO DA OS só nasce na aprovação. Orçamento tem `numero` vazio e um
--     contador próprio por loja, `numero_orcamento` ("Orçamento 45"). Na
--     aprovação, o gatilho dá o PRÓXIMO número de OS, sem buraco: a "OS 17"
--     continua vindo depois da "OS 16" mesmo que dez orçamentos tenham sido
--     recusados no meio. É o contrário da venda de balcão (0064), que divide
--     o contador com a OS — lá o documento já é uma venda; aqui, um
--     orçamento recusado nunca foi documento nenhum, e um número de OS que
--     pula faz a contabilidade perguntar "cadê a OS 12?".
--
--   • A trava `ck_ordens_servico_numero_orcamento` amarra os dois: `numero`
--     vazio SE E SÓ SE for orçamento ou recusado. Daí sai de graça que uma OS
--     numerada nunca volta a ser orçamento (o número não some), e que nenhuma
--     OS fica sem número.
--
--   • Dois aprovando ao mesmo tempo, na mesma loja, não podem pegar o mesmo
--     número. O gatilho pega uma tranca por loja (`pg_advisory_xact_lock`)
--     antes de procurar o maior número, e solta no fim da transação. A
--     criação de OS comum passa pela mesma tranca — senão uma OS nova e uma
--     aprovação ainda se cruzariam. Antes, quem se cruzava levava erro do
--     índice único; agora espera a vez.
--
-- O estoque NÃO é assunto do banco aqui: quem deixa de baixar peça no
-- orçamento e baixa só na aprovação é o programa (src/lib/ordensServico.ts).
--
-- ⚠️ ORDEM AO SUBIR. A versão anterior do programa não conhece orçamento:
-- ela continua criando OS normalmente com esta migration rodada (o padrão
-- do status não muda), mas se abrir um orçamento criado pela versão nova
-- mostra "OS null" e, ao lançar peça nele, baixa estoque. Por isso a linha
-- abaixo faz o botão "Atualizar o banco de todas as empresas" esperar os
-- computadores chegarem na versão que conhece orçamento.
-- versao-minima-do-programa: 0.9.52
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. Os dois estados novos
-- ===================================================================
-- O padrão continua 'em_andamento': quem não diz o status (a versão
-- anterior) continua criando OS.

alter table ordens_servico drop constraint if exists ordens_servico_status_check;
alter table ordens_servico add constraint ordens_servico_status_check
  check (status in ('orcamento', 'em_andamento', 'concluida', 'faturada', 'recusado'));

alter table ordens_servico alter column status set default 'em_andamento';

-- ===================================================================
-- 2. O número da OS pode ficar vazio (só no orçamento)
-- ===================================================================

alter table ordens_servico alter column numero drop not null;

-- ===================================================================
-- 3. As colunas do orçamento (todas opcionais: a OS de sempre não usa)
-- ===================================================================

alter table ordens_servico add column if not exists numero_orcamento integer;
alter table ordens_servico add column if not exists validade date;
alter table ordens_servico add column if not exists aprovado_por text;
alter table ordens_servico add column if not exists aprovado_em timestamptz;
alter table ordens_servico add column if not exists motivo_recusa text;
alter table ordens_servico add column if not exists recusado_em timestamptz;
alter table ordens_servico add column if not exists orcado_em timestamptz;

comment on column ordens_servico.numero is
  'Número da OS, sequencial por loja. Vazio só enquanto a linha é orçamento '
  '(ou foi recusada): nasce na aprovação, com o próximo número, sem buraco.';
comment on column ordens_servico.numero_orcamento is
  'Número do orçamento, sequencial por loja e separado do número da OS. '
  'Continua na linha depois da aprovação ("Orçamento 45 virou a OS 17").';
comment on column ordens_servico.validade is
  'Até quando o preço do orçamento vale. Quem preenche é o programa (padrão: '
  'hoje + 7 dias). Vencido não tranca nada: só avisa na aprovação.';
comment on column ordens_servico.aprovado_por is
  'Quem aprovou o orçamento, em texto livre (ex.: "o próprio cliente, pelo telefone").';
comment on column ordens_servico.orcado_em is
  'Quando o orçamento foi feito. Só na OS que nasceu de orçamento: na aprovação, '
  'o gatilho guarda aqui a data_abertura antiga e põe a da aprovação em data_abertura.';
comment on column ordens_servico.motivo_recusa is
  'Por que o orçamento foi recusado (opcional): preco, prazo, outro_lugar, desistiu ou outro.';

-- ===================================================================
-- 4. As travas
-- ===================================================================
-- Todas soltas e recriadas, pelo item 12 da §6: rodar de novo não pode
-- tropeçar no nome que já existe.

-- numero vazio SE E SÓ SE for orçamento ou recusado.
alter table ordens_servico drop constraint if exists ck_ordens_servico_numero_orcamento;
alter table ordens_servico add constraint ck_ordens_servico_numero_orcamento
  check ((numero is null) = (status in ('orcamento', 'recusado')));

-- todo orçamento tem o número dele.
alter table ordens_servico drop constraint if exists ck_ordens_servico_numero_orcamento_obrigatorio;
alter table ordens_servico add constraint ck_ordens_servico_numero_orcamento_obrigatorio
  check (status not in ('orcamento', 'recusado') or numero_orcamento is not null);

-- motivo da recusa só da lista (a tela mostra Preço, Prazo, Foi em outro
-- lugar, Desistiu, Outro) — ou nenhum.
alter table ordens_servico drop constraint if exists ck_ordens_servico_motivo_recusa;
alter table ordens_servico add constraint ck_ordens_servico_motivo_recusa
  check (motivo_recusa is null or motivo_recusa in ('preco', 'prazo', 'outro_lugar', 'desistiu', 'outro'));

-- dois orçamentos com o mesmo número na mesma loja, nunca. (Linha sem
-- numero_orcamento — a OS de sempre — não conta: vazio não repete vazio.)
create unique index if not exists ordens_servico_loja_numero_orcamento_unique
  on ordens_servico (loja_id, numero_orcamento);

-- ===================================================================
-- 5. O gatilho dos números (substitui o da migration 0037)
-- ===================================================================
-- Três casos:
--   a) nasce orçamento (ou já recusado): ganha o próximo `numero_orcamento`
--      da loja; o `numero` fica vazio — e se vier preenchido, a trava do
--      passo 4 recusa, em vez de o gatilho apagar calado.
--   b) nasce OS ou venda de balcão: como sempre, o próximo `numero`.
--   c) um orçamento passa a ser OS: ganha o próximo `numero` ali, na
--      aprovação, e a data da aprovação vira a `data_abertura` (a do
--      orçamento vai pra `orcado_em`). Só nesse caso o gatilho mexe num
--      update — apagar o número de uma OS que já tem continua sendo recusado
--      pela trava (um CHECK, que vale em todo update).
--
-- No update, o gatilho só roda quando o comando mexe no `status` (`update of
-- status`): é o único caso em que ele tem o que fazer.
--
-- E uma trava de caminho, `ck_ordens_servico_transicao_orcamento`: saindo
-- de orçamento, só pra em_andamento (aprovado) ou recusado; recusado não
-- sai mais. Sem ela, um recusado virava OS numerada sem baixar estoque, e
-- um orçamento ia direto pra concluída/faturada. Um CHECK não enxerga o
-- status de antes, então quem confere é o gatilho — com a mesma mensagem
-- de um CHECK de verdade, pra tela traduzir pelo nome (src/lib/errors.ts).

create or replace function definir_numero_ordem_servico()
returns trigger
language plpgsql
as $$
declare
  eh_orcamento boolean := new.status in ('orcamento', 'recusado');
begin
  if tg_op = 'INSERT' then
    if eh_orcamento then
      if new.numero_orcamento is null then
        perform pg_advisory_xact_lock(hashtextextended('ordens_servico.numero:' || new.loja_id::text, 0));
        select coalesce(max(numero_orcamento), 0) + 1 into new.numero_orcamento
        from ordens_servico
        where loja_id = new.loja_id;
      end if;
    elsif new.numero is null then
      perform pg_advisory_xact_lock(hashtextextended('ordens_servico.numero:' || new.loja_id::text, 0));
      select coalesce(max(numero), 0) + 1 into new.numero
      from ordens_servico
      where loja_id = new.loja_id;
    end if;
  elsif (old.status = 'orcamento' and new.status not in ('orcamento', 'em_andamento', 'recusado'))
     or (old.status = 'recusado' and new.status <> 'recusado') then
    raise exception using
      errcode    = 'check_violation',
      message    = 'new row for relation "ordens_servico" violates check constraint "ck_ordens_servico_transicao_orcamento"',
      detail     = format('Orçamento só vira OS (em_andamento) ou recusado, e recusado não muda mais. Pedido: de %s pra %s.',
                          old.status, new.status),
      table      = 'ordens_servico',
      constraint = 'ck_ordens_servico_transicao_orcamento';
  elsif old.status = 'orcamento' and new.status = 'em_andamento' then
    -- Aprovado: a OS começa hoje. A Lucratividade, o Início ("aberta há 20
    -- dias"), a lista de OS e a ficha do veículo contam pela data_abertura;
    -- com a data do orçamento, uma OS aprovada hoje caía no mês passado. A
    -- data do orçamento não se perde: fica em orcado_em.
    new.orcado_em := old.data_abertura;
    new.data_abertura := now();
    if new.numero is null then
      perform pg_advisory_xact_lock(hashtextextended('ordens_servico.numero:' || new.loja_id::text, 0));
      select coalesce(max(numero), 0) + 1 into new.numero
      from ordens_servico
      where loja_id = new.loja_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trigger_definir_numero_ordem_servico on ordens_servico;
create trigger trigger_definir_numero_ordem_servico
  before insert or update of status on ordens_servico
  for each row
  execute function definir_numero_ordem_servico();

insert into schema_versao (versao) values (65) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0066_peca_avulsa.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0066: peça avulsa no orçamento, com o custo na própria linha
-- (tarefa #655).
--
-- O problema. No orçamento (0065) a loja muitas vezes ainda não tem a peça
-- cadastrada: vai pedir ao fornecedor só se o cliente aprovar. Cadastrar a
-- peça inteira (com dado fiscal) só pra passar um preço é trabalho jogado
-- fora quando o cliente recusa. Então a peça pode ser digitada SEM cadastro:
-- um item `tipo = 'peca'` com `peca_id` vazio. Isso o banco já aceita desde a
-- 0005 (`peca_id` sempre foi opcional) — não muda nada aqui.
--
-- O que faltava é o CUSTO dessa peça. A peça cadastrada tem o custo dela em
-- `pecas.preco_custo`, e é de lá que a Lucratividade e as comissões tiram.
-- A peça avulsa não tem cadastro, então o custo (se a loja souber) vai na
-- própria linha: a coluna nova `ordens_servico_itens.custo_unitario`.
--
-- Duas decisões que valem saber:
--
--   • VAZIO NÃO É ZERO. `custo_unitario` nulo quer dizer "custo não
--     informado", e por isso a coluna NÃO tem padrão 0. Um zero de mentira
--     faria a peça avulsa aparecer com 100% de lucro na Lucratividade. Zero
--     de verdade (peça que a loja ganhou) continua podendo ser digitado.
--
--   • SÓ UMA TRAVA: custo negativo, nunca (`ck_ordens_servico_itens_custo`,
--     mesmo espírito das travas da 0060). A coluna é nova e nasce vazia em
--     toda linha, então nenhuma loja tem dado que a viole — dá pra criar
--     direto, sem a conferência "só crie se o dado deixar" da 0060.
--
--     E uma trava que ficou de fora, de propósito: "item de serviço não tem
--     `peca_id`". Parece óbvia, mas o formulário da OS manda o `peca_id` da
--     linha sem olhar o tipo (src/schemas/ordemServico.ts, paraItensValidos),
--     então pode existir, num banco de loja, serviço com `peca_id` preenchido
--     — e nenhuma consulta daqui alcança esses bancos pra conferir. Na dúvida,
--     não tranca (docs/licoes.md, item 33: validação incerta é aviso, nunca
--     tranca). Pelo mesmo motivo, o custo na linha também não é proibido em
--     peça cadastrada ou em serviço: quem decide onde ele vale é o programa.
--
-- RLS: nada muda. A coluna é de uma tabela que já tem as policies dela (por
-- linha, herdadas da OS), e uma coluna nova não abre nem fecha linha nenhuma
-- — por isso esta migration não entra na matriz de RLS.
--
-- ORDEM AO SUBIR: a de sempre (migration primeiro), e SEM versão mínima do
-- programa. A versão anterior não conhece a coluna e simplesmente a ignora
-- (lê e grava os itens como sempre). A versão nova só manda a chave
-- `custo_unitario` em peça avulsa — então, se esta migration ainda não tiver
-- rodado, só lançar peça avulsa no orçamento dá erro; o resto funciona.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A coluna do custo da peça avulsa (vazia = não informado)
-- ===================================================================

alter table ordens_servico_itens add column if not exists custo_unitario numeric(12, 2);

comment on column ordens_servico_itens.custo_unitario is
  'Custo por unidade digitado na linha da peça avulsa (sem cadastro). Vazio = '
  'custo não informado (nunca vira zero sozinho). O custo da peça cadastrada '
  'continua vindo de pecas.preco_custo.';

-- ===================================================================
-- 2. A trava: custo negativo, nunca
-- ===================================================================
-- Solta e recriada, pelo item 12 da §6: rodar de novo não pode tropeçar no
-- nome que já existe. O nome segue `ck_<tabela>_<regra>` porque a tela
-- traduz cada trava numa frase em português (src/lib/errors.ts).

alter table ordens_servico_itens drop constraint if exists ck_ordens_servico_itens_custo;
alter table ordens_servico_itens add constraint ck_ordens_servico_itens_custo
  check (custo_unitario is null or custo_unitario >= 0);

insert into schema_versao (versao) values (66) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0067_juntar_pecas.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0067: juntar duas peças repetidas numa só (tarefa #656).
--
-- O PROBLEMA. O cadastro de peças é um só pra empresa inteira, e nada impede
-- a mesma peça de nascer duas vezes ("Pneu 175/70 R13" digitado à mão e o
-- mesmo pneu vindo de uma nota importada, com outro nome). Aí o estoque se
-- divide em dois: metade dos movimentos numa peça, metade na outra, e nenhuma
-- das duas mostra o saldo de verdade. Apagar a repetida não resolve — o
-- histórico dela (movimentos, contagens) iria junto, calado, pelo CASCADE.
--
-- O QUE ESTA MIGRATION CRIA: duas funções que o programa chama.
--
--   • resumo_peca_para_juntar(peça) — a PRÉVIA. Antes de confirmar, a tela
--     mostra o que cada peça carrega: quantos movimentos, itens de OS,
--     contagens, itens de pedido de compra e cotações, e o saldo em cada loja.
--     Se a peça aparece numa loja que quem pergunta não administra, a
--     resposta é só "tem N loja(s) que você não administra", sem número
--     nenhum — pra não mostrar o estoque de uma loja a quem não é de lá.
--
--   • juntar_pecas(fica, sai, campos) — a JUNÇÃO. Tudo que apontava pra peça
--     que sai passa a apontar pra peça que fica, a peça que fica pode herdar
--     alguns campos da que sai (os que a pessoa escolher na tela, de uma lista
--     fechada), e a peça que sai é apagada. O saldo fica certo sozinho, porque
--     o estoque é a soma dos movimentos (src/lib/estoque.ts) e os movimentos
--     das duas agora são de uma peça só.
--
-- CINCO DECISÕES QUE VALEM SABER ANTES DE MEXER AQUI:
--
-- 1. TUDO OU NADA. A função inteira é uma transação só: qualquer erro no meio
--    (inclusive um dos `raise` daqui) desfaz tudo o que ela já tinha feito.
--    Nunca sobra metade dos movimentos de um lado e metade do outro.
--
-- 2. SÓ ADMINISTRADOR, E DE TODAS AS LOJAS ONDE QUALQUER DAS DUAS APARECE.
--    Juntar mexe no histórico de estoque de cada loja onde a peça que sai tem
--    movimento, contagem, OS ou pedido, e muda o cadastro da peça que fica,
--    que as lojas dela usam. Quem não administra uma dessas lojas é recusado,
--    com a mensagem dizendo isso, e nada muda. As funções são `security
--    definer` (atravessam a RLS, porque precisam alcançar o histórico inteiro
--    da peça) — por isso a checagem de quem pode é feita aqui dentro, à mão,
--    e o `revoke` lá embaixo tira o acesso de quem não está logado.
--
-- 3. A REDE DE SEGURANÇA. Antes de apagar a peça que sai, a função pergunta ao
--    próprio banco quais tabelas apontam pra `pecas` (pg_constraint) e confere
--    que NENHUMA ainda tem linha da peça que sai. Hoje são cinco, e as cinco
--    são repostas aqui. Mas se um dia nascer uma sexta tabela e ninguém
--    lembrar de pôr ela nesta função, a junção falha INTEIRA, dizendo o nome
--    da tabela — em vez de o CASCADE apagar o histórico dela sem ninguém ver,
--    ou de a junção dar um erro de chave que ninguém entende.
--
-- 4. A AUDITORIA DA JUNÇÃO. O trigger da trilha de auditoria (0053) já
--    registra sozinho, com quem e quando: a peça que sai INTEIRA (ação
--    "excluir"), a peça que fica antes e depois (ação "atualizar" — por isso
--    ela é atualizada SEMPRE, mesmo sem campo escolhido) e cada item de OS que
--    trocou de peça. Só que movimentos, contagens, itens de pedido e cotações
--    não têm trigger de auditoria: depois da junção, nada diria quais linhas
--    eram da peça que sumiu. Por isso a função grava À MÃO mais uma linha
--    ("atualizar" na peça que fica) com tudo o que precisa pra entender — e,
--    se preciso, desfazer à mão — a junção: a peça que saiu inteira, a prévia
--    das duas, os campos trazidos e os ids de cada linha que era da que saiu
--    (pegos ANTES de repor). Ela se reconhece por `"juntada": true` em
--    dados_antes.
--
-- 5. PRÉVIA VELHA NÃO PASSA. A tela mostra a prévia, a pessoa pensa, e só
--    então confirma; nesse meio-tempo outro computador pode ter lançado um
--    movimento. Se o programa mandar a prévia que mostrou (`p_esperado`), a
--    função confere, já com as duas peças travadas, se os números ainda são
--    aqueles e se os campos das duas peças (preço, descrição...) ainda são os
--    que a pessoa comparou — e recusa se não forem, em vez de juntar uma coisa
--    diferente da que a pessoa viu.
--
-- Só acrescenta (duas funções novas): o programa de antes continua igual.
-- Idempotente: seguro rodar de novo.

drop function if exists juntar_pecas(uuid, uuid, text[]);
drop function if exists juntar_pecas(uuid, uuid, text[], jsonb);
drop function if exists resumo_peca_para_juntar(uuid);

-- ---------------------------------------------------------------------------
-- 1. A prévia
-- ---------------------------------------------------------------------------
-- Devolve:
--   {"lojas_sem_acesso": n}                     quando n > 0 (sem mais nada), ou
--   {"lojas_sem_acesso": 0, "movimentos": .., "itens_os": .., "os": ..,
--    "contagens": .., "itens_compra": .., "compras": .., "cotacoes": ..,
--    "estoque": [{"loja_id": .., "loja_nome": .., "saldo": ..}, ...]}
-- `estoque` tem uma linha por loja com movimento da peça, em ordem de nome.
-- O saldo é a mesma conta de calcularSaldoPorPeca (src/lib/estoque.ts):
-- entrada soma, qualquer outro tipo (saída) subtrai.

create or replace function resumo_peca_para_juntar(p_peca uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_sem_acesso int;
  v_estoque jsonb;
begin
  if not operador_atual_e_admin() then
    raise exception 'Só um administrador pode juntar peças.';
  end if;

  -- As lojas onde a peça aparece, por qualquer caminho. Loja nula (não
  -- deveria existir) conta como "sem acesso": na dúvida, não mostra.
  select count(*) filter (where loja_id is null or not operador_e_admin_da_loja(loja_id))
    into v_sem_acesso
  from (
    select loja_id from estoque_movimentos where peca_id = p_peca
    union
    select loja_id from contagens_estoque where peca_id = p_peca
    union
    select os.loja_id
      from ordens_servico_itens i
      join ordens_servico os on os.id = i.ordem_servico_id
     where i.peca_id = p_peca
    union
    select pc.loja_id
      from pedidos_compra_itens i
      join pedidos_compra pc on pc.id = i.pedido_compra_id
     where i.peca_id = p_peca
  ) lojas_da_peca;

  if v_sem_acesso > 0 then
    return jsonb_build_object('lojas_sem_acesso', v_sem_acesso);
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('loja_id', s.loja_id, 'loja_nome', l.nome, 'saldo', s.saldo)
             order by l.nome, s.loja_id
           ),
           '[]'::jsonb
         )
    into v_estoque
  from (
    select loja_id,
           sum(case when tipo = 'entrada' then quantidade else -quantidade end) as saldo
      from estoque_movimentos
     where peca_id = p_peca
     group by loja_id
  ) s
  left join lojas l on l.id = s.loja_id;

  return jsonb_build_object(
    'lojas_sem_acesso', 0,
    'movimentos',   (select count(*) from estoque_movimentos where peca_id = p_peca),
    'itens_os',     (select count(*) from ordens_servico_itens where peca_id = p_peca),
    'os',           (select count(distinct ordem_servico_id) from ordens_servico_itens where peca_id = p_peca),
    'contagens',    (select count(*) from contagens_estoque where peca_id = p_peca),
    'itens_compra', (select count(*) from pedidos_compra_itens where peca_id = p_peca),
    'compras',      (select count(distinct pedido_compra_id) from pedidos_compra_itens where peca_id = p_peca),
    'cotacoes',     (select count(*) from cotacoes_pecas where peca_id = p_peca),
    'estoque',      v_estoque
  );
end;
$$;

comment on function resumo_peca_para_juntar(uuid) is
  '#656. Prévia de juntar peças: o que a peça carrega (movimentos, itens de OS, '
  'contagens, itens de compra, cotações e saldo por loja). Só admin; se a peça '
  'aparece em loja que ele não administra, devolve só {"lojas_sem_acesso": n}.';

-- ---------------------------------------------------------------------------
-- 2. A junção
-- ---------------------------------------------------------------------------
-- Devolve a prévia da peça que ficou (resumo_peca_para_juntar(p_fica)), pra
-- tela mostrar o resultado.
--
-- `p_esperado` (opcional): a prévia que a tela mostrou, no formato
--   {"fica": <resumo_peca_para_juntar(p_fica)> + {"peca": <a peça como a tela viu>},
--    "sai":  <resumo_peca_para_juntar(p_sai)>  + {"peca": <a peça como a tela viu>}}
-- Se vier, são conferidos movimentos, itens_os, contagens, itens_compra,
-- cotacoes e o saldo de cada loja (por loja_id, como número: 6 e "6.00" são
-- iguais), e cada campo que pode ser trazido (v_permitidos) das duas peças.
-- Qualquer diferença, ou `peca` faltando, recusa a junção. Nulo: não confere
-- (o caminho de quem chama sem prévia, como o SQL Editor).

create or replace function juntar_pecas(
  p_fica uuid,
  p_sai uuid,
  p_campos_da_que_sai text[] default '{}',
  p_esperado jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Os campos que a peça que fica pode herdar da que sai. Fica de fora o que
  -- não é "dado da peça": id, criado_em e ativo (ativo tem regra própria:
  -- se qualquer uma das duas estava ativa, a que fica fica ativa).
  v_permitidos constant text[] := array[
    'codigo_interno', 'codigo_barras', 'descricao', 'marca', 'modelo',
    'aplicacao', 'unidade', 'preco_custo', 'preco_venda', 'ncm', 'cest',
    'cfop_padrao', 'origem', 'cst_ou_csosn', 'aliquota_icms', 'categoria_id',
    'prazo_garantia_dias', 'estoque_minimo', 'medida',
    'indice_carga_velocidade', 'dot'
  ];
  v_campo text;
  v_copias text := '';
  v_achadas int;
  v_resumo_sai jsonb;
  v_resumo_fica jsonb;
  v_ref record;
  v_resta boolean;
  v_lado text;
  v_atual jsonb;
  v_previa jsonb;
  v_mudou boolean;
  v_peca_vista jsonb;
  v_peca_agora jsonb;
  v_campos jsonb;
  v_ids jsonb;
  v_peca_sai jsonb;
begin
  if not operador_atual_e_admin() then
    raise exception 'Só um administrador pode juntar peças.';
  end if;

  if p_fica is null or p_sai is null then
    raise exception 'Escolha as duas peças: a que fica e a que vai sumir.';
  end if;

  if p_fica = p_sai then
    raise exception 'Escolha duas peças diferentes: não dá pra juntar uma peça com ela mesma.';
  end if;

  -- Lista fechada: o nome do campo vira pedaço de SQL logo abaixo, então
  -- nada fora desta lista passa. `distinct` porque o mesmo campo duas vezes
  -- daria erro no update.
  for v_campo in
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c
  loop
    if v_campo is null or not (v_campo = any (v_permitidos)) then
      raise exception 'O campo "%" não pode ser trazido da peça que vai sumir.', coalesce(v_campo, '(vazio)');
    end if;
    v_copias := v_copias || format('%I = s.%I, ', v_campo, v_campo);
  end loop;
  v_campos := to_jsonb(array(
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c order by 1
  ));

  -- Trava as duas peças até o fim (ninguém edita nem junta elas ao mesmo
  -- tempo). Em ordem de id, pra duas junções cruzadas não se travarem.
  perform 1 from pecas where id in (p_fica, p_sai) order by id for update;

  select count(*) into v_achadas from pecas where id in (p_fica, p_sai);
  if v_achadas <> 2 then
    raise exception 'Uma das peças não existe mais (pode ter sido apagada ou já juntada). Recarregue a tela e tente de novo.';
  end if;

  -- A peça que sai leva o histórico de cada loja onde aparece: quem não
  -- administra alguma delas não junta. (A mesma conta da prévia.)
  v_resumo_sai := resumo_peca_para_juntar(p_sai);
  if (v_resumo_sai ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que vai sumir tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_sai ->> 'lojas_sem_acesso')::int;
  end if;

  -- E a que fica também: o cadastro dela muda (campos escolhidos), e ela é a
  -- mesma peça que as outras lojas dela usam.
  v_resumo_fica := resumo_peca_para_juntar(p_fica);
  if (v_resumo_fica ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que fica tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_fica ->> 'lojas_sem_acesso')::int;
  end if;

  -- A prévia que a tela mostrou ainda vale? (decisão 5 do cabeçalho)
  if p_esperado is not null then
    foreach v_lado in array array['fica', 'sai'] loop
      v_atual := case v_lado when 'fica' then v_resumo_fica else v_resumo_sai end;
      v_previa := p_esperado -> v_lado;
      begin
        select exists (
                 select 1
                   from unnest(array['movimentos', 'itens_os', 'contagens', 'itens_compra', 'cotacoes']) as k
                  where (v_previa ->> k)::numeric is distinct from (v_atual ->> k)::numeric
               )
            or exists (
                 select 1
                   from (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(coalesce(v_previa -> 'estoque', '[]'::jsonb)) e) p
                   full join
                        (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(v_atual -> 'estoque') e) a
                     on a.loja = p.loja
                  where p.saldo is distinct from a.saldo
               )
          into v_mudou;
      exception when others then
        -- prévia num formato que não dá pra ler (número torto, estoque que
        -- não é lista): não dá pra garantir que é a mesma, então não junta.
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os números das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;

      -- E os campos que a tela mostrou pra escolher (`peca`): o update logo
      -- abaixo copia o valor de AGORA da peça que sai, então, se alguém mudou
      -- o preço de 250 pra 280 com a tela aberta, a pessoa escolheria
      -- "R$ 250,00" e ficaria gravado 280. Campo que hoje é número compara
      -- como número (250 e "250.00" são iguais); o resto, como texto ("0012"
      -- não é "12"). Sem `peca` na prévia, não dá pra garantir: recusa.
      v_peca_vista := v_previa -> 'peca';
      select to_jsonb(p) into v_peca_agora from pecas p
       where p.id = case v_lado when 'fica' then p_fica else p_sai end;
      begin
        v_mudou := v_peca_vista is null
          or jsonb_typeof(v_peca_vista) <> 'object'
          or exists (
               select 1
                 from unnest(v_permitidos) as k
                where case jsonb_typeof(v_peca_agora -> k)
                        when 'number' then (v_peca_vista ->> k)::numeric is distinct from (v_peca_agora ->> k)::numeric
                        else (v_peca_vista ->> k) is distinct from (v_peca_agora ->> k)
                      end
             );
      exception when others then
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os dados das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;
    end loop;
  end if;

  -- O que era da peça que sai, guardado ANTES de repor (decisão 4).
  select to_jsonb(p) into v_peca_sai from pecas p where p.id = p_sai;
  v_ids := jsonb_build_object(
    'ids_movimentos',   (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from estoque_movimentos   where peca_id = p_sai),
    'ids_itens_os',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from ordens_servico_itens where peca_id = p_sai),
    'ids_itens_compra', (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from pedidos_compra_itens where peca_id = p_sai),
    'ids_cotacoes',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from cotacoes_pecas       where peca_id = p_sai),
    'ids_contagens',    (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from contagens_estoque    where peca_id = p_sai)
  );

  -- A peça que fica: os campos escolhidos vêm da que sai, e ativo é "ou".
  -- Atualizada sempre, mesmo sem campo escolhido, pra trilha de auditoria
  -- guardar como ela estava antes e depois da junção.
  execute format(
    'update pecas f set %s ativo = (f.ativo or s.ativo) from pecas s where f.id = $1 and s.id = $2',
    v_copias
  ) using p_fica, p_sai;

  -- Tudo que apontava pra peça que sai passa a apontar pra que fica.
  update estoque_movimentos   set peca_id = p_fica where peca_id = p_sai;
  update contagens_estoque    set peca_id = p_fica where peca_id = p_sai;
  update ordens_servico_itens set peca_id = p_fica where peca_id = p_sai;
  update pedidos_compra_itens set peca_id = p_fica where peca_id = p_sai;
  update cotacoes_pecas       set peca_id = p_fica where peca_id = p_sai;

  -- A rede de segurança (decisão 3 do cabeçalho): pergunta ao banco TODAS as
  -- tabelas que apontam pra `pecas`, não só as cinco acima.
  for v_ref in
    select c.conrelid::regclass as tabela, a.attname as coluna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'pecas'::regclass
       and array_length(c.conkey, 1) = 1
  loop
    execute format('select exists (select 1 from %s where %I = $1)', v_ref.tabela, v_ref.coluna)
      into v_resta using p_sai;
    if v_resta then
      raise exception 'A tabela "%" ainda tem registro da peça que vai sumir, e esta função não sabe mexer nela. Nada foi alterado. (Avise o suporte: a tabela precisa entrar em juntar_pecas.)',
        v_ref.tabela;
    end if;
  end loop;

  -- A linha da junção na trilha de auditoria (decisão 4 do cabeçalho).
  insert into auditoria
    (tabela, registro_id, acao, operador_id, operador_nome, dados_antes, dados_depois)
  values (
    'pecas',
    p_fica,
    'atualizar',
    auth.uid(),
    (select nome from operadores where id = auth.uid()),
    jsonb_build_object(
      'juntada', true,
      'peca_que_saiu', v_peca_sai,
      'resumo_fica', v_resumo_fica,
      'resumo_sai', v_resumo_sai,
      'campos_da_que_sai', v_campos
    ) || v_ids,
    (select to_jsonb(p) from pecas p where p.id = p_fica)
  );

  delete from pecas where id = p_sai;

  return resumo_peca_para_juntar(p_fica);
end;
$$;

comment on function juntar_pecas(uuid, uuid, text[], jsonb) is
  '#656. Junta a peça p_sai na p_fica: repõe peca_id em todo o histórico, copia '
  'os campos escolhidos (lista fechada), ativo = fica ou sai, grava a junção na '
  'auditoria (com os ids do que era de p_sai) e apaga p_sai. Tudo ou nada; só '
  'admin de todas as lojas onde as duas aparecem; recusa se p_esperado (a prévia '
  'que a tela mostrou) não bate mais, ou se sobrar qualquer tabela apontando pra '
  'p_sai. Devolve resumo_peca_para_juntar(p_fica).';

-- `security definer` + o EXECUTE que o Postgres dá a PUBLIC (e o Supabase ao
-- `anon`) deixaria quem não está logado ao menos chamar. Só quem está logado.
revoke all on function resumo_peca_para_juntar(uuid) from public, anon;
revoke all on function juntar_pecas(uuid, uuid, text[], jsonb) from public, anon;
grant execute on function resumo_peca_para_juntar(uuid) to authenticated;
grant execute on function juntar_pecas(uuid, uuid, text[], jsonb) to authenticated;

insert into schema_versao (versao) values (67) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0068_clientes_janela.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0068: a JANELA de Clientes e Veículos — primeira metade do lote 4
-- da etapa 2 do TR-04.1 (tarefa #365). Os lotes anteriores: RH (0056), contas
-- (0061) e Caixa (0062). A segunda metade, que FECHA as tabelas, é a 0069.
--
-- POR QUE EM DUAS. Esta só ACRESCENTA (duas views e quatro funções) e não
-- muda nada pra versão atual do programa. A versão nova passa a ler por elas
-- — pra todo mundo, inclusive quem tem o módulo —, então ela precisa desta
-- migration já aplicada; e a 0069, que fecha a porta, precisa da versão nova
-- já nos computadores. Numa só, uma das duas ordens quebrava as lojas
-- (achado da revisão final). Ordem: 0068 → publicar e liberar a versão → 0069.
--
-- O PROBLEMA. Quem não tem o módulo Clientes não vê a tela, mas a RLS só
-- exigia login (0015). Com a chave que está no computador, dava pra pedir
-- pela API o cadastro inteiro (telefone, CPF, endereço, aniversário) — e o de
-- TODAS as lojas da empresa, porque `clientes` e `veiculos` são
-- compartilhados (0032).
--
-- O QUE NÃO PODE QUEBRAR JUNTO (decisões da dona, 22/10/2026, na issue):
--
--   • A JANELA ESTREITA. Sem Clientes, a pessoa vê só o NOME do cliente e
--     PLACA, MARCA, MODELO, COR e TIPO do veículo — o que a lista de OS, o
--     Caixa, Contas a Receber, Garantias e Notas mostram. São as duas views
--     `clientes_janela` e `veiculos_janela`. Os `join` embutidos do programa
--     (`cliente:clientes_janela(nome)`) passam a apontar pra elas: `join` em
--     tabela fechada não dá erro, devolve `null` calado (§6 item 69), e o
--     nome do cliente sumiria da tela de quem não tem o módulo.
--
--   • ABRIR OS E ORÇAMENTO. Quem tem OS escolhe o cliente e o veículo pela
--     janela, e continua cadastrando cliente e carro novos pelo cadastro
--     rápido — `cadastrar_cliente_rapido()` e `cadastrar_veiculo_rapido()`.
--     Funções, e não uma porta de INSERT na tabela, porque o programa precisa
--     do id de volta, e um insert com `returning` exige também a policy de
--     LEITURA (lição da 0058). Elas aceitam só os campos do cadastro rápido;
--     ficha completa, editar e apagar continuam só do módulo.
--
--   • A NOTA FISCAL (e a garantia impressa). Na hora de emitir, o programa
--     precisa do CPF/CNPJ e do endereço do cliente DAQUELA OS.
--     `cliente_e_veiculo_da_ordem()` entrega o cadastro do cliente e do
--     veículo de UMA OS, pra quem tem acesso à loja dela e o módulo OS (ou
--     Clientes). Nunca uma lista.
--
--   • O CLIENTE "CONSUMIDOR" (0064) continua visível pra todos: é nele que a
--     venda de balcão nasce.
--
--   • O INÍCIO. Os aniversários do calendário vêm do cadastro completo; quem
--     não tem Clientes não pede (é do lado do programa, como na 0061).
--
-- POR QUE AS VIEWS RODAM COM OS DIREITOS DO DONO (security_invoker = false):
-- medido na 0056 — com a base fechada, a view `security_invoker = true`
-- devolve ZERO linhas. A consequência é a regra de sempre (§6 item 69): o
-- filtro de quem pode ler tem que estar escrito DENTRO dela, e o `revoke` lá
-- embaixo tira a escrita (view simples é auto-atualizável). Como clientes não
-- têm loja (são da empresa inteira), o filtro é "operador ativo e com alguma
-- loja" — o mesmo alcance que a tabela tinha antes, menos o órfão (§6 item 23).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A janela estreita: duas views, só leitura
-- ===================================================================

-- Quem pode olhar pela janela: operador ativo, com acesso a alguma loja. O
-- `exists` não depende da linha, então o Postgres o avalia uma vez por
-- consulta (InitPlan), não uma vez por cliente.
create or replace function operador_ativo_com_loja()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from operadores o
      join operador_lojas ol on ol.operador_id = o.id
     where o.id = auth.uid()
       and o.ativo = true
  );
$$;

comment on function operador_ativo_com_loja() is
  'TR-04.1 lote 4 (0068). Verdadeiro se quem está logado é operador ativo com '
  'acesso a pelo menos uma loja. É o filtro das views clientes_janela e '
  'veiculos_janela, que rodam com os direitos do dono e não reagem à RLS.';

revoke all on function operador_ativo_com_loja() from public, anon;
grant execute on function operador_ativo_com_loja() to authenticated;

drop view if exists clientes_janela;

create view clientes_janela
with (security_invoker = false, security_barrier = true)
as
  select c.id,
         c.nome
    from clientes c
   where (select operador_ativo_com_loja());

comment on view clientes_janela is
  'TR-04.1 lote 4 (0068). A parte de `clientes` que quem não tem o módulo '
  'Clientes pode ver: só o nome. Roda com os direitos do dono, então NÃO '
  'reage à RLS da tabela — é o where daqui que barra quem não é operador. '
  'Só SELECT é concedido: sem o revoke abaixo daria pra escrever na tabela '
  'por dentro dela. Nunca acrescentar telefone, CPF, endereço ou aniversário.';

revoke all on clientes_janela from anon, authenticated;
grant select on clientes_janela to authenticated;

drop view if exists veiculos_janela;

create view veiculos_janela
with (security_invoker = false, security_barrier = true)
as
  select v.id,
         v.cliente_id,
         v.placa,
         v.marca,
         v.modelo,
         v.cor,
         v.tipo
    from veiculos v
   where (select operador_ativo_com_loja());

comment on view veiculos_janela is
  'TR-04.1 lote 4 (0068). A parte de `veiculos` que quem não tem o módulo '
  'Clientes pode ver: placa, marca, modelo, cor e tipo. Mesmas regras da '
  'clientes_janela (direitos do dono, filtro aqui dentro, só SELECT).';

revoke all on veiculos_janela from anon, authenticated;
grant select on veiculos_janela to authenticated;

-- ===================================================================
-- 2. O cadastro rápido da OS, do Orçamento e da venda de balcão
-- ===================================================================

-- Os campos aceitos são os das três janelinhas de cadastro rápido
-- (CadastroRapidoModais.tsx): nome e telefone; tipo e CPF/CNPJ (a venda de
-- balcão pede, pra nota); e o veículo. Qualquer outra chave é ignorada — o
-- resto do cadastro é do módulo Clientes.
create or replace function cadastrar_veiculo_rapido(p_cliente_id uuid, p_veiculo jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not (operador_tem_permissao('ordens_servico') or operador_tem_permissao('clientes'))
     or not operador_ativo_com_loja() then
    raise exception 'Cadastrar veículo pela OS é só de quem tem o módulo Ordens de Serviço.'
      using errcode = '42501';
  end if;
  -- O Consumidor é "ninguém em particular" (0064): carro nele seria de todo mundo.
  if p_cliente_id = '00000000-0000-0000-0000-00000000c000'::uuid then
    raise exception 'O cliente Consumidor não tem veículo. Cadastre o cliente de verdade.';
  end if;
  if nullif(btrim(p_veiculo ->> 'placa'), '') is null then
    raise exception 'Preencha pelo menos a placa do veículo.';
  end if;

  insert into veiculos (cliente_id, placa, marca, modelo, ano, cor, tipo, km_atual)
  values (
    p_cliente_id,
    p_veiculo ->> 'placa',
    p_veiculo ->> 'marca',
    p_veiculo ->> 'modelo',
    (p_veiculo ->> 'ano')::int,
    p_veiculo ->> 'cor',
    p_veiculo ->> 'tipo',
    (p_veiculo ->> 'km_atual')::int
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function cadastrar_cliente_rapido(p_cliente jsonb, p_veiculo jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cliente_id uuid;
  v_veiculo_id uuid;
begin
  if not (operador_tem_permissao('ordens_servico') or operador_tem_permissao('clientes'))
     or not operador_ativo_com_loja() then
    raise exception 'Cadastrar cliente pela OS é só de quem tem o módulo Ordens de Serviço.'
      using errcode = '42501';
  end if;
  if nullif(btrim(p_cliente ->> 'nome'), '') is null then
    raise exception 'Preencha o nome do cliente.';
  end if;

  insert into clientes (nome, telefone, tipo_pessoa, cpf_cnpj)
  values (
    p_cliente ->> 'nome',
    p_cliente ->> 'telefone',
    coalesce(p_cliente ->> 'tipo_pessoa', 'fisica'),
    p_cliente ->> 'cpf_cnpj'
  )
  returning id into v_cliente_id;

  if p_veiculo is not null and jsonb_typeof(p_veiculo) = 'object' then
    v_veiculo_id := cadastrar_veiculo_rapido(v_cliente_id, p_veiculo);
  end if;

  return jsonb_build_object('cliente_id', v_cliente_id, 'veiculo_id', v_veiculo_id);
end;
$$;

comment on function cadastrar_cliente_rapido(jsonb, jsonb) is
  'TR-04.1 lote 4 (0068). O cadastro rápido de dentro da OS, do Orçamento e da '
  'venda de balcão, pra quem tem OS sem ter Clientes. Grava só nome, telefone, '
  'tipo e CPF/CNPJ (e o veículo, se vier); devolve só os ids, nunca o cadastro.';

comment on function cadastrar_veiculo_rapido(uuid, jsonb) is
  'TR-04.1 lote 4 (0068). Acrescenta UM veículo a um cliente, pelo cadastro '
  'rápido da OS. Devolve só o id.';

-- ===================================================================
-- 3. Os dados do cliente e do veículo de UMA OS (nota fiscal e garantia)
-- ===================================================================

-- Pede a OS com os direitos de quem chama? Não: a função é security definer,
-- então a checagem de loja é feita aqui, à mão, com a mesma função da RLS.
-- Fica de fora do cliente só o que nem a nota nem a garantia usam
-- (aniversário e data do cadastro).
create or replace function cliente_e_veiculo_da_ordem(p_ordem_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_ordem ordens_servico%rowtype;
begin
  if not (operador_tem_permissao('ordens_servico') or operador_tem_permissao('clientes')) then
    raise exception 'Os dados do cliente da OS são só de quem tem o módulo Ordens de Serviço.'
      using errcode = '42501';
  end if;

  select * into v_ordem from ordens_servico where id = p_ordem_id;
  if not found or not operador_tem_acesso_loja(v_ordem.loja_id) then
    raise exception 'Esta OS não existe ou é de uma loja que você não acessa.'
      using errcode = '42501';
  end if;

  return jsonb_build_object(
    'cliente', (
      select to_jsonb(c) - 'data_nascimento' - 'criado_em'
        from clientes c where c.id = v_ordem.cliente_id
    ),
    'veiculo', (
      select to_jsonb(v)
        from veiculos v where v.id = v_ordem.veiculo_id
    )
  );
end;
$$;

comment on function cliente_e_veiculo_da_ordem(uuid) is
  'TR-04.1 lote 4 (0068). O cadastro do cliente e do veículo de UMA OS, pra '
  'emitir a nota (CPF/CNPJ e endereço) e imprimir a garantia. Exige o módulo '
  'OS (ou Clientes) e acesso à loja da OS. Nunca devolve lista.';

-- `security definer` + o EXECUTE que o Postgres dá a PUBLIC: sem o revoke,
-- o anônimo chamaria as funções.
revoke all on function cadastrar_cliente_rapido(jsonb, jsonb) from public, anon;
revoke all on function cadastrar_veiculo_rapido(uuid, jsonb) from public, anon;
revoke all on function cliente_e_veiculo_da_ordem(uuid) from public, anon;
grant execute on function cadastrar_cliente_rapido(jsonb, jsonb) to authenticated;
grant execute on function cadastrar_veiculo_rapido(uuid, jsonb) to authenticated;
grant execute on function cliente_e_veiculo_da_ordem(uuid) to authenticated;

insert into schema_versao (versao) values (68) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0069_clientes_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0069: Clientes e Veículos só pra quem tem o módulo Clientes — a
-- segunda metade do lote 4 do TR-04.1 (tarefa #365). A primeira, a 0068, abriu
-- a janela estreita e as funções do balcão; esta FECHA as duas tabelas.
--
-- O PROBLEMA. Quem não tem o módulo Clientes não vê a tela, mas a RLS só
-- exigia login (0015): com a chave que está no computador dava pra pedir pela
-- API o cadastro inteiro (telefone, CPF, endereço, aniversário), e o de TODAS
-- as lojas da empresa, porque `clientes` e `veiculos` são compartilhados.
--
-- O que o balcão continua tendo sem o módulo está na 0068 (a janela, o
-- cadastro rápido e os dados da nota). O cliente "Consumidor" (0064) continua
-- visível pra qualquer logado: é nele que a venda de balcão nasce.
--
-- ORDEM DE SUBIR. Com esta rodada, a versão anterior do programa perde, pra
-- quem não tem Clientes, o nome do cliente nas listas (o `join` em tabela
-- fechada devolve `null` calado, §6 item 69 — medido num PostgREST 12), a
-- emissão de nota e o cadastro rápido. Por isso a linha abaixo: o botão
-- "Atualizar o banco de todas as empresas" espera os computadores chegarem
-- na versão que lê pela janela. Se a versão nova sair com outro número,
-- ajustar aqui.
-- versao-minima-do-programa: 0.9.54
--
-- Os quatro comandos em policies separadas, pelo motivo de sempre (0056):
-- uma `for all` sobrevivente reabriria o que a nova fecha, e comando sem
-- policy filtra a zero linhas sem erro nenhum (§6 item 15).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. clientes: só o módulo (e o Consumidor, pra qualquer um logado)
-- ===================================================================

drop policy if exists "clientes_acesso_temporario" on clientes;
drop policy if exists "clientes_acesso_autenticados" on clientes;
drop policy if exists "clientes_leitura" on clientes;
drop policy if exists "clientes_insercao" on clientes;
drop policy if exists "clientes_alteracao" on clientes;
drop policy if exists "clientes_exclusao" on clientes;

create policy "clientes_leitura" on clientes
  for select to authenticated
  using (
    (select operador_tem_permissao('clientes'))
    or id = '00000000-0000-0000-0000-00000000c000'::uuid
  );

create policy "clientes_insercao" on clientes
  for insert to authenticated
  with check ((select operador_tem_permissao('clientes')));

create policy "clientes_alteracao" on clientes
  for update to authenticated
  using ((select operador_tem_permissao('clientes')))
  with check ((select operador_tem_permissao('clientes')));

create policy "clientes_exclusao" on clientes
  for delete to authenticated
  using ((select operador_tem_permissao('clientes')));

-- ===================================================================
-- 2. veiculos: só o módulo
-- ===================================================================

drop policy if exists "veiculos_acesso_temporario" on veiculos;
drop policy if exists "veiculos_acesso_autenticados" on veiculos;
drop policy if exists "veiculos_leitura" on veiculos;
drop policy if exists "veiculos_insercao" on veiculos;
drop policy if exists "veiculos_alteracao" on veiculos;
drop policy if exists "veiculos_exclusao" on veiculos;

create policy "veiculos_leitura" on veiculos
  for select to authenticated
  using ((select operador_tem_permissao('clientes')));

create policy "veiculos_insercao" on veiculos
  for insert to authenticated
  with check ((select operador_tem_permissao('clientes')));

create policy "veiculos_alteracao" on veiculos
  for update to authenticated
  using ((select operador_tem_permissao('clientes')))
  with check ((select operador_tem_permissao('clientes')));

create policy "veiculos_exclusao" on veiculos
  for delete to authenticated
  using ((select operador_tem_permissao('clientes')));

insert into schema_versao (versao) values (69) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0070_limpar_token_antigo_focus.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0070: apagar a cópia antiga do token da Focus NFe — item TR-04.2,
-- parte 2 de 2 (tarefa #368).
--
-- O problema. Desde a 0057 o token mora no cofre `segredos_fiscais_loja`, que
-- nenhum operador lê, e quem emite e cancela é o porteiro (Edge Function
-- `focus-nfe`). Mas a cópia de antes continuou em
-- `configuracoes_fiscais_loja.focus_nfe_token`, uma coluna comum: qualquer
-- operador da loja, balconista incluído, ainda lia o token pela API, com a
-- chave que está no computador dele. Ou seja, o cofre só protegia de verdade
-- depois desta parte 2.
--
-- Por que agora. A 0057 combinou limpar a coluna só depois de uma nota
-- emitida e uma cancelada de verdade pelo porteiro. Isso foi cumprido em
-- 28/09/2026 (NFS-e 22, emitida e cancelada na loja).
--
-- O que esta migration faz:
--   1. REDE DE SEGURANÇA: copia pro cofre o token de qualquer loja que ainda
--      só o tenha na coluna (por exemplo, colado por um computador antigo
--      depois da 0057). Se a loja já tem token no cofre, o do cofre fica: a
--      cópia antiga nunca passa por cima (mesma regra da seção 2 da 0057);
--   2. apaga o conteúdo da coluna antiga (fica `null`);
--   3. deixa um comentário na coluna dizendo que ela está vazia de propósito.
--
-- A COLUNA NÃO SAI AQUI. Pela regra de "Voltar uma versão"
-- (docs/operacao.md), coluna em uso não some na mesma versão que deixa de ser
-- usada. Ela sai numa migration seguinte, quando nenhum computador antigo
-- puder mais escrever nela.
--
-- ORDEM DE SUBIR. Abaixo da v0.9.41 o programa lê o token desta coluna e
-- chama a Focus NFe direto: com a coluna vazia, esse computador para de
-- emitir nota. Por isso a linha abaixo — o botão "Atualizar o banco de todas
-- as empresas" espera os computadores em uso estarem na v0.9.41 ou mais nova
-- (a que passou a emitir pelo porteiro). O botão só enxerga computador que
-- se registra na tabela `computadores` (0063), e um programa parado na
-- v0.9.40 é velho demais pra se registrar: ele não aparece lá. Antes de
-- aplicar, conferir à mão que nenhum computador da empresa ficou nessa versão.
-- versao-minima-do-programa: 0.9.41
--
-- A trilha de auditoria (0053) registra o `update` abaixo com a coluna
-- mascarada: `focus_nfe_token` sai como '***' no "antes" e `null` no
-- "depois". O token não cai na tabela `auditoria`.
--
-- Idempotente: seguro rodar de novo (a segunda vez não acha nada pra copiar
-- nem pra apagar).

-- ===================================================================
-- 1. Rede de segurança: nenhuma loja perde a emissão
-- ===================================================================

insert into segredos_fiscais_loja (loja_id, focus_nfe_token)
select loja_id, btrim(focus_nfe_token)
  from configuracoes_fiscais_loja
 where focus_nfe_token is not null
   and btrim(focus_nfe_token) <> ''
on conflict (loja_id) do nothing;

-- ===================================================================
-- 2. Apagar a cópia antiga
-- ===================================================================

update configuracoes_fiscais_loja
   set focus_nfe_token = null
 where focus_nfe_token is not null;

-- ===================================================================
-- 3. Avisar quem olhar a coluna
-- ===================================================================

comment on column configuracoes_fiscais_loja.focus_nfe_token is
  'TR-04.2. VAZIA DE PROPÓSITO desde a migration 0070: o token da Focus NFe '
  'mora no cofre segredos_fiscais_loja (0057) e quem usa é o porteiro '
  '(Edge Function focus-nfe). Não gravar nada aqui — qualquer operador da '
  'loja lê esta coluna. Ela sai numa versão seguinte.';

insert into schema_versao (versao) values (70) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0071_item_trava_na_aprovacao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0071: item que entra no orçamento na hora da aprovação não pode
-- escapar do estoque (tarefa #706).
--
-- O PROBLEMA. Dois computadores com o mesmo orçamento aberto: o A acrescenta
-- um pneu enquanto o B aprova. Até aqui quem fazia tudo era o programa
-- (src/lib/ordensServico.ts), em pedidos separados ao banco:
--   • acrescentar item: lia o status da ordem ("é orçamento? então não
--     baixa") e SÓ DEPOIS gravava o item;
--   • aprovar: mudava o status pra OS e SÓ DEPOIS lia os itens pra baixar.
-- Se a aprovação do B cai entre a leitura e a gravação do A, o pneu entra
-- numa OS já aprovada sem baixar: o A achou que era orçamento, e o B leu os
-- itens antes de o pneu existir. O pneu sai da prateleira e nunca sai do
-- estoque. Com a ordem trocada (o A lê "já é OS" e o B lê os itens depois de
-- o pneu gravar) o pneu baixaria DUAS vezes. A correção de item tinha o
-- mesmo buraco. É raro (precisa cair no mesmo instante), mas quando cai
-- ninguém percebe até a contagem do estoque não bater.
--
-- O QUE ESTA MIGRATION CRIA: três funções que o programa chama no lugar dos
-- pedidos separados, cada uma uma transação só:
--
--   • adicionar_itens_ordem(ordem, itens, operador) — grava os itens e, se a
--     ordem já é OS, baixa as peças deles;
--   • editar_item_ordem(item, patch, operador) — corrige um item e, se a
--     ordem já é OS, lança só a diferença no estoque;
--   • aprovar_orcamento(ordem, aprovado_por, operador, vínculos) — vira OS,
--     liga as peças avulsas que ganharam cadastro (#655) e baixa as peças.
--
-- QUATRO DECISÕES QUE VALEM SABER ANTES DE MEXER AQUI:
--
-- 1. A TRAVA É A LINHA DA ORDEM. As três começam com `select ... from
--    ordens_servico where id = ... for update`: a linha da ordem fica presa
--    até o fim da transação. Quem chega depois ESPERA a vez — e, quando
--    entra, relê o status já com o que o outro gravou. Então ou o pneu entra
--    antes (e a aprovação, que lê os itens depois de travar, baixa ele) ou
--    entra depois (e vê "já é OS" e baixa sozinho). Nunca no meio. Não há
--    tranca nova nem tabela nova: é a trava de linha comum do Postgres, que
--    some sozinha no commit ou no erro.
--
-- 2. TUDO OU NADA. Erro em qualquer passo desfaz a função inteira: não sobra
--    item gravado sem a baixa dele, nem orçamento aprovado com metade das
--    peças baixadas. Por isso, sem depósito ativo na loja, aprovar um
--    orçamento com peça FALHA inteiro (continua orçamento) — antes a OS
--    ficava aprovada e a baixa falhava depois. A única exceção, de
--    propósito, são os vínculos de peça avulsa na aprovação (decisão 4).
--
-- 3. RODAM COMO QUEM CHAMA (`security invoker`). Não atravessam a RLS: quem
--    não enxerga a ordem pela RLS de hoje recebe "não encontrada" (ou null,
--    na aprovação) e nada é gravado. Nenhuma policy muda aqui.
--
-- 4. VÍNCULO QUE FALHA NÃO DERRUBA A APROVAÇÃO. Igual ao programa de antes
--    (#655): cada vínculo roda num bloco próprio (`begin ... exception`); se
--    um falha por peça apagada ou id inválido (só esses erros; qualquer outro
--    derruba a aprovação inteira), o item fica avulso — sem
--    baixa, o que é coerente —, os outros seguem, a aprovação vale, e a
--    função devolve quais itens não foram ligados, pra tela avisar.
--
-- 5. OS FATURADA NÃO ACEITA ITEM. Acrescentar e corrigir recusam a OS já
--    faturada, conferida depois da trava: o pagamento já entrou no Caixa pelo
--    total de antes, e outro computador pode ter faturado com a tela aberta.
--
-- As regras de "nome do documento" (a referência do movimento: "Orçamento
-- 45", "OS 17", "Venda 17") e de "depósito padrão" (o depósito ativo mais
-- antigo da loja) são as mesmas do programa (nomeDocumento em
-- src/types/os.ts e buscarDepositoPadraoId em src/lib/depositos.ts), escritas
-- uma vez cada numa função pequena aqui embaixo, pras três usarem.
--
-- ORDEM AO SUBIR: tanto faz. Só acrescenta funções; a versão anterior do
-- programa continua funcionando igual (com o mesmo risco raro de antes), por
-- isso esta migration NÃO tem a linha de versão mínima do programa.
--
-- Idempotente: seguro rodar de novo.

drop function if exists adicionar_itens_ordem(uuid, jsonb, uuid);
drop function if exists editar_item_ordem(uuid, jsonb, uuid);
drop function if exists aprovar_orcamento(uuid, text, uuid, jsonb);
drop function if exists nome_documento_ordem(text, integer, integer, text);
drop function if exists deposito_padrao_da_loja(uuid);

-- ---------------------------------------------------------------------------
-- 0. As duas pequenas
-- ---------------------------------------------------------------------------

-- O nome do documento, igual a nomeDocumento (src/types/os.ts): sem número de
-- OS, ou ainda orçamento/recusado → "Orçamento N"; senão "OS N" (ou "Venda N"
-- na venda de balcão).
create or replace function nome_documento_ordem(
  p_status text,
  p_numero integer,
  p_numero_orcamento integer,
  p_tipo text
)
returns text
language sql
immutable
security invoker
set search_path = public
as $$
  select case
    when p_numero is null or p_status in ('orcamento', 'recusado')
      then trim('Orçamento ' || coalesce(p_numero_orcamento::text, ''))
    else (case when p_tipo = 'venda_balcao' then 'Venda ' else 'OS ' end) || p_numero::text
  end;
$$;

comment on function nome_documento_ordem(text, integer, integer, text) is
  '#706. O nome do documento ("Orçamento 45", "OS 17", "Venda 17"), igual a '
  'nomeDocumento (src/types/os.ts). Usado como referência do movimento de estoque.';

-- O depósito padrão da loja, igual a buscarDepositoPadraoId
-- (src/lib/depositos.ts): o ativo mais antigo. Sem nenhum, recusa com a mesma
-- mensagem do programa. Pela RLS de quem chama (depósito de loja que a pessoa
-- não enxerga não conta).
create or replace function deposito_padrao_da_loja(p_loja uuid)
returns uuid
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_deposito uuid;
begin
  select id into v_deposito
    from depositos
   where loja_id = p_loja
     and ativo
   order by criado_em
   limit 1;
  if v_deposito is null then
    raise exception 'Nenhum depósito ativo encontrado pra essa loja. Cadastre ou reative um depósito em Configurações antes de continuar.';
  end if;
  return v_deposito;
end;
$$;

comment on function deposito_padrao_da_loja(uuid) is
  '#706. O depósito ativo mais antigo da loja (igual a buscarDepositoPadraoId, '
  'src/lib/depositos.ts); sem nenhum, recusa com a mensagem do programa.';

-- ---------------------------------------------------------------------------
-- 1. Acrescentar itens numa ordem (orçamento ou OS)
-- ---------------------------------------------------------------------------
-- p_itens: lista de itens no formato NovoItemOS (tipo, peca_id, servico_id,
-- tecnico_id, descricao, quantidade, preco_unitario, desconto e, opcional,
-- custo_unitario). Lista vazia só marca quem mexeu por último.
-- Em orçamento (ou recusado) não baixa nada: quem baixa é a aprovação.

create or replace function adicionar_itens_ordem(
  p_ordem uuid,
  p_itens jsonb,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_pecas ordens_servico_itens[];
  v_deposito uuid;
begin
  -- A trava (decisão 1 do cabeçalho).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  -- OS faturada não aceita item: o pagamento já entrou no Caixa pelo total
  -- de antes. A tela esconde o botão, mas outro computador pode ter faturado
  -- com ela aberta; com a trava, a situação lida aqui é a de verdade.
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador): não dá mais pra acrescentar ou corrigir peça ou serviço nela. Atualize a OS.';
  end if;

  -- p_itens é lido uma vez só: o insert devolve as peças do cadastro que
  -- gravou (já com a quantidade como ficou na tabela), e é delas que sai o
  -- estoque. preco_unitario e desconto têm padrão 0 na tabela; item que não
  -- disser fica com o padrão, como num insert comum.
  with gravados as (
    insert into ordens_servico_itens
      (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao,
       quantidade, preco_unitario, desconto, custo_unitario)
    select p_ordem, i.tipo, i.peca_id, i.servico_id, i.tecnico_id, i.descricao,
           i.quantidade, coalesce(i.preco_unitario, 0), coalesce(i.desconto, 0), i.custo_unitario
      from jsonb_populate_recordset(null::ordens_servico_itens, coalesce(p_itens, '[]'::jsonb)) i
    returning *
  )
  select array_agg(g order by g.id) into v_pecas
    from gravados g
   where g.tipo = 'peca' and g.peca_id is not null;

  -- Já é OS: as peças do cadastro saem do estoque agora, um movimento por
  -- item (como o programa sempre fez). Peça avulsa e serviço não mexem.
  if v_ordem.status not in ('orcamento', 'recusado') and v_pecas is not null then
    v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    select i.peca_id, v_deposito, 'saida', i.quantidade, 'uso_em_os',
           nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo),
           v_ordem.loja_id
      from unnest(v_pecas) i;
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = p_ordem;
end;
$$;

comment on function adicionar_itens_ordem(uuid, jsonb, uuid) is
  '#706. Acrescenta itens (lista de NovoItemOS) numa ordem, com a linha da ordem '
  'travada (for update) até o fim; se a ordem já é OS, baixa as peças do cadastro '
  'na mesma transação ("saida", "uso_em_os", referência = nome do documento). '
  'Em orçamento/recusado não baixa. Pela RLS de quem chama.';

-- ---------------------------------------------------------------------------
-- 2. Corrigir um item já lançado
-- ---------------------------------------------------------------------------
-- p_patch: só os campos que mudam (o resto fica como está no banco). id e
-- ordem_servico_id nunca mudam, mesmo que venham no patch.
-- O "antes" da conta do estoque é o item do BANCO, relido depois da trava —
-- não o que a tela tinha, que pode estar velho.

create or replace function editar_item_ordem(
  p_item uuid,
  p_patch jsonb,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem_id uuid;
  v_ordem ordens_servico%rowtype;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_dif record;
begin
  select ordem_servico_id into v_ordem_id from ordens_servico_itens where id = p_item;
  if v_ordem_id is not null then
    -- A trava (decisão 1 do cabeçalho).
    select * into v_ordem from ordens_servico where id = v_ordem_id for update;
  end if;
  if v_ordem_id is null or v_ordem.id is null then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  -- OS faturada não aceita item: o pagamento já entrou no Caixa pelo total
  -- de antes. A tela esconde o botão, mas outro computador pode ter faturado
  -- com ela aberta; com a trava, a situação lida aqui é a de verdade.
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador): não dá mais pra acrescentar ou corrigir peça ou serviço nela. Atualize a OS.';
  end if;

  -- Só agora, com a ordem presa, o item como está. O `for update` do item
  -- cobre também quem mexe nele sem passar por aqui (a versão anterior do
  -- programa): a conta parte sempre da última versão gravada.
  select * into v_original
    from ordens_servico_itens
   where id = p_item and ordem_servico_id = v_ordem_id
     for update;
  if not found then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  v_novo := jsonb_populate_record(v_original, coalesce(p_patch, '{}'::jsonb));

  -- O item vai antes do estoque (tudo na mesma transação de qualquer jeito).
  -- O `returning` traz o que ficou gravado (quantidade já com 2 casas), que
  -- é o que a conta do estoque usa.
  update ordens_servico_itens
     set tipo           = v_novo.tipo,
         peca_id        = v_novo.peca_id,
         servico_id     = v_novo.servico_id,
         tecnico_id     = v_novo.tecnico_id,
         descricao      = v_novo.descricao,
         quantidade     = v_novo.quantidade,
         preco_unitario = v_novo.preco_unitario,
         desconto       = v_novo.desconto,
         custo_unitario = v_novo.custo_unitario
   where id = p_item
  returning * into v_novo;

  -- Já é OS: lança só a diferença, peça por peça (a mesma conta de
  -- diferencasDeEstoque em src/lib/ordensServico.ts). Mudou só o preço: nada.
  -- Saiu mais peça: "saida"/"uso_em_os". Voltou peça pra prateleira:
  -- "entrada"/"ajuste" (não existe "des-uso em OS").
  if v_ordem.status not in ('orcamento', 'recusado') then
    for v_dif in
      select d.peca_id, sum(d.quantidade) as diferenca
        from (
          select v_novo.peca_id as peca_id, v_novo.quantidade as quantidade
           where v_novo.tipo = 'peca' and v_novo.peca_id is not null
          union all
          select v_original.peca_id, -v_original.quantidade
           where v_original.tipo = 'peca' and v_original.peca_id is not null
        ) d
       group by d.peca_id
      having sum(d.quantidade) <> 0
       order by d.peca_id
    loop
      if v_deposito is null then
        v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
      end if;
      insert into estoque_movimentos
        (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
      values (
        v_dif.peca_id,
        v_deposito,
        case when v_dif.diferenca > 0 then 'saida' else 'entrada' end,
        abs(v_dif.diferenca),
        case when v_dif.diferenca > 0 then 'uso_em_os' else 'ajuste' end,
        nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo)
          || ' (correção de item)',
        v_ordem.loja_id
      );
    end loop;
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = v_ordem_id;
end;
$$;

comment on function editar_item_ordem(uuid, jsonb, uuid) is
  '#706. Corrige um item (p_patch = só os campos que mudam), com a linha da ordem '
  'travada (for update) e o item relido do banco depois da trava; se a ordem já é '
  'OS, lança só a diferença por peça na mesma transação (mais peça: saida/uso_em_os; '
  'menos: entrada/ajuste; referência "<documento> (correção de item)"). Pela RLS de quem chama.';

-- ---------------------------------------------------------------------------
-- 3. Aprovar o orçamento
-- ---------------------------------------------------------------------------
-- p_vinculos (#655): [{"item_id": ..., "peca_id": ...}, ...] — as peças
-- avulsas que ganham cadastro na aprovação.
--
-- Devolve null se a ordem não existe (ou a pessoa não enxerga) ou já não é
-- orçamento (outro computador aprovou ou recusou antes): nada muda. Senão:
--   {"ordem": <a linha já aprovada, com o número de OS>,
--    "nao_ligados": [{"id": .., "descricao": ..}, ...]}   ('[]' se nenhum)

create or replace function aprovar_orcamento(
  p_ordem uuid,
  p_aprovado_por text,
  p_operador uuid,
  p_vinculos jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_vinculo jsonb;
  v_nao_ligados text[] := '{}';
  v_lista jsonb;
  v_deposito uuid;
begin
  -- A trava (decisão 1 do cabeçalho).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found or v_ordem.status <> 'orcamento' then
    return null;
  end if;

  -- Vira OS. O gatilho da 0065 dá o próximo número e a data de abertura.
  update ordens_servico
     set status            = 'em_andamento',
         aprovado_por      = nullif(trim(p_aprovado_por), ''),
         aprovado_em       = now(),
         atualizado_por_id = p_operador
   where id = p_ordem
     and status = 'orcamento'
  returning * into v_ordem;
  -- Segunda proteção: com a trava acima isto nunca acontece, mas se um dia a
  -- trava sair, a segunda aprovação cai aqui em vez de aprovar de novo.
  if not found then
    return null;
  end if;

  -- Os vínculos, cada um no seu bloco (decisão 4 do cabeçalho). Só pega item
  -- desta ordem que ainda é peça avulsa: nunca troca a peça de um item do
  -- cadastro nem põe peça num serviço.
  for v_vinculo in
    select e from jsonb_array_elements(coalesce(p_vinculos, '[]'::jsonb)) e
  loop
    begin
      update ordens_servico_itens
         set peca_id = (v_vinculo ->> 'peca_id')::uuid
       where id = (v_vinculo ->> 'item_id')::uuid
         and ordem_servico_id = p_ordem
         and tipo = 'peca'
         and peca_id is null;
    -- Só os erros esperados de um vínculo (peça apagada, id que não é uuid).
    -- Qualquer outro derruba a aprovação inteira, em vez de virar "não ligado".
    exception when foreign_key_violation or invalid_text_representation then
      v_nao_ligados := v_nao_ligados || (v_vinculo ->> 'item_id');
    end;
  end loop;

  -- A baixa: os itens como estão AGORA no banco (depois dos vínculos), um
  -- movimento por item de peça do cadastro, com o nome da OS já aprovada.
  if exists (
    select 1 from ordens_servico_itens
     where ordem_servico_id = p_ordem and tipo = 'peca' and peca_id is not null
  ) then
    v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    select i.peca_id, v_deposito, 'saida', i.quantidade, 'uso_em_os',
           nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo),
           v_ordem.loja_id
      from ordens_servico_itens i
     where i.ordem_servico_id = p_ordem
       and i.tipo = 'peca'
       and i.peca_id is not null;
  end if;

  -- Os não ligados que ainda existem (item apagado em outro computador não
  -- tem peça pra avisar), na ordem em que vieram.
  select coalesce(
           jsonb_agg(jsonb_build_object('id', i.id, 'descricao', i.descricao)
                     order by array_position(v_nao_ligados, i.id::text)),
           '[]'::jsonb
         )
    into v_lista
    from ordens_servico_itens i
   where i.ordem_servico_id = p_ordem
     and i.id::text = any (v_nao_ligados);

  return jsonb_build_object('ordem', to_jsonb(v_ordem), 'nao_ligados', v_lista);
end;
$$;

comment on function aprovar_orcamento(uuid, text, uuid, jsonb) is
  '#706. Aprova o orçamento com a linha da ordem travada (for update): vira '
  'em_andamento (o gatilho da 0065 numera), liga as peças avulsas de p_vinculos '
  '(cada uma no seu bloco: a que falha não para a aprovação) e baixa as peças do '
  'cadastro lidas depois dos vínculos, tudo na mesma transação. Devolve null se '
  'não achou ou já não é orçamento; senão {"ordem": .., "nao_ligados": [{"id","descricao"}]}. '
  'Pela RLS de quem chama.';

-- O Postgres dá EXECUTE a PUBLIC (e o Supabase ao `anon`) em toda função
-- nova. Mesmo rodando como quem chama, só quem está logado.
revoke all on function nome_documento_ordem(text, integer, integer, text) from public, anon;
revoke all on function deposito_padrao_da_loja(uuid) from public, anon;
revoke all on function adicionar_itens_ordem(uuid, jsonb, uuid) from public, anon;
revoke all on function editar_item_ordem(uuid, jsonb, uuid) from public, anon;
revoke all on function aprovar_orcamento(uuid, text, uuid, jsonb) from public, anon;
grant execute on function nome_documento_ordem(text, integer, integer, text) to authenticated;
grant execute on function deposito_padrao_da_loja(uuid) to authenticated;
grant execute on function adicionar_itens_ordem(uuid, jsonb, uuid) to authenticated;
grant execute on function editar_item_ordem(uuid, jsonb, uuid) to authenticated;
grant execute on function aprovar_orcamento(uuid, text, uuid, jsonb) to authenticated;

insert into schema_versao (versao) values (71) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0072_servicos_padrao_empresa_nova.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0072: lista maior de serviços padrão pra empresa nova (tarefa #787).
--
-- A 0030 cadastra 17 serviços (quase todos de pneu, alinhamento e freio). Esta
-- acrescenta mais 39, da pesquisa da tarefa #786 (docs/servicos-padrao.md),
-- e 3 categorias de serviço que faltavam: Óleo e Filtros, Elétrica e
-- Ar-condicionado. O resto encaixa nas 6 categorias da 0030.
--
-- DECISÕES (a dona, 23 e 27/10/2026):
--   • SÓ EMPRESA NOVA. Tudo aqui só entra num banco SEM NENHUMA ordem de
--     serviço — o banco que acabou de ser instalado. Num banco em uso a
--     migration não faz nada, então o botão "Atualizar o banco de todas as
--     empresas" não mexe no cadastro de serviços de loja nenhuma.
--   • SEM PREÇO, igual à 0030: `preco_padrao` fica vazio. A faixa de preço
--     da pesquisa é só referência pra loja preencher.
--   • NOME CURTO, sem a explicação entre parênteses da pesquisa: é o nome
--     que aparece na OS e na nota.
--   • Nenhum dos 17 nomes da 0030 é renomeado nem cadastrado de novo. A
--     linha "Cambagem e caster" da pesquisa NÃO entra: ela é a soma dos 4
--     nomes por lado que a 0030 já tem.
--
-- Idempotente: rodar de novo não duplica (o nome é comparado sem diferença
-- de maiúscula e de espaço nas pontas).

insert into categorias_servicos (nome)
select v.nome
from (values ('Óleo e Filtros'), ('Elétrica'), ('Ar-condicionado')) as v(nome)
where not exists (select 1 from ordens_servico)
on conflict (nome) do nothing;

insert into servicos (descricao, categoria_id, preco_padrao, ativo)
select v.descricao, cs.id, null, true
from (
  values
    -- borracharia
    ('Conserto de pneu furado', 'Pneus'),
    ('Conserto de pneu com manchão', 'Pneus'),
    ('Vulcanização', 'Pneus'),
    ('Desmontagem de pneu', 'Pneus'),
    ('Troca de válvula do pneu', 'Pneus'),
    ('Calibragem com nitrogênio', 'Pneus'),
    ('Troca de estepe ou de roda', 'Pneus'),
    ('Desempeno de roda de ferro', 'Pneus'),
    ('Desempeno de roda de liga leve', 'Pneus'),
    -- suspensão e amortecedores
    ('Troca de amortecedores (par)', 'Amortecedores'),
    ('Troca de bandeja', 'Suspensão'),
    ('Troca de pivô', 'Suspensão'),
    ('Troca de terminal de direção', 'Suspensão'),
    ('Troca de bieleta', 'Suspensão'),
    ('Troca de coxim ou kit batente', 'Suspensão'),
    ('Troca da suspensão dianteira completa', 'Suspensão'),
    ('Revisão de suspensão', 'Suspensão'),
    -- freios
    ('Troca de pastilha de freio', 'Freios'),
    ('Troca de disco e pastilha', 'Freios'),
    ('Troca de lona ou sapata e tambor', 'Freios'),
    -- óleo e filtros
    ('Troca de óleo do motor', 'Óleo e Filtros'),
    ('Troca de filtro de óleo', 'Óleo e Filtros'),
    ('Troca de filtro de ar', 'Óleo e Filtros'),
    ('Troca de filtro de combustível', 'Óleo e Filtros'),
    ('Troca de filtro de cabine', 'Óleo e Filtros'),
    ('Troca de óleo de câmbio', 'Óleo e Filtros'),
    -- elétrica e bateria
    ('Teste de bateria e alternador', 'Elétrica'),
    ('Troca de bateria', 'Elétrica'),
    ('Troca de lâmpada', 'Elétrica'),
    ('Troca de velas', 'Elétrica'),
    ('Diagnóstico com scanner', 'Elétrica'),
    -- ar-condicionado
    ('Higienização do ar-condicionado', 'Ar-condicionado'),
    ('Recarga de gás do ar-condicionado', 'Ar-condicionado'),
    -- outros
    ('Troca de correia dentada', 'Outros Serviços'),
    ('Troca do líquido de arrefecimento', 'Outros Serviços'),
    ('Limpeza de bicos injetores', 'Outros Serviços'),
    ('Troca de palhetas', 'Outros Serviços'),
    ('Troca de escapamento', 'Outros Serviços'),
    ('Revisão preventiva básica', 'Outros Serviços')
) as v(descricao, categoria_nome)
-- `left join`: se a categoria não existir (a loja apagou), o serviço entra
-- do mesmo jeito, sem categoria.
left join categorias_servicos cs on cs.nome = v.categoria_nome
where not exists (select 1 from ordens_servico)
  and not exists (
    select 1 from servicos s
    where lower(btrim(s.descricao)) = lower(btrim(v.descricao))
  );

insert into schema_versao (versao) values (72) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0073_pecas_janela.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0073: a JANELA de Peças e Estoque — primeira metade do lote 5 da
-- etapa 2 do TR-04.1 (tarefa #366). Os lotes anteriores: RH (0056), contas
-- (0061), Caixa (0062) e Clientes (0068/0069). A segunda metade, que FECHA as
-- tabelas, é a 0074.
--
-- POR QUE EM DUAS (o mesmo motivo da 0068). Esta só ACRESCENTA (duas views e
-- três funções) e não muda nada pra versão atual do programa. A versão nova
-- passa a ler por elas — pra todo mundo, inclusive quem tem o módulo —, então
-- ela precisa desta migration já aplicada; e a 0074, que fecha a porta,
-- precisa da versão nova já nos computadores. Ordem: 0073 → publicar e
-- liberar a versão → 0074.
--
-- O PROBLEMA. Quem não tem o módulo Estoque não vê a tela, mas a RLS de
-- `pecas` só exigia login (0015), e a de `estoque_movimentos` e
-- `contagens_estoque` só o acesso à loja (0032). Com a chave que está no
-- computador, qualquer balconista pedia pela API o CUSTO de todas as peças
-- (a margem da loja inteira), alterava preço, apagava peça e lançava
-- movimento de estoque à vontade.
--
-- O QUE NÃO PODE QUEBRAR JUNTO (decisões da dona na issue #366):
--
--   • VENDER, ORÇAR E EMITIR NOTA SEM O MÓDULO. Quem tem OS (ou Fornecedores,
--     ou Notas) escolhe a peça pela janela `pecas_janela`: código, descrição,
--     unidade, PREÇO DE VENDA, garantia e se está ativa. NUNCA o custo.
--
--   • O SALDO. A OS e a venda de balcão mostram quanto tem na prateleira. Em
--     vez de ler os movimentos (que passam a ser do módulo), o programa lê a
--     view `estoque_saldos`: um número por peça por loja, só das lojas de
--     quem pergunta. É a mesma conta de `calcularSaldoPorPeca`
--     (src/lib/estoque.ts): entrada soma, saída subtrai.
--
--   • O LUCRO DO CAIXA E DO INÍCIO. Quem tem Caixa (ou OS, ou o Início) vê o
--     lucro do dia, que precisa do custo de cada OS. `custo_das_ordens()`
--     devolve UM número por OS (nunca o custo de cada peça), com a mesma
--     regra de `custoUnitarioDoItem` (src/schemas/orcamento.ts).
--
--   • A NOTA FISCAL. NCM, CEST, CFOP, origem, CST e ICMS das peças da nota:
--     `dados_fiscais_das_pecas()`, pra uma lista de peças. Sem custo.
--
--   • CADASTRAR PEÇA DE DENTRO DA OS E DE FORNECEDORES. A peça avulsa que
--     ganha cadastro (#655) e a peça nova da nota de entrada (XML) passam por
--     `cadastrar_peca_rapida()`. Função, e não porta de INSERT na tabela,
--     porque o programa precisa do id de volta, e um insert com `returning`
--     exige também a policy de LEITURA (lição da 0058). Devolve só o id.
--
-- POR QUE AS VIEWS RODAM COM OS DIREITOS DO DONO (security_invoker = false):
-- medido na 0056 — com a base fechada, a view `security_invoker = true`
-- devolve ZERO linhas. A consequência é a regra de sempre (§6 item 69): o
-- filtro de quem pode ler tem que estar escrito DENTRO dela, e o `revoke` lá
-- embaixo tira a escrita (a `pecas_janela` é view simples, auto-atualizável).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A janela das peças: só o que o balcão precisa, nunca o custo
-- ===================================================================

drop view if exists pecas_janela;

create view pecas_janela
with (security_invoker = false, security_barrier = true)
as
  select p.id,
         p.codigo_interno,
         p.codigo_barras,
         p.descricao,
         p.unidade,
         p.preco_venda,
         p.prazo_garantia_dias,
         p.ativo,
         p.marca,
         p.modelo,
         p.medida,
         -- SE falta o custo (em branco ou zero, a regra do avisoPecaSemCusto),
         -- nunca QUANTO é: é o que mantém o aviso "peça sem preço de custo"
         -- na OS e no balcão sem entregar o número.
         coalesce(p.preco_custo, 0) = 0 as sem_custo
    from pecas p
   where (select operador_ativo_com_loja());

comment on view pecas_janela is
  'TR-04.1 lote 5 (0073). A parte de `pecas` que quem não tem o módulo '
  'Estoque pode ver: código, descrição, marca, modelo, medida, unidade, preço '
  'de venda, garantia, se está ativa e se está sem custo (sim/não, nunca o valor). Roda com os direitos do dono, então NÃO reage à RLS da '
  'tabela — é o where daqui que barra quem não é operador ativo com loja. '
  'Só SELECT é concedido: sem o revoke abaixo daria pra escrever na tabela '
  'por dentro dela. NUNCA acrescentar preco_custo.';

revoke all on pecas_janela from anon, authenticated;
grant select on pecas_janela to authenticated;

-- ===================================================================
-- 2. O saldo de cada peça, por loja (só as lojas de quem pergunta)
-- ===================================================================

-- O filtro de loja é escrito à mão (a view não reage à RLS de
-- estoque_movimentos): as lojas ligadas a quem está logado, e só se ele está
-- ativo. A subconsulta não depende da linha, então o Postgres a resolve uma
-- vez por consulta.
drop view if exists estoque_saldos;

create view estoque_saldos
with (security_invoker = false, security_barrier = true)
as
  select m.peca_id,
         m.loja_id,
         sum(case m.tipo when 'entrada' then m.quantidade else -m.quantidade end) as saldo
    from estoque_movimentos m
   where m.loja_id in (
           select ol.loja_id
             from operador_lojas ol
             join operadores o on o.id = ol.operador_id
            where ol.operador_id = auth.uid()
              and o.ativo
         )
   group by m.peca_id, m.loja_id;

comment on view estoque_saldos is
  'TR-04.1 lote 5 (0073). O saldo de cada peça em cada loja (entrada soma, '
  'saída subtrai — a conta de calcularSaldoPorPeca), só das lojas de quem '
  'está logado e ativo. Roda com os direitos do dono: o filtro de loja é o '
  'where daqui. Só SELECT. Nunca acrescentar custo nem o movimento em si.';

revoke all on estoque_saldos from anon, authenticated;
grant select on estoque_saldos to authenticated;

-- ===================================================================
-- 3. O custo de cada OS (o lucro do Caixa e do Início)
-- ===================================================================

-- Um número por OS, nunca o custo de cada peça. A conta é a de
-- `custoUnitarioDoItem` (src/schemas/orcamento.ts), item a item:
--   • serviço → custo do cadastro do serviço (0 se não tem, ou se o item
--     não aponta pra serviço nenhum);
--   • peça avulsa (peca_id nulo, #655) → o custo digitado no item; sem ele,
--     conta 0 e a OS sai com custo_completo = false;
--   • peça do cadastro → preco_custo da peça (0 se não tem, ou se a peça foi
--     apagada).
-- custo = soma de quantidade × unitário. Toda OS da lista que quem chama
-- alcança volta numa linha, mesmo sem item (custo 0, completo).
drop function if exists custo_das_ordens(uuid[]);

create function custo_das_ordens(p_ordens uuid[])
returns table (ordem_servico_id uuid, custo double precision, custo_completo boolean)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not (
       (select operador_tem_permissao('caixa'))
    or (select operador_tem_permissao('relatorios'))
    or (select operador_tem_permissao('ordens_servico'))
    or (select operador_tem_permissao('estoque'))
    or (select operador_tem_permissao('funcionarios'))
  ) then
    raise exception 'O custo das ordens é só de quem tem Caixa, Ordens de Serviço, Estoque, Relações ou Funcionários.'
      using errcode = '42501';
  end if;

  return query
    select o.id,
           -- Em double precision DE PROPÓSITO, não em numeric: é a conta que o
           -- programa sempre fez (JavaScript), e o lucro tem que dar o mesmo
           -- de antes, centavo por centavo. Em numeric, 4,5 × 32,33 dá
           -- 145,485 exatos; no programa dava 145,48499999999998, e o lucro
           -- arredondado mudava 1 centavo em cerca de 6% das OS com quantidade
           -- quebrada (achado da revisão final; testar-pecas-permissao.sql, 26b).
           coalesce(sum(
             i.quantidade::double precision *
             (case
               when i.tipo = 'servico' then coalesce(s.custo, 0)
               when i.peca_id is null  then coalesce(i.custo_unitario, 0)
               else coalesce(p.preco_custo, 0)
             end)::double precision
           ), 0),
           coalesce(bool_and(not (i.tipo = 'peca' and i.peca_id is null and i.custo_unitario is null)), true)
      from ordens_servico o
      left join ordens_servico_itens i on i.ordem_servico_id = o.id
      left join servicos s on i.tipo = 'servico' and s.id = i.servico_id
      left join pecas p    on i.tipo <> 'servico' and p.id = i.peca_id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
     group by o.id;
end;
$$;

comment on function custo_das_ordens(uuid[]) is
  'TR-04.1 lote 5 (0073). O custo de cada OS da lista (soma de quantidade × '
  'custo unitário, a regra de custoUnitarioDoItem), só das OS das lojas que '
  'quem chama acessa. custo_completo = false quando alguma peça avulsa está '
  'sem custo. Exige Caixa, OS, Estoque, Relações ou Funcionários. Nunca '
  'devolve o custo de uma peça, só o total da ordem.';

-- ===================================================================
-- 4. Os dados fiscais das peças da nota (sem custo)
-- ===================================================================

drop function if exists dados_fiscais_das_pecas(uuid[]);

create function dados_fiscais_das_pecas(p_pecas uuid[])
returns table (
  id uuid,
  codigo_interno text,
  codigo_barras text,
  descricao text,
  unidade text,
  ncm text,
  cest text,
  cfop_padrao text,
  origem text,
  cst_ou_csosn text,
  aliquota_icms numeric
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not (
       (select operador_tem_permissao('ordens_servico'))
    or (select operador_tem_permissao('notas_fiscais'))
    or (select operador_tem_permissao('fornecedores'))
    or (select operador_tem_permissao('estoque'))
    or (select operador_tem_permissao('relatorios'))
    or (select operador_tem_permissao('funcionarios'))
  ) or not (select operador_ativo_com_loja()) then
    raise exception 'Os dados fiscais das peças são só de quem tem Ordens de Serviço, Notas Fiscais, Fornecedores ou Estoque.'
      using errcode = '42501';
  end if;

  return query
    select p.id, p.codigo_interno, p.codigo_barras, p.descricao, p.unidade,
           p.ncm, p.cest, p.cfop_padrao, p.origem, p.cst_ou_csosn,
           p.aliquota_icms::numeric
      from pecas p
     where p.id = any (p_pecas);
end;
$$;

comment on function dados_fiscais_das_pecas(uuid[]) is
  'TR-04.1 lote 5 (0073). NCM, CEST, CFOP, origem, CST/CSOSN e alíquota de '
  'ICMS das peças pedidas, pra emitir a nota. Exige OS, Notas Fiscais, '
  'Fornecedores, Estoque, Relações ou Funcionários, e operador ativo com '
  'loja. NUNCA acrescentar preco_custo.';

-- ===================================================================
-- 5. O cadastro rápido de peça (OS e Fornecedores)
-- ===================================================================

-- Aceita as colunas do cadastro (`NovaPeca` em src/types/peca.ts: tudo menos
-- id e criado_em); qualquer outra chave é ignorada. Devolve só o id: o
-- programa já tem o resto, e quem não tem Estoque não pode ler a peça de
-- volta (é isso que o `returning` de um insert direto exigiria).
drop function if exists cadastrar_peca_rapida(jsonb);

create function cadastrar_peca_rapida(p_peca jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
volatile
as $$
declare
  v_peca pecas%rowtype;
  v_id uuid;
begin
  if not (
       (select operador_tem_permissao('estoque'))
    or (select operador_tem_permissao('ordens_servico'))
    or (select operador_tem_permissao('fornecedores'))
  ) or not (select operador_ativo_com_loja()) then
    raise exception 'Cadastrar peça fora do Estoque é só de quem tem Ordens de Serviço ou Fornecedores.'
      using errcode = '42501';
  end if;
  if p_peca is null or jsonb_typeof(p_peca) <> 'object'
     or nullif(btrim(p_peca ->> 'descricao'), '') is null then
    raise exception 'Preencha a descrição da peça.';
  end if;

  v_peca := jsonb_populate_record(null::pecas, p_peca);

  insert into pecas (
    codigo_interno, codigo_barras, descricao, marca, modelo, aplicacao,
    unidade, preco_custo, preco_venda, ncm, cest, cfop_padrao, origem,
    cst_ou_csosn, aliquota_icms, categoria_id, prazo_garantia_dias,
    estoque_minimo, medida, indice_carga_velocidade, dot, ativo
  )
  values (
    v_peca.codigo_interno, v_peca.codigo_barras, v_peca.descricao, v_peca.marca,
    v_peca.modelo, v_peca.aplicacao, v_peca.unidade, v_peca.preco_custo,
    v_peca.preco_venda, v_peca.ncm, v_peca.cest, v_peca.cfop_padrao, v_peca.origem,
    v_peca.cst_ou_csosn, v_peca.aliquota_icms, v_peca.categoria_id,
    v_peca.prazo_garantia_dias, v_peca.estoque_minimo, v_peca.medida,
    v_peca.indice_carga_velocidade, v_peca.dot, coalesce(v_peca.ativo, true)
  )
  returning pecas.id into v_id;

  return v_id;
end;
$$;

comment on function cadastrar_peca_rapida(jsonb) is
  'TR-04.1 lote 5 (0073). Cadastra UMA peça (as colunas de NovaPeca) pra quem '
  'tem Estoque, OS ou Fornecedores — a peça avulsa que ganha cadastro e a '
  'peça nova da nota de entrada. Devolve só o id, nunca a peça.';

-- `security definer` + o EXECUTE que o Postgres dá a PUBLIC: sem o revoke,
-- o anônimo chamaria as funções.
revoke all on function custo_das_ordens(uuid[]) from public, anon;
revoke all on function dados_fiscais_das_pecas(uuid[]) from public, anon;
revoke all on function cadastrar_peca_rapida(jsonb) from public, anon;
grant execute on function custo_das_ordens(uuid[]) to authenticated;
grant execute on function dados_fiscais_das_pecas(uuid[]) to authenticated;
grant execute on function cadastrar_peca_rapida(jsonb) to authenticated;

insert into schema_versao (versao) values (73) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0074_pecas_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0074: Peças e Estoque só pra quem tem o módulo — a segunda metade
-- do lote 5 do TR-04.1 (tarefa #366). A primeira, a 0073, abriu a janela
-- (`pecas_janela`, `estoque_saldos`) e as funções do balcão; esta FECHA as
-- três tabelas.
--
-- O PROBLEMA. Quem não tem o módulo Estoque não vê a tela, mas a RLS de
-- `pecas` só exigia login (0015) e a de `estoque_movimentos` e
-- `contagens_estoque` só o acesso à loja (0032): com a chave que está no
-- computador dava pra ler o custo de todas as peças, mudar preço, apagar peça
-- e lançar movimento de estoque à vontade.
--
-- QUEM FICA COM O QUÊ (decisões da dona, issue #366):
--   • `pecas` inteira, com custo: Estoque, Relações (lucratividade) e
--     Funcionários (comissão sobre o lucro). Escrever direto: só Estoque. Fora
--     dele, cadastro de peça só pela `cadastrar_peca_rapida()` (0073).
--   • `estoque_movimentos` e `contagens_estoque`: só Estoque, na loja dele.
--     A exceção é o INSERT de movimento, com três portas estreitas, todas na
--     loja de quem grava:
--       – OS: a baixa da peça usada (motivo 'uso_em_os', só saída). É o que
--         `adicionar_itens_ordem`, `editar_item_ordem` e `aprovar_orcamento`
--         (0071, que rodam como quem chama) e a venda de balcão gravam;
--       – OS: a devolução ao estoque (entrada com motivo 'ajuste'). É o que a
--         `editar_item_ordem` grava quando a quantidade de um item DIMINUI, e
--         o estoque inicial da peça avulsa que ganha cadastro;
--       – Fornecedores: a entrada da compra (entrada com motivo 'compra').
--     Venda, ajuste de saída e qualquer outro movimento, só com Estoque.
--     Quem não tem Estoque grava SEM `returning` (que exigiria a leitura).
--
-- ORDEM DE SUBIR. Com esta rodada, a versão anterior do programa perde, pra
-- quem não tem Estoque, a lista de peças da OS (lê `pecas` direto), o saldo e
-- a baixa com `returning`. Por isso a linha abaixo: o botão "Atualizar o banco
-- de todas as empresas" espera os computadores chegarem na versão que lê pela
-- janela: a 0.9.55, que já sai com este código (a dona, 28/10, PR #816).
-- versao-minima-do-programa: 0.9.55
--
-- Os quatro comandos em policies separadas, pelo motivo de sempre (0056):
-- uma `for all` sobrevivente reabriria o que a nova fecha, e comando sem
-- policy filtra a zero linhas sem erro nenhum (§6 item 15). A função de
-- permissão vai sempre dentro de `(select ...)`: assim o Postgres a calcula
-- uma vez por consulta, não uma vez por linha.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. pecas: lê quem tem Estoque, Relações ou Funcionários; escreve só Estoque
-- ===================================================================

drop policy if exists "pecas_acesso_temporario" on pecas;
drop policy if exists "pecas_acesso_autenticados" on pecas;
drop policy if exists "pecas_leitura" on pecas;
drop policy if exists "pecas_insercao" on pecas;
drop policy if exists "pecas_alteracao" on pecas;
drop policy if exists "pecas_exclusao" on pecas;

create policy "pecas_leitura" on pecas
  for select to authenticated
  using (
    (select operador_tem_permissao('estoque'))
    or (select operador_tem_permissao('relatorios'))
    or (select operador_tem_permissao('funcionarios'))
  );

create policy "pecas_insercao" on pecas
  for insert to authenticated
  with check ((select operador_tem_permissao('estoque')));

create policy "pecas_alteracao" on pecas
  for update to authenticated
  using ((select operador_tem_permissao('estoque')))
  with check ((select operador_tem_permissao('estoque')));

create policy "pecas_exclusao" on pecas
  for delete to authenticated
  using ((select operador_tem_permissao('estoque')));

-- ===================================================================
-- 2. estoque_movimentos: só Estoque, menos as três portas de INSERT
-- ===================================================================

drop policy if exists "estoque_movimentos_acesso_temporario" on estoque_movimentos;
drop policy if exists "estoque_movimentos_acesso_autenticados" on estoque_movimentos;
drop policy if exists "estoque_movimentos_acesso_por_loja" on estoque_movimentos;
drop policy if exists "estoque_movimentos_leitura" on estoque_movimentos;
drop policy if exists "estoque_movimentos_insercao" on estoque_movimentos;
drop policy if exists "estoque_movimentos_alteracao" on estoque_movimentos;
drop policy if exists "estoque_movimentos_exclusao" on estoque_movimentos;

create policy "estoque_movimentos_leitura" on estoque_movimentos
  for select to authenticated
  using (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  );

create policy "estoque_movimentos_insercao" on estoque_movimentos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('estoque'))
      or ((select operador_tem_permissao('ordens_servico')) and motivo = 'uso_em_os' and tipo = 'saida')
      or ((select operador_tem_permissao('ordens_servico')) and motivo = 'ajuste' and tipo = 'entrada')
      or ((select operador_tem_permissao('fornecedores')) and motivo = 'compra' and tipo = 'entrada')
    )
  );

create policy "estoque_movimentos_alteracao" on estoque_movimentos
  for update to authenticated
  using (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  )
  with check (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  );

create policy "estoque_movimentos_exclusao" on estoque_movimentos
  for delete to authenticated
  using (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  );

-- ===================================================================
-- 3. contagens_estoque: só Estoque, na loja dele
-- ===================================================================

drop policy if exists "contagens_estoque_acesso_autenticados" on contagens_estoque;
drop policy if exists "contagens_estoque_acesso_por_loja" on contagens_estoque;
drop policy if exists "contagens_estoque_leitura" on contagens_estoque;
drop policy if exists "contagens_estoque_insercao" on contagens_estoque;
drop policy if exists "contagens_estoque_alteracao" on contagens_estoque;
drop policy if exists "contagens_estoque_exclusao" on contagens_estoque;

create policy "contagens_estoque_leitura" on contagens_estoque
  for select to authenticated
  using (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  );

create policy "contagens_estoque_insercao" on contagens_estoque
  for insert to authenticated
  with check (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  );

create policy "contagens_estoque_alteracao" on contagens_estoque
  for update to authenticated
  using (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  )
  with check (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  );

create policy "contagens_estoque_exclusao" on contagens_estoque
  for delete to authenticated
  using (
    (select operador_tem_permissao('estoque'))
    and operador_tem_acesso_loja(loja_id)
  );

insert into schema_versao (versao) values (74) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0075_os_janelas.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0075: as JANELAS das ordens de serviço — primeira metade do lote 6
-- da etapa 2 do TR-04.1 (tarefa #367). Os lotes anteriores: RH (0056), contas
-- (0061), Caixa (0062), Clientes (0068/0069) e Peças (0073/0074). A segunda
-- metade, que FECHA as duas tabelas, é a 0076.
--
-- POR QUE EM DUAS (o mesmo motivo da 0068 e da 0073). Esta só ACRESCENTA
-- (cinco views e uma função) e não muda nada pra versão atual do programa. A
-- versão nova passa a ler por elas — pra todo mundo, inclusive quem tem o
-- módulo OS —, então ela precisa desta migration já aplicada; e a 0076, que
-- fecha a porta, precisa da versão nova já nos computadores. Ordem: 0075 →
-- publicar e liberar a 0.9.56 → 0076. (Esta não declara versão mínima, mas
-- o botão de atualizar os bancos só a solta depois da 0074, que espera a
-- 0.9.55 nos computadores; o porquê de este código não poder sair na 0.9.55
-- está no cabeçalho da 0076.)
--
-- O PROBLEMA. Quem não tem o módulo Ordens de Serviço não vê a tela, mas a
-- RLS de `ordens_servico` e `ordens_servico_itens` só exigia o acesso à loja
-- (0032). Com a chave que está no computador, qualquer operador da loja lia
-- todas as OS (com a observação, o problema relatado pelo cliente, o custo de
-- cada peça avulsa) e podia alterar, faturar ou apagar OS pela API.
--
-- QUEM LÊ OS SEM TER O MÓDULO, E O QUE CADA UM RECEBE (uma janela por tela):
--
--   • CAIXA (e o Início e Relações, que usam a mesma lista): o número, o tipo,
--     o status, o nome do cliente e os itens SÓ com quantidade, preço e
--     desconto — o suficiente pro total da OS (`totalOrdem`). O custo já vem
--     pronto de `custo_das_ordens` (0073). → `ordens_servico_caixa`.
--
--   • FUNCIONÁRIOS (a aba Comissões): só as OS FATURADAS, com vendedor,
--     técnico de cada item e o custo da peça avulsa (a comissão sobre o lucro;
--     Funcionários já vê o custo das peças desde a #366). →
--     `ordens_servico_comissoes`.
--
--   • GARANTIAS: uma linha por PEÇA vendida, com o prazo da peça, a data em
--     que a OS fechou, o cliente e a placa. → `ordens_servico_garantias`.
--
--   • NOTAS FISCAIS: o seletor "OS relacionada" e o nome do cliente da nota
--     arquivada. → `ordens_servico_notas`.
--
--   • CLIENTES: a ficha do veículo e a lista "clientes que sumiram". O que a
--     tela mostra hoje: número, datas, km, veículo e os itens (descrição,
--     quantidade, preço, desconto e o prazo de garantia da peça). →
--     `ordens_servico_clientes`.
--
-- ORÇAMENTO E RECUSADO NÃO SAEM POR JANELA NENHUMA (#379). Toda tela fora
-- da de OS já os tira com `contaNosNumeros` (src/schemas/orcamento.ts); a
-- janela não entrega o que a tela não mostra. O filtro é o mesmo do programa
-- (`STATUS_DE_ORCAMENTO`: 'orcamento' e 'recusado'). Nenhuma conta muda: o
-- Caixa nunca tem lançamento de orçamento (o programa não fatura orçamento,
-- `faturarOrdem`), e a OS faturada não volta a orçamento (a trava
-- `ck_ordens_servico_transicao_orcamento`, 0065).
--
-- A ORDEM DOS ITENS é a mesma de antes: sem `order by`, como o `join`
-- embutido da tela de OS (na prática, a ordem em que foram gravados). Ordenar
-- pelo `id` embaralharia a lista: o `id` é um UUID aleatório.
--
-- NENHUMA CONTA DE DINHEIRO MUDA. As janelas entregam os campos crus de cada
-- item (num array `itens`, em jsonb) e a conta continua onde sempre esteve,
-- no programa (`totalOrdem`, `comissoes.ts`) e na `custo_das_ordens`.
--
-- POR QUE AS VIEWS RODAM COM OS DIREITOS DO DONO (security_invoker = false):
-- medido na 0056 — com a base fechada, a view `security_invoker = true`
-- devolve ZERO linhas. A consequência é a regra de sempre (§6 item 69): o
-- filtro de LOJA e o de MÓDULO têm que estar escritos DENTRO de cada view, e
-- o `revoke` tira a escrita (uma view simples é auto-atualizável e escreveria
-- na tabela por cima das policies). A função de permissão vai sempre dentro
-- de `(select ...)`: assim o Postgres a calcula uma vez por consulta, e não
-- uma vez por linha.
--
-- POR QUE O NOME DO CLIENTE E OS ITENS VÊM COMO COLUNA (e não por `join`
-- embutido do PostgREST): o `join` embutido a partir de uma view atravessaria
-- pra `ordens_servico_itens`, que a 0076 fecha — e `join` em tabela fechada
-- não dá erro, devolve vazio (§6 item 69). Com a subconsulta dentro da view,
-- ela continua simples (sem `group by`), uma linha por OS, e o PostgREST
-- consegue embutir a view pela coluna `id`, que é o `id` de `ordens_servico`
-- (ex.: `ordem_servico:ordens_servico_caixa(numero, itens)` a partir de
-- `caixa_movimentos`).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A janela do Caixa (e do Início e de Relações)
-- ===================================================================

drop view if exists ordens_servico_caixa;

create view ordens_servico_caixa
with (security_invoker = false, security_barrier = true)
as
  select o.id,
         o.loja_id,
         o.numero,
         o.tipo,
         o.status,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome,
         -- Só o que o total da OS precisa. Sem descrição, sem custo.
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'quantidade',     i.quantidade,
                     'preco_unitario', i.preco_unitario,
                     'desconto',       i.desconto))
              from ordens_servico_itens i
             where i.ordem_servico_id = o.id),
           '[]'::jsonb
         ) as itens
    from ordens_servico o
   where o.status not in ('orcamento', 'recusado')
     and operador_tem_acesso_loja(o.loja_id)
     and (
       (select operador_tem_permissao('caixa'))
       or (select operador_tem_permissao('relatorios'))
     );

comment on view ordens_servico_caixa is
  'TR-04.1 lote 6 (0075). As OS do jeito que o Caixa, o Início e Relações '
  'precisam: número, tipo, status, nome do cliente e os itens só com '
  'quantidade, preço e desconto (o total). Sem orçamento nem recusado. '
  'Exige Caixa ou Relações, e só as '
  'lojas de quem pergunta. Roda com os direitos do dono, então NÃO reage à '
  'RLS das tabelas — os dois filtros são o where daqui. Só SELECT. NUNCA '
  'acrescentar custo, descrição, observação nem veículo.';

revoke all on ordens_servico_caixa from anon, authenticated;
grant select on ordens_servico_caixa to authenticated;

-- ===================================================================
-- 2. A janela das comissões (Funcionários): só as faturadas
-- ===================================================================

-- Só `faturada` porque é a única OS que gera comissão (src/schemas/
-- comissoes.ts). Quem cuida da comissão não precisa do que está aberto.
drop view if exists ordens_servico_comissoes;

create view ordens_servico_comissoes
with (security_invoker = false, security_barrier = true)
as
  select o.id,
         o.loja_id,
         o.numero,
         o.tipo,
         o.status,
         o.data_abertura,
         o.data_fechamento,
         o.vendedor_id,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome,
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'id',             i.id,
                     'tipo',           i.tipo,
                     'peca_id',        i.peca_id,
                     'servico_id',     i.servico_id,
                     'quantidade',     i.quantidade,
                     'preco_unitario', i.preco_unitario,
                     'desconto',       i.desconto,
                     'custo_unitario', i.custo_unitario,
                     'tecnico_id',     i.tecnico_id))
              from ordens_servico_itens i
             where i.ordem_servico_id = o.id),
           '[]'::jsonb
         ) as itens
    from ordens_servico o
   where o.status = 'faturada'
     and operador_tem_acesso_loja(o.loja_id)
     and (select operador_tem_permissao('funcionarios'));

comment on view ordens_servico_comissoes is
  'TR-04.1 lote 6 (0075). As OS FATURADAS, com vendedor e os itens com '
  'técnico e custo da peça avulsa — o que a aba Comissões de Funcionários '
  'precisa. Exige Funcionários, e só as lojas de quem pergunta (o where '
  'daqui: a view roda com os direitos do dono). Só SELECT.';

revoke all on ordens_servico_comissoes from anon, authenticated;
grant select on ordens_servico_comissoes to authenticated;

-- ===================================================================
-- 3. A janela das Garantias: uma linha por peça vendida
-- ===================================================================

-- A descrição e o prazo vêm do CADASTRO da peça (o que a tela usa hoje, pela
-- pecas_janela); a peça avulsa (peca_id nulo) e a peça apagada saem com os
-- dois nulos. O `left join` não multiplica linhas: as duas chaves são
-- primárias. Só a peça de OS FECHADA (`data_fechamento`) e que não é
-- orçamento nem recusado: o mesmo corte de `listarItensComGarantia`
-- (src/lib/garantias.ts), que ainda tira, no programa, a peça sem prazo.
drop view if exists ordens_servico_garantias;

create view ordens_servico_garantias
with (security_invoker = false, security_barrier = true)
as
  select i.id,
         i.quantidade,
         i.peca_id,
         p.descricao           as peca_descricao,
         p.prazo_garantia_dias,
         o.id                  as ordem_servico_id,
         o.status              as ordem_status,
         o.data_fechamento     as ordem_data_fechamento,
         o.loja_id,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome,
         o.veiculo_id,
         v.placa               as veiculo_placa
    from ordens_servico_itens i
    join ordens_servico o on o.id = i.ordem_servico_id
    left join pecas p     on p.id = i.peca_id
    left join veiculos v  on v.id = o.veiculo_id
   where i.tipo = 'peca'
     and o.data_fechamento is not null
     and o.status not in ('orcamento', 'recusado')
     and operador_tem_acesso_loja(o.loja_id)
     and (select operador_tem_permissao('garantias'));

comment on view ordens_servico_garantias is
  'TR-04.1 lote 6 (0075). Uma linha por peça vendida numa OS fechada (sem '
  'orçamento nem recusado): quantidade, a '
  'descrição e o prazo de garantia do cadastro, o status e a data de '
  'fechamento da OS, o cliente e a placa. Exige Garantias, e só as lojas de '
  'quem pergunta (o where daqui). Só SELECT. NUNCA acrescentar custo nem preço.';

revoke all on ordens_servico_garantias from anon, authenticated;
grant select on ordens_servico_garantias to authenticated;

-- ===================================================================
-- 4. A janela das Notas Fiscais: o seletor e o nome do cliente
-- ===================================================================

drop view if exists ordens_servico_notas;

create view ordens_servico_notas
with (security_invoker = false, security_barrier = true)
as
  select o.id,
         o.loja_id,
         o.numero,
         o.tipo,
         o.status,
         o.data_abertura,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome
    from ordens_servico o
   where o.status not in ('orcamento', 'recusado')
     and operador_tem_acesso_loja(o.loja_id)
     and (select operador_tem_permissao('notas_fiscais'));

comment on view ordens_servico_notas is
  'TR-04.1 lote 6 (0075). As OS pro seletor "OS relacionada" das Notas '
  'Fiscais e o nome do cliente da nota arquivada: número, tipo, status, data '
  'de abertura e cliente. Sem orçamento nem recusado. Exige Notas Fiscais, e '
  'só as lojas de quem pergunta '
  '(o where daqui). Só SELECT. Sem itens nem valores.';

revoke all on ordens_servico_notas from anon, authenticated;
grant select on ordens_servico_notas to authenticated;

-- ===================================================================
-- 5. A janela de Clientes: a ficha do veículo e "clientes que sumiram"
-- ===================================================================

-- Mostra o que essas duas telas mostram hoje (a issue pede pra confirmar com
-- a dona se a ficha precisa de tudo isso; enquanto não, nada some da tela).
-- Entra também quem tem OS, porque a ficha do veículo abre pelas duas
-- permissões. O prazo de garantia é o da peça cadastrada (nulo na avulsa).
drop view if exists ordens_servico_clientes;

create view ordens_servico_clientes
with (security_invoker = false, security_barrier = true)
as
  select o.id,
         o.loja_id,
         o.numero,
         o.tipo,
         o.status,
         o.data_abertura,
         o.data_fechamento,
         o.cliente_id,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome,
         o.veiculo_id,
         o.km_entrada,
         v.placa  as veiculo_placa,
         v.marca  as veiculo_marca,
         v.modelo as veiculo_modelo,
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'id',                  i.id,
                     'tipo',                i.tipo,
                     'peca_id',             i.peca_id,
                     'descricao',           i.descricao,
                     'quantidade',          i.quantidade,
                     'preco_unitario',      i.preco_unitario,
                     'desconto',            i.desconto,
                     'prazo_garantia_dias', p.prazo_garantia_dias))
              from ordens_servico_itens i
              left join pecas p on p.id = i.peca_id
             where i.ordem_servico_id = o.id),
           '[]'::jsonb
         ) as itens
    from ordens_servico o
    left join veiculos v on v.id = o.veiculo_id
   where o.status not in ('orcamento', 'recusado')
     and operador_tem_acesso_loja(o.loja_id)
     and (
       (select operador_tem_permissao('clientes'))
       or (select operador_tem_permissao('ordens_servico'))
     );

comment on view ordens_servico_clientes is
  'TR-04.1 lote 6 (0075). As OS do jeito que a ficha do veículo e a lista '
  '"clientes que sumiram" mostram: número, datas, km, cliente, veículo e os '
  'itens com descrição, quantidade, preço, desconto e o prazo de garantia da '
  'peça. Sem orçamento nem recusado. Exige Clientes ou OS, e só as lojas '
  'de quem pergunta (o where '
  'daqui). Só SELECT. NUNCA acrescentar custo nem observação.';

revoke all on ordens_servico_clientes from anon, authenticated;
grant select on ordens_servico_clientes to authenticated;

-- ===================================================================
-- 6. "Esta OS é desta loja?" sem depender de quem pergunta enxergar a OS
-- ===================================================================

-- As policies de INSERT do Caixa (0062) e de Contas a Receber (0061)
-- conferiam com um `exists` em `ordens_servico`, que roda com a RLS de quem
-- grava. Hoje dá certo porque todo mundo da loja enxerga as OS dela. Depois
-- da 0076, quem tem SÓ Contas a Receber deixa de enxergar — e receber uma
-- conta que nasceu de uma OS daria "violates row-level security policy" no
-- lançamento do Caixa. A função roda com os direitos do dono e responde só
-- sim/não; e confere ela mesma que quem pergunta acessa a loja, pra não virar
-- um jeito de sondar OS de outra loja (§6 item 75).
-- As duas policies que usam a função saem ANTES de dropar a função: senão,
-- na segunda rodada, o `drop function` pararia na dependência (§6 item 12).
drop policy if exists "caixa_movimentos_insercao" on caixa_movimentos;
drop policy if exists "contas_receber_insercao" on contas_receber;
drop function if exists ordem_servico_da_loja(uuid, uuid);

create function ordem_servico_da_loja(p_ordem uuid, p_loja uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select operador_tem_acesso_loja(p_loja)
     and exists (
           select 1 from ordens_servico
            where id = p_ordem
              and loja_id = p_loja
         );
$$;

comment on function ordem_servico_da_loja(uuid, uuid) is
  'TR-04.1 lote 6 (0075). Sim se a OS existe e é da loja informada, e quem '
  'pergunta acessa essa loja. Usada nas policies de INSERT do Caixa e de '
  'Contas a Receber, que não podem depender de quem grava enxergar a OS.';

-- `security definer` + o EXECUTE que o Postgres dá a PUBLIC: sem o revoke,
-- o anônimo chamaria a função.
revoke all on function ordem_servico_da_loja(uuid, uuid) from public, anon;
grant execute on function ordem_servico_da_loja(uuid, uuid) to authenticated;

-- As duas policies, iguais às da 0062 e da 0061, trocando só o `exists` pela
-- função. Recriadas inteiras: uma policy não se altera aos pedaços (os
-- `drop` estão lá em cima, antes do da função).
create policy "caixa_movimentos_insercao" on caixa_movimentos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and tipo = 'entrada'
        and ordem_servico_id is not null
        and ordem_servico_da_loja(ordem_servico_id, loja_id)
      )
      or (
        (select operador_tem_permissao('contas_pagar'))
        and tipo = 'saida'
        and ordem_servico_id is null
      )
      or (
        (select operador_tem_permissao('contas_receber'))
        and tipo = 'entrada'
        and (
          ordem_servico_id is null
          or ordem_servico_da_loja(ordem_servico_id, loja_id)
        )
      )
    )
  );

create policy "contas_receber_insercao" on contas_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('contas_receber'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and ordem_servico_id is not null
        and ordem_servico_da_loja(ordem_servico_id, loja_id)
      )
    )
  );

insert into schema_versao (versao) values (75) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0076_os_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0076: Ordens de Serviço só pra quem tem o módulo — a segunda
-- metade do lote 6 do TR-04.1 (tarefa #367). A primeira, a 0075, abriu as
-- cinco janelas (Caixa, Comissões, Garantias, Notas e Clientes) e trocou o
-- `exists` das policies de INSERT do Caixa e de Contas a Receber por uma
-- função; esta FECHA as duas tabelas.
--
-- O PROBLEMA. A RLS de `ordens_servico` e `ordens_servico_itens` só exigia o
-- acesso à loja (0032): com a chave que está no computador, qualquer operador
-- da loja lia todas as OS, com observação e custo de peça avulsa, e alterava,
-- faturava ou apagava OS pela API.
--
-- QUEM FICA COM O QUÊ (issue #367):
--   • Ler as duas tabelas inteiras: Ordens de Serviço e Relações. Relações
--     continua lendo direto porque a Lucratividade mostra a OS item a item, e
--     ela já vê o custo de tudo desde a #366.
--   • Gravar (criar, alterar, apagar) OS e itens: só Ordens de Serviço. O
--     gatilho do número (0037/0065) e as funções da 0071 rodam como quem
--     chama, e quem chama tem o módulo — nada muda pra eles.
--   • A loja do item é conferida pela função `ordem_servico_acessivel`, que
--     substitui o `exists` da 0032 (medido mais rápido, seção 2).
--   • O resto lê pela janela da sua tela (0075), e quem só tem Contas a
--     Receber continua lançando no Caixa a entrada de uma conta ligada a uma
--     OS, pela função `ordem_servico_da_loja` (0075).
--
-- ORDEM DE SUBIR. Com esta rodada, a versão anterior do programa perde, pra
-- quem não tem OS, a lista do Caixa com o nome e o total da OS, as comissões,
-- as garantias, o cliente da nota, a ficha do veículo e o Início (que lia
-- `ordens_servico` direto). Por isso a linha abaixo: o botão "Atualizar o
-- banco de todas as empresas" espera os computadores chegarem na versão que
-- lê pelas janelas, a 0.9.56.
--
-- POR QUE NÃO PODE SER A 0.9.55. A 0074 (já na main) espera a 0.9.55 nos
-- computadores, e o robô de atualizar os bancos (`acharCorte`, em
-- scripts/atualizar-bancos.mjs) segura junto todas as migrations que vêm
-- depois dela — a 0075 inclusive. Uma 0.9.55 que lesse pelas janelas
-- precisaria da 0075 no banco antes de chegar nas lojas, e a 0075 só entra
-- depois da 0.9.55 nos computadores: as telas fora da OS quebrariam no meio.
-- Então a ordem é:
--   1. publicar e liberar a 0.9.55 SEM este código (o da #367);
--   2. rodar a 0074 e a 0075 (o botão as solta quando todos estão na 0.9.55);
--   3. publicar e liberar a 0.9.56, que lê pelas janelas;
--   4. rodar esta, a 0076 (o botão a solta quando todos estão na 0.9.56).
-- versao-minima-do-programa: 0.9.56
--
-- Os quatro comandos em policies separadas, pelo motivo de sempre (0056):
-- uma `for all` sobrevivente reabriria o que a nova fecha, e comando sem
-- policy filtra a zero linhas sem erro nenhum (§6 item 15). A função de
-- permissão vai sempre dentro de `(select ...)`: assim o Postgres a calcula
-- uma vez por consulta, não uma vez por linha.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. ordens_servico: lê quem tem OS ou Relações; grava só OS
-- ===================================================================

drop policy if exists "ordens_servico_acesso_temporario" on ordens_servico;
drop policy if exists "ordens_servico_acesso_autenticados" on ordens_servico;
drop policy if exists "ordens_servico_acesso_por_loja" on ordens_servico;
drop policy if exists "ordens_servico_leitura" on ordens_servico;
drop policy if exists "ordens_servico_insercao" on ordens_servico;
drop policy if exists "ordens_servico_alteracao" on ordens_servico;
drop policy if exists "ordens_servico_exclusao" on ordens_servico;

create policy "ordens_servico_leitura" on ordens_servico
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('ordens_servico'))
      or (select operador_tem_permissao('relatorios'))
    )
  );

create policy "ordens_servico_insercao" on ordens_servico
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
  );

create policy "ordens_servico_alteracao" on ordens_servico
  for update to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
  )
  with check (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
  );

create policy "ordens_servico_exclusao" on ordens_servico
  for delete to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
  );

-- ===================================================================
-- 2. ordens_servico_itens: as mesmas regras, com a loja vinda da OS
-- ===================================================================

-- O item não tem loja_id próprio: a loja é a da OS dele. A 0032 conferia com
-- um `exists` em `ordens_servico` dentro da policy. Medido com 5 mil OS e 20
-- mil itens numa loja, a lista de OS inteira (como o programa pede, num
-- PostgREST 12) levou 3,7 s pra quem tem OS com o `exists` e 3,0 s com esta
-- função — o custo estimado da leitura dos itens cai de 56 mil pra 20 mil,
-- longe do JIT (§6 item 75). Como a função roda com os direitos do dono e
-- não herda RLS nenhuma, ela mesma confere a loja de quem pergunta, e só
-- responde sim/não (não serve pra descobrir de que loja é uma OS). O módulo
-- fica na policy, fora dela.
drop policy if exists "ordens_servico_itens_acesso_temporario" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_acesso_autenticados" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_acesso_por_loja" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_leitura" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_insercao" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_alteracao" on ordens_servico_itens;
drop policy if exists "ordens_servico_itens_exclusao" on ordens_servico_itens;
-- (as policies que usam a função saem antes dela: senão, na segunda rodada,
-- o `drop function` pararia na dependência — §6 item 12)
drop function if exists ordem_servico_acessivel(uuid);

create function ordem_servico_acessivel(p_ordem uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from ordens_servico o
      join operador_lojas ol
        on ol.loja_id = o.loja_id
       and ol.operador_id = auth.uid()
     where o.id = p_ordem
  );
$$;

comment on function ordem_servico_acessivel(uuid) is
  'TR-04.1 lote 6 (0076). Sim se a OS existe e é de uma loja de quem '
  'pergunta. É a conferência de loja das policies de ordens_servico_itens '
  '(o item não tem loja própria). Não confere módulo: isso é da policy.';

-- `security definer` + o EXECUTE que o Postgres dá a PUBLIC: sem o revoke,
-- o anônimo chamaria a função.
revoke all on function ordem_servico_acessivel(uuid) from public, anon;
grant execute on function ordem_servico_acessivel(uuid) to authenticated;

create policy "ordens_servico_itens_leitura" on ordens_servico_itens
  for select to authenticated
  using (
    (
      (select operador_tem_permissao('ordens_servico'))
      or (select operador_tem_permissao('relatorios'))
    )
    and ordem_servico_acessivel(ordem_servico_id)
  );

create policy "ordens_servico_itens_insercao" on ordens_servico_itens
  for insert to authenticated
  with check (
    (select operador_tem_permissao('ordens_servico'))
    and ordem_servico_acessivel(ordem_servico_id)
  );

create policy "ordens_servico_itens_alteracao" on ordens_servico_itens
  for update to authenticated
  using (
    (select operador_tem_permissao('ordens_servico'))
    and ordem_servico_acessivel(ordem_servico_id)
  )
  with check (
    (select operador_tem_permissao('ordens_servico'))
    and ordem_servico_acessivel(ordem_servico_id)
  );

create policy "ordens_servico_itens_exclusao" on ordens_servico_itens
  for delete to authenticated
  using (
    (select operador_tem_permissao('ordens_servico'))
    and ordem_servico_acessivel(ordem_servico_id)
  );

insert into schema_versao (versao) values (76) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0077_busca_global.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0077: a BUSCA GERAL do Ctrl+K (tarefa #372).
--
-- O QUE É. Uma caixa só, aberta com Ctrl+K em qualquer tela, que acha
-- veículo pela placa, cliente pelo nome, OS pelo número, peça pela descrição,
-- código ou código de barras, e fornecedor pelo nome ou CNPJ. O programa faz
-- UMA chamada, `buscar_global()`, e recebe até 5 resultados de cada tipo.
--
-- POR QUE UMA FUNÇÃO, E NÃO CINCO CONSULTAS DA TELA. Desde o TR-04.1 as
-- tabelas de clientes, veículos, OS e peças estão fechadas pra quem não tem o
-- módulo (0069, 0074, 0076). A busca precisa olhar as cinco de uma vez, cada
-- uma com a sua regra, e devolver SÓ o que a pessoa pode ver. Escrever essa
-- regra num lugar só, no banco, é o que garante que ninguém acha pela busca o
-- que não acharia pela tela.
--
-- QUEM VÊ O QUÊ (o operador precisa estar ativo e ter alguma loja):
--   • veículo e cliente: quem tem Clientes OU Ordens de Serviço. Sai só o que
--     a janela da 0068 já mostra pra quem tem OS: nome do cliente e placa,
--     marca, modelo e cor do carro. NUNCA telefone, CPF ou endereço.
--   • OS: quem tem Ordens de Serviço, e só da loja aberta no programa (e só se
--     a pessoa tem acesso a ela).
--   • peça: quem tem Estoque. Nunca o custo. Só a peça ativa.
--   • fornecedor: quem tem Fornecedores. Só o fornecedor ativo.
--
-- A FUNÇÃO NÃO CONFIA NA TELA. Ela mesma limpa o termo: tira espaço das
-- pontas, acento e maiúscula pro nome; tira tudo que não é letra ou número
-- pra placa ("abc-1d23" e "ABC1D23" são a mesma); e só procura OS quando o
-- termo é só número (pode ter # e espaço). Termo com menos de 2 letras não
-- procura nada.
--
-- OS ÍNDICES. Sem eles, cada letra digitada leria as tabelas inteiras. Com
-- eles, a placa responde em poucos milissegundos mesmo com dez lojas (medido
-- na tarefa). O nome usa o índice "trigrama" (extensão pg_trgm), que serve
-- pra "contém"; a placa, um índice comum, que serve pra "começa com".
--
-- POR QUE `sem_acento` E NÃO A EXTENSÃO `unaccent`. Índice só aceita função
-- que dá sempre o mesmo resultado (immutable), e a `unaccent` não é. A
-- `sem_acento` é um `translate` simples, com as letras do português.
--
-- ORDEM DE SUBIR. Esta migration só ACRESCENTA (duas funções de apoio, a
-- busca e os índices) e não muda nada pra versão atual do programa. Mas o
-- botão "Atualizar o banco de todas as empresas" segura tudo que vem depois
-- da 0076 até os computadores chegarem na 0.9.56 — esta inclusive. A linha
-- abaixo só deixa isso escrito, pra o aviso do programa ("o banco está
-- atrasado") não acender nas lojas enquanto o botão espera (#757). A tela
-- da busca precisa funcionar (calada) num banco que ainda não tem a função.
-- versao-minima-do-programa: 0.9.56
--
-- Idempotente: seguro rodar de novo. Apaga e recria a busca, os índices e as
-- funções de apoio, nessa ordem (os índices dependem das funções).

-- ===================================================================
-- 1. A extensão do índice trigrama
-- ===================================================================

-- No Supabase as extensões ficam no schema `extensions`; num Postgres comum
-- (o dos testes), ele não existe e a extensão vai pro `public`. Se ela já
-- estiver instalada em qualquer lugar, nada muda.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_trgm') then
    if exists (select 1 from pg_namespace where nspname = 'extensions') then
      create extension pg_trgm with schema extensions;
    else
      create extension pg_trgm;
    end if;
  end if;
end
$$;

-- ===================================================================
-- 2. Apaga o que esta migration cria (pra recriar igual)
-- ===================================================================

drop function if exists buscar_global(text, uuid, integer);

drop index if exists clientes_nome_busca_idx;
drop index if exists fornecedores_nome_busca_idx;
drop index if exists pecas_descricao_busca_idx;
drop index if exists pecas_codigo_interno_busca_idx;
drop index if exists pecas_codigo_barras_idx;
drop index if exists veiculos_placa_busca_idx;
drop index if exists ordens_servico_numero_busca_idx;

drop function if exists sem_acento(text);
drop function if exists placa_normalizada(text);

-- ===================================================================
-- 3. As duas funções de apoio (as mesmas no índice e na busca)
-- ===================================================================

-- "João Peçanha" → "joao pecanha". Minúscula e sem acento.
--
-- SEM `set search_path` DE PROPÓSITO, e com `pg_catalog.` escrito em cada
-- função de dentro: com o `set`, o Postgres não consegue "abrir" a função
-- dentro da consulta e a chama uma vez por linha, com custo — medido com dez
-- lojas, a busca por nome levava mais de 10 vezes mais (135 ms contra 10). Escrevendo o `pg_catalog.`, ninguém troca o
-- `translate` por outro, e a função continua pequena o bastante pra abrir.
create function sem_acento(p_texto text)
returns text
language sql
immutable
parallel safe
as $$
  select pg_catalog.translate(pg_catalog.lower(p_texto),
                              'áàâãäéèêëíìîïóòôõöúùûüçñ',
                              'aaaaaeeeeiiiiooooouuuucn');
$$;

comment on function sem_acento(text) is
  'Busca geral (0077). Minúscula e sem acento, pra "joao" achar "João". '
  'Immutable de propósito: é a expressão dos índices da busca, então NUNCA '
  'mudar o corpo sem recriar os índices (a migration apaga e recria tudo).';

-- "abc-1d23" → "ABC1D23". Só letra e número, em maiúscula.
-- Sem `set search_path`, pelo mesmo motivo da sem_acento.
create function placa_normalizada(p_placa text)
returns text
language sql
immutable
parallel safe
as $$
  select pg_catalog.upper(pg_catalog.regexp_replace(p_placa, '[^A-Za-z0-9]', '', 'g'));
$$;

comment on function placa_normalizada(text) is
  'Busca geral (0077). A placa só com letra e número, em maiúscula, pra '
  '"abc-1d23" achar "ABC1D23". Immutable: é a expressão do índice da placa.';

-- São funções puras (não leem tabela nenhuma), então qualquer um pode usar.
-- A busca, que lê as tabelas, é que fica fechada.

-- ===================================================================
-- 4. Os índices
-- ===================================================================

-- O trigrama precisa do nome da classe de operador com o schema da extensão,
-- que muda entre o Supabase (`extensions`) e o Postgres dos testes (`public`).
do $$
declare
  v_esquema text;
begin
  select n.nspname into v_esquema
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'pg_trgm';

  execute format(
    'create index clientes_nome_busca_idx on clientes using gin (sem_acento(nome) %I.gin_trgm_ops)',
    v_esquema);
  execute format(
    'create index fornecedores_nome_busca_idx on fornecedores using gin (sem_acento(nome) %I.gin_trgm_ops)',
    v_esquema);
  execute format(
    'create index pecas_descricao_busca_idx on pecas using gin (sem_acento(descricao) %I.gin_trgm_ops)',
    v_esquema);
end
$$;

-- "Começa com": índice comum com text_pattern_ops (o que faz o `like 'ABC%'`
-- usar o índice em qualquer idioma do banco).
create index veiculos_placa_busca_idx
  on veiculos (placa_normalizada(placa) text_pattern_ops);

create index pecas_codigo_interno_busca_idx
  on pecas (lower(codigo_interno) text_pattern_ops);

create index pecas_codigo_barras_idx
  on pecas (codigo_barras);

-- A OS pelo número: o índice da 0037 (loja_id, numero) acha o número
-- exato, mas não o "começa com" (9876 → 98761), que é texto. Sem este, a
-- busca lia todas as OS da loja a cada tecla.
create index ordens_servico_numero_busca_idx
  on ordens_servico (loja_id, (numero::text) text_pattern_ops)
  where numero is not null;

-- Os índices de expressão só ganham estatística com o ANALYZE; sem ela, o
-- Postgres escolhe mal o caminho até o autovacuum passar (medido: a placa
-- lia a tabela de clientes inteira).
analyze clientes;
analyze veiculos;
analyze ordens_servico;
analyze pecas;
analyze fornecedores;

-- ===================================================================
-- 5. A busca
-- ===================================================================

create function buscar_global(p_termo text, p_loja_id uuid, p_limite integer default 5)
returns table (tipo text, id uuid, titulo text, detalhe text, veiculo_id uuid)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
declare
  v_limite    integer := least(greatest(coalesce(p_limite, 5), 1), 20);
  v_termo     text    := sem_acento(btrim(coalesce(p_termo, '')));
  -- O termo dentro do `like`, com % e _ escapados: senão "_" acharia tudo.
  v_like      text;
  v_placa     text    := placa_normalizada(coalesce(p_termo, ''));
  v_digitos   text    := regexp_replace(coalesce(p_termo, ''), '\D', '', 'g');
  v_so_numero boolean := regexp_replace(btrim(coalesce(p_termo, '')), '[\s#]', '', 'g') ~ '^[0-9]+$';
  -- CNPJ só quando o termo não tem letra (números, ponto, barra, traço):
  -- senão a placa "ABC1D23" viraria "123" e traria fornecedor pelo CNPJ.
  v_cnpj      boolean := btrim(coalesce(p_termo, '')) ~ '^[0-9./\s-]+$';
  v_barras    text    := btrim(coalesce(p_termo, ''));
  v_clientes  boolean;
  v_os        boolean;
begin
  if not (select operador_ativo_com_loja()) then
    return;
  end if;
  if length(v_termo) < 2 then
    return;
  end if;

  v_like     := replace(replace(replace(v_termo, '\', '\\'), '%', '\%'), '_', '\_');
  v_clientes := (select operador_tem_permissao('clientes'));
  v_os       := (select operador_tem_permissao('ordens_servico'));

  -- ---- veículo, pela placa (começa com) ----------------------------
  if (v_clientes or v_os) and length(v_placa) >= 2 then
    return query
      select 'veiculo'::text,
             v.id,
             v.placa,
             nullif(concat_ws(' · ',
                              nullif(btrim(concat_ws(' ', v.marca, v.modelo)), ''),
                              nullif(btrim(v.cor), ''),
                              c.nome), ''),
             v.id
        from veiculos v
        join clientes c on c.id = v.cliente_id
       where placa_normalizada(v.placa) like v_placa || '%'
       order by placa_normalizada(v.placa), v.id
       limit v_limite;
  end if;

  -- ---- cliente, pelo nome (contém; quem começa com vem antes) --------
  if v_clientes or v_os then
    return query
      select 'cliente'::text,
             a.id,
             a.nome,
             carros.placas,
             carros.primeiro
        from (
          select c.id, c.nome, (sem_acento(c.nome) like v_like || '%') as comeca
            from clientes c
           where sem_acento(c.nome) like '%' || v_like || '%'
             and c.id <> '00000000-0000-0000-0000-00000000c000'
           order by 3 desc, c.nome, c.id
           limit v_limite
        ) a
        left join lateral (
          -- Só as placas: nunca telefone, CPF ou endereço.
          -- Em ordem pela placa limpa: "abc-1d23" e "ABC1D24" ficam juntas
          -- em qualquer idioma do banco.
          select string_agg(v.placa, ', ' order by placa_normalizada(v.placa), v.id) as placas,
                 (array_agg(v.id order by placa_normalizada(v.placa), v.id))[1] as primeiro
            from veiculos v
           where v.cliente_id = a.id
        ) carros on true
       order by a.comeca desc, a.nome, a.id;
  end if;

  -- ---- OS, pelo número, só da loja aberta ---------------------------
  if v_os and v_so_numero and v_digitos <> ''
     and p_loja_id is not null and operador_tem_acesso_loja(p_loja_id) then
    return query
      select 'os'::text,
             o.id,
             o.numero::text,
             concat_ws(' · ',
                       c.nome,
                       v.placa,
                       case o.status
                         when 'em_andamento' then 'Em andamento'
                         when 'concluida'    then 'Concluída'
                         when 'faturada'     then 'Faturada'
                         else o.status
                       end),
             o.veiculo_id
        from ordens_servico o
        join clientes c      on c.id = o.cliente_id
        left join veiculos v on v.id = o.veiculo_id
       where o.loja_id = p_loja_id
         and o.numero is not null
         and o.numero::text like v_digitos || '%'
       -- Pelo tamanho e depois pelo número (12, 120, 121...): dá a mesma
       -- ordem que pelo número, mas sem isto o Postgres preferia andar o
       -- índice da 0037 em ordem e ler todas as OS da loja (medido).
       order by length(o.numero::text), o.numero
       limit v_limite;
  end if;

  -- ---- peça: descrição (contém), código (começa com), código de barras
  if (select operador_tem_permissao('estoque')) then
    return query
      select 'peca'::text,
             p.id,
             p.descricao,
             -- Nunca o custo.
             nullif(concat_ws(' · ',
                              nullif(btrim(p.codigo_interno), ''),
                              nullif(btrim(p.marca), ''),
                              nullif(btrim(p.medida), '')), ''),
             null::uuid
        from pecas p
       -- Só a peça em uso: a desativada continua achável na tela do Estoque
       -- (pedido da dona no PR #857).
       where p.ativo
         and (sem_acento(p.descricao) like '%' || v_like || '%'
              or lower(p.codigo_interno) like v_like || '%'
              or p.codigo_barras = v_barras)
       order by (p.codigo_barras = v_barras or lower(p.codigo_interno) like v_like || '%'
                 or sem_acento(p.descricao) like v_like || '%') desc nulls last,
                p.descricao, p.id
       limit v_limite;
  end if;

  -- ---- fornecedor: nome (contém) ou CNPJ (começa com) -----------------
  if (select operador_tem_permissao('fornecedores')) then
    return query
      select 'fornecedor'::text,
             f.id,
             f.nome,
             coalesce(nullif(btrim(f.cnpj), ''),
                      nullif(concat_ws('/', nullif(btrim(f.cidade), ''), nullif(btrim(f.uf), '')), '')),
             null::uuid
        from fornecedores f
       -- Só o fornecedor em uso, como a peça acima (PR #857).
       where f.ativo
         and (sem_acento(f.nome) like '%' || v_like || '%'
              or (v_cnpj and length(v_digitos) >= 2
                  and regexp_replace(coalesce(f.cnpj, ''), '\D', '', 'g') like v_digitos || '%'))
       order by (sem_acento(f.nome) like v_like || '%') desc, f.nome, f.id
       limit v_limite;
  end if;
end;
$$;

comment on function buscar_global(text, uuid, integer) is
  'Busca geral do Ctrl+K (0077). Até p_limite (1 a 20) resultados por tipo: '
  'veiculo e cliente (Clientes ou OS), os (OS, só da loja p_loja_id e com '
  'acesso a ela), peca (Estoque) e fornecedor (Fornecedores). Limpa o termo '
  'sozinha. Nunca devolve telefone, CPF, endereço ou custo: só nome, placa, '
  'marca, modelo, cor, número e status.';

revoke all on function buscar_global(text, uuid, integer) from public, anon;
grant execute on function buscar_global(text, uuid, integer) to authenticated;

insert into schema_versao (versao) values (77) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0078_percentual_tributos_simples.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0078: o percentual dos tributos do Simples, por loja (#866).
--
-- O PROBLEMA. A NFS-e Nacional (a da loja do Simples, PR #839) exige o grupo
-- totTrib: sem ele o Ambiente Nacional recusa a nota (ensaio de 03/11). Pro
-- optante do Simples, o que vai ali é o pTotTribSN, o percentual aproximado
-- dos tributos que a empresa paga no Simples. Esse número muda de empresa pra
-- empresa (depende da faixa do faturamento) e quem sabe é a contabilidade, não
-- o sistema. Até aqui o programa mandava 0 fixo, provisório.
--
-- A DECISÃO (a dona, 04/11/2026). Uma coluna nos Dados fiscais da loja:
--   • `percentual_tributos_simples`, de 0 a 100, com duas casas — a mesma
--     precisão da `aliquota_iss` (0048);
--   • opcional: vazio manda 0 na nota, pra não travar a emissão de quem
--     ainda não recebeu o número da contabilidade;
--   • só é usada na NFS-e Nacional, e só pela loja do Simples. NFC-e e a
--     NFS-e municipal não leem.
--
-- ORDEM DE SUBIR. Coluna nova e opcional: esta migration sobe ANTES da
-- versão do programa, como as outras (o programa antigo nem sabe que ela
-- existe). Por isso não declara versão mínima do programa.
--
-- A trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Coluna nova nasce vazia, então
-- nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

alter table configuracoes_fiscais_loja
  add column if not exists percentual_tributos_simples numeric(5,2);

alter table configuracoes_fiscais_loja
  drop constraint if exists ck_config_fiscal_percentual_tributos_simples;
alter table configuracoes_fiscais_loja
  add constraint ck_config_fiscal_percentual_tributos_simples
  check (percentual_tributos_simples between 0 and 100);

comment on column configuracoes_fiscais_loja.percentual_tributos_simples is
  'Percentual aproximado dos tributos do Simples (pTotTribSN da NFS-e Nacional), de 0 a 100. Vem da contabilidade. Vazio: a nota vai com 0.';

insert into schema_versao (versao) values (78) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0079_cadastrar_peca_do_item_trava.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0079: ligar a peça avulsa ao cadastro com a ordem travada
-- (tarefa #803, caso 1). O mesmo caminho da 0071 (#706).
--
-- O PROBLEMA. "Cadastrar agora" na emissão da nota (#655) liga um item de
-- peça avulsa a uma peça do cadastro e, se a ordem já é OS, baixa o estoque.
-- Até aqui quem fazia isso era o programa (cadastrarPecaDoItem, em
-- src/lib/ordensServico.ts), em pedidos separados ao banco: gravava o
-- vínculo e decidia a baixa pela situação da ordem QUE ESTAVA NA TELA. Se
-- outro computador aprovava o orçamento no mesmo instante, a aprovação lia
-- os itens antes do vínculo (a peça ainda avulsa, sem baixa) e este
-- computador, achando que ainda era orçamento, também não baixava: a OS
-- ficava com uma peça do cadastro que nunca saiu do estoque.
--
-- O QUE ESTA MIGRATION CRIA: cadastrar_peca_do_item(item, peça, operador),
-- uma transação só:
--   1. trava a linha da ordem (`select ... for update`, decisão 1 da 0071):
--      uma aprovação no meio espera, ou é esperada;
--   2. liga a peça, só se o item ainda é peça avulsa desta ordem (nunca troca
--      a peça de um item do cadastro nem põe peça num serviço);
--   3. se a ordem já é OS (qualquer situação fora orçamento/recusado,
--      inclusive faturada, que é quando a nota sai), baixa a quantidade do
--      item COMO ESTÁ NO BANCO, no depósito padrão, com o nome do documento —
--      as mesmas duas funções pequenas da 0071;
--   4. marca quem mexeu por último.
-- Devolve true se ligou; false se não achou o item (ou a ordem, pela RLS de
-- quem chama) ou se o item já não é peça avulsa (outro computador ligou
-- antes). Nada é gravado nesses casos.
--
-- TUDO OU NADA (decisão 2 da 0071). Antes, se a baixa falhava a peça ficava
-- ligada mesmo assim e a tela mandava lançar a saída à mão. Agora, sem
-- depósito ativo, ligar a peça numa OS falha INTEIRO: o item continua
-- avulso, e a mensagem diz pra cadastrar ou reativar um depósito.
--
-- RODA COMO QUEM CHAMA (`security invoker`, decisão 3 da 0071): não
-- atravessa a RLS; quem não enxerga a ordem recebe false. Nenhuma policy muda.
--
-- ORDEM AO SUBIR: migration ANTES da versão do programa que chama esta
-- função (a de antes não usa e continua igual, com o mesmo risco raro). Só
-- acrescenta uma função; por isso NÃO tem a linha de versão mínima.
--
-- Idempotente: seguro rodar de novo.

drop function if exists cadastrar_peca_do_item(uuid, uuid, uuid);

create or replace function cadastrar_peca_do_item(
  p_item uuid,
  p_peca uuid,
  p_operador uuid
)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem_id uuid;
  v_ordem ordens_servico%rowtype;
  v_item ordens_servico_itens%rowtype;
begin
  select ordem_servico_id into v_ordem_id from ordens_servico_itens where id = p_item;
  if not found then
    return false;
  end if;

  -- A trava (decisão 1 da 0071).
  select * into v_ordem from ordens_servico where id = v_ordem_id for update;
  if not found then
    return false;
  end if;

  -- Só agora, com a ordem presa, o vínculo: só pega o item se ele ainda é
  -- peça avulsa desta ordem.
  update ordens_servico_itens
     set peca_id = p_peca
   where id = p_item
     and ordem_servico_id = v_ordem.id
     and tipo = 'peca'
     and peca_id is null
  returning * into v_item;
  if not found then
    return false;
  end if;

  -- Já é OS: a peça sai do estoque agora, com a quantidade do banco.
  if v_ordem.status not in ('orcamento', 'recusado') then
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    values
      (v_item.peca_id, deposito_padrao_da_loja(v_ordem.loja_id), 'saida', v_item.quantidade, 'uso_em_os',
       nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo),
       v_ordem.loja_id);
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = v_ordem.id;
  return true;
end;
$$;

comment on function cadastrar_peca_do_item(uuid, uuid, uuid) is
  '#803. Liga a peça do cadastro a um item de peça avulsa, com a linha da ordem '
  'travada (for update) até o fim; se a ordem já é OS (inclusive faturada), baixa a '
  'quantidade do item na mesma transação ("saida", "uso_em_os", referência = nome do '
  'documento). Devolve false se não achou o item/ordem ou se o item já não é peça '
  'avulsa. Pela RLS de quem chama.';

-- O Postgres dá EXECUTE a PUBLIC (e o Supabase ao `anon`) em toda função
-- nova. Mesmo rodando como quem chama, só quem está logado.
revoke all on function cadastrar_peca_do_item(uuid, uuid, uuid) from public, anon;
grant execute on function cadastrar_peca_do_item(uuid, uuid, uuid) to authenticated;

insert into schema_versao (versao) values (79) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0080_fornecedores_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0080: Fornecedores, pedidos de compra e cotações só pra quem tem
-- o módulo — o lote 7 do TR-04.1 (tarefa #880).
--
-- O PROBLEMA. Quem não tem o módulo Fornecedores não vê a tela, mas a RLS de
-- `fornecedores` e `cotacoes_pecas` só exigia login (0039, 0042) e a de
-- `pedidos_compra` e `pedidos_compra_itens` só o acesso à loja (0039): com a
-- chave que está no computador dava pra ler e mexer em tudo pela API. E o
-- preço de compra da cotação e do item do pedido costuma ser o mesmo número
-- do custo da peça, que o lote 5 (0074) escondeu: este lote fecha de vez
-- (docs/licoes.md, item 1).
--
-- QUEM FICA COM O QUÊ (o mesmo padrão dos lotes 4 a 6, a dona, #782):
--   • `fornecedores` e `cotacoes_pecas` (catálogo da empresa toda): ler e
--     gravar só com Fornecedores (ou admin).
--   • `pedidos_compra` e `pedidos_compra_itens`: só com Fornecedores (ou
--     admin) E na loja dele, como antes; o item herda a loja pelo pedido,
--     pela função `pedido_compra_acessivel` (seção 4).
--
-- NENHUMA JANELA. O mapa de quem lê e grava (#880, 05/11/2026): só as telas
-- de src/pages/fornecedores/ (por src/lib/fornecedores.ts, pedidosCompra.ts e
-- cotacoesPecas.ts), atrás do módulo Fornecedores. A `juntar_pecas` (0067)
-- mexe nos itens de pedido e nas cotações, mas é `security definer` e só de
-- admin: não muda. A entrada da compra no estoque é a porta estreita que a
-- 0074 já abriu pra Fornecedores.
--
-- ORDEM DE SUBIR. Só fecha o que a versão atual do programa já esconde atrás
-- do módulo, então não precisa esperar versão nenhuma: NÃO tem a linha de
-- versão mínima do programa. O botão "Atualizar o banco de todas as
-- empresas" aplica em ordem, então ela entra depois da 0076 (que espera a
-- 0.9.56) e da 0077, da 0078 e da 0079.
--
-- Os quatro comandos em policies separadas, pelo motivo de sempre (0056):
-- uma `for all` sobrevivente reabriria o que a nova fecha, e comando sem
-- policy filtra a zero linhas sem erro nenhum (§6 item 15). A função de
-- permissão vai sempre dentro de `(select ...)`: assim o Postgres a calcula
-- uma vez por consulta, não uma vez por linha.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. fornecedores: só Fornecedores
-- ===================================================================

drop policy if exists "fornecedores_acesso_autenticados" on fornecedores;
drop policy if exists "fornecedores_leitura" on fornecedores;
drop policy if exists "fornecedores_insercao" on fornecedores;
drop policy if exists "fornecedores_alteracao" on fornecedores;
drop policy if exists "fornecedores_exclusao" on fornecedores;

create policy "fornecedores_leitura" on fornecedores
  for select to authenticated
  using ((select operador_tem_permissao('fornecedores')));

create policy "fornecedores_insercao" on fornecedores
  for insert to authenticated
  with check ((select operador_tem_permissao('fornecedores')));

create policy "fornecedores_alteracao" on fornecedores
  for update to authenticated
  using ((select operador_tem_permissao('fornecedores')))
  with check ((select operador_tem_permissao('fornecedores')));

create policy "fornecedores_exclusao" on fornecedores
  for delete to authenticated
  using ((select operador_tem_permissao('fornecedores')));

-- ===================================================================
-- 2. cotacoes_pecas: só Fornecedores
-- ===================================================================

drop policy if exists "cotacoes_pecas_acesso_autenticados" on cotacoes_pecas;
drop policy if exists "cotacoes_pecas_leitura" on cotacoes_pecas;
drop policy if exists "cotacoes_pecas_insercao" on cotacoes_pecas;
drop policy if exists "cotacoes_pecas_alteracao" on cotacoes_pecas;
drop policy if exists "cotacoes_pecas_exclusao" on cotacoes_pecas;

create policy "cotacoes_pecas_leitura" on cotacoes_pecas
  for select to authenticated
  using ((select operador_tem_permissao('fornecedores')));

create policy "cotacoes_pecas_insercao" on cotacoes_pecas
  for insert to authenticated
  with check ((select operador_tem_permissao('fornecedores')));

create policy "cotacoes_pecas_alteracao" on cotacoes_pecas
  for update to authenticated
  using ((select operador_tem_permissao('fornecedores')))
  with check ((select operador_tem_permissao('fornecedores')));

create policy "cotacoes_pecas_exclusao" on cotacoes_pecas
  for delete to authenticated
  using ((select operador_tem_permissao('fornecedores')));

-- ===================================================================
-- 3. pedidos_compra: só Fornecedores, na loja dele
-- ===================================================================

drop policy if exists "pedidos_compra_acesso_por_loja" on pedidos_compra;
drop policy if exists "pedidos_compra_leitura" on pedidos_compra;
drop policy if exists "pedidos_compra_insercao" on pedidos_compra;
drop policy if exists "pedidos_compra_alteracao" on pedidos_compra;
drop policy if exists "pedidos_compra_exclusao" on pedidos_compra;

create policy "pedidos_compra_leitura" on pedidos_compra
  for select to authenticated
  using ((select operador_tem_permissao('fornecedores')) and operador_tem_acesso_loja(loja_id));

create policy "pedidos_compra_insercao" on pedidos_compra
  for insert to authenticated
  with check ((select operador_tem_permissao('fornecedores')) and operador_tem_acesso_loja(loja_id));

create policy "pedidos_compra_alteracao" on pedidos_compra
  for update to authenticated
  using ((select operador_tem_permissao('fornecedores')) and operador_tem_acesso_loja(loja_id))
  with check ((select operador_tem_permissao('fornecedores')) and operador_tem_acesso_loja(loja_id));

create policy "pedidos_compra_exclusao" on pedidos_compra
  for delete to authenticated
  using ((select operador_tem_permissao('fornecedores')) and operador_tem_acesso_loja(loja_id));

-- ===================================================================
-- 4. pedidos_compra_itens: só Fornecedores, na loja do pedido
-- ===================================================================
-- O item não tem loja própria: ela vem do pedido. Antes (0039) era um
-- `exists` em `pedidos_compra`, que roda com a RLS de quem pergunta — e,
-- agora que o pedido exige o módulo, ele HERDARIA a regra: um teste que tira
-- o módulo da policy do item passaria verde (aconteceu na #880, a mesma
-- lição do lote 6, docs/licoes.md item 1). Como na 0076, a loja vai por uma
-- função `security definer` que só confere a loja, e o módulo fica escrito
-- num lugar só: aqui.

drop policy if exists "pedidos_compra_itens_acesso_por_loja" on pedidos_compra_itens;
drop policy if exists "pedidos_compra_itens_leitura" on pedidos_compra_itens;
drop policy if exists "pedidos_compra_itens_insercao" on pedidos_compra_itens;
drop policy if exists "pedidos_compra_itens_alteracao" on pedidos_compra_itens;
drop policy if exists "pedidos_compra_itens_exclusao" on pedidos_compra_itens;
-- (as policies que usam a função saem antes dela: senão, na segunda rodada,
-- o `drop function` pararia na dependência — §6 item 12)
drop function if exists pedido_compra_acessivel(uuid);

create function pedido_compra_acessivel(p_pedido uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from pedidos_compra pc
      join operador_lojas ol
        on ol.loja_id = pc.loja_id
       and ol.operador_id = auth.uid()
     where pc.id = p_pedido
  );
$$;

comment on function pedido_compra_acessivel(uuid) is
  'TR-04.1 lote 7 (0080). Sim se o pedido de compra existe e é de uma loja de '
  'quem pergunta. É a conferência de loja das policies de pedidos_compra_itens '
  '(o item não tem loja própria). Não confere módulo: isso é da policy.';

-- `security definer` + o EXECUTE que o Postgres dá a PUBLIC: sem o revoke,
-- o anônimo chamaria a função.
revoke all on function pedido_compra_acessivel(uuid) from public, anon;
grant execute on function pedido_compra_acessivel(uuid) to authenticated;

create policy "pedidos_compra_itens_leitura" on pedidos_compra_itens
  for select to authenticated
  using ((select operador_tem_permissao('fornecedores')) and pedido_compra_acessivel(pedido_compra_id));

create policy "pedidos_compra_itens_insercao" on pedidos_compra_itens
  for insert to authenticated
  with check ((select operador_tem_permissao('fornecedores')) and pedido_compra_acessivel(pedido_compra_id));

create policy "pedidos_compra_itens_alteracao" on pedidos_compra_itens
  for update to authenticated
  using ((select operador_tem_permissao('fornecedores')) and pedido_compra_acessivel(pedido_compra_id))
  with check ((select operador_tem_permissao('fornecedores')) and pedido_compra_acessivel(pedido_compra_id));

create policy "pedidos_compra_itens_exclusao" on pedidos_compra_itens
  for delete to authenticated
  using ((select operador_tem_permissao('fornecedores')) and pedido_compra_acessivel(pedido_compra_id));

insert into schema_versao (versao) values (80) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0081_pix_da_loja.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0081: a chave Pix da loja (#456).
--
-- O PROBLEMA. Na cobrança (a mensagem de WhatsApp de conta a receber) e no
-- faturamento da OS, o cliente pergunta "qual o Pix?" e alguém dita ou digita
-- a chave na mão, todo dia. A tarefa #456 põe ali o Pix "copia e cola" (e o
-- QR do faturamento), montado pelo próprio programa. Pra montar, o programa
-- precisa saber, por loja: a chave Pix, o nome de quem recebe e a cidade —
-- os três vão dentro do código do Pix (o "BR Code" do Banco Central).
--
-- A DECISÃO. Uma tabela `configuracoes_pix`, uma linha por loja (a chave
-- primária é o `loja_id`, como `configuracoes_garantia`):
--   • `chave`: a chave Pix como a loja cadastrou no banco dela (CPF/CNPJ só
--     com números, e-mail, telefone com +55 ou a chave aleatória). Até 77
--     letras, o limite do campo da chave dentro do BR Code;
--   • `nome_recebedor`: até 25 letras, o limite do BR Code;
--   • `cidade_recebedor`: até 15 letras, o limite do BR Code;
--   • as três travas não deixam campo em branco (só espaço também não vale).
--
-- A SEGURANÇA. A chave Pix é pra onde vai o dinheiro do cliente. Se o
-- balconista pudesse trocá-la pela dele, o cliente pagaria certinho, pra
-- pessoa errada, e ninguém perceberia até fechar o caixa. Por isso:
--   • LER: quem tem acesso à loja (o balconista precisa, pra montar a
--     cobrança e o QR do faturamento);
--   • GRAVAR, ALTERAR e APAGAR: só o admin daquela loja.
-- Uma policy por comando (nunca uma `for all`): as policies se somam com OU,
-- então uma `for all` aberta reabriria a escrita pra todo mundo. E a tabela
-- entra na trilha de auditoria (0053): se a chave mudar, fica registrado
-- quem mudou, o valor antigo e o novo.
--
-- ORDEM DE SUBIR. Tabela nova e opcional: esta migration sobe ANTES da
-- versão do programa, como as outras (o programa antigo nem sabe que ela
-- existe). Por isso não declara versão mínima do programa. E a tela tem que
-- funcionar com a tabela ausente (sem Pix configurado, a cobrança sai como
-- antes, sem o copia e cola).
--
-- As travas têm nome `ck_<tabela>_<regra>` porque a tela traduz cada uma
-- numa frase em português (src/lib/errors.ts). Tabela nova nasce vazia,
-- então nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_pix (
  loja_id uuid primary key references lojas (id),
  chave text not null,
  nome_recebedor text not null,
  cidade_recebedor text not null,
  atualizado_em timestamptz not null default now()
);

-- As travas: em branco não vale, e o tamanho é o máximo que cabe no BR Code
-- (o tamanho conta o texto inteiro, do jeito que vai pro código do Pix).
alter table configuracoes_pix drop constraint if exists ck_config_pix_chave;
alter table configuracoes_pix
  add constraint ck_config_pix_chave
  check (char_length(btrim(chave)) >= 1 and char_length(chave) <= 77);

alter table configuracoes_pix drop constraint if exists ck_config_pix_nome_recebedor;
alter table configuracoes_pix
  add constraint ck_config_pix_nome_recebedor
  check (char_length(btrim(nome_recebedor)) >= 1 and char_length(nome_recebedor) <= 25);

alter table configuracoes_pix drop constraint if exists ck_config_pix_cidade_recebedor;
alter table configuracoes_pix
  add constraint ck_config_pix_cidade_recebedor
  check (char_length(btrim(cidade_recebedor)) >= 1 and char_length(cidade_recebedor) <= 15);

comment on table configuracoes_pix is
  'A chave Pix da loja, pro Pix copia e cola da cobrança e do faturamento (#456). Uma linha por loja. Todo mundo da loja lê; só o admin da loja grava.';

alter table configuracoes_pix enable row level security;

-- LER: quem tem acesso à loja.
drop policy if exists "configuracoes_pix_leitura" on configuracoes_pix;
create policy "configuracoes_pix_leitura" on configuracoes_pix
  for select to authenticated
  using (operador_tem_acesso_loja(loja_id));

-- GRAVAR, ALTERAR, APAGAR: só o admin daquela loja (a chave é pra onde vai
-- o dinheiro do cliente).
drop policy if exists "configuracoes_pix_insercao" on configuracoes_pix;
create policy "configuracoes_pix_insercao" on configuracoes_pix
  for insert to authenticated
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "configuracoes_pix_alteracao" on configuracoes_pix;
create policy "configuracoes_pix_alteracao" on configuracoes_pix
  for update to authenticated
  using (operador_e_admin_da_loja(loja_id))
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "configuracoes_pix_exclusao" on configuracoes_pix;
create policy "configuracoes_pix_exclusao" on configuracoes_pix
  for delete to authenticated
  using (operador_e_admin_da_loja(loja_id));

-- A trilha de auditoria (0053): quem trocou a chave, de qual pra qual.
drop trigger if exists trigger_auditoria on configuracoes_pix;
create trigger trigger_auditoria
  after insert or update or delete on configuracoes_pix
  for each row execute function registrar_auditoria('loja_id');

insert into schema_versao (versao) values (81) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0082_link_avaliacao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0082: o link de avaliação no Google, por loja (#459).
--
-- O PROBLEMA. Avaliação no Google é o que traz cliente novo pra borracharia,
-- e quem pede é o balcão, na hora em que o cliente está satisfeito. Hoje isso
-- depende de alguém lembrar de mandar o link, procurando em outro lugar.
--
-- A DECISÃO (a dona, 22/10/2026). Um botão "Pedir avaliação" na OS faturada e
-- na venda de balcão, que abre o WhatsApp com o link da loja:
--   • o link fica nas Configurações, um por loja (cada loja tem a própria
--     página no Google);
--   • o botão SÓ aparece quando a loja tem link: sem link, nada muda na tela;
--   • o link precisa começar com https:// (é o que o Google entrega, e um
--     link quebrado na mensagem pro cliente é pior que nenhum).
--
-- POR QUE UMA TABELA SÓ PRA ISSO, e não uma coluna nos Dados fiscais: o link
-- não tem nada de fiscal, e a tela de WhatsApp já é quem cuida das mensagens.
-- O desenho é o da `configuracoes_garantia` (0018): uma linha por loja, com o
-- `loja_id` de chave. A linha só existe quando a loja tem link; apagar o link
-- é apagar a linha. Nada a semear: loja sem linha é loja sem botão.
--
-- QUEM LÊ E GRAVA. Mesma regra das outras configurações por loja
-- (`configuracoes_whatsapp`, 0052): quem tem acesso à loja lê e grava. O "só
-- admin edita" é da tela, como no resto de Configurações.
--
-- ORDEM DE SUBIR. Tabela nova e opcional: esta migration sobe ANTES da versão
-- do programa, como as outras (o programa antigo nem sabe que ela existe). Por
-- isso não declara versão mínima do programa.
--
-- A trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Tabela nova nasce vazia, então
-- nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_avaliacao (
  loja_id uuid primary key references lojas (id),
  link_google text not null,
  atualizado_em timestamptz not null default now()
);

-- O link começa com https://, tem alguma coisa depois e não tem espaço em
-- branco no meio (um espaço quebra o link dentro da mensagem do WhatsApp).
alter table configuracoes_avaliacao
  drop constraint if exists ck_configuracoes_avaliacao_link_https;
alter table configuracoes_avaliacao
  add constraint ck_configuracoes_avaliacao_link_https
  check (link_google ~ '^https://[^[:space:]]+$');

comment on table configuracoes_avaliacao is
  'O link de avaliação no Google de cada loja (#459). Uma linha por loja; sem linha, o botão "Pedir avaliação" não aparece.';

alter table configuracoes_avaliacao enable row level security;

drop policy if exists "configuracoes_avaliacao_acesso_por_loja" on configuracoes_avaliacao;
create policy "configuracoes_avaliacao_acesso_por_loja" on configuracoes_avaliacao
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

insert into schema_versao (versao) values (82) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0083_importacao_lotes.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0083: os lotes de importação de clientes e veículos, e o
-- "desfazer" (tarefa #457, FN-15 parte 1).
--
-- O PROBLEMA. Uma loja que já usa outro sistema não troca pra recadastrar
-- 2.000 clientes na mão. O programa passa a importar a planilha de clientes e
-- veículos que o sistema antigo exporta — e uma importação errada (coluna
-- trocada, arquivo errado) precisa ter volta sem ninguém apagar cliente por
-- cliente.
--
-- O DESENHO.
--   • Cada importação é um LOTE (`importacao_lotes`): quem importou, quando, o
--     nome do arquivo, quantas linhas e quantos clientes/veículos entraram, e
--     se foi desfeito (quando e por quem). Sem `loja_id`: `clientes` e
--     `veiculos` são da empresa inteira, e o lote também.
--   • `clientes` e `veiculos` ganham `importacao_lote_id` (opcional): a marca
--     de "veio daquele lote". Cadastro feito à mão fica com ela vazia.
--   • `desfazer_importacao(lote)` apaga o que veio do lote e DEVOLVE o que não
--     pôde apagar, com o motivo (seção 4).
--   • "Já existe" só pula (decisão 2 da dona, 10/11): o lote nunca altera um
--     cliente que já estava lá, então desfazer é só apagar o que ele criou.
--
-- QUEM PODE (decisão 3 da dona, 10/11). Importar é gravação em massa de dado
-- pessoal: só o ADMINISTRADOR, com o módulo Clientes. Ler, criar e alterar
-- lote exige as duas coisas; apagar lote, ninguém (o histórico fica, e não há
-- policy de delete — lacuna declarada em supabase/testes-rls/). Os clientes e
-- veículos em si continuam gravados pelas policies que já existem (0069): a
-- marca do lote é só mais uma coluna.
--
-- ORDEM DE SUBIR. Só soma (tabela, coluna opcional, função): o programa
-- antigo nem sabe que elas existem. Por isso NÃO declara versão mínima do
-- programa, e sobe antes da versão, como as outras.
--
-- Idempotente: seguro rodar de novo. A coluna nova usa `add column if not
-- exists` (dropar a coluna apagaria a marca de todo lote já importado); o
-- resto segue a regra de dropar o nome final antes de criar.

-- ===================================================================
-- 1. a tabela dos lotes
-- ===================================================================

create table if not exists importacao_lotes (
  id               uuid primary key default gen_random_uuid(),
  tipo             text not null default 'clientes',
  nome_arquivo     text,
  operador_id      uuid default auth.uid() references operadores (id) on delete set null,
  criado_em        timestamptz not null default now(),
  total_linhas     int not null default 0,
  clientes_criados int not null default 0,
  veiculos_criados int not null default 0,
  desfeito_em      timestamptz,
  desfeito_por     uuid references operadores (id) on delete set null
);

-- As partes 2 (peças) e 3 (contas a receber) da importação vão somar tipos a
-- esta lista, cada uma na sua migration.
alter table importacao_lotes drop constraint if exists ck_importacao_lotes_tipo;
alter table importacao_lotes
  add constraint ck_importacao_lotes_tipo check (tipo in ('clientes'));

comment on table importacao_lotes is
  'Cada importação por planilha (#457). Desfazer é pela função desfazer_importacao; o lote nunca é apagado.';

-- ===================================================================
-- 2. a marca do lote em clientes e veículos
-- ===================================================================
-- `on delete set null`: o programa nunca apaga lote, mas, se alguém apagar
-- um pelo SQL Editor, o cliente fica — perde só a marca. Um `cascade` aqui
-- apagaria os clientes junto, calado.

alter table clientes
  add column if not exists importacao_lote_id uuid
  references importacao_lotes (id) on delete set null;
alter table veiculos
  add column if not exists importacao_lote_id uuid
  references importacao_lotes (id) on delete set null;

-- Quase todo cliente tem a marca vazia: o índice só guarda os que têm.
drop index if exists clientes_importacao_lote_id_idx;
create index clientes_importacao_lote_id_idx on clientes (importacao_lote_id)
  where importacao_lote_id is not null;
drop index if exists veiculos_importacao_lote_id_idx;
create index veiculos_importacao_lote_id_idx on veiculos (importacao_lote_id)
  where importacao_lote_id is not null;

-- As duas chaves que apontam pra clientes/veículos e não tinham índice. Sem
-- elas, cada veículo apagado faz o banco ler TODAS as OS (pra cumprir o
-- `on delete set null`), e cada cliente, todas as contas. Medido com 2.000
-- importados contra 20 mil OS: o desfazer caiu de 2,3 s pra 0,27 s. Servem
-- também pra apagar veículo e cliente à mão, e pra ficha do veículo.
drop index if exists ordens_servico_veiculo_id_idx;
create index ordens_servico_veiculo_id_idx on ordens_servico (veiculo_id)
  where veiculo_id is not null;
drop index if exists contas_receber_cliente_id_idx;
create index contas_receber_cliente_id_idx on contas_receber (cliente_id)
  where cliente_id is not null;

-- ===================================================================
-- 3. RLS: só o administrador com o módulo Clientes
-- ===================================================================
-- Uma policy por comando (0056): uma `for all` sobrevivente reabriria o que
-- estas fecham. As funções vão dentro de `(select ...)`: o Postgres as calcula
-- uma vez por consulta, não uma por linha. Sem policy de delete, de propósito.

alter table importacao_lotes enable row level security;

drop policy if exists "importacao_lotes_leitura" on importacao_lotes;
drop policy if exists "importacao_lotes_insercao" on importacao_lotes;
drop policy if exists "importacao_lotes_alteracao" on importacao_lotes;
drop policy if exists "importacao_lotes_exclusao" on importacao_lotes;

create policy "importacao_lotes_leitura" on importacao_lotes
  for select to authenticated
  using ((select operador_tem_permissao('clientes'))
         and (select operador_atual_e_admin_de_alguma_loja()));

-- O lote nasce em nome de quem está logado, nunca de outra pessoa.
create policy "importacao_lotes_insercao" on importacao_lotes
  for insert to authenticated
  with check ((select operador_tem_permissao('clientes'))
              and (select operador_atual_e_admin_de_alguma_loja())
              and operador_id = (select auth.uid()));

create policy "importacao_lotes_alteracao" on importacao_lotes
  for update to authenticated
  using ((select operador_tem_permissao('clientes'))
         and (select operador_atual_e_admin_de_alguma_loja()))
  with check ((select operador_tem_permissao('clientes'))
              and (select operador_atual_e_admin_de_alguma_loja()));

-- ===================================================================
-- 4. desfazer_importacao: apaga o lote e diz o que ficou
-- ===================================================================
-- Decisão 4 da dona (10/11): desfaz o que der e lista o que ficou, com o
-- motivo. Devolve
--   { "veiculos_apagados": n, "clientes_apagados": n,
--     "mantidos": [ { "tipo": "cliente"|"veiculo", "id", "nome", "motivo" } ] }
-- ("nome" é o nome do cliente, ou a placa do veículo).
--
-- O PERIGO SÃO AS CHAVES QUE NÃO DÃO ERRO. `veiculos.cliente_id` é `on delete
-- cascade` (0001): apagar um cliente do lote levaria junto um veículo
-- cadastrado à mão depois. `ordens_servico.veiculo_id` é `on delete set null`
-- (0005): apagar um veículo do lote que ganhou OS deixaria a OS sem veículo.
-- Nenhum dos dois avisa. Por isso a função CONFERE POR EXISTÊNCIA antes de
-- apagar, e só pega o `foreign_key_violation` como rede de segurança.
--
-- E A LISTA DE CHAVES VEM DO PRÓPRIO BANCO (pg_constraint), não escrita aqui:
-- hoje são `ordens_servico` (cliente e veículo) e `contas_receber` (cliente),
-- mas uma tabela nova que aponte pra `clientes` ou `veiculos` (agendamento,
-- venda...) entra na conferência sozinha, sem ninguém lembrar desta função. O
-- teste prova isso com uma tabela inventada de `on delete set null`.
--
-- POR QUE `security definer` (docs/licoes.md, itens 13, 69, 74 e 75). Com
-- `security invoker`, a conferência obedeceria à RLS de quem chama — e um
-- admin de uma loja só NÃO ENXERGA a OS da outra loja. A conferência diria
-- "sem OS", o `delete` passaria, e o `on delete set null` (que roda como dono
-- da tabela, por cima da RLS) tiraria o veículo da OS da outra loja, calado.
-- O teste monta exatamente esse caso (checagem 7c). Como `definer` passa por
-- cima da RLS, a função confere a permissão ela mesma, logo na entrada (as
-- mesmas duas regras das policies do lote), só mexe em linha marcada com
-- AQUELE lote, tem `search_path` fixo e não é executável pelo anônimo.
--
-- CORRIDA. Os clientes e veículos do lote são travados (`for update`) antes de
-- conferir: uma OS ou um veículo novo apontando pra eles, gravado ao mesmo
-- tempo, espera o desfazer terminar (e então falha pela chave, porque a linha
-- sumiu) — nunca entra entre a conferência e o `delete`.
--
-- O que fica continua com a marca do lote: dá pra saber de onde veio.

drop function if exists desfazer_importacao(uuid);

create function desfazer_importacao(p_lote uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lote              importacao_lotes%rowtype;
  v_mantidos          jsonb := '[]'::jsonb;
  v_veiculos_ficam    uuid[] := '{}';
  v_clientes_ficam    uuid[] := '{}';
  v_veiculos_apagados int := 0;
  v_clientes_apagados int := 0;
  v_ids               uuid[];
  v_motivo            text;
  fk                  record;
  r                   record;
begin
  if not (operador_tem_permissao('clientes') and operador_atual_e_admin_de_alguma_loja()) then
    raise exception 'Só o administrador, com o módulo Clientes, pode desfazer uma importação.'
      using errcode = '42501';
  end if;

  -- a trava do lote também impede dois "desfazer" ao mesmo tempo
  select * into v_lote from importacao_lotes where id = p_lote for update;
  if not found then
    raise exception 'Essa importação não existe.' using errcode = 'P0002';
  end if;
  if v_lote.desfeito_em is not null then
    raise exception 'Essa importação já foi desfeita.';
  end if;

  perform 1 from veiculos where importacao_lote_id = p_lote for update;
  perform 1 from clientes where importacao_lote_id = p_lote for update;

  -- ---- veículos: fica o que alguma tabela aponta ---------------------------
  -- (a OS primeiro, pra que o motivo dela ganhe de um genérico)
  for fk in
    select c.conrelid::regclass as tabela, a.attname as coluna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'veiculos'::regclass
       and cardinality(c.conkey) = 1
     order by (c.conrelid = 'ordens_servico'::regclass) desc, c.conrelid::regclass::text, a.attname
  loop
    execute format(
      'select coalesce(array_agg(distinct t.%1$I), ''{}'') from %2$s t
        where t.%1$I in (select v.id from veiculos v where v.importacao_lote_id = $1)',
      fk.coluna, fk.tabela)
      into v_ids using p_lote;
    v_motivo := case fk.tabela::text
                  when 'ordens_servico' then 'já tem ordem de serviço'
                  else 'é usado em ' || fk.tabela::text
                end;
    for r in
      select v.id, v.placa from veiculos v
       where v.id = any (v_ids) and not (v.id = any (v_veiculos_ficam))
       order by v.placa
    loop
      v_veiculos_ficam := v_veiculos_ficam || r.id;
      v_mantidos := v_mantidos || jsonb_build_object(
        'tipo', 'veiculo', 'id', r.id, 'nome', r.placa, 'motivo', v_motivo);
    end loop;
  end loop;

  for r in
    select v.id, v.placa from veiculos v
     where v.importacao_lote_id = p_lote and not (v.id = any (v_veiculos_ficam))
     order by v.placa
  loop
    begin
      delete from veiculos where id = r.id;
      v_veiculos_apagados := v_veiculos_apagados + 1;
    exception when foreign_key_violation or restrict_violation then
      v_veiculos_ficam := v_veiculos_ficam || r.id;
      v_mantidos := v_mantidos || jsonb_build_object(
        'tipo', 'veiculo', 'id', r.id, 'nome', r.placa, 'motivo', 'está em uso em outro cadastro');
    end;
  end loop;

  -- ---- clientes: fica o que alguma tabela aponta ---------------------------
  -- (`veiculos` fica de fora daqui: é tratado logo abaixo, com motivo próprio)
  for fk in
    select c.conrelid::regclass as tabela, a.attname as coluna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'clientes'::regclass
       and c.conrelid <> 'veiculos'::regclass
       and cardinality(c.conkey) = 1
     order by (c.conrelid = 'ordens_servico'::regclass) desc,
              (c.conrelid = 'contas_receber'::regclass) desc,
              c.conrelid::regclass::text, a.attname
  loop
    execute format(
      'select coalesce(array_agg(distinct t.%1$I), ''{}'') from %2$s t
        where t.%1$I in (select c.id from clientes c where c.importacao_lote_id = $1)',
      fk.coluna, fk.tabela)
      into v_ids using p_lote;
    v_motivo := case fk.tabela::text
                  when 'ordens_servico' then 'já tem ordem de serviço'
                  when 'contas_receber' then 'tem conta a receber'
                  else 'é usado em ' || fk.tabela::text
                end;
    for r in
      select c.id, c.nome from clientes c
       where c.id = any (v_ids) and not (c.id = any (v_clientes_ficam))
       order by c.nome
    loop
      v_clientes_ficam := v_clientes_ficam || r.id;
      v_mantidos := v_mantidos || jsonb_build_object(
        'tipo', 'cliente', 'id', r.id, 'nome', r.nome, 'motivo', v_motivo);
    end loop;
  end loop;

  -- cliente com veículo que não veio deste lote (o cascade levaria o veículo)
  for r in
    select c.id, c.nome from clientes c
     where c.importacao_lote_id = p_lote
       and not (c.id = any (v_clientes_ficam))
       and exists (select 1 from veiculos v
                    where v.cliente_id = c.id
                      and v.importacao_lote_id is distinct from p_lote)
     order by c.nome
  loop
    v_clientes_ficam := v_clientes_ficam || r.id;
    v_mantidos := v_mantidos || jsonb_build_object(
      'tipo', 'cliente', 'id', r.id, 'nome', r.nome,
      'motivo', 'tem veículo cadastrado fora da importação');
  end loop;

  -- cliente cujo veículo deste lote ficou (os outros já foram apagados acima)
  for r in
    select c.id, c.nome, string_agg(v.placa, ', ' order by v.placa) as placas
      from clientes c
      join veiculos v on v.cliente_id = c.id
     where c.importacao_lote_id = p_lote
       and not (c.id = any (v_clientes_ficam))
     group by c.id, c.nome
     order by c.nome
  loop
    v_clientes_ficam := v_clientes_ficam || r.id;
    v_mantidos := v_mantidos || jsonb_build_object(
      'tipo', 'cliente', 'id', r.id, 'nome', r.nome,
      'motivo', 'o veículo dele (' || r.placas || ') ficou');
  end loop;

  for r in
    select c.id, c.nome from clientes c
     where c.importacao_lote_id = p_lote and not (c.id = any (v_clientes_ficam))
     order by c.nome
  loop
    begin
      delete from clientes where id = r.id;
      v_clientes_apagados := v_clientes_apagados + 1;
    exception when foreign_key_violation or restrict_violation then
      v_clientes_ficam := v_clientes_ficam || r.id;
      v_mantidos := v_mantidos || jsonb_build_object(
        'tipo', 'cliente', 'id', r.id, 'nome', r.nome, 'motivo', 'está em uso em outro cadastro');
    end;
  end loop;

  update importacao_lotes
     set desfeito_em = now(), desfeito_por = auth.uid()
   where id = p_lote;

  return jsonb_build_object(
    'veiculos_apagados', v_veiculos_apagados,
    'clientes_apagados', v_clientes_apagados,
    'mantidos', v_mantidos);
end;
$$;

comment on function desfazer_importacao(uuid) is
  '#457 (0083). Apaga os veículos e clientes do lote que não estão em uso e '
  'devolve o que ficou, com o motivo. Só admin com o módulo Clientes. '
  'security definer: a conferência precisa ver as OS de todas as lojas.';

-- `security definer` + o EXECUTE que o Postgres dá a PUBLIC: sem o revoke, o
-- anônimo chamaria a função (ela recusaria por dentro, mas a porta é o grant).
revoke all on function desfazer_importacao(uuid) from public, anon;
grant execute on function desfazer_importacao(uuid) to authenticated;

insert into schema_versao (versao) values (83) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0084_retorno_do_cliente.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0084: o retorno do cliente (lembrete de revisão, FN-06, #381).
--
-- O PROBLEMA. O sistema sabe o que foi feito em cada carro, quando e com que
-- KM, mas não usa isso pra chamar o cliente de volta na hora da próxima
-- revisão (alinhamento a cada 10 mil km ou 6 meses, por exemplo).
--
-- A DECISÃO (a dona, 10/11/2026). O "retorno previsto" é CALCULADO NA HORA pelo
-- programa, a partir das OS faturadas e do intervalo de cada serviço, como os
-- "clientes que sumiram" (#455): sem tabela nova e sem RLS nova. O banco só
-- precisa guardar três coisas:
--   • em `servicos`, o intervalo opcional, em dias e em km. Sem valor = o
--     serviço não gera retorno. NENHUM serviço ganha intervalo aqui: quem quer
--     o lembrete preenche no cadastro de Serviços;
--   • em `clientes`, o "não avisar" (padrão falso): cliente marcado nunca
--     entra na lista de retornos, nem na dos que sumiram;
--   • na janela `ordens_servico_clientes` (0075), o `servico_id` de cada item,
--     pra conta saber qual serviço do cadastro foi feito (o serviço digitado à
--     mão, sem cadastro, vem com `servico_id` nulo e não gera retorno).
--
-- POR QUE A JANELA E NÃO A TABELA. Quem tem só o módulo Clientes não lê
-- `ordens_servico_itens` (0075); a lista de Retornos mora em Clientes e lê
-- pela mesma janela da ficha do veículo. O `servico_id` não é custo nem
-- observação (o que a janela nunca pode entregar): é só "qual serviço".
--
-- ORDEM DE SUBIR. Só acrescenta colunas opcionais (com padrão) e uma chave a
-- mais dentro do jsonb da janela: o programa antigo não pede nenhuma delas e
-- continua funcionando igual. Por isso sobe ANTES da versão do programa, como
-- as outras, e não declara versão mínima do programa.
--
-- A trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). As colunas nascem vazias, então
-- nenhum serviço que já existe fica fora da regra.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. O intervalo do serviço (em dias e em km), opcional
-- ===================================================================

alter table servicos add column if not exists intervalo_dias integer;
alter table servicos add column if not exists intervalo_km integer;

-- Cada um maior que zero, ou vazio. Zero ou negativo faria o carro "voltar"
-- no mesmo dia (ou antes) e encheria a lista de retorno falso.
alter table servicos drop constraint if exists ck_servicos_intervalo;
alter table servicos
  add constraint ck_servicos_intervalo
  check (
    (intervalo_dias is null or intervalo_dias between 1 and 3650)
    and (intervalo_km is null or intervalo_km between 1 and 1000000)
  );

comment on column servicos.intervalo_dias is
  'FN-06 (0084). A cada quantos dias o cliente deve voltar pra este serviço (6 meses = 180). Vazio = este serviço não gera retorno pelo tempo.';
comment on column servicos.intervalo_km is
  'FN-06 (0084). A cada quantos km o cliente deve voltar pra este serviço. Vazio = este serviço não gera retorno pelo KM. A previsão pelo KM é sempre uma estimativa.';

-- ===================================================================
-- 2. "Não mandar lembrete pra este cliente"
-- ===================================================================

alter table clientes add column if not exists nao_avisar boolean not null default false;

comment on column clientes.nao_avisar is
  'FN-06 (0084). O cliente pediu pra não receber mensagem da loja: nunca entra na lista de retornos nem na de clientes que sumiram.';

-- ===================================================================
-- 3. A janela de Clientes passa a dizer QUAL serviço foi feito
-- ===================================================================

-- Igual à da 0075 em tudo, menos o `servico_id` dentro de cada item. As
-- colunas da view não mudam (só o conteúdo do jsonb `itens`), por isso dá pra
-- trocar no lugar, sem derrubar.
create or replace view ordens_servico_clientes
with (security_invoker = false, security_barrier = true)
as
  select o.id,
         o.loja_id,
         o.numero,
         o.tipo,
         o.status,
         o.data_abertura,
         o.data_fechamento,
         o.cliente_id,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome,
         o.veiculo_id,
         o.km_entrada,
         v.placa  as veiculo_placa,
         v.marca  as veiculo_marca,
         v.modelo as veiculo_modelo,
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'id',                  i.id,
                     'tipo',                i.tipo,
                     'peca_id',             i.peca_id,
                     'servico_id',          i.servico_id,
                     'descricao',           i.descricao,
                     'quantidade',          i.quantidade,
                     'preco_unitario',      i.preco_unitario,
                     'desconto',            i.desconto,
                     'prazo_garantia_dias', p.prazo_garantia_dias))
              from ordens_servico_itens i
              left join pecas p on p.id = i.peca_id
             where i.ordem_servico_id = o.id),
           '[]'::jsonb
         ) as itens
    from ordens_servico o
    left join veiculos v on v.id = o.veiculo_id
   where o.status not in ('orcamento', 'recusado')
     and operador_tem_acesso_loja(o.loja_id)
     and (
       (select operador_tem_permissao('clientes'))
       or (select operador_tem_permissao('ordens_servico'))
     );

comment on view ordens_servico_clientes is
  'TR-04.1 lote 6 (0075), servico_id na 0084 (FN-06). As OS do jeito que a '
  'ficha do veículo, a lista "clientes que sumiram" e a lista de retornos '
  'mostram: número, datas, km, cliente, veículo e os itens com descrição, '
  'quantidade, preço, desconto, o serviço do cadastro (servico_id) e o prazo '
  'de garantia da peça. Sem orçamento nem recusado. Exige Clientes ou OS, e '
  'só as lojas de quem pergunta (o where daqui). Só SELECT. NUNCA acrescentar '
  'custo nem observação.';

revoke all on ordens_servico_clientes from anon, authenticated;
grant select on ordens_servico_clientes to authenticated;

insert into schema_versao (versao) values (84) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0085_contato_contabilidade.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0085: o contato da contabilidade, por loja (#383).
--
-- O PROBLEMA. Todo mês a loja manda pra contabilidade as notas do mês (o
-- pacote do mês). Hoje quem manda precisa procurar o WhatsApp ou o e-mail do
-- escritório em outro lugar, toda vez.
--
-- A DECISÃO (a dona, 10/11/2026). O contato da contabilidade fica guardado no
-- programa, um por loja (cada loja pode ter o próprio escritório):
--   • nome do escritório (ou da pessoa), obrigatório;
--   • WhatsApp e e-mail, cada um opcional, mas pelo menos UM dos dois: um
--     contato sem nenhum dos dois não serve pra mandar nada, então a tela
--     apaga a linha em vez de gravar pela metade;
--   • o WhatsApp é gravado só com os dígitos (o programa limpa antes).
--
-- POR QUE UMA TABELA SÓ PRA ISSO, e não colunas nos Dados fiscais: o contato
-- não tem nada de fiscal, e quem mexe nele é quem cuida das mensagens. O
-- desenho é o da `configuracoes_avaliacao` (0082): uma linha por loja, com o
-- `loja_id` de chave. A linha só existe quando a loja tem contato; apagar o
-- contato é apagar a linha. Nada a semear: loja sem linha é loja sem contato.
--
-- QUEM LÊ E GRAVA. Mesma regra das outras configurações por loja
-- (`configuracoes_whatsapp`, 0052; `configuracoes_avaliacao`, 0082): quem tem
-- acesso à loja lê e grava. O "só admin edita" é da tela, como no resto de
-- Configurações.
--
-- ORDEM DE SUBIR. Tabela nova e opcional: esta migration sobe ANTES da versão
-- do programa, como as outras (o programa antigo nem sabe que ela existe). Por
-- isso não declara versão mínima do programa.
--
-- As travas têm nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Só trava o que é certo; o resto
-- (se o número existe, se o e-mail chega) não tem como o banco saber. Tabela
-- nova nasce vazia, então nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_contabilidade (
  loja_id uuid primary key references lojas (id),
  nome text not null,
  whatsapp text,
  email text,
  atualizado_em timestamptz not null default now()
);

-- O nome não pode ser só espaço e tem no máximo 80 letras.
alter table configuracoes_contabilidade
  drop constraint if exists ck_configuracoes_contabilidade_nome;
alter table configuracoes_contabilidade
  add constraint ck_configuracoes_contabilidade_nome
  check (btrim(nome) <> '' and char_length(nome) <= 80);

-- O WhatsApp, quando houver, é só dígitos, com DDD: de 10 a 13 dígitos
-- (fixo com DDD tem 10; celular, 11; com o 55 do Brasil, 12 ou 13).
alter table configuracoes_contabilidade
  drop constraint if exists ck_configuracoes_contabilidade_whatsapp;
alter table configuracoes_contabilidade
  add constraint ck_configuracoes_contabilidade_whatsapp
  check (whatsapp is null or whatsapp ~ '^[0-9]{10,13}$');

-- O e-mail, quando houver: sem espaço, um @ só, alguma coisa dos dois lados,
-- e no máximo 120 letras.
alter table configuracoes_contabilidade
  drop constraint if exists ck_configuracoes_contabilidade_email;
alter table configuracoes_contabilidade
  add constraint ck_configuracoes_contabilidade_email
  check (email is null or (email ~ '^[^[:space:]@]+@[^[:space:]@]+$' and char_length(email) <= 120));

-- Pelo menos um jeito de falar com a contabilidade.
alter table configuracoes_contabilidade
  drop constraint if exists ck_configuracoes_contabilidade_algum_contato;
alter table configuracoes_contabilidade
  add constraint ck_configuracoes_contabilidade_algum_contato
  check (whatsapp is not null or email is not null);

comment on table configuracoes_contabilidade is
  'O contato da contabilidade de cada loja (#383): nome, WhatsApp (só dígitos) e e-mail, pelo menos um dos dois. Uma linha por loja; sem linha, a loja não cadastrou contato.';

alter table configuracoes_contabilidade enable row level security;

drop policy if exists "configuracoes_contabilidade_acesso_por_loja" on configuracoes_contabilidade;
create policy "configuracoes_contabilidade_acesso_por_loja" on configuracoes_contabilidade
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

insert into schema_versao (versao) values (85) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0086_faturar_ordem_trava.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0086: faturar a OS com a linha da ordem travada e o total
-- conferido no banco (tarefa #803, caso 2). O mesmo caminho da 0071 (#706)
-- e da 0079 (#803, caso 1).
--
-- O PROBLEMA. Faturar é a tela somar os itens que ELA tem, cobrar o cliente
-- por esse total e mandar o banco marcar a OS como faturada. Até aqui o
-- programa (faturarOrdem, em src/lib/ordensServico.ts) mandava só um
-- `update ordens_servico set status = 'faturada'`, sem olhar os itens. Se
-- outro computador acrescentava ou corrigia uma peça na mesma OS no mesmo
-- instante, a OS era faturada com um total que já não era o do banco: o
-- Caixa recebia o valor velho, e a OS (e a nota) ficava com o novo. Quem
-- acrescenta já recusa OS faturada (decisão 5 da 0071), mas só se o
-- faturamento chegar PRIMEIRO; se o item chega antes, nada avisava.
--
-- O QUE ESTA MIGRATION CRIA: marcar_ordem_faturada(ordem, forma de
-- pagamento, parcelas, total da tela, operador), uma transação só:
--   1. trava a linha da ordem (`select ... for update`, decisão 1 da 0071):
--      quem acrescenta ou corrige item no meio espera, ou é esperado;
--   2. recusa orçamento/recusado (com a mesma frase do programa) e OS já
--      faturada (outro computador faturou antes);
--   3. soma os itens COMO ESTÃO NO BANCO (quantidade × preço − desconto) e
--      compara, no centavo, com o total que a tela cobrou. Diferente (ou
--      sem total) → recusa com o código próprio SK803, pra o programa
--      reconhecer e pedir pra atualizar a tela. Nada é gravado;
--   4. bateu → marca faturada, com a forma de pagamento, as parcelas, a
--      data de fechamento e quem mexeu por último.
-- O Caixa e as Contas a Receber continuam sendo lançados pelo programa,
-- DEPOIS desta função dar certo (é ela quem decide se o total vale).
--
-- A ESPERA É O QUE FAZ A CONTA VALER. Sem a trava, o faturamento podia ler
-- os itens antes de o item do outro computador gravar (a soma "bate" com a
-- tela velha) e marcar faturada logo depois do item entrar. Com a trava, ou
-- o item entra antes (e a soma daqui já o vê: recusa) ou depois (e quem
-- acrescenta vê "já foi faturada": recusa, pela 0071).
--
-- O STATUS. A troca pra 'faturada' passa pelo gatilho da 0065
-- (definir_numero_ordem_servico, `update of status`): de em_andamento,
-- concluida (inclusive a venda de balcão, que nasce concluída, 0064) ou
-- faturada ele não faz nada; de orçamento/recusado recusaria, mas esta
-- função já recusa antes, com a frase da tela. A data de fechamento é
-- `now()`, como o programa fazia; a trava de datas da 0060 aceita.
--
-- RODA COMO QUEM CHAMA (`security invoker`, decisão 3 da 0071): não
-- atravessa a RLS; quem não enxerga a ordem (outra loja, ou sem o módulo
-- OS) recebe "não encontrada" e nada é gravado. Nenhuma policy muda.
--
-- ORDEM AO SUBIR: migration ANTES da versão do programa que chama esta
-- função. Só acrescenta uma função; a versão anterior do programa continua
-- faturando do jeito de hoje (com o mesmo risco raro), por isso NÃO tem a
-- linha de versão mínima do programa.
--
-- Era a 0083; renumerada pra 0086 em 17/11/2026 (a 0083 e a 0084 entraram
-- antes, e a 0085 é do #1003).
--
-- Idempotente: seguro rodar de novo.

drop function if exists marcar_ordem_faturada(uuid, text, integer, numeric, uuid);

create or replace function marcar_ordem_faturada(
  p_ordem uuid,
  p_forma_pagamento text,
  p_parcelas integer,
  p_total_da_tela numeric,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_total_do_banco numeric;
begin
  -- A trava (decisão 1 da 0071).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  if v_ordem.status in ('orcamento', 'recusado') then
    raise exception 'Orçamento não é faturado: aprove o orçamento antes (ele vira OS).';
  end if;

  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador). Atualize a lista.';
  end if;

  -- Só agora, com a ordem presa, a soma dos itens como estão no banco.
  select coalesce(sum(quantidade * preco_unitario - desconto), 0)
    into v_total_do_banco
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  -- Compara pela DIFERENÇA, não arredondando cada lado: com quantidade
  -- quebrada o total cai no meio centavo (1,5 × 85,35 = 128,025 aqui e
  -- 128.02499999999998 na tela), e arredondar os dois separados dava 128,03
  -- × 128,02, recusando pra sempre uma OS que não mudou (revisão da #803).
  -- Até meio centavo é a mesma conta; qualquer mudança de verdade (um item,
  -- um preço, um desconto) mexe pelo menos 1 centavo.
  if p_total_da_tela is null or abs(v_total_do_banco - p_total_da_tela) > 0.005 then
    raise exception 'Esta OS mudou em outro computador. Atualize a tela e fature de novo.'
      using errcode = 'SK803';
  end if;

  update ordens_servico
     set status = 'faturada',
         forma_pagamento = p_forma_pagamento,
         parcelas = p_parcelas,
         data_fechamento = now(),
         atualizado_por_id = p_operador
   where id = v_ordem.id;
  -- Defesa barata: se a RLS deixasse ler e travar mas não gravar, o update
  -- passaria calado e a tela lançaria o Caixa de uma OS que não faturou.
  if not found then
    raise exception 'Você não tem permissão pra faturar esta OS.';
  end if;
end;
$$;

comment on function marcar_ordem_faturada(uuid, text, integer, numeric, uuid) is
  '#803. Marca a OS como faturada (forma de pagamento, parcelas, data de fechamento, '
  'quem mexeu) com a linha da ordem travada (for update) até o fim, só se a soma dos '
  'itens no banco bate no centavo com o total que a tela cobrou; senão recusa com o '
  'código SK803 e não grava nada. Recusa orçamento/recusado e OS já faturada. Pela RLS '
  'de quem chama.';

-- O Postgres dá EXECUTE a PUBLIC (e o Supabase ao `anon`) em toda função
-- nova. Mesmo rodando como quem chama, só quem está logado.
revoke all on function marcar_ordem_faturada(uuid, text, integer, numeric, uuid) from public, anon;
grant execute on function marcar_ordem_faturada(uuid, text, integer, numeric, uuid) to authenticated;

insert into schema_versao (versao) values (86) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0087_trocar_itens_os_faturada.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0087: trocar peça ou serviço de uma OS JÁ FATURADA, com o total
-- igual (tarefa #1145, a "opção A" que a dona pediu em 20/11/2026: "As
-- mudanças mesmo que eu tô tendo que editar é peça e serviço mesmo. O valor é
-- uma consequência").
--
-- O PROBLEMA. Depois de faturada, a OS não aceita mais acrescentar nem
-- corrigir item (decisão 5 da 0071): o pagamento já entrou no Caixa (ou virou
-- conta a receber) pelo total daquele momento. Mas na loja acontece de a peça
-- lançada estar errada (marca, medida) ou de um serviço ter sido lançado no
-- lugar de outro, com a OS já faturada e paga. Hoje a saída é abrir uma OS
-- nova, e o estoque fica errado.
--
-- O QUE ESTA MIGRATION CRIA:
--   • a tabela `ordens_servico_trocas`: o histórico de cada troca (quem,
--     quando, por quê, os itens antes e depois e o total);
--   • a função `trocar_itens_os_faturada(...)`, uma transação só, que recebe
--     a LISTA FINAL de itens da OS e:
--       1. trava a linha da OS (`for update`, decisão 1 da 0071);
--       2. só aceita OS faturada (as outras seguem pelo caminho comum);
--       3. só para quem é ADMINISTRADOR DA LOJA da OS (o "gerente": é o mesmo
--          papel que desfaz o fechamento de caixa, 0058);
--       4. recusa se a OS tem nota fiscal (NFC-e ou NFS-e) não cancelada;
--       5. recusa se o caixa do dia da fatura já foi fechado;
--       6. exige o motivo;
--       7. troca os itens (apaga os que saíram, corrige os que ficaram,
--          grava os novos) e confere que o TOTAL é o mesmo do banco antes, no
--          centavo (a mesma conta e a mesma folga de meio centavo da 0086).
--          Mudou → recusa com o código SKTOT e nada é gravado;
--       8. acerta o estoque pela diferença de cada peça: a que saiu volta
--          ("entrada"/"ajuste"), a que entrou baixa ("saida"/"uso_em_os");
--       9. se alguma peça que baixou fica com saldo negativo na loja e quem
--          chamou não disse que sabe disso, recusa com o código SKNEG,
--          listando as peças (a tela avisa antes; isto é a rede de segurança);
--      10. grava o histórico.
--
-- O QUE NÃO MUDA, de propósito: Caixa, contas a receber e a forma de
-- pagamento da OS. O total é o mesmo, então o que foi recebido continua
-- certo. Comissão, custo e os relatórios (Relações, DRE) são recalculados a
-- partir dos itens, então passam a usar a peça nova sozinhos; comissão já
-- paga que mudar aparece como divergência na tela de Comissões (0059).
--
-- POR QUE O DIA DA FATURA VEM DA TELA. O banco não sabe o fuso da loja (a
-- mesma razão do `p_momento` da 0058): o "dia" do fechamento de caixa é o dia
-- no relógio da loja. A tela manda o dia (diaLocal da data de fechamento) e o
-- banco só aceita um dia a até 1 dia da data de fechamento em UTC, pra não
-- dar pra fugir da trava mandando uma data qualquer. Mesmo assim, quem chama
-- é admin da loja, que pode desfazer o fechamento de qualquer jeito.
--
-- A TRAVA DE ANTES CONTINUA. `adicionar_itens_ordem` e `editar_item_ordem`
-- seguem recusando OS faturada: esta função é o ÚNICO caminho, e com as
-- condições acima.
--
-- RODA COMO QUEM CHAMA (`security invoker`, decisão 3 da 0071): a RLS de
-- cada tabela vale como se a pessoa tivesse feito cada passo.
--
-- ORDEM AO SUBIR: migration ANTES da versão do programa que tem o botão. Só
-- acrescenta (tabela e função); a versão anterior continua igual. NÃO tem a
-- linha de versão mínima do programa.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. O histórico
-- ---------------------------------------------------------------------------

create table if not exists ordens_servico_trocas (
  id               uuid primary key default gen_random_uuid(),
  ordem_servico_id uuid not null references ordens_servico (id) on delete cascade,
  loja_id          uuid not null references lojas (id),
  operador_id      uuid references operadores (id) on delete set null default auth.uid(),
  -- Gravado junto (como na auditoria, 0053): o histórico continua dizendo
  -- quem foi mesmo se o login mudar de nome ou sair.
  operador_nome    text,
  motivo           text not null,
  -- [{id, tipo, peca_id, servico_id, tecnico_id, descricao, quantidade, preco_unitario, desconto}]
  itens_antes      jsonb not null default '[]'::jsonb,
  itens_depois     jsonb not null default '[]'::jsonb,
  total            numeric(12,2) not null,
  criado_em        timestamptz not null default now(),
  constraint ck_ordens_servico_trocas_motivo check (length(trim(motivo)) >= 3)
);

comment on table ordens_servico_trocas is
  '#1145. Histórico das trocas de peça/serviço em OS já faturada (total igual): '
  'quem, quando, o motivo e os itens antes e depois. Gravado só por '
  'trocar_itens_os_faturada(); ninguém altera nem apaga.';

create index if not exists ordens_servico_trocas_ordem_idx
  on ordens_servico_trocas (ordem_servico_id, criado_em desc);

alter table ordens_servico_trocas enable row level security;

drop policy if exists "ordens_servico_trocas_leitura" on ordens_servico_trocas;
drop policy if exists "ordens_servico_trocas_insercao" on ordens_servico_trocas;

-- Lê quem lê a OS: da loja, com o módulo OS ou Relações.
create policy "ordens_servico_trocas_leitura" on ordens_servico_trocas
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and ((select operador_tem_permissao('ordens_servico'))
         or (select operador_tem_permissao('relatorios')))
  );

-- Grava só o admin da loja, e só numa OS dessa mesma loja.
create policy "ordens_servico_trocas_insercao" on ordens_servico_trocas
  for insert to authenticated
  with check (
    operador_e_admin_da_loja(loja_id)
    and exists (
      select 1 from ordens_servico o
       where o.id = ordem_servico_id and o.loja_id = ordens_servico_trocas.loja_id
    )
  );

-- Sem policy de update nem de delete, de propósito (lacunas-de-proposito.csv):
-- o histórico não se altera.

-- ---------------------------------------------------------------------------
-- 2. A troca
-- ---------------------------------------------------------------------------
-- p_itens: a LISTA FINAL de itens da OS. Item com "id" é um que já existe e
-- fica (com os campos que vierem); item sem "id" é novo; item da OS que não
-- está na lista sai.
-- p_dia_da_fatura: o dia da fatura no relógio da loja (ver o cabeçalho).
-- p_aceita_estoque_negativo: a pessoa viu o aviso de estoque e confirmou.
-- Devolve o id do registro do histórico.

drop function if exists trocar_itens_os_faturada(uuid, jsonb, text, date, boolean, uuid);
drop function if exists dinheiro_br(numeric);

-- "R$ 1.234,50", sem depender do idioma do servidor (só pra mensagem de erro).
create or replace function dinheiro_br(p_valor numeric)
returns text
language sql
immutable
security invoker
set search_path = public
as $$
  select 'R$ ' || translate(to_char(round(p_valor, 2), 'FM999,999,990.00'), ',.', '.,');
$$;

create or replace function trocar_itens_os_faturada(
  p_ordem uuid,
  p_itens jsonb,
  p_motivo text,
  p_dia_da_fatura date,
  p_aceita_estoque_negativo boolean,
  p_operador uuid
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_antes jsonb;
  v_depois jsonb;
  v_total_antes numeric;
  v_total_depois numeric;
  v_ids_lista uuid[];
  v_item jsonb;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_referencia text;
  v_dif record;
  v_negativas text;
  v_troca uuid;
begin
  -- 1. A trava (decisão 1 da 0071).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  -- 2. Só OS faturada: as outras corrigem item pelo caminho comum.
  if v_ordem.status <> 'faturada' then
    raise exception 'Esta OS ainda não foi faturada: corrija os itens direto na OS.';
  end if;

  -- 3. Só o gerente (admin da loja da OS).
  if not operador_e_admin_da_loja(v_ordem.loja_id) then
    raise exception 'Só quem é gerente (administrador da loja) pode trocar peça ou serviço de uma OS já faturada.';
  end if;

  -- 4. Nota fiscal emitida (não cancelada) bloqueia, sem discussão: a nota
  -- mostraria outra peça.
  if exists (
    select 1 from notas_fiscais_arquivos
     where ordem_servico_id = v_ordem.id
       and coalesce(status, '') <> 'cancelado'
  ) then
    raise exception 'Esta OS já tem nota fiscal emitida: não dá pra trocar peça ou serviço, porque a nota ficaria diferente da OS.';
  end if;

  -- 5. Caixa do dia da fatura já fechado bloqueia.
  if p_dia_da_fatura is null
     or v_ordem.data_fechamento is null
     or abs(p_dia_da_fatura - (v_ordem.data_fechamento at time zone 'UTC')::date) > 1 then
    raise exception 'Não deu pra saber o dia da fatura desta OS. Atualize a OS e tente de novo.';
  end if;
  if exists (
    select 1 from fechamentos_caixa
     where loja_id = v_ordem.loja_id and data = p_dia_da_fatura
  ) then
    raise exception 'O caixa do dia % já foi fechado. Desfaça o fechamento desse dia no Caixa antes de trocar os itens.',
      to_char(p_dia_da_fatura, 'DD/MM/YYYY');
  end if;

  -- 6. O motivo.
  if length(v_motivo) < 3 then
    raise exception 'Diga o motivo da troca (por exemplo: "medida do pneu estava errada").';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A OS precisa continuar com pelo menos um item.';
  end if;

  -- 7. Os itens como estão AGORA no banco (presos até o fim).
  perform 1 from ordens_servico_itens where ordem_servico_id = v_ordem.id for update;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_antes, v_antes
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  -- Os ids da lista precisam ser desta OS, e cada um uma vez só.
  select coalesce(array_agg((e ->> 'id')::uuid), '{}')
    into v_ids_lista
    from jsonb_array_elements(p_itens) e
   where nullif(e ->> 'id', '') is not null;
  if (select count(distinct x) from unnest(v_ids_lista) x) <> coalesce(array_length(v_ids_lista, 1), 0) then
    raise exception 'A lista de itens veio com um item repetido. Atualize a OS e tente de novo.';
  end if;
  if exists (
    select 1 from unnest(v_ids_lista) x
     where not exists (select 1 from ordens_servico_itens i where i.id = x and i.ordem_servico_id = v_ordem.id)
  ) then
    raise exception 'Um dos itens não é mais desta OS (talvez tenha mudado em outro computador). Atualize a OS e tente de novo.';
  end if;

  -- Sai o que não está na lista.
  delete from ordens_servico_itens
   where ordem_servico_id = v_ordem.id
     and not (id = any (v_ids_lista));

  -- Corrige os que ficam e grava os novos.
  for v_item in select e from jsonb_array_elements(p_itens) e loop
    if nullif(v_item ->> 'id', '') is not null then
      select * into v_original from ordens_servico_itens where id = (v_item ->> 'id')::uuid;
      v_novo := jsonb_populate_record(v_original, v_item - 'id' - 'ordem_servico_id');
      update ordens_servico_itens
         set tipo           = v_novo.tipo,
             peca_id        = v_novo.peca_id,
             servico_id     = v_novo.servico_id,
             tecnico_id     = v_novo.tecnico_id,
             descricao      = v_novo.descricao,
             quantidade     = v_novo.quantidade,
             preco_unitario = v_novo.preco_unitario,
             desconto       = v_novo.desconto,
             custo_unitario = v_novo.custo_unitario
       where id = v_original.id;
    else
      v_novo := jsonb_populate_record(null::ordens_servico_itens, v_item - 'id');
      insert into ordens_servico_itens
        (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao,
         quantidade, preco_unitario, desconto, custo_unitario)
      values
        (v_ordem.id, v_novo.tipo, v_novo.peca_id, v_novo.servico_id, v_novo.tecnico_id, v_novo.descricao,
         v_novo.quantidade, coalesce(v_novo.preco_unitario, 0), coalesce(v_novo.desconto, 0), v_novo.custo_unitario);
    end if;
  end loop;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_depois, v_depois
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  -- O total precisa ser o mesmo (a mesma folga de meio centavo da 0086).
  if abs(v_total_depois - v_total_antes) > 0.005 then
    raise exception 'O total mudaria de % para %. Por enquanto, numa OS faturada só dá pra trocar peça ou serviço mantendo o mesmo total; mudar o valor vem numa próxima etapa.',
      dinheiro_br(v_total_antes), dinheiro_br(v_total_depois)
      using errcode = 'SKTOT';
  end if;

  -- Peça sem cadastro (avulsa, 0066) só se já estava na OS assim: a peça
  -- nova ou trocada tem que ser do cadastro, que é a que mexe no estoque.
  if exists (
    select 1 from jsonb_array_elements(v_depois) d
     where d ->> 'tipo' = 'peca' and nullif(d ->> 'peca_id', '') is null
       and not exists (
         select 1 from jsonb_array_elements(v_antes) a
          where a ->> 'id' = d ->> 'id' and a ->> 'tipo' = 'peca' and nullif(a ->> 'peca_id', '') is null
       )
  ) then
    raise exception 'Escolha a peça do cadastro em cada linha de peça.';
  end if;

  -- 8. O estoque, pela diferença de cada peça do cadastro (a mesma conta do
  -- editar_item_ordem da 0071, agora com a OS inteira).
  v_referencia := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo)
                  || ' (troca depois de faturada)';
  for v_dif in
    select d.peca_id, sum(d.quantidade) as diferenca
      from (
        select (e ->> 'peca_id')::uuid as peca_id, (e ->> 'quantidade')::numeric as quantidade
          from jsonb_array_elements(v_depois) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
        union all
        select (e ->> 'peca_id')::uuid, -(e ->> 'quantidade')::numeric
          from jsonb_array_elements(v_antes) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
      ) d
     group by d.peca_id
    having sum(d.quantidade) <> 0
     order by d.peca_id
  loop
    if v_deposito is null then
      v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
    end if;
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    values (
      v_dif.peca_id,
      v_deposito,
      case when v_dif.diferenca > 0 then 'saida' else 'entrada' end,
      abs(v_dif.diferenca),
      case when v_dif.diferenca > 0 then 'uso_em_os' else 'ajuste' end,
      v_referencia,
      v_ordem.loja_id
    );

    -- 9. Peça que baixou e ficou negativa, sem a pessoa ter confirmado.
    if v_dif.diferenca > 0 and not coalesce(p_aceita_estoque_negativo, false) then
      if (select coalesce(sum(case tipo when 'entrada' then quantidade else -quantidade end), 0)
            from estoque_movimentos
           where peca_id = v_dif.peca_id and loja_id = v_ordem.loja_id) < 0 then
        v_negativas := concat_ws(', ', v_negativas,
          (select descricao from pecas where id = v_dif.peca_id));
      end if;
    end if;
  end loop;

  if v_negativas is not null then
    raise exception 'O estoque ficaria negativo: %. Confira e confirme de novo se quiser seguir assim.', v_negativas
      using errcode = 'SKNEG';
  end if;

  -- 10. O histórico, e quem mexeu por último.
  insert into ordens_servico_trocas
    (ordem_servico_id, loja_id, operador_id, operador_nome, motivo, itens_antes, itens_depois, total)
  values (
    v_ordem.id, v_ordem.loja_id, auth.uid(),
    (select nome from operadores where id = auth.uid()),
    v_motivo, v_antes, v_depois, round(v_total_depois, 2)
  )
  returning id into v_troca;

  update ordens_servico set atualizado_por_id = p_operador where id = v_ordem.id;

  return v_troca;
end;
$$;

comment on function trocar_itens_os_faturada(uuid, jsonb, text, date, boolean, uuid) is
  '#1145. Troca peça/serviço de uma OS FATURADA, com a OS travada, mantendo o total '
  '(senão SKTOT e nada grava). Só admin da loja; recusa com nota fiscal não cancelada, '
  'com o caixa do dia da fatura fechado e sem motivo. Acerta o estoque pela diferença de '
  'cada peça (saída negativa sem confirmação: SKNEG) e grava o histórico em '
  'ordens_servico_trocas. Caixa e contas a receber não mudam. Pela RLS de quem chama.';

revoke all on function trocar_itens_os_faturada(uuid, jsonb, text, date, boolean, uuid) from public, anon;
grant execute on function trocar_itens_os_faturada(uuid, jsonb, text, date, boolean, uuid) to authenticated;

insert into schema_versao (versao) values (87) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0088_grupo_das_categorias_de_caixa.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0088: o grupo de cada categoria de caixa (tarefa #386).
--
-- Por quê. O DRE (o relatório de "quanto a loja ganhou de verdade no mês")
-- precisa saber, de cada saída e de cada entrada do caixa, em que linha ela
-- cai: custo, despesa com pessoal, despesa administrativa... A categoria
-- ("Aluguel", "Sucata", "Mercado") é escolhida pela loja e tem nome livre,
-- então o banco não tem como adivinhar. Esta migration dá a cada categoria
-- um GRUPO, que a loja escolhe uma vez, em Configurações → Categorias de
-- caixa, e o DRE soma por ele.
--
-- DECISÕES (a dona, tarefa #386):
--   • LISTA FIXA de grupos, guardada como texto (a mesma lista mora em
--     src/schemas/gruposDre.ts, que traduz cada chave pro nome da tela):
--       - só de saída: deducoes_venda, custos, despesas_pessoal,
--         despesas_administrativas, despesas_comerciais,
--         despesas_financeiras, outras_despesas;
--       - só de entrada: outras_receitas, receitas_financeiras;
--       - dos dois tipos: fora_do_resultado (dinheiro que passa pelo caixa
--         mas não é ganho nem gasto, como retirada de sócio) e a_classificar
--         (a loja ainda não escolheu).
--     Duas travas no banco: o grupo tem que ser um da lista
--     (ck_categorias_caixa_grupo) e tem que combinar com o tipo da categoria
--     (ck_categorias_caixa_grupo_do_tipo) — categoria de entrada nunca cai em
--     despesa, e categoria de saída nunca cai em receita.
--   • NADA DE LOJA EM USO É CLASSIFICADO SOZINHO. Toda categoria que já
--     existe fica em "a_classificar", e a loja escolhe. Nenhum lançamento
--     (caixa_movimentos, contas_pagar) é tocado, e nenhuma categoria muda de
--     nome nem de tipo.
--   • SÓ EMPRESA NOVA ganha as categorias semeadas já no grupo certo: as da
--     0050 ("Outros" de entrada e de saída) e as da 0058 ("Quebra de caixa"
--     e "Sobra de caixa"). O sinal de "empresa nova" é o mesmo da 0072
--     (banco sem nenhuma ordem de serviço) e mais um: sem nenhum lançamento
--     de caixa. Mesmo assim, só muda quem ainda está em "a_classificar" —
--     escolha da loja nunca é desfeita.
--   • Sem mudança de policy: a coluna nova segue a policy que a tabela já
--     tem.
--
-- Idempotente: a coluna entra com `if not exists`, cada trava é apagada pelo
-- nome final antes de ser criada, e o acerto da empresa nova só olha quem
-- está em "a_classificar". Rodar de novo não duplica trava nem desfaz grupo
-- escolhido.

alter table categorias_caixa
  add column if not exists grupo text not null default 'a_classificar';

alter table categorias_caixa drop constraint if exists ck_categorias_caixa_grupo;
alter table categorias_caixa add constraint ck_categorias_caixa_grupo
  check (grupo in (
    'deducoes_venda', 'custos', 'despesas_pessoal', 'despesas_administrativas',
    'despesas_comerciais', 'despesas_financeiras', 'outras_despesas',
    'outras_receitas', 'receitas_financeiras',
    'fora_do_resultado', 'a_classificar'
  ));

alter table categorias_caixa drop constraint if exists ck_categorias_caixa_grupo_do_tipo;
alter table categorias_caixa add constraint ck_categorias_caixa_grupo_do_tipo
  check (
    grupo in ('fora_do_resultado', 'a_classificar')
    or (tipo = 'saida' and grupo in (
      'deducoes_venda', 'custos', 'despesas_pessoal', 'despesas_administrativas',
      'despesas_comerciais', 'despesas_financeiras', 'outras_despesas'
    ))
    or (tipo = 'entrada' and grupo in ('outras_receitas', 'receitas_financeiras'))
  );

-- Empresa nova: as quatro categorias semeadas já nascem no grupo certo.
update categorias_caixa c
   set grupo = v.grupo
  from (values
    ('Outros', 'saida', 'outras_despesas'),
    ('Outros', 'entrada', 'outras_receitas'),
    ('Quebra de caixa', 'saida', 'outras_despesas'),
    ('Sobra de caixa', 'entrada', 'outras_receitas')
  ) as v(nome, tipo, grupo)
 where c.nome = v.nome
   and c.tipo = v.tipo
   and c.grupo = 'a_classificar'
   and not exists (select 1 from ordens_servico)
   and not exists (select 1 from caixa_movimentos);

insert into schema_versao (versao) values (88) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0089_taxas_da_maquininha.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0089: a taxa da maquininha de cartão (tarefa #387).
--
-- O PROBLEMA. Quando o cliente paga no cartão, a loja não recebe o valor
-- cheio: a maquininha fica com uma taxa (um pouco no débito, mais no
-- crédito, mais ainda no parcelado) e o dinheiro cai na conta dias depois
-- (no débito, no dia seguinte; no crédito, 30 dias depois de cada parcela).
-- Hoje o Caixa lança o valor cheio no dia da venda. O lucro aparece maior do
-- que é, e ninguém sabe quanto vai cair na conta em cada dia.
--
-- O QUE ESTA MIGRATION CRIA (três tabelas e uma função):
--
--   1. configuracoes_taxas_maquininha — a tabela de taxas DA LOJA, que o
--      admin preenche em Configurações: pra cada forma (débito ou crédito)
--      e número de parcelas, a taxa em %, em quantos dias cai e se a
--      maquininha paga tudo de uma vez (antecipação) ou parcela por parcela.
--      Loja que não preencheu não tem linha, e o faturamento segue como
--      antes, sem taxa.
--
--   2. caixa_taxas_cartao — uma linha por lançamento de cartão faturado: a
--      taxa e o prazo COMO ESTAVAM no dia da venda, o valor cheio, a taxa em
--      reais e o que sobra pra loja. É uma "fotografia": se a loja mudar a
--      tabela amanhã, a venda de hoje continua com a taxa de hoje. Nunca
--      muda depois de gravada; some junto com o lançamento do Caixa (on
--      delete cascade), que é o jeito de desfazer.
--
--   3. caixa_cartao_a_receber — o que vai cair na conta, uma linha por data
--      (no crédito em 3x sem antecipação, três linhas). É o que a lista
--      "Cartão a receber" mostra. Também nunca muda e some junto com a
--      fotografia (e, portanto, com o lançamento).
--
--   4. registrar_taxa_do_cartao(...) — grava a fotografia e as datas numa
--      transação só: ou entram as duas, ou nenhuma. A conta (quanto é a taxa,
--      em que dia cai cada parcela) é feita pelo programa
--      (src/schemas/taxaMaquininha.ts); a função confere o que dá pra
--      conferir e recusa o que não fecha:
--        • o lançamento existe, é uma ENTRADA, da forma de cartão informada e
--          do mesmo valor cheio (senão a taxa ficaria pendurada no lançamento
--          errado);
--        • a quantidade de datas bate (uma só se a maquininha paga tudo de
--          uma vez; uma por parcela se não), numeradas de 1 em diante;
--        • a soma das datas fecha com o valor líquido (diferença menor que
--          meio centavo).
--      O `loja_id` vem do próprio lançamento, nunca do programa.
--
-- QUEM LÊ E QUEM GRAVA (decisões da tarefa #387):
--
--   • A TABELA DE TAXAS (1): lê quem tem acesso à loja E um destes módulos:
--     Caixa, Relações ou Ordens de Serviço. A OS entra porque quem fatura
--     precisa ler a taxa pra calcular (a decisão de deixar a OS ler está pra
--     ela confirmar). Gravar, alterar e apagar: só o admin daquela loja, como
--     o Pix (0081) — a taxa muda o lucro que aparece pra loja inteira.
--
--   • A FOTOGRAFIA E AS DATAS (2 e 3): lê quem tem acesso à loja E Caixa ou
--     Relações (é dinheiro, como os lançamentos, 0062). Grava quem tem acesso
--     à loja E Caixa ou OS — quem fatura grava a taxa da venda que acabou de
--     lançar —, e só pendurada numa ENTRADA do Caixa da mesma loja. Quem só
--     tem OS grava, mas não lê: a gravação não pede a linha de volta. A
--     conferência "a entrada existe e é desta loja" é um `exists` em
--     caixa_movimentos, que roda com a RLS de quem grava: quem só tem OS
--     enxerga ali só os lançamentos de OS (0062), então só consegue pendurar
--     a taxa num lançamento de OS. É de propósito: não dá pra pendurar taxa
--     em lançamento que a pessoa nem enxerga.
--     Sem policy de alterar nem de apagar: ninguém altera nem apaga pela API.
--     Apagar o lançamento do Caixa leva as duas junto (a cascata da chave
--     estrangeira não passa pela RLS). As lacunas estão declaradas em
--     supabase/testes-rls/lacunas-de-proposito.csv.
--
-- A função roda como QUEM CHAMA (`security invoker`): a RLS das tabelas vale
-- inteira, ela não abre porta nenhuma — é só o "as duas ou nenhuma".
--
-- AUDITORIA. A tabela de taxas entra na trilha (0053), como os juros das
-- parcelas: se a taxa mudar, fica registrado quem mudou, de quanto pra
-- quanto. A fotografia e as datas NÃO entram: nascem junto com um
-- lançamento do Caixa que já é auditado, e nunca mudam.
--
-- AS TRAVAS têm nome `ck_<tabela>_<regra>` porque a tela traduz cada uma
-- numa frase (src/lib/errors.ts). Tabelas novas nascem vazias, então nenhum
-- dado que já existe pode ficar fora da regra. O dinheiro tem o mesmo tipo
-- de caixa_movimentos.valor (numeric(12,2)).
--
-- ORDEM DE SUBIR. Só cria coisa nova: esta migration sobe ANTES da versão do
-- programa, como as outras (o programa antigo nem sabe que ela existe). Por
-- isso não declara versão mínima do programa.
--
-- Idempotente: as tabelas entram com `if not exists`, cada trava, policy,
-- gatilho e a função são apagados pelo nome final antes de serem criados.

-- ---------------------------------------------------------------------------
-- 1. A tabela de taxas da loja
-- ---------------------------------------------------------------------------
create table if not exists configuracoes_taxas_maquininha (
  loja_id uuid not null references lojas (id),
  forma text not null,
  parcelas smallint not null,
  taxa_percentual numeric(5, 2) not null,
  prazo_dias smallint not null,
  recebe_tudo_de_uma_vez boolean not null default false,
  atualizado_em timestamptz not null default now(),
  primary key (loja_id, forma, parcelas)
);

-- Só cartão: Pix, dinheiro e boleto não têm maquininha.
alter table configuracoes_taxas_maquininha drop constraint if exists ck_taxas_maquininha_forma;
alter table configuracoes_taxas_maquininha add constraint ck_taxas_maquininha_forma
  check (forma in ('cartao_debito', 'cartao_credito'));

-- De 1 a 12 parcelas, e débito é sempre à vista (1).
alter table configuracoes_taxas_maquininha drop constraint if exists ck_taxas_maquininha_parcelas;
alter table configuracoes_taxas_maquininha add constraint ck_taxas_maquininha_parcelas
  check (parcelas between 1 and 12 and (forma <> 'cartao_debito' or parcelas = 1));

-- A taxa é um percentual de 0 até menos de 100 (100% seria a maquininha
-- ficar com a venda inteira).
alter table configuracoes_taxas_maquininha drop constraint if exists ck_taxas_maquininha_taxa;
alter table configuracoes_taxas_maquininha add constraint ck_taxas_maquininha_taxa
  check (taxa_percentual >= 0 and taxa_percentual < 100);

-- Em quantos dias cai: de 0 (no mesmo dia) até um ano.
alter table configuracoes_taxas_maquininha drop constraint if exists ck_taxas_maquininha_prazo;
alter table configuracoes_taxas_maquininha add constraint ck_taxas_maquininha_prazo
  check (prazo_dias between 0 and 365);

comment on table configuracoes_taxas_maquininha is
  'A taxa da maquininha de cartão de cada loja (#387): por forma (débito/crédito) e parcelas, a taxa em %, o prazo em dias e se recebe tudo de uma vez. Sem linha, a loja não informou a taxa. Lê quem tem Caixa, Relações ou OS; grava só o admin da loja.';

alter table configuracoes_taxas_maquininha enable row level security;

-- Uma policy por comando (nunca uma `for all`): as policies se somam com OU,
-- e uma `for all` aberta reabriria a escrita.
drop policy if exists "configuracoes_taxas_maquininha_leitura" on configuracoes_taxas_maquininha;
create policy "configuracoes_taxas_maquininha_leitura" on configuracoes_taxas_maquininha
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('relatorios'))
      or (select operador_tem_permissao('ordens_servico'))
    )
  );

drop policy if exists "configuracoes_taxas_maquininha_insercao" on configuracoes_taxas_maquininha;
create policy "configuracoes_taxas_maquininha_insercao" on configuracoes_taxas_maquininha
  for insert to authenticated
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "configuracoes_taxas_maquininha_alteracao" on configuracoes_taxas_maquininha;
create policy "configuracoes_taxas_maquininha_alteracao" on configuracoes_taxas_maquininha
  for update to authenticated
  using (operador_e_admin_da_loja(loja_id))
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "configuracoes_taxas_maquininha_exclusao" on configuracoes_taxas_maquininha;
create policy "configuracoes_taxas_maquininha_exclusao" on configuracoes_taxas_maquininha
  for delete to authenticated
  using (operador_e_admin_da_loja(loja_id));

-- A trilha de auditoria (0053): quem mudou a taxa, de quanto pra quanto. A
-- chave é composta, então o `registro_id` é o loja_id (como os juros das
-- parcelas); a forma e as parcelas vão na linha inteira, antes e depois.
drop trigger if exists trigger_auditoria on configuracoes_taxas_maquininha;
create trigger trigger_auditoria
  after insert or update or delete on configuracoes_taxas_maquininha
  for each row execute function registrar_auditoria('loja_id');

-- ---------------------------------------------------------------------------
-- 2. A fotografia da taxa de cada lançamento de cartão
-- ---------------------------------------------------------------------------
create table if not exists caixa_taxas_cartao (
  movimento_id uuid primary key references caixa_movimentos (id) on delete cascade,
  loja_id uuid not null references lojas (id),
  forma text not null,
  parcelas smallint not null,
  taxa_percentual numeric(5, 2) not null,
  prazo_dias smallint not null,
  recebe_tudo_de_uma_vez boolean not null default false,
  valor_bruto numeric(12, 2) not null,
  valor_taxa numeric(12, 2) not null,
  valor_liquido numeric(12, 2) not null,
  criado_em timestamptz not null default now()
);

-- As mesmas regras da tabela de taxas, numa trava só (a fotografia copia uma
-- linha de lá).
alter table caixa_taxas_cartao drop constraint if exists ck_caixa_taxas_cartao_condicoes;
alter table caixa_taxas_cartao add constraint ck_caixa_taxas_cartao_condicoes
  check (
    forma in ('cartao_debito', 'cartao_credito')
    and parcelas between 1 and 12
    and (forma <> 'cartao_debito' or parcelas = 1)
    and taxa_percentual >= 0 and taxa_percentual < 100
    and prazo_dias between 0 and 365
  );

-- Nada negativo, e o líquido é exatamente o cheio menos a taxa.
alter table caixa_taxas_cartao drop constraint if exists ck_caixa_taxas_cartao_valores;
alter table caixa_taxas_cartao add constraint ck_caixa_taxas_cartao_valores
  check (
    valor_bruto >= 0
    and valor_taxa >= 0
    and valor_liquido >= 0
    and valor_liquido = valor_bruto - valor_taxa
  );

comment on table caixa_taxas_cartao is
  'A taxa da maquininha de cada lançamento de cartão do Caixa (#387), como estava no dia da venda. Nunca muda; some junto com o lançamento. Lê quem tem Caixa ou Relações; grava quem tem Caixa ou OS (pela função registrar_taxa_do_cartao).';

alter table caixa_taxas_cartao enable row level security;

drop policy if exists "caixa_taxas_cartao_leitura" on caixa_taxas_cartao;
create policy "caixa_taxas_cartao_leitura" on caixa_taxas_cartao
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('relatorios'))
    )
  );

drop policy if exists "caixa_taxas_cartao_insercao" on caixa_taxas_cartao;
create policy "caixa_taxas_cartao_insercao" on caixa_taxas_cartao
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('ordens_servico'))
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_taxas_cartao.movimento_id
         and m.loja_id = caixa_taxas_cartao.loja_id
         and m.tipo = 'entrada'
    )
  );

-- ---------------------------------------------------------------------------
-- 3. O que vai cair na conta, uma linha por data
-- ---------------------------------------------------------------------------
create table if not exists caixa_cartao_a_receber (
  id uuid primary key default gen_random_uuid(),
  movimento_id uuid not null references caixa_taxas_cartao (movimento_id) on delete cascade,
  loja_id uuid not null references lojas (id),
  numero smallint not null,
  data_prevista date not null,
  valor numeric(12, 2) not null,
  unique (movimento_id, numero)
);

-- Parcela de 1 a 12.
alter table caixa_cartao_a_receber drop constraint if exists ck_caixa_cartao_a_receber_numero;
alter table caixa_cartao_a_receber add constraint ck_caixa_cartao_a_receber_numero
  check (numero between 1 and 12);

-- Nunca negativo. Zero é aceito de propósito: uma venda de poucos centavos
-- em 12x pode ter parcela de R$ 0,00 na conta de centavos, e recusar ali
-- faria a taxa inteira da venda não ser gravada.
alter table caixa_cartao_a_receber drop constraint if exists ck_caixa_cartao_a_receber_valor;
alter table caixa_cartao_a_receber add constraint ck_caixa_cartao_a_receber_valor
  check (valor >= 0);

-- A lista "Cartão a receber" busca por loja, a partir de um dia.
create index if not exists caixa_cartao_a_receber_loja_data_idx
  on caixa_cartao_a_receber (loja_id, data_prevista);

comment on table caixa_cartao_a_receber is
  'O que a maquininha vai depositar de cada lançamento de cartão (#387), uma linha por data. Nunca muda; some junto com o lançamento. Lê quem tem Caixa ou Relações; grava quem tem Caixa ou OS (pela função registrar_taxa_do_cartao).';

alter table caixa_cartao_a_receber enable row level security;

drop policy if exists "caixa_cartao_a_receber_leitura" on caixa_cartao_a_receber;
create policy "caixa_cartao_a_receber_leitura" on caixa_cartao_a_receber
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('relatorios'))
    )
  );

drop policy if exists "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber;
create policy "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('ordens_servico'))
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_cartao_a_receber.movimento_id
         and m.loja_id = caixa_cartao_a_receber.loja_id
         and m.tipo = 'entrada'
    )
  );

-- ---------------------------------------------------------------------------
-- 4. A função que grava as duas de uma vez
-- ---------------------------------------------------------------------------
drop function if exists registrar_taxa_do_cartao(
  uuid, text, integer, numeric, integer, boolean, numeric, numeric, numeric, jsonb
);

create or replace function registrar_taxa_do_cartao(
  p_movimento uuid,
  p_forma text,
  p_parcelas integer,
  p_taxa_percentual numeric,
  p_prazo_dias integer,
  p_recebe_tudo_de_uma_vez boolean,
  p_valor_bruto numeric,
  p_valor_taxa numeric,
  p_valor_liquido numeric,
  -- [{"numero":1,"data_prevista":"2026-12-18","valor":97.00}, ...]
  p_recebimentos jsonb
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_mov caixa_movimentos%rowtype;
  v_quantas_esperadas integer;
  v_quantas integer;
  v_numeros integer[];
  v_soma numeric;
begin
  -- O lançamento, com a RLS de quem chama: quem não enxerga recebe "não
  -- encontrado" e nada é gravado.
  select * into v_mov from caixa_movimentos where id = p_movimento;
  if not found then
    raise exception 'O lançamento do Caixa desta venda não foi encontrado, então a taxa do cartão não foi registrada.';
  end if;
  if v_mov.tipo <> 'entrada' then
    raise exception 'A taxa do cartão só vale pra uma entrada do Caixa.';
  end if;
  if v_mov.forma_pagamento is distinct from p_forma then
    raise exception 'A forma de pagamento da taxa (%) não é a do lançamento do Caixa (%).',
      p_forma, coalesce(v_mov.forma_pagamento, 'nenhuma');
  end if;
  if p_valor_bruto is null or abs(v_mov.valor - p_valor_bruto) >= 0.005 then
    raise exception 'O valor da taxa do cartão (%) não é o do lançamento do Caixa (%).',
      p_valor_bruto, v_mov.valor;
  end if;

  -- As datas: uma só se a maquininha paga tudo de uma vez; uma por parcela
  -- se não. Numeradas de 1 em diante, sem buraco nem repetição.
  if p_recebimentos is null or jsonb_typeof(p_recebimentos) <> 'array' then
    raise exception 'Faltaram as datas em que o cartão vai cair.';
  end if;
  v_quantas_esperadas := case when coalesce(p_recebe_tudo_de_uma_vez, false) then 1 else p_parcelas end;
  select count(*), array_agg(r.numero order by r.numero), sum(round(r.valor, 2))
    into v_quantas, v_numeros, v_soma
    from jsonb_to_recordset(p_recebimentos) as r(numero integer, data_prevista date, valor numeric);
  if v_quantas is distinct from v_quantas_esperadas
     or v_numeros is distinct from array(select generate_series(1, v_quantas)) then
    raise exception 'As datas do cartão não batem com as parcelas: esperava %, vieram %.',
      v_quantas_esperadas, v_quantas;
  end if;

  -- A soma das datas fecha com o líquido.
  if p_valor_liquido is null or v_soma is null or abs(v_soma - p_valor_liquido) >= 0.005 then
    raise exception 'A soma do que vai cair do cartão (%) não fecha com o valor líquido (%).',
      v_soma, p_valor_liquido;
  end if;

  -- O loja_id vem do lançamento, nunca de quem chama. Sem `returning`: quem
  -- só tem OS grava, mas não lê estas tabelas.
  insert into caixa_taxas_cartao (
    movimento_id, loja_id, forma, parcelas, taxa_percentual, prazo_dias,
    recebe_tudo_de_uma_vez, valor_bruto, valor_taxa, valor_liquido
  ) values (
    v_mov.id, v_mov.loja_id, p_forma, p_parcelas, p_taxa_percentual, p_prazo_dias,
    coalesce(p_recebe_tudo_de_uma_vez, false), p_valor_bruto, p_valor_taxa, p_valor_liquido
  );

  insert into caixa_cartao_a_receber (movimento_id, loja_id, numero, data_prevista, valor)
  select v_mov.id, v_mov.loja_id, r.numero, r.data_prevista, r.valor
    from jsonb_to_recordset(p_recebimentos) as r(numero integer, data_prevista date, valor numeric);
end;
$$;

comment on function registrar_taxa_do_cartao(
  uuid, text, integer, numeric, integer, boolean, numeric, numeric, numeric, jsonb
) is
  'Grava a taxa da maquininha de um lançamento de cartão e as datas em que ele cai, numa transação só (#387). Roda como quem chama: a RLS das tabelas vale.';

revoke all on function registrar_taxa_do_cartao(
  uuid, text, integer, numeric, integer, boolean, numeric, numeric, numeric, jsonb
) from public, anon;
grant execute on function registrar_taxa_do_cartao(
  uuid, text, integer, numeric, integer, boolean, numeric, numeric, numeric, jsonb
) to authenticated;

insert into schema_versao (versao) values (89) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0090_tributos_aproximados.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0090: os tributos aproximados na nota, pela alíquota do Simples (#1040).
--
-- O PROBLEMA. A Lei 12.741/2012 (a "Lei da Transparência") manda a nota
-- dizer quanto, mais ou menos, do valor pago é imposto. Pra loja do Simples,
-- o número certo é a alíquota efetiva do Simples do mês, que muda com o
-- faturamento dos últimos 12 meses e que quem calcula é a contabilidade, não
-- o sistema. O serviço e a peça caem em anexos diferentes do Simples (serviço
-- no Anexo III, peça no Anexo I), então são dois números. E a peça com
-- substituição tributária (CSOSN 500) já teve o ICMS pago antes, na compra:
-- esse pedaço não está na alíquota do Simples e entra como uma estimativa à
-- parte.
--
-- A DECISÃO (#1040). Três colunas novas nos Dados fiscais da loja:
--   • `percentual_tributos_pecas`, a alíquota efetiva do Anexo I (peças);
--   • `percentual_estimativa_icms_st`, a estimativa do ICMS-ST, somada só
--     nas peças com CSOSN 500;
--   • `competencia_tributos_confirmada`, o mês (sempre no dia 1º) em que a
--     loja conferiu esses números, do mesmo jeito da
--     `competencia_aliquota_confirmada` (0049): diferente do mês corrente, o
--     Início avisa. É aviso, nunca tranca: a nota sai com o último número
--     salvo.
-- O percentual do SERVIÇO não ganha coluna nova: é a
-- `percentual_tributos_simples` (0078), o mesmo número do Anexo III que já
-- vai no pTotTribSN da NFS-e Nacional.
--
-- Os dois percentuais vão de 0 a 100, com duas casas (a mesma precisão da
-- 0078). Tudo opcional: vazio = a nota sai sem a linha dos tributos, pra não
-- travar a emissão de quem ainda não recebeu os números da contabilidade.
--
-- ORDEM DE SUBIR. Colunas novas e opcionais: esta migration sobe ANTES da
-- versão do programa, como as outras (o programa antigo nem sabe que elas
-- existem). Por isso não declara versão mínima do programa. Número 0090
-- (a dona, 20/11): #1146 é a 0087, #1120 a 0088 e #1121 a 0089. Aplicar DEPOIS
-- delas (o botão de atualizar só roda as de número maior que o do banco).
--
-- As travas têm nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Coluna nova nasce vazia, então
-- nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

alter table configuracoes_fiscais_loja
  add column if not exists percentual_tributos_pecas numeric(5,2),
  add column if not exists percentual_estimativa_icms_st numeric(5,2),
  add column if not exists competencia_tributos_confirmada date;

alter table configuracoes_fiscais_loja
  drop constraint if exists ck_config_fiscal_percentual_tributos_pecas;
alter table configuracoes_fiscais_loja
  add constraint ck_config_fiscal_percentual_tributos_pecas
  check (percentual_tributos_pecas between 0 and 100);

alter table configuracoes_fiscais_loja
  drop constraint if exists ck_config_fiscal_percentual_estimativa_icms_st;
alter table configuracoes_fiscais_loja
  add constraint ck_config_fiscal_percentual_estimativa_icms_st
  check (percentual_estimativa_icms_st between 0 and 100);

comment on column configuracoes_fiscais_loja.percentual_tributos_pecas is
  'Alíquota efetiva do Simples das peças (Anexo I), de 0 a 100, pros tributos aproximados da nota (Lei 12.741/2012). Vem da contabilidade. Vazio: a nota sai sem a linha.';
comment on column configuracoes_fiscais_loja.percentual_estimativa_icms_st is
  'Estimativa do ICMS-ST, de 0 a 100, somada aos tributos aproximados só nas peças com CSOSN 500. Vem da contabilidade. Vazio: não soma nada.';
comment on column configuracoes_fiscais_loja.competencia_tributos_confirmada is
  'O mês (sempre no dia 1º) em que a loja conferiu os percentuais dos tributos aproximados. Diferente do mês corrente, o Início avisa; a nota sai com o último número salvo.';

insert into schema_versao (versao) values (90) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0091_reabrir_orcamento.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0091: reabrir um orçamento recusado, com motivo e histórico
-- (tarefa #1181; decisões da dona em 24/11/2026).
--
-- O PROBLEMA. Desde a 0065, "recusado" é o fim da linha: o gatilho
-- `definir_numero_ordem_servico` recusa qualquer saída de recusado. Na loja,
-- o cliente recusa e volta no dia seguinte aceitando; hoje a saída é fazer
-- outro orçamento, com outro número.
--
-- O QUE ESTA MIGRATION FAZ:
--   1. `ordens_servico_trocas` (0087) vira o HISTÓRICO ÚNICO da OS: ganha a
--      coluna `tipo` ('troca' pro que já existe, 'reabertura', e já
--      'correcao_valor' pra a #1182 não mexer na tabela de novo);
--   2. a policy de inserção do histórico passa a aceitar, além do admin da
--      loja (igual antes), a linha de REABERTURA gravada por quem pode
--      recusar (módulo OS na loja), só por ela mesma, só numa OS que já
--      voltou a ser orçamento e só vindo da função (a mesma marca do gatilho,
--      abaixo): ninguém grava "reabertura" à mão pelo PostgREST;
--   3. a função `reabrir_orcamento(p_ordem, p_motivo, p_validade, p_operador)`,
--      no padrão da 0087 (uma transação, OS travada, pela RLS de quem chama):
--      só da loja de quem chama, só se o status for 'recusado'; volta pra
--      'orcamento' com o MESMO número de orçamento, limpa `motivo_recusa` e
--      `recusado_em`, grava a validade nova e a linha do histórico;
--   4. o gatilho `definir_numero_ordem_servico` (última versão na 0065)
--      aceita recusado → orçamento SÓ vindo dessa função. Um update direto
--      continua recusado pela trava de sempre.
--
-- COMO O GATILHO SABE QUE VEIO DA FUNÇÃO. A função liga, só dentro da
-- transação dela (`set_config(..., true)`), a marca
-- `sakura.reabrir_orcamento` com o id da OS, faz o update e grava o
-- histórico (a policy de inserção também confere a marca) e desliga. Pelo
-- PostgREST cada chamada é uma transação própria e não dá pra ligar a marca
-- antes de um update direto; mesmo que desse, ela vale só pra aquela OS.
--
-- NÃO MUDA, de propósito: o jeito de recusar; a aprovação (o "Já aprovar
-- agora" da tela chama a `aprovar_orcamento` de sempre, depois); uma OS já
-- aprovada nunca volta a orçamento (a numeração das OS não pode ter buraco:
-- `ck_ordens_servico_numero_orcamento` e o gatilho seguem proibindo).
-- Reaberto, o orçamento continua fora de todo número (comissão, lucro,
-- caixa): é só orçamento aberto de novo.
--
-- ORDEM AO SUBIR: migration ANTES da versão do programa que tem o botão. Só
-- acrescenta (coluna com padrão, função e uma saída a mais no gatilho); a
-- versão anterior continua igual. NÃO tem a linha de versão mínima do
-- programa.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. O tipo de cada linha do histórico
-- ---------------------------------------------------------------------------

alter table ordens_servico_trocas
  add column if not exists tipo text not null default 'troca';

alter table ordens_servico_trocas drop constraint if exists ck_ordens_servico_trocas_tipo;
alter table ordens_servico_trocas add constraint ck_ordens_servico_trocas_tipo
  check (tipo in ('troca', 'reabertura', 'correcao_valor'));

comment on column ordens_servico_trocas.tipo is
  '#1181. O que aconteceu: troca (peça/serviço em OS faturada, 0087), reabertura '
  '(orçamento recusado reaberto, 0091) ou correcao_valor (#1182).';

comment on table ordens_servico_trocas is
  'O histórico da OS (#1145, #1181): trocas de peça/serviço em OS faturada, reaberturas de '
  'orçamento recusado e correções de valor. Quem, quando, o motivo e os itens antes e depois. '
  'Gravado só pelas funções do banco; ninguém altera nem apaga.';

-- ---------------------------------------------------------------------------
-- 2. Quem grava no histórico
-- ---------------------------------------------------------------------------

drop policy if exists "ordens_servico_trocas_insercao" on ordens_servico_trocas;

-- O admin da loja, como antes (a troca da 0087). E a linha de REABERTURA, por
-- quem pode recusar (módulo OS na loja): só em nome de si mesmo e só numa OS
-- desta loja que já voltou a ser orçamento (a função reabre e grava na mesma
-- transação, então o insert vê a OS já reaberta).
create policy "ordens_servico_trocas_insercao" on ordens_servico_trocas
  for insert to authenticated
  with check (
    exists (
      select 1 from ordens_servico o
       where o.id = ordem_servico_id and o.loja_id = ordens_servico_trocas.loja_id
    )
    and (
      operador_e_admin_da_loja(loja_id)
      or (
        tipo = 'reabertura'
        -- Só de dentro da reabrir_orcamento(), que liga esta marca com o id
        -- da OS só na transação dela (pelo PostgREST não dá pra ligar).
        and coalesce(current_setting('sakura.reabrir_orcamento', true), '') = ordem_servico_id::text
        and operador_id = auth.uid()
        and operador_tem_acesso_loja(loja_id)
        and (select operador_tem_permissao('ordens_servico'))
        and exists (
          select 1 from ordens_servico o
           where o.id = ordem_servico_id and o.status = 'orcamento'
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 3. O gatilho dos números (substitui o da 0065; só a saída de recusado mudou)
-- ---------------------------------------------------------------------------

create or replace function definir_numero_ordem_servico()
returns trigger
language plpgsql
as $$
declare
  eh_orcamento boolean := new.status in ('orcamento', 'recusado');
begin
  if tg_op = 'INSERT' then
    if eh_orcamento then
      if new.numero_orcamento is null then
        perform pg_advisory_xact_lock(hashtextextended('ordens_servico.numero:' || new.loja_id::text, 0));
        select coalesce(max(numero_orcamento), 0) + 1 into new.numero_orcamento
        from ordens_servico
        where loja_id = new.loja_id;
      end if;
    elsif new.numero is null then
      perform pg_advisory_xact_lock(hashtextextended('ordens_servico.numero:' || new.loja_id::text, 0));
      select coalesce(max(numero), 0) + 1 into new.numero
      from ordens_servico
      where loja_id = new.loja_id;
    end if;
  elsif (old.status = 'orcamento' and new.status not in ('orcamento', 'em_andamento', 'recusado'))
     or (old.status = 'recusado' and new.status <> 'recusado'
         -- #1181: recusado → orçamento só pela reabrir_orcamento(), que liga
         -- esta marca com o id DESTA OS, só dentro da transação dela.
         and not (new.status = 'orcamento'
                  and coalesce(current_setting('sakura.reabrir_orcamento', true), '') = old.id::text)) then
    raise exception using
      errcode    = 'check_violation',
      message    = 'new row for relation "ordens_servico" violates check constraint "ck_ordens_servico_transicao_orcamento"',
      detail     = format('Orçamento só vira OS (em_andamento) ou recusado; recusado só volta a orçamento pelo "Reabrir". Pedido: de %s pra %s.',
                          old.status, new.status),
      table      = 'ordens_servico',
      constraint = 'ck_ordens_servico_transicao_orcamento';
  elsif old.status = 'orcamento' and new.status = 'em_andamento' then
    -- Aprovado: a OS começa hoje (ver a 0065). A data do orçamento fica em
    -- orcado_em.
    new.orcado_em := old.data_abertura;
    new.data_abertura := now();
    if new.numero is null then
      perform pg_advisory_xact_lock(hashtextextended('ordens_servico.numero:' || new.loja_id::text, 0));
      select coalesce(max(numero), 0) + 1 into new.numero
      from ordens_servico
      where loja_id = new.loja_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trigger_definir_numero_ordem_servico on ordens_servico;
create trigger trigger_definir_numero_ordem_servico
  before insert or update of status on ordens_servico
  for each row
  execute function definir_numero_ordem_servico();

-- ---------------------------------------------------------------------------
-- 4. Reabrir
-- ---------------------------------------------------------------------------
-- p_motivo: o texto do histórico, já com a recusa antiga (a tela monta, porque
--   o dia da recusa é no relógio da loja; ver textoDaReabertura).
-- p_validade: a validade nova (a tela sugere hoje + 7).
-- Devolve o id da linha do histórico.

drop function if exists reabrir_orcamento(uuid, text, date, uuid);

create or replace function reabrir_orcamento(
  p_ordem uuid,
  p_motivo text,
  p_validade date,
  p_operador uuid
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_itens jsonb;
  v_total numeric;
  v_linha uuid;
begin
  -- A trava (decisão 1 da 0071). Pela RLS, OS de outra loja nem aparece.
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Este orçamento não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a lista.';
  end if;

  -- Quem pode recusar pode reabrir: o módulo OS, nesta loja.
  if not (operador_tem_acesso_loja(v_ordem.loja_id) and operador_tem_permissao('ordens_servico')) then
    raise exception 'Você não tem acesso às ordens de serviço desta loja.';
  end if;

  if v_ordem.status <> 'recusado' then
    raise exception 'Este orçamento não está recusado (talvez já tenha sido reaberto em outro computador). Atualize a lista.';
  end if;

  if length(v_motivo) < 3 then
    raise exception 'Diga o motivo da reabertura (por exemplo: "cliente voltou e aceitou").';
  end if;

  if p_validade is null then
    raise exception 'Escolha a nova validade do orçamento.';
  end if;

  -- Volta pra orçamento aberto, com o mesmo número. A marca deixa o gatilho
  -- aceitar a saída de recusado e a policy aceitar a linha do histórico, só
  -- pra esta OS e só até o fim desta função.
  perform set_config('sakura.reabrir_orcamento', v_ordem.id::text, true);
  update ordens_servico
     set status            = 'orcamento',
         motivo_recusa     = null,
         recusado_em       = null,
         validade          = p_validade,
         atualizado_por_id = p_operador
   where id = v_ordem.id;
  if not found then
    perform set_config('sakura.reabrir_orcamento', '', true);
    raise exception 'Você não tem permissão pra mudar este orçamento.';
  end if;

  -- O histórico: quem, quando, por quê, e os itens como estão (nada mudou).
  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total, v_itens
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  insert into ordens_servico_trocas
    (ordem_servico_id, loja_id, tipo, operador_id, operador_nome, motivo, itens_antes, itens_depois, total)
  values (
    v_ordem.id, v_ordem.loja_id, 'reabertura', auth.uid(),
    (select nome from operadores where id = auth.uid()),
    v_motivo, v_itens, v_itens, round(v_total, 2)
  )
  returning id into v_linha;

  perform set_config('sakura.reabrir_orcamento', '', true);
  return v_linha;
end;
$$;

comment on function reabrir_orcamento(uuid, text, date, uuid) is
  '#1181. Reabre um orçamento RECUSADO: volta pra orcamento com o mesmo número, limpa a '
  'recusa, grava a validade nova e uma linha tipo reabertura no histórico '
  '(ordens_servico_trocas). Quem tem o módulo OS na loja; motivo obrigatório. Única '
  'saída de recusado (o gatilho recusa o update direto). Pela RLS de quem chama.';

revoke all on function reabrir_orcamento(uuid, text, date, uuid) from public, anon;
grant execute on function reabrir_orcamento(uuid, text, date, uuid) to authenticated;

insert into schema_versao (versao) values (91) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0092_corrigir_os_faturada.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0092: corrigir peça, serviço E VALOR de uma OS (ou venda de
-- balcão) JÁ FATURADA, com a diferença no Caixa de HOJE (tarefa #1182;
-- decisões da dona em 24/11/2026).
--
-- O PROBLEMA. A troca da 0087 só aceita o mesmo total ("mudar o valor vem
-- numa próxima etapa"). Na loja, a OS já faturada e paga às vezes precisa de
-- um serviço a mais, ou de uma peça mais barata, e o total muda. Esta é a
-- próxima etapa: a diferença entra no Caixa de HOJE e o dia da fatura nunca
-- muda (não se reescreve o passado).
--
-- O QUE ESTA MIGRATION CRIA:
--   1. `contas_receber.origem` ('faturamento' ou 'correcao'). Até aqui era UMA
--      conta por OS (`contas_receber_ordem_id_unique`, 0036). Agora a regra de
--      "uma só" vale só pra conta do FATURAMENTO (índice único parcial); a
--      diferença que fica a receber vira uma conta nova, de origem 'correcao'.
--      O faturar do programa não manda `origem` e cai no padrão 'faturamento':
--      nada muda pra ele.
--   2. A categoria de caixa "Devolução ao cliente" (saída) NÃO é semeada:
--      ela nasce na primeira devolução, em "a_classificar" (a loja escolhe o
--      grupo do DRE, como em toda categoria em uso, 0088). Se já existe uma com
--      esse nome, é ela que é usada.
--   3. Em `ordens_servico_trocas` (o histórico da OS, 0087/0091): o total
--      antes e depois, o acerto ('conta_aberta', 'pago_agora', 'a_receber',
--      'devolvido'), o lançamento de caixa e a conta a receber que a correção
--      criou ou mudou, e a CHAVE (uma por janela aberta: a mesma chamada duas
--      vezes não lança duas vezes).
--   4. A função `corrigir_os_faturada(...)`, uma transação só, no padrão da
--      0087: trava a OS; só faturada; só o gerente (admin da loja); nota
--      fiscal não cancelada bloqueia (SKNOT); motivo obrigatório; caixa de
--      HOJE fechado bloqueia (SKCXH; o do dia da fatura fechado NÃO trava
--      mais); o total que a tela mostrou como faturado tem que ser o do banco
--      (SKMUD); itens, estoque e peça avulsa exatamente como a 0087 (SKNEG).
--      Depois acerta a diferença, decidindo o caso AQUI, sem confiar na tela:
--        • a conta a receber do faturamento ainda em aberto → a conta muda de
--          valor ('conta_aberta'), nada no Caixa;
--        • senão, subiu → 'pago_agora' (Entrada no Caixa de hoje) ou
--          'a_receber' (conta nova só da diferença, com vencimento);
--        • senão, desceu e ainda falta receber de uma correção anterior
--          ("fica a receber") pelo menos a diferença → abate essa(s) conta(s)
--          ('conta_aberta'), nada sai do Caixa;
--        • senão, desceu → 'devolvido' (Saída "Devolução ao cliente" no Caixa
--          de hoje). Se ainda faltava receber de correção anterior, mas menos
--          que a diferença, é numa correção só (a dona, 24/11/2026): abate tudo
--          o que falta e devolve só o EXCESSO. Ex.: OS de 100 paga, +50 a
--          receber; corrigir pra 80 → a conta de 50 zera e devolve 20.
--          A conta que zera NÃO é apagada: fica "recebido" com valor zero
--          (sem lançamento no Caixa), ligada ao histórico (conta_receber_id);
--        • diferença zero → sem acerto (é a troca de total igual de sempre).
--      Acerto que não vale pro caso → SKMUD (a situação mudou em outro
--      computador). E grava a linha do histórico.
--
-- A 0087 (`trocar_itens_os_faturada`) FICA como está: a versão anterior do
-- programa ainda a usa. A versão nova chama só esta, também com o total igual
-- (acerto nulo).
--
-- O QUE NÃO MUDA, de propósito: a nota fiscal (só a mensagem leva à janela de
-- cancelar que já existe); o dia da fatura e o que foi lançado nele; a conta
-- do faturamento quando ela já foi recebida; a forma de pagamento da OS.
-- Comissão, custo e lucro são recalculados dos itens e seguem os novos.
--
-- POR QUE O "HOJE" VEM DA TELA. O banco não sabe o fuso da loja (a mesma
-- razão do `p_momento` da 0058 e do dia da fatura da 0087): o caixa de hoje é
-- o dia no relógio da loja. O banco só aceita um dia a até 1 dia da data de
-- agora em UTC, pra não dar pra fugir da trava mandando uma data qualquer.
--
-- RODA COMO QUEM CHAMA (`security invoker`, decisão 3 da 0071): a RLS de cada
-- tabela vale como se a pessoa tivesse feito cada passo. Nenhuma policy muda:
-- o admin da loja já pode lançar no Caixa (tem todos os módulos, 0062/0075),
-- criar e mudar conta a receber (0061/0075) e gravar no histórico (0091).
--
-- ORDEM AO SUBIR: migration ANTES da versão do programa que tem a janela
-- "Corrigir a OS". Só acrescenta (colunas com padrão, um índice no lugar de
-- uma constraint que diz a mesma coisa pro faturamento, e uma função); a versão anterior continua igual. NÃO tem a linha de versão mínima
-- do programa.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. Contas a receber: de onde a conta veio
-- ---------------------------------------------------------------------------

alter table contas_receber
  add column if not exists origem text not null default 'faturamento';

alter table contas_receber drop constraint if exists ck_contas_receber_origem;
alter table contas_receber add constraint ck_contas_receber_origem
  check (origem in ('faturamento', 'correcao'));

comment on column contas_receber.origem is
  '#1182. faturamento: a conta criada ao faturar a OS "a receber depois" (uma só por OS). '
  'correcao: a diferença de uma correção de OS faturada que ficou a receber (pode haver várias).';

-- A conta do faturamento continua uma só por OS; as da correção, não.
alter table contas_receber drop constraint if exists contas_receber_ordem_id_unique;
drop index if exists contas_receber_ordem_id_unique;
drop index if exists contas_receber_faturamento_unique;
create unique index contas_receber_faturamento_unique
  on contas_receber (ordem_servico_id)
  where origem = 'faturamento' and ordem_servico_id is not null;

-- As contas de uma OS (a do faturamento e as das correções) são lidas pela OS.
create index if not exists contas_receber_ordem_servico_idx
  on contas_receber (ordem_servico_id);

-- ---------------------------------------------------------------------------
-- 3. O histórico ganha o acerto
-- ---------------------------------------------------------------------------

alter table ordens_servico_trocas add column if not exists total_antes numeric(12,2);
alter table ordens_servico_trocas add column if not exists total_depois numeric(12,2);
alter table ordens_servico_trocas add column if not exists acerto text;
alter table ordens_servico_trocas
  add column if not exists caixa_movimento_id uuid references caixa_movimentos (id) on delete set null;
alter table ordens_servico_trocas
  add column if not exists conta_receber_id uuid references contas_receber (id) on delete set null;
alter table ordens_servico_trocas add column if not exists chave uuid;

alter table ordens_servico_trocas drop constraint if exists ck_ordens_servico_trocas_acerto;
alter table ordens_servico_trocas add constraint ck_ordens_servico_trocas_acerto
  check (acerto is null or acerto in ('conta_aberta', 'pago_agora', 'a_receber', 'devolvido'));

-- A linha de correção de valor sempre diz o antes, o depois e o acerto.
alter table ordens_servico_trocas drop constraint if exists ck_ordens_servico_trocas_correcao;
alter table ordens_servico_trocas add constraint ck_ordens_servico_trocas_correcao
  check (tipo <> 'correcao_valor'
         or (acerto is not null and total_antes is not null and total_depois is not null));

drop index if exists ordens_servico_trocas_chave_unique;
create unique index ordens_servico_trocas_chave_unique
  on ordens_servico_trocas (chave)
  where chave is not null;

comment on column ordens_servico_trocas.acerto is
  '#1182. Como a diferença da correção foi acertada: conta_aberta (a conta do faturamento '
  'mudou de valor), pago_agora (Entrada no Caixa do dia), a_receber (conta nova só da '
  'diferença) ou devolvido (Saída "Devolução ao cliente"). Nulo quando o total não mudou.';
comment on column ordens_servico_trocas.chave is
  '#1182. Uma por janela aberta: a mesma correção mandada duas vezes devolve a mesma linha '
  'e não lança nada de novo.';

-- ---------------------------------------------------------------------------
-- 4. A correção
-- ---------------------------------------------------------------------------
-- p_itens: a LISTA FINAL de itens da OS (como na 0087: com "id" fica, sem
--   "id" é novo, o que não está na lista sai).
-- p_hoje: o dia de hoje no relógio da loja (o Caixa em que a diferença entra).
-- p_total_faturado: o total que a tela mostrou como faturado.
-- p_acerto: nulo quando o total não muda; senão um dos quatro (ver o
--   cabeçalho). p_forma_pagamento: pago_agora e devolvido. p_vencimento:
--   a_receber.
-- p_chave: uma por janela aberta (idempotência).
-- p_aceita_estoque_negativo: a pessoa viu o aviso de estoque e confirmou.
-- Devolve o id da linha do histórico.

drop function if exists corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid);

create or replace function corrigir_os_faturada(
  p_ordem uuid,
  p_itens jsonb,
  p_motivo text,
  p_hoje date,
  p_total_faturado numeric,
  p_acerto text,
  p_forma_pagamento text,
  p_vencimento date,
  p_chave uuid,
  p_aceita_estoque_negativo boolean,
  p_operador uuid
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_forma text := nullif(trim(coalesce(p_forma_pagamento, '')), '');
  v_nome text;
  v_existente record;
  v_antes jsonb;
  v_depois jsonb;
  v_total_antes numeric;
  v_total_depois numeric;
  v_diferenca numeric(12,2);
  v_ids_lista uuid[];
  v_item jsonb;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_referencia text;
  v_dif record;
  v_negativas text;
  v_conta contas_receber%rowtype;
  v_conta_em_aberto boolean;
  v_pendente_correcao numeric := 0;
  v_resto numeric;
  v_abate numeric;
  v_c record;
  v_acerto_vale boolean;
  v_categoria uuid;
  v_movimento uuid;
  v_conta_id uuid;
  v_linha uuid;
begin
  if p_chave is null then
    raise exception 'Faltou a identificação desta correção. Feche a janela, abra de novo e tente outra vez.';
  end if;

  -- 1. A trava (decisão 1 da 0071).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  -- 2. Só o gerente (admin da loja da OS).
  if not operador_e_admin_da_loja(v_ordem.loja_id) then
    raise exception 'Só quem é gerente (administrador da loja) pode corrigir uma OS já faturada.';
  end if;

  -- 3. A mesma correção de novo (clique duplo, ou a resposta se perdeu):
  -- devolve a linha que já foi gravada e não faz mais nada. Vem DEPOIS da
  -- trava: uma segunda chamada simultânea espera a primeira terminar e então
  -- enxerga a linha dela.
  select id, ordem_servico_id into v_existente
    from ordens_servico_trocas
   where chave = p_chave;
  if found then
    if v_existente.ordem_servico_id <> v_ordem.id then
      raise exception 'Esta correção já foi usada em outra OS. Feche a janela, abra de novo e tente outra vez.';
    end if;
    return v_existente.id;
  end if;

  -- 4. Só OS faturada: as outras corrigem item pelo caminho comum.
  if v_ordem.status <> 'faturada' then
    raise exception 'Esta OS ainda não foi faturada: corrija os itens direto na OS.';
  end if;

  -- 5. Nota fiscal emitida (não cancelada) bloqueia: a nota ficaria
  -- diferente da OS. A tela leva à janela de cancelar a nota.
  if exists (
    select 1 from notas_fiscais_arquivos
     where ordem_servico_id = v_ordem.id
       and coalesce(status, '') <> 'cancelado'
  ) then
    raise exception 'Esta OS já tem nota fiscal emitida: não dá pra corrigir, porque a nota ficaria diferente da OS. Cancele a nota antes (o cancelamento tem prazo) e depois corrija.'
      using errcode = 'SKNOT';
  end if;

  -- 6. O caixa de HOJE (o dia no relógio da loja) fechado bloqueia: a
  -- diferença entraria nele. O do dia da fatura não trava mais.
  if p_hoje is null
     or abs(p_hoje - (now() at time zone 'UTC')::date) > 1 then
    raise exception 'Não deu pra saber o dia de hoje (confira a data e a hora deste computador) e tente de novo.';
  end if;
  if exists (
    select 1 from fechamentos_caixa
     where loja_id = v_ordem.loja_id and data = p_hoje
  ) then
    raise exception 'O caixa de hoje já foi fechado: desfaça o fechamento de hoje no Caixa antes de corrigir a OS.'
      using errcode = 'SKCXH';
  end if;

  -- 7. O motivo.
  if length(v_motivo) < 3 then
    raise exception 'Diga o motivo da correção (por exemplo: "faltou lançar o alinhamento").';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A OS precisa continuar com pelo menos um item.';
  end if;

  if p_acerto is not null
     and p_acerto not in ('conta_aberta', 'pago_agora', 'a_receber', 'devolvido') then
    raise exception 'Jeito de acertar a diferença desconhecido. Atualize o programa e tente de novo.';
  end if;

  -- 8. Os itens como estão AGORA no banco (presos até o fim), e o total
  -- faturado que a tela mostrou tem que ser este (a folga de meio centavo da
  -- 0086).
  perform 1 from ordens_servico_itens where ordem_servico_id = v_ordem.id for update;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_antes, v_antes
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  if p_total_faturado is null or abs(v_total_antes - p_total_faturado) > 0.005 then
    raise exception 'A OS mudou em outro computador. Atualize e tente de novo.'
      using errcode = 'SKMUD';
  end if;

  -- Os ids da lista precisam ser desta OS, e cada um uma vez só.
  select coalesce(array_agg((e ->> 'id')::uuid), '{}')
    into v_ids_lista
    from jsonb_array_elements(p_itens) e
   where nullif(e ->> 'id', '') is not null;
  if (select count(distinct x) from unnest(v_ids_lista) x) <> coalesce(array_length(v_ids_lista, 1), 0) then
    raise exception 'A lista de itens veio com um item repetido. Atualize a OS e tente de novo.';
  end if;
  if exists (
    select 1 from unnest(v_ids_lista) x
     where not exists (select 1 from ordens_servico_itens i where i.id = x and i.ordem_servico_id = v_ordem.id)
  ) then
    raise exception 'Um dos itens não é mais desta OS (talvez tenha mudado em outro computador). Atualize a OS e tente de novo.';
  end if;

  -- 9. Sai o que não está na lista; corrige os que ficam e grava os novos
  -- (igual à 0087).
  delete from ordens_servico_itens
   where ordem_servico_id = v_ordem.id
     and not (id = any (v_ids_lista));

  for v_item in select e from jsonb_array_elements(p_itens) e loop
    if nullif(v_item ->> 'id', '') is not null then
      select * into v_original from ordens_servico_itens where id = (v_item ->> 'id')::uuid;
      v_novo := jsonb_populate_record(v_original, v_item - 'id' - 'ordem_servico_id');
      update ordens_servico_itens
         set tipo           = v_novo.tipo,
             peca_id        = v_novo.peca_id,
             servico_id     = v_novo.servico_id,
             tecnico_id     = v_novo.tecnico_id,
             descricao      = v_novo.descricao,
             quantidade     = v_novo.quantidade,
             preco_unitario = v_novo.preco_unitario,
             desconto       = v_novo.desconto,
             custo_unitario = v_novo.custo_unitario
       where id = v_original.id;
    else
      v_novo := jsonb_populate_record(null::ordens_servico_itens, v_item - 'id');
      insert into ordens_servico_itens
        (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao,
         quantidade, preco_unitario, desconto, custo_unitario)
      values
        (v_ordem.id, v_novo.tipo, v_novo.peca_id, v_novo.servico_id, v_novo.tecnico_id, v_novo.descricao,
         v_novo.quantidade, coalesce(v_novo.preco_unitario, 0), coalesce(v_novo.desconto, 0), v_novo.custo_unitario);
    end if;
  end loop;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_depois, v_depois
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  -- Peça sem cadastro (avulsa, 0066) só se já estava na OS assim (igual à 0087).
  if exists (
    select 1 from jsonb_array_elements(v_depois) d
     where d ->> 'tipo' = 'peca' and nullif(d ->> 'peca_id', '') is null
       and not exists (
         select 1 from jsonb_array_elements(v_antes) a
          where a ->> 'id' = d ->> 'id' and a ->> 'tipo' = 'peca' and nullif(a ->> 'peca_id', '') is null
       )
  ) then
    raise exception 'Escolha a peça do cadastro em cada linha de peça.';
  end if;

  -- 10. A diferença, no centavo (até meio centavo é zero, como na 0086), e o
  -- acerto que vale pro caso, decidido AQUI com a conta do faturamento presa.
  if abs(v_total_depois - v_total_antes) <= 0.005 then
    v_diferenca := 0;
  else
    v_diferenca := round(v_total_depois - v_total_antes, 2);
  end if;

  select * into v_conta
    from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'faturamento'
   for update;
  v_conta_em_aberto := found and v_conta.status = 'pendente';

  -- O que ainda falta receber de correções ANTERIORES ("fica a receber").
  -- Quando o total desce, isso é abatido antes de qualquer devolução: senão
  -- sairia do Caixa um dinheiro que o cliente nunca pagou, e a conta da
  -- diferença continuaria em aberto.
  perform 1 from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente'
   for update;
  select coalesce(sum(valor), 0) into v_pendente_correcao
    from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente';

  if v_diferenca = 0 then
    v_acerto_vale := p_acerto is null;
  elsif v_conta_em_aberto then
    v_acerto_vale := p_acerto = 'conta_aberta';
  elsif v_diferenca > 0 then
    v_acerto_vale := p_acerto in ('pago_agora', 'a_receber');
  elsif v_pendente_correcao >= -v_diferenca then
    -- Desce e cabe no que ainda falta receber das correções: abate a(s)
    -- conta(s), nada sai do Caixa.
    v_acerto_vale := p_acerto = 'conta_aberta';
  else
    -- Desce mais do que falta receber (ou não falta nada): devolve. O que
    -- ainda faltava receber das correções é abatido antes, no passo 12, e só
    -- o excesso sai do Caixa (a dona, 24/11/2026: numa correção só).
    v_acerto_vale := p_acerto = 'devolvido';
  end if;
  if not coalesce(v_acerto_vale, false) then
    raise exception 'A situação desta OS mudou (o total, ou a conta a receber dela, mudou em outro computador). Atualize e tente de novo.'
      using errcode = 'SKMUD';
  end if;

  -- O que cada acerto precisa, antes de mexer em estoque e dinheiro.
  if p_acerto in ('pago_agora', 'devolvido') and v_forma is null then
    raise exception 'Escolha a forma de pagamento.';
  end if;
  if p_acerto = 'a_receber' then
    if p_vencimento is null then
      raise exception 'Informe o vencimento da diferença.';
    end if;
    if p_vencimento < p_hoje then
      raise exception 'O vencimento não pode ser antes de hoje.';
    end if;
  end if;

  -- 11. O estoque, pela diferença de cada peça do cadastro (igual à 0087).
  v_nome := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo);
  v_referencia := v_nome || ' (correção depois de faturada)';
  for v_dif in
    select d.peca_id, sum(d.quantidade) as diferenca
      from (
        select (e ->> 'peca_id')::uuid as peca_id, (e ->> 'quantidade')::numeric as quantidade
          from jsonb_array_elements(v_depois) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
        union all
        select (e ->> 'peca_id')::uuid, -(e ->> 'quantidade')::numeric
          from jsonb_array_elements(v_antes) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
      ) d
     group by d.peca_id
    having sum(d.quantidade) <> 0
     order by d.peca_id
  loop
    if v_deposito is null then
      v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
    end if;
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    values (
      v_dif.peca_id,
      v_deposito,
      case when v_dif.diferenca > 0 then 'saida' else 'entrada' end,
      abs(v_dif.diferenca),
      case when v_dif.diferenca > 0 then 'uso_em_os' else 'ajuste' end,
      v_referencia,
      v_ordem.loja_id
    );

    -- Peça que baixou e ficou negativa, sem a pessoa ter confirmado.
    if v_dif.diferenca > 0 and not coalesce(p_aceita_estoque_negativo, false) then
      if (select coalesce(sum(case tipo when 'entrada' then quantidade else -quantidade end), 0)
            from estoque_movimentos
           where peca_id = v_dif.peca_id and loja_id = v_ordem.loja_id) < 0 then
        v_negativas := concat_ws(', ', v_negativas,
          (select descricao from pecas where id = v_dif.peca_id));
      end if;
    end if;
  end loop;

  if v_negativas is not null then
    raise exception 'O estoque ficaria negativo: %. Confira e confirme de novo se quiser seguir assim.', v_negativas
      using errcode = 'SKNEG';
  end if;

  -- 12. O dinheiro. `now()` é o momento de agora, que no relógio da loja é
  -- `p_hoje`: a diferença cai no Caixa de hoje, nunca no dia da fatura.
  -- Desceu sem a conta do faturamento em aberto: primeiro abate o que falta
  -- receber das correções anteriores, da mais nova pra mais velha. A conta
  -- que zera NÃO é apagada (a dona, 24/11/2026): fica encerrada ("recebido",
  -- valor zero, sem lançamento no Caixa), e o histórico guarda a ligação. O
  -- que passar do abatido (v_resto) é devolvido no 'devolvido', abaixo.
  v_resto := 0;
  if v_diferenca < 0 and not v_conta_em_aberto and p_acerto in ('conta_aberta', 'devolvido') then
    v_resto := -v_diferenca;
    for v_c in
      select id, valor from contas_receber
       where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente'
       order by criado_em desc, id desc
    loop
      exit when v_resto <= 0;
      v_abate := least(v_c.valor, v_resto);
      if v_c.valor - v_abate <= 0 then
        update contas_receber
           set valor = 0,
               status = 'recebido',
               data_recebimento = now(),
               descricao = descricao || ' (abatida na correção)'
         where id = v_c.id;
      else
        update contas_receber set valor = v_c.valor - v_abate where id = v_c.id;
      end if;
      if not found then
        raise exception 'Você não tem permissão pra mudar a conta a receber desta OS.';
      end if;
      -- A primeira mexida (a mais nova) é a que o histórico aponta.
      v_conta_id := coalesce(v_conta_id, v_c.id);
      v_resto := round(v_resto - v_abate, 2);
    end loop;
  end if;

  if p_acerto = 'conta_aberta' and not v_conta_em_aberto then
    -- Já abatido acima: cabia inteiro no que faltava receber.
    if v_resto > 0 then
      raise exception 'A situação desta OS mudou (a conta a receber dela mudou em outro computador). Atualize e tente de novo.'
        using errcode = 'SKMUD';
    end if;

  elsif p_acerto = 'conta_aberta' then
    if v_conta.valor + v_diferenca < 0 then
      raise exception 'A conta a receber desta OS ficaria negativa (% + %). Confira os itens.',
        dinheiro_br(v_conta.valor), dinheiro_br(v_diferenca);
    end if;
    update contas_receber
       set valor = v_conta.valor + v_diferenca
     where id = v_conta.id;
    if not found then
      raise exception 'Você não tem permissão pra mudar a conta a receber desta OS.';
    end if;
    v_conta_id := v_conta.id;

  elsif p_acerto = 'pago_agora' then
    insert into caixa_movimentos
      (loja_id, data, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id)
    values
      (v_ordem.loja_id, now(), v_ordem.id, 'entrada', v_forma, v_diferenca,
       'Correção da ' || v_nome, null)
    returning id into v_movimento;

  elsif p_acerto = 'a_receber' then
    insert into contas_receber
      (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, status, origem)
    values
      (v_ordem.loja_id, v_ordem.cliente_id, v_ordem.id, 'Diferença da correção da ' || v_nome,
       v_diferenca, p_vencimento, 'pendente', 'correcao')
    returning id into v_conta_id;

  elsif p_acerto = 'devolvido' then
    select id into v_categoria
      from categorias_caixa
     where nome = 'Devolução ao cliente' and tipo = 'saida';
    if v_categoria is null then
      -- A primeira devolução cria a categoria, "a classificar" (0088: o grupo
      -- do DRE é a loja que escolhe; nada é classificado sozinho).
      insert into categorias_caixa (nome, tipo, grupo)
      values ('Devolução ao cliente', 'saida', 'a_classificar')
      on conflict (nome, tipo) do nothing
      returning id into v_categoria;
      if v_categoria is null then
        select id into v_categoria
          from categorias_caixa
         where nome = 'Devolução ao cliente' and tipo = 'saida';
      end if;
    end if;
    -- LIGADA à OS (a dona, 24/11/2026): é "recebido a menos" daquela OS. O
    -- programa trata a saída ligada a uma OS assim: desconta do recebido nas
    -- Relações (não é despesa), aparece nas Saídas do Caixa (é dinheiro que
    -- saiu da gaveta) e fica fora dos pagamentos da OS (NFC-e, garantia).
    -- Só o que passou do abatido (sem correção a receber: a diferença toda).
    insert into caixa_movimentos
      (loja_id, data, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id)
    values
      (v_ordem.loja_id, now(), v_ordem.id, 'saida', v_forma, v_resto,
       'Devolução da correção da ' || v_nome, v_categoria)
    returning id into v_movimento;
  end if;

  -- 13. O histórico, e quem mexeu por último.
  insert into ordens_servico_trocas
    (ordem_servico_id, loja_id, tipo, operador_id, operador_nome, motivo, itens_antes, itens_depois,
     total, total_antes, total_depois, acerto, caixa_movimento_id, conta_receber_id, chave)
  values (
    v_ordem.id, v_ordem.loja_id,
    case when v_diferenca = 0 then 'troca' else 'correcao_valor' end,
    auth.uid(),
    (select nome from operadores where id = auth.uid()),
    v_motivo, v_antes, v_depois,
    round(v_total_depois, 2), round(v_total_antes, 2), round(v_total_depois, 2),
    case when v_diferenca = 0 then null else p_acerto end,
    v_movimento, v_conta_id, p_chave
  )
  returning id into v_linha;

  update ordens_servico set atualizado_por_id = p_operador where id = v_ordem.id;

  return v_linha;
end;
$$;

comment on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) is
  '#1182. Corrige peça, serviço e valor de uma OS FATURADA, com a OS travada, numa '
  'transação só. Só admin da loja; nota fiscal não cancelada (SKNOT), caixa de hoje '
  'fechado (SKCXH) e sem motivo recusam; total faturado diferente do banco ou acerto que '
  'não vale pro caso: SKMUD; estoque negativo sem confirmação: SKNEG. A diferença: conta '
  'do faturamento em aberto muda de valor; senão Entrada no Caixa de hoje, conta nova só '
  'da diferença, ou Saída "Devolução ao cliente". Mesma p_chave de novo devolve a mesma '
  'linha sem lançar nada. Grava o histórico em ordens_servico_trocas. Pela RLS de quem chama.';

revoke all on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) from public, anon;
grant execute on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) to authenticated;

insert into schema_versao (versao) values (92) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0093_origem_do_cliente.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0093: "De onde veio" — a origem do cliente (#1021).
--
-- O PROBLEMA. A loja não sabe de onde vêm os clientes (anúncio, indicação,
-- passou na frente), e sem isso não dá pra saber se o dinheiro gasto em
-- divulgação volta. O relatório que usa este dado é outra tarefa; aqui nasce
-- só o campo.
--
-- AS DECISÕES (a dona, na issue #1021):
--   • LISTA FIXA, igual pra toda loja: anuncio_redes (Instagram/Facebook),
--     google, indicacao, passou_na_frente, parceiro, ja_era_cliente, outro.
--     Os rótulos moram num lugar só no programa (src/schemas/origemCliente.ts);
--     o banco aceita só esses valores, ou vazio. Mais um texto curto e
--     opcional, "qual anúncio ou quem indicou" (até 80 letras).
--   • SEMPRE OPCIONAL: vazio é "Não informado" e nunca impede salvar.
--   • NOS DOIS LUGARES: no cliente (de onde ele veio na primeira vez) e em
--     cada OS (de onde veio DESTA vez). O orçamento e a venda de balcão são OS
--     (`status`/`tipo`), então usam as mesmas colunas de `ordens_servico`.
--   • Trocar a origem na OS NÃO muda o cliente. Mas cliente SEM origem que
--     ganha uma OS com origem passa a ter aquela origem.
--   • O "Consumidor" (0064) nunca tem origem: a origem da venda anônima fica
--     só na venda.
--
-- POR QUE A HERANÇA É UM GATILHO, E NÃO O PROGRAMA. Quem tem só o módulo OS
-- não grava em `clientes` (0069): o programa dele não conseguiria passar a
-- origem pro cliente. O gatilho roda com os direitos do dono (security
-- definer) e só faz UMA coisa: preenche a origem do cliente que ainda não tem
-- nenhuma, nunca troca uma que já existe, e nunca no Consumidor. Pior caso de
-- abuso pela API: alguém com OS dá uma origem da lista a um cliente que
-- estava sem nenhuma — o mesmo que ele já faz pelo cadastro rápido.
--
-- O QUE NÃO MUDA. Nenhuma policy (as colunas seguem as regras das tabelas) e
-- nenhuma janela: a `clientes_janela` continua só com id e nome (o teste
-- testar-clientes-permissao.sql trava isso). Quem não tem o módulo Clientes
-- só não vê a sugestão da origem do cliente ao abrir a OS; a herança, que é
-- no banco, vale pra ele também.
--
-- ORDEM DE SUBIR. Só acrescenta colunas opcionais, travas que valem só pra
-- elas e um gatilho; o programa antigo não pede nada disso e continua igual.
-- A versão nova do programa grava as colunas novas ao salvar cliente, OS,
-- orçamento e venda, então esta migration sobe ANTES da versão, como as
-- outras, e não declara versão mínima do programa.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. As colunas
-- ===================================================================

alter table clientes add column if not exists origem text;
alter table clientes add column if not exists origem_detalhe text;
alter table ordens_servico add column if not exists origem text;
alter table ordens_servico add column if not exists origem_detalhe text;

comment on column clientes.origem is
  '#1021 (0093). De onde o cliente veio na PRIMEIRA vez. Valores fixos (ver ck_clientes_origem); vazio = não informado. Nunca preenchido no Consumidor.';
comment on column clientes.origem_detalhe is
  '#1021 (0093). Qual anúncio ou quem indicou (texto livre, opcional, até 80 letras).';
comment on column ordens_servico.origem is
  '#1021 (0093). De onde o cliente veio DESTA vez (OS, orçamento ou venda de balcão). Mesmos valores de clientes.origem; vazio = não informado.';
comment on column ordens_servico.origem_detalhe is
  '#1021 (0093). Qual anúncio ou quem indicou, desta vez (texto livre, opcional, até 80 letras).';

-- ===================================================================
-- 2. As travas (com o nome que a tela traduz, em src/lib/errors.ts)
-- ===================================================================

alter table clientes drop constraint if exists ck_clientes_origem;
alter table clientes
  add constraint ck_clientes_origem
  check (origem is null or origem in (
    'anuncio_redes', 'google', 'indicacao', 'passou_na_frente', 'parceiro', 'ja_era_cliente', 'outro'
  ));

alter table ordens_servico drop constraint if exists ck_ordens_servico_origem;
alter table ordens_servico
  add constraint ck_ordens_servico_origem
  check (origem is null or origem in (
    'anuncio_redes', 'google', 'indicacao', 'passou_na_frente', 'parceiro', 'ja_era_cliente', 'outro'
  ));

alter table clientes drop constraint if exists ck_clientes_origem_detalhe;
alter table clientes
  add constraint ck_clientes_origem_detalhe
  check (origem_detalhe is null or char_length(origem_detalhe) <= 80);

alter table ordens_servico drop constraint if exists ck_ordens_servico_origem_detalhe;
alter table ordens_servico
  add constraint ck_ordens_servico_origem_detalhe
  check (origem_detalhe is null or char_length(origem_detalhe) <= 80);

-- O Consumidor é "ninguém em particular": origem nele seria a de todo mundo.
alter table clientes drop constraint if exists ck_clientes_consumidor_sem_origem;
alter table clientes
  add constraint ck_clientes_consumidor_sem_origem
  check (
    id <> '00000000-0000-0000-0000-00000000c000'::uuid
    or (origem is null and origem_detalhe is null)
  );

-- ===================================================================
-- 3. A herança: cliente sem origem pega a da OS
-- ===================================================================

create or replace function origem_da_ordem_no_cliente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.origem is null
     or new.cliente_id = '00000000-0000-0000-0000-00000000c000'::uuid then
    return new;
  end if;

  -- O detalhe que o cliente já tinha (escrito com a origem em branco) fica;
  -- o da OS só entra se ele não tinha nenhum.
  update clientes
     set origem = new.origem,
         origem_detalhe = coalesce(origem_detalhe, new.origem_detalhe)
   where id = new.cliente_id
     and origem is null;

  return new;
end;
$$;

comment on function origem_da_ordem_no_cliente() is
  '#1021 (0093). Gatilho de ordens_servico: o cliente que ainda não tem origem '
  'ganha a da OS (ou orçamento, ou venda). Nunca troca origem que já existe e '
  'nunca mexe no Consumidor. security definer porque quem tem só o módulo OS '
  'não grava em clientes.';

revoke all on function origem_da_ordem_no_cliente() from public, anon, authenticated;

drop trigger if exists trigger_origem_da_ordem_no_cliente on ordens_servico;
create trigger trigger_origem_da_ordem_no_cliente
  after insert or update of origem, cliente_id on ordens_servico
  for each row execute function origem_da_ordem_no_cliente();

-- ===================================================================
-- 4. O cadastro rápido (0068) passa a gravar a origem
-- ===================================================================

-- Igual à da 0068 em tudo, menos as duas chaves novas. Vazio vira nulo (o
-- programa manda "" quando a pessoa não escolhe), e um valor fora da lista
-- esbarra na trava ck_clientes_origem, como no cadastro completo.
create or replace function cadastrar_cliente_rapido(p_cliente jsonb, p_veiculo jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cliente_id uuid;
  v_veiculo_id uuid;
begin
  if not (operador_tem_permissao('ordens_servico') or operador_tem_permissao('clientes'))
     or not operador_ativo_com_loja() then
    raise exception 'Cadastrar cliente pela OS é só de quem tem o módulo Ordens de Serviço.'
      using errcode = '42501';
  end if;
  if nullif(btrim(p_cliente ->> 'nome'), '') is null then
    raise exception 'Preencha o nome do cliente.';
  end if;

  insert into clientes (nome, telefone, tipo_pessoa, cpf_cnpj, origem, origem_detalhe)
  values (
    p_cliente ->> 'nome',
    p_cliente ->> 'telefone',
    coalesce(p_cliente ->> 'tipo_pessoa', 'fisica'),
    p_cliente ->> 'cpf_cnpj',
    nullif(btrim(p_cliente ->> 'origem'), ''),
    nullif(btrim(p_cliente ->> 'origem_detalhe'), '')
  )
  returning id into v_cliente_id;

  if p_veiculo is not null and jsonb_typeof(p_veiculo) = 'object' then
    v_veiculo_id := cadastrar_veiculo_rapido(v_cliente_id, p_veiculo);
  end if;

  return jsonb_build_object('cliente_id', v_cliente_id, 'veiculo_id', v_veiculo_id);
end;
$$;

comment on function cadastrar_cliente_rapido(jsonb, jsonb) is
  'TR-04.1 lote 4 (0068), com a origem desde a 0093 (#1021). O cadastro rápido '
  'de dentro da OS, do Orçamento e da venda de balcão, pra quem tem OS sem ter '
  'Clientes. Grava só nome, telefone, tipo, CPF/CNPJ e a origem (e o veículo, '
  'se vier); devolve só os ids, nunca o cadastro.';

revoke all on function cadastrar_cliente_rapido(jsonb, jsonb) from public, anon;
grant execute on function cadastrar_cliente_rapido(jsonb, jsonb) to authenticated;

insert into schema_versao (versao) values (93) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0094_atendimento_da_loja.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0094: o atendimento da loja, por loja (#1033).
--
-- O PROBLEMA. O recibo e as mensagens pro cliente não dizem como falar com a
-- loja, quando ela abre nem quanto tempo vale a garantia do serviço. Quem
-- quer saber liga, ou fica sem saber.
--
-- A DECISÃO (a dona, 13/11/2026). Três informações nas Configurações, uma
-- linha por loja (cada loja tem o próprio WhatsApp e o próprio horário):
--   • o WhatsApp da loja, só os números, com DDD (10 a 13 dígitos: fixo,
--     celular, e com o 55 do país na frente);
--   • o horário de funcionamento, num texto curto e livre (até 80 letras,
--     cabe numa linha do recibo);
--   • a garantia dos serviços, que é UM prazo só da loja, em dias (não é por
--     serviço nem por peça).
-- Cada uma é opcional: campo vazio no recibo = a linha não aparece. Por isso
-- as três colunas aceitam ficar vazias (null), e a trava só confere o que foi
-- preenchido.
--
-- O DESENHO é o da `configuracoes_avaliacao` (0082): uma linha por loja, com
-- o `loja_id` de chave. Loja sem linha é loja com tudo vazio; nada a semear.
--
-- QUEM LÊ E GRAVA. Mesma regra das outras configurações por loja
-- (`configuracoes_whatsapp`, 0052; `configuracoes_avaliacao`, 0082): quem tem
-- acesso à loja lê e grava. O "só admin edita" é da tela, como no resto de
-- Configurações. Sem auditoria, como a 0082.
--
-- ORDEM DE SUBIR. Tabela nova e opcional: esta migration sobe ANTES da versão
-- do programa, como as outras (o programa antigo nem sabe que ela existe). Por
-- isso não declara versão mínima do programa.
--
-- Cada trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Tabela nova nasce vazia, então
-- nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

create table if not exists configuracoes_atendimento (
  loja_id uuid primary key references lojas (id),
  whatsapp text,
  horario_funcionamento text,
  garantia_servico_dias integer,
  atualizado_em timestamptz not null default now()
);

-- O WhatsApp: só números, de 10 a 13 dígitos (sem máscara, sem espaço, sem +).
alter table configuracoes_atendimento
  drop constraint if exists ck_configuracoes_atendimento_whatsapp;
alter table configuracoes_atendimento
  add constraint ck_configuracoes_atendimento_whatsapp
  check (whatsapp ~ '^[0-9]{10,13}$');

-- O horário: não pode ser só espaço (aí era pra ficar vazio) e cabe numa
-- linha do recibo.
alter table configuracoes_atendimento
  drop constraint if exists ck_configuracoes_atendimento_horario;
alter table configuracoes_atendimento
  add constraint ck_configuracoes_atendimento_horario
  check (btrim(horario_funcionamento) <> '' and char_length(horario_funcionamento) <= 80);

-- A garantia: de 1 dia a 10 anos.
alter table configuracoes_atendimento
  drop constraint if exists ck_configuracoes_atendimento_garantia;
alter table configuracoes_atendimento
  add constraint ck_configuracoes_atendimento_garantia
  check (garantia_servico_dias between 1 and 3650);

comment on table configuracoes_atendimento is
  'O atendimento de cada loja (#1033): WhatsApp, horário de funcionamento e garantia dos serviços em dias. Uma linha por loja; campo vazio não aparece no recibo.';

alter table configuracoes_atendimento enable row level security;

drop policy if exists "configuracoes_atendimento_acesso_por_loja" on configuracoes_atendimento;
create policy "configuracoes_atendimento_acesso_por_loja" on configuracoes_atendimento
  for all
  using (operador_tem_acesso_loja(loja_id))
  with check (operador_tem_acesso_loja(loja_id));

insert into schema_versao (versao) values (94) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0095_contas_pagar_fornecedor.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0095: a conta a pagar pode dizer de qual fornecedor ela é (#1229).
--
-- O PROBLEMA. A conta a pagar só tinha a descrição em texto ("Boleto Pneus
-- XYZ"). Não dava pra abrir um fornecedor e ver quanto a loja ainda deve a
-- ele, porque nada ligava a conta ao cadastro do fornecedor.
--
-- AS DECISÕES (a dona, na issue #1229):
--   • `contas_pagar` ganha `fornecedor_id`, OPCIONAL: conta de luz, aluguel e
--     imposto não têm fornecedor, e continuam salvando sem ele.
--   • Apagar o fornecedor NÃO apaga a conta: ela fica, só sem o fornecedor
--     (`on delete set null`). Dinheiro devido não some junto com um cadastro.
--   • `fornecedores` é da empresa toda (não tem loja_id, 0039); a conta segue
--     sendo da loja. O perfil do fornecedor busca as contas PENDENTES da loja
--     aberta, por isso o índice é (loja_id, fornecedor_id) só das pendentes.
--   • As contas que já existem ficam SEM fornecedor. Nada é preenchido por
--     SQL: adivinhar o fornecedor pelo texto da descrição erraria, e conta
--     ligada ao fornecedor errado é pior do que conta sem fornecedor. Quem
--     quiser, liga à mão, na tela, conta por conta.
--
-- O QUE NÃO MUDA.
--   • Nenhuma policy: a coluna segue as regras da tabela (0061: loja + módulo
--     Contas a Pagar). Quem tem Contas a Pagar e não tem Fornecedores grava o
--     fornecedor_id mesmo assim (a conferência da chave estrangeira não passa
--     pela RLS de `fornecedores`); quem escolhe o fornecedor na tela é o
--     programa, com o que ele pode ler.
--   • A auditoria (0053) grava a linha inteira (`to_jsonb`), então a coluna
--     nova entra no histórico sozinha. As travas da 0060 não citam colunas
--     de `contas_pagar` além do valor.
--   • Nenhuma coluna sai nem muda de nome.
--
-- ORDEM DE SUBIR. Só acrescenta uma coluna opcional, a chave e um índice; o
-- programa antigo não pede nada disso e continua igual. A versão nova grava a
-- coluna ao salvar a conta, então esta migration sobe ANTES da versão, como as
-- outras, e não declara versão mínima do programa.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A coluna
-- ===================================================================

alter table contas_pagar add column if not exists fornecedor_id uuid;

comment on column contas_pagar.fornecedor_id is
  '#1229 (0095). De qual fornecedor é a conta (opcional: luz e aluguel não têm). '
  'Apagar o fornecedor deixa a conta sem ele (on delete set null). As contas '
  'anteriores à 0095 ficaram sem fornecedor de propósito: nada foi preenchido por SQL.';

-- ===================================================================
-- 2. A chave estrangeira (nome fixo, recriada a cada rodada)
-- ===================================================================

alter table contas_pagar drop constraint if exists contas_pagar_fornecedor_id_fkey;
alter table contas_pagar
  add constraint contas_pagar_fornecedor_id_fkey
  foreign key (fornecedor_id) references fornecedores (id) on delete set null;

-- ===================================================================
-- 3. O índice do perfil do fornecedor: as pendentes da loja
-- ===================================================================

drop index if exists contas_pagar_fornecedor_pendentes_idx;
create index contas_pagar_fornecedor_pendentes_idx
  on contas_pagar (loja_id, fornecedor_id)
  where status = 'pendente';

insert into schema_versao (versao) values (95) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0096_marca_do_lote_fixa.sql
-- -------------------------------------------------------------------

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
-- O DESENHO (decisões da dona na #993).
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


-- -------------------------------------------------------------------
-- 0097_quanto_tenho_hoje.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0097: o "quanto tenho hoje" de cada loja (#1177).
--
-- NÚMERO PROVISÓRIO. A 0095 e a 0096 estão em PRs abertos; esta nasceu 0097
-- pra não colidir com elas. O número final é a dona quem confirma, na hora de
-- mesclar (o teste de numeração não aceita buraco, então enquanto a 0095 e a
-- 0096 não entram na `main`, esta não fica verde sozinha).
--
-- O PROBLEMA. O cartão "Próximos 30 dias" de Relações começa do zero e se
-- chama "quanto falta cobrir", porque o programa não sabe quanto dinheiro a
-- loja tem hoje. Sem esse número, ele não consegue dizer "vai faltar dinheiro?
-- quando?" — só quanto entra e sai.
--
-- A DECISÃO (desenho da #1086; a dona, 24/11/2026). O dono digita, no próprio
-- cartão, quanto a loja tem hoje. Fica guardado POR LOJA, junto com o dia em
-- que foi informado ("atualizado em 17/11"). Uma linha por loja, com o
-- `loja_id` de chave (o desenho das configurações por loja, 0082/0094): loja
-- sem linha é loja que nunca informou, e o cartão continua como hoje ("quanto
-- falta cobrir", do zero). Nada a semear.
--   • `valor`: o saldo informado, em reais com centavos. PODE ser negativo
--     (conta no vermelho é caso de verdade). A trava só segura o absurdo
--     (até 999 milhões, pra cima ou pra baixo), não decide o que é razoável:
--     validação incerta é aviso, nunca tranca (docs/licoes.md, item 33).
--   • `informado_em`: o DIA, no calendário da loja, em que o dono informou. É
--     `date`, não instante: o programa manda o dia local (`hojeLocal()`), e é
--     a partir dele que a conta anda. Sem default de propósito: `current_date`
--     no banco é o dia em UTC, que à noite já é amanhã (docs/licoes.md, item 42).
--   • `atualizado_em`: o instante da última gravação, pra quem for investigar.
--
-- QUEM LÊ E GRAVA. Diferente das outras configurações por loja (que qualquer
-- um da loja lê e grava): o saldo é dinheiro da loja, então
--   • LÊ só quem tem acesso à loja E pode ver Relações (permissão
--     `relatorios`; o administrador sempre pode, pela `operador_tem_permissao`);
--   • GRAVA (cria, altera, apaga) só o administrador da loja.
-- Uma policy por comando, nunca uma `for all`: as policies se somam com OU, e
-- uma `for all` aberta reabriria a escrita (mesmo desenho da 0081 e da 0089).
-- As quatro valem só pra `authenticated`: o anônimo não chega a nenhuma.
-- Sem auditoria, como a 0094 (o número é trocado de propósito, toda semana).
--
-- ORDEM DE SUBIR. Tabela nova e opcional: esta migration sobe ANTES da versão
-- do programa, como as outras (o programa antigo nem sabe que ela existe). Por
-- isso não declara versão mínima do programa. Aplicar depois da 0096.
--
-- A trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Tabela nova nasce vazia, então
-- nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

create table if not exists saldos_informados (
  loja_id uuid primary key references lojas (id),
  valor numeric(14, 2) not null,
  informado_em date not null,
  atualizado_em timestamptz not null default now()
);

-- O valor: de menos a mais 999 milhões. Segura só o dígito a mais por engano.
alter table saldos_informados
  drop constraint if exists ck_saldos_informados_valor;
alter table saldos_informados
  add constraint ck_saldos_informados_valor
  check (valor between -999999999.99 and 999999999.99);

comment on table saldos_informados is
  'O "quanto tenho hoje" de cada loja (#1177): o saldo que o dono informou e o dia (no calendário da loja) em que informou. Uma linha por loja; sem linha, o cartão "Próximos 30 dias" começa do zero. Lê quem tem acesso à loja e pode ver Relações; grava só o administrador da loja.';

alter table saldos_informados enable row level security;

drop policy if exists "saldos_informados_leitura" on saldos_informados;
create policy "saldos_informados_leitura" on saldos_informados
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('relatorios'))
  );

drop policy if exists "saldos_informados_insercao" on saldos_informados;
create policy "saldos_informados_insercao" on saldos_informados
  for insert to authenticated
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "saldos_informados_alteracao" on saldos_informados;
create policy "saldos_informados_alteracao" on saldos_informados
  for update to authenticated
  using (operador_e_admin_da_loja(loja_id))
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "saldos_informados_exclusao" on saldos_informados;
create policy "saldos_informados_exclusao" on saldos_informados
  for delete to authenticated
  using (operador_e_admin_da_loja(loja_id));

insert into schema_versao (versao) values (97) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0098_ativacao_fiscal.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0098: a lista da ativação fiscal de cada loja (#376, TR-11.6).
--
-- O PROBLEMA. Pra uma loja nova emitir nota, são dias ou semanas de passos
-- com gente de fora (o emissor de notas, o certificado digital, a SEFAZ, a
-- contabilidade, às vezes a prefeitura). Até aqui essa lista era só um texto
-- na memória do projeto (docs/pendencias-e-futuro.md, "Playbook de
-- habilitação fiscal por loja nova"), e quem instala acompanhava de cabeça,
-- loja por loja.
--
-- A DECISÃO (a dona, na tarefa #376). A lista passa a viver no programa, em
-- Configurações → "Ativação fiscal desta loja". A LISTA DE PASSOS É DO CÓDIGO
-- (src/schemas/ativacaoFiscal.ts), igual pra toda loja; o banco guarda só a
-- situação de cada passo, por loja:
--   • uma linha por loja e passo. Passo sem linha = ainda não começado (ou
--     "não se aplica", pros passos que nascem assim; quem decide isso é o
--     código, não o banco). Nada a semear;
--   • o passo é a chave curta do código (letras minúsculas, números e "_").
--     O banco só confere o FORMATO, pra um passo novo não exigir migration;
--   • a situação (não começado, em andamento, feito, não se aplica), de quem
--     é a vez (a loja, a contabilidade ou a Sakura) e uma observação curta;
--   • quando mudou e quem mudou. Os dois são carimbados pelo banco, num
--     gatilho: o programa não consegue escrever outra data nem outra pessoa.
--
-- A TELA INFORMA, NUNCA TRANCA. Nada no programa consulta esta tabela pra
-- bloquear cadastro, OS, estoque, caixa ou a própria emissão de nota.
--
-- NENHUM SEGREDO AQUI. A tela guarda só a situação do passo (do CSC, por
-- exemplo, só "feito"), nunca o valor. A observação é texto livre; a tela
-- avisa pra não escrever senha, token nem CSC nela.
--
-- QUEM LÊ E GRAVA. Só o administrador DAQUELA loja, inclusive pra ler (é
-- acompanhamento de instalação, não informação do balcão). Uma policy por
-- comando, como a 0089: as policies se somam com OU, e uma `for all` aberta
-- reabriria a escrita.
--
-- EXCLUIR A LOJA. O `loja_id` não tem `on delete cascade`, como as outras
-- configurações por loja: a tabela entra em TABELAS_CONFIG_POR_LOJA
-- (src/lib/lojas.ts), que o "excluir loja" apaga antes da loja (#951).
--
-- QUEM MUDOU, SE O OPERADOR FOR APAGADO. O `mudado_por` fica vazio
-- (`on delete set null`), e a data continua a do dia em que o passo mudou:
-- o gatilho reconhece essa limpeza (que vem da chave estrangeira, de dentro
-- de outro gatilho) e não a trata como uma mudança do passo.
--
-- ORDEM DE SUBIR. Tabela nova: esta migration sobe ANTES da versão do
-- programa, como as outras (o programa antigo nem sabe que ela existe). Por
-- isso não declara versão mínima do programa.
--
-- Cada trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma
-- numa frase em português (src/lib/errors.ts). Tabela nova nasce vazia, então
-- nenhum dado que já existe pode ficar fora da regra.
--
-- Idempotente: seguro rodar de novo.

create table if not exists ativacao_fiscal_passos (
  loja_id uuid not null references lojas (id),
  passo text not null,
  situacao text not null default 'nao_comecado',
  responsavel text,
  observacao text,
  mudado_em timestamptz not null default now(),
  mudado_por uuid references operadores (id) on delete set null,
  primary key (loja_id, passo)
);

-- O passo: a chave curta do código, de 1 a 60 letras minúsculas, números e "_".
alter table ativacao_fiscal_passos
  drop constraint if exists ck_ativacao_fiscal_passos_passo;
alter table ativacao_fiscal_passos
  add constraint ck_ativacao_fiscal_passos_passo
  check (passo ~ '^[a-z0-9_]{1,60}$');

-- A situação: uma das quatro.
alter table ativacao_fiscal_passos
  drop constraint if exists ck_ativacao_fiscal_passos_situacao;
alter table ativacao_fiscal_passos
  add constraint ck_ativacao_fiscal_passos_situacao
  check (situacao in ('nao_comecado', 'em_andamento', 'feito', 'nao_se_aplica'));

-- De quem é a vez: a loja, a contabilidade ou a Sakura (ou ninguém ainda).
alter table ativacao_fiscal_passos
  drop constraint if exists ck_ativacao_fiscal_passos_responsavel;
alter table ativacao_fiscal_passos
  add constraint ck_ativacao_fiscal_passos_responsavel
  check (responsavel in ('loja', 'contabilidade', 'sakura'));

-- A observação: não pode ser só espaço (aí era pra ficar vazia) e é curta.
alter table ativacao_fiscal_passos
  drop constraint if exists ck_ativacao_fiscal_passos_observacao;
alter table ativacao_fiscal_passos
  add constraint ck_ativacao_fiscal_passos_observacao
  check (btrim(observacao) <> '' and char_length(observacao) <= 500);

comment on table ativacao_fiscal_passos is
  'A ativação fiscal de cada loja (#376): uma linha por loja e passo, com a situação, de quem é a vez, uma observação curta, quando mudou e quem mudou. A lista de passos é do código. Passo sem linha = não começado. Só o admin da loja lê e grava. Nada no programa bloqueia por causa desta tabela.';
comment on column ativacao_fiscal_passos.passo is
  'A chave do passo no código (src/schemas/ativacaoFiscal.ts). O banco confere só o formato.';
comment on column ativacao_fiscal_passos.observacao is
  'Texto curto e livre. Nunca senha, token nem CSC.';
comment on column ativacao_fiscal_passos.mudado_em is
  'Carimbado pelo gatilho ativacao_fiscal_passos_carimbo, a cada gravação.';
comment on column ativacao_fiscal_passos.mudado_por is
  'Carimbado pelo gatilho ativacao_fiscal_passos_carimbo com o operador logado. Fica vazio se o operador for apagado.';

alter table ativacao_fiscal_passos enable row level security;

-- Uma policy por comando (nunca uma `for all`), todas só pro admin da loja.
drop policy if exists "ativacao_fiscal_passos_leitura" on ativacao_fiscal_passos;
create policy "ativacao_fiscal_passos_leitura" on ativacao_fiscal_passos
  for select to authenticated
  using (operador_e_admin_da_loja(loja_id));

drop policy if exists "ativacao_fiscal_passos_insercao" on ativacao_fiscal_passos;
create policy "ativacao_fiscal_passos_insercao" on ativacao_fiscal_passos
  for insert to authenticated
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "ativacao_fiscal_passos_alteracao" on ativacao_fiscal_passos;
create policy "ativacao_fiscal_passos_alteracao" on ativacao_fiscal_passos
  for update to authenticated
  using (operador_e_admin_da_loja(loja_id))
  with check (operador_e_admin_da_loja(loja_id));

drop policy if exists "ativacao_fiscal_passos_exclusao" on ativacao_fiscal_passos;
create policy "ativacao_fiscal_passos_exclusao" on ativacao_fiscal_passos
  for delete to authenticated
  using (operador_e_admin_da_loja(loja_id));

-- O carimbo de quando e quem. O gatilho sai antes da função (ele depende
-- dela), e os dois são recriados.
drop trigger if exists ativacao_fiscal_passos_carimbo on ativacao_fiscal_passos;
drop function if exists carimbar_ativacao_fiscal_passo();

-- Sem `security definer`: o carimbo não precisa ler tabela nenhuma, só o
-- relógio da transação e quem está logado.
create function carimbar_ativacao_fiscal_passo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- O operador que mudou o passo foi apagado: a chave estrangeira
  -- (on delete set null) esvazia o mudado_por por dentro de outro gatilho, e
  -- nada mais muda na linha. Isso não é uma mudança do passo, então a data e
  -- o "quem" vazio ficam como vieram.
  if tg_op = 'UPDATE'
     and pg_trigger_depth() > 1
     and new.mudado_por is null
     and old.mudado_por is not null
     and (new.loja_id, new.passo, new.situacao, new.responsavel, new.observacao, new.mudado_em)
         is not distinct from
         (old.loja_id, old.passo, old.situacao, old.responsavel, old.observacao, old.mudado_em) then
    return new;
  end if;

  -- Toda outra gravação: a data e a pessoa são as de agora, não as que o
  -- programa mandou. Sem ninguém logado (o SQL Editor do Supabase), o
  -- "quem" fica vazio.
  new.mudado_em := now();
  new.mudado_por := auth.uid();
  return new;
end;
$$;

comment on function carimbar_ativacao_fiscal_passo() is
  '#376 (0098). Gatilho de ativacao_fiscal_passos: carimba mudado_em = now() e mudado_por = auth.uid() a cada insert e update, ignorando o que o programa mandou. A única exceção é a limpeza do mudado_por pela chave estrangeira, quando o operador é apagado.';

create trigger ativacao_fiscal_passos_carimbo
  before insert or update on ativacao_fiscal_passos
  for each row execute function carimbar_ativacao_fiscal_passo();

insert into schema_versao (versao) values (98) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0099_correcao_mais_firme.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0099: a correção de valor mais firme (tarefa #1195; detalhes da
-- #1182, decisões da dona em 25/11/2026). Nenhuma regra de acerto da 0092
-- muda (abater, devolver, conta em aberto, "Manter o total").
--
-- O QUE ESTA MIGRATION FAZ:
--   1. A marca da correção deixa de ser o começo do texto (decisão 5):
--      `caixa_movimentos.correcao_id` liga a Entrada e a Devolução da correção
--      (e a Entrada de quando a diferença "fica a receber" é recebida) à linha
--      do histórico (`ordens_servico_trocas`). `contas_receber.correcao_id`
--      liga a conta nova da diferença à correção que a criou: é por ela que o
--      "Receber" sabe ligar a Entrada. O Caixa e o Painel reconhecem por essa
--      coluna. As duas chaves estrangeiras são conferidas só no FIM da
--      transação (`deferrable initially deferred`): a correção lança primeiro
--      e grava a linha do histórico por último, já com o id combinado.
--   2. O histórico guarda TODAS as contas que a correção mexeu (decisão 4):
--      `ordens_servico_trocas.contas_receber_ids`. A `conta_receber_id` fica
--      (a mais nova, como antes): a versão anterior do programa lê ela.
--   3. `corrigir_os_faturada` (mesma assinatura da 0092) passa a gravar as
--      ligações acima e só aceita as formas de pagamento que o programa
--      conhece (decisão 2): dinheiro, pix, cartao_debito, cartao_credito.
--   4. `receber_conta_receber(...)` (decisão 3): o "Receber" de Contas a
--      Receber numa transação só. Trava a conta (`for update`), confere que
--      ela ainda está pendente e com o valor que a tela mostrou, lança a
--      Entrada (ligada à correção, se a conta veio de uma) e marca a conta
--      recebida; tudo ou nada. Se uma correção mudou o valor ou zerou a conta
--      no meio, recusa (SKMUD) pedindo pra atualizar a tela. Antes, a tela
--      lançava no Caixa e depois marcava a conta, em dois passos e sem
--      conferir nada.
--   5. Preenche as ligações do que já existe (o que a 0092 já gravou): a
--      Entrada/Devolução apontada pelo histórico, a conta nova de cada
--      "fica a receber" e a Entrada de quando ela foi recebida.
--   6. (Parecer de 14/12/2026) O "Receber" a menos ou a mais nunca
--      encerra a conta em silêncio:
--      • a menos, "o restante fica a receber": a própria conta continua
--        pendente com o saldo, e a parte recebida vira uma linha recebida
--        (`origem = 'recebimento_parcial'`, `parcial_de_id` = a conta), com
--        a Entrada dela. A conta do faturamento continua uma só por OS;
--      • a menos, "abater o restante": só com a escolha explícita da tela; a
--        conta fecha com o que entrou, e o abatimento fica nela (quanto:
--        `valor_abatido`; quem: `abatido_por_id`, do login; quando:
--        `abatido_em`);
--      • a mais: só com o excedente confirmado; fica em `valor_excedente`.
--      Na conta recebida, `valor` passa a ser o que entrou no Caixa (igual à
--      Entrada); o valor que ela tinha é `valor + valor_abatido -
--      valor_excedente`.
--      Forma de pagamento: só as que a janela do Receber oferece (dinheiro,
--      pix, cartao_debito, cartao_credito, transferencia, outro); vazia ou
--      outra, recusa.
--      Quem recebeu (e quem corrigiu a OS) vem do login (`auth.uid()`),
--      nunca de um parâmetro: o `p_operador` da correção fica só pra manter
--      a assinatura da 0092 e é ignorado.
--   7. Taxa da maquininha no "Receber" no cartão: quem só tem Contas a
--      Receber lê a tabela de taxas e grava a taxa da Entrada de uma conta
--      a receber (policies da 0089 ganham esse caso; quem não tem o módulo
--      continua sem conseguir). O programa grava, como no faturamento.
--
-- A taxa da maquininha da diferença "paga agora" no cartão (decisão 1) é
-- gravada pelo programa depois da correção, pela `registrar_taxa_do_cartao`
-- da 0089, exatamente como no faturamento: nada muda no banco pra ela.
--
-- RODA COMO QUEM CHAMA (`security invoker`), como a 0092. Quem tem Contas a
-- Receber já pode lançar a Entrada, marcar a conta e criar a linha da parte
-- recebida (0061/0062/0075); o "Receber" pela função pede o mesmo. As únicas
-- policies que mudam são as três da taxa da maquininha (passo 7).
--
-- ORDEM AO SUBIR: migration ANTES da versão do programa (a versão nova chama
-- `receber_conta_receber`). Só acrescenta colunas com padrão e uma função; a
-- versão anterior continua funcionando igual. NÃO tem a linha de versão
-- mínima do programa. Uma Entrada recebida pela versão ANTERIOR do programa
-- (que lança sem a função) não ganha a ligação: rodar esta migration de novo
-- depois que todas as lojas atualizarem preenche essas também (passo 5).
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. As ligações com a linha do histórico
-- ---------------------------------------------------------------------------

alter table caixa_movimentos add column if not exists correcao_id uuid;
alter table caixa_movimentos drop constraint if exists caixa_movimentos_correcao_id_fkey;
alter table caixa_movimentos add constraint caixa_movimentos_correcao_id_fkey
  foreign key (correcao_id) references ordens_servico_trocas (id)
  on delete set null deferrable initially deferred;
drop index if exists caixa_movimentos_correcao_idx;
create index caixa_movimentos_correcao_idx
  on caixa_movimentos (correcao_id) where correcao_id is not null;

comment on column caixa_movimentos.correcao_id is
  '#1195. A linha do histórico (ordens_servico_trocas) da correção de OS faturada que este '
  'lançamento acerta: a Entrada da diferença, a Devolução, ou a Entrada de quando a diferença '
  'que ficou a receber foi recebida. O Caixa e o Painel reconhecem o acerto por ela (lucro e '
  'custo zero), não pelo texto. Nulo nos outros lançamentos.';

alter table contas_receber add column if not exists correcao_id uuid;
alter table contas_receber drop constraint if exists contas_receber_correcao_id_fkey;
alter table contas_receber add constraint contas_receber_correcao_id_fkey
  foreign key (correcao_id) references ordens_servico_trocas (id)
  on delete set null deferrable initially deferred;

comment on column contas_receber.correcao_id is
  '#1195. Na conta da diferença que ficou a receber (origem correcao): a correção que a '
  'criou. O "Receber" copia pra Entrada do Caixa.';

-- ---------------------------------------------------------------------------
-- 2. O histórico guarda todas as contas mexidas
-- ---------------------------------------------------------------------------

alter table ordens_servico_trocas
  add column if not exists contas_receber_ids uuid[] not null default '{}';

comment on column ordens_servico_trocas.contas_receber_ids is
  '#1195. Todas as contas a receber que a correção criou ou mudou (as abatidas, a do '
  'faturamento que mudou de valor, a conta nova da diferença). conta_receber_id continua '
  'sendo a mais nova, pra versão anterior do programa.';

-- ---------------------------------------------------------------------------
-- 5. O que a 0092 já gravou ganha as ligações (só o que ainda não tem)
-- ---------------------------------------------------------------------------

update ordens_servico_trocas
   set contas_receber_ids = array[conta_receber_id]
 where conta_receber_id is not null
   and contas_receber_ids = '{}';

update caixa_movimentos m
   set correcao_id = t.id
  from ordens_servico_trocas t
 where t.caixa_movimento_id = m.id
   and m.correcao_id is null;

update contas_receber c
   set correcao_id = t.id
  from ordens_servico_trocas t
 where t.acerto = 'a_receber'
   and t.conta_receber_id = c.id
   and c.origem = 'correcao'
   and c.correcao_id is null;

update caixa_movimentos m
   set correcao_id = c.correcao_id
  from contas_receber c
 where c.caixa_movimento_id = m.id
   and c.correcao_id is not null
   and m.correcao_id is null;

-- Os updates do passo 5 mexem nas colunas das chaves estrangeiras
-- conferidas só no fim da transação (`deferrable initially deferred`,
-- passo 1): dentro de uma transação só (SQL Editor, botão de atualizar
-- os bancos), isso deixa evento de gatilho pendente, e o Postgres recusa
-- o `alter table` do passo 6 na mesma transação (erro 55006, visto no
-- banco de teste em 17/12/2026). Conferir as chaves agora descarrega o
-- pendente; o resto da migration não grava nada que dependa da
-- conferência adiada, e a próxima transação volta ao adiado normal.
set constraints all immediate;

-- ---------------------------------------------------------------------------
-- 6. O recebimento a menos ou a mais deixa rastro
-- ---------------------------------------------------------------------------

alter table contas_receber drop constraint if exists ck_contas_receber_origem;
alter table contas_receber add constraint ck_contas_receber_origem
  check (origem in ('faturamento', 'correcao', 'recebimento_parcial'));

comment on column contas_receber.origem is
  '#1182/#1195. faturamento: a conta criada ao faturar a OS "a receber depois" (uma só por OS). '
  'correcao: a diferença de uma correção de OS faturada que ficou a receber (pode haver várias). '
  'recebimento_parcial: a parte recebida de uma conta que ficou com saldo pendente '
  '(parcial_de_id aponta a conta; nasce recebida, com a Entrada dela).';

alter table contas_receber add column if not exists parcial_de_id uuid;
alter table contas_receber drop constraint if exists contas_receber_parcial_de_id_fkey;
alter table contas_receber add constraint contas_receber_parcial_de_id_fkey
  foreign key (parcial_de_id) references contas_receber (id) on delete set null;
drop index if exists contas_receber_parcial_de_idx;
create index contas_receber_parcial_de_idx
  on contas_receber (parcial_de_id) where parcial_de_id is not null;

alter table contas_receber add column if not exists valor_abatido numeric(12, 2);
alter table contas_receber add column if not exists abatido_por_id uuid;
alter table contas_receber drop constraint if exists contas_receber_abatido_por_id_fkey;
alter table contas_receber add constraint contas_receber_abatido_por_id_fkey
  foreign key (abatido_por_id) references operadores (id) on delete set null;
alter table contas_receber add column if not exists abatido_em timestamptz;
alter table contas_receber add column if not exists valor_excedente numeric(12, 2);

alter table contas_receber drop constraint if exists ck_contas_receber_abatimento;
alter table contas_receber add constraint ck_contas_receber_abatimento
  check (valor_abatido is null or (valor_abatido > 0 and abatido_em is not null));
alter table contas_receber drop constraint if exists ck_contas_receber_excedente;
alter table contas_receber add constraint ck_contas_receber_excedente
  check (valor_excedente is null or valor_excedente > 0);

comment on column contas_receber.parcial_de_id is
  '#1195 (parecer de 14/12). Na linha de origem recebimento_parcial: a conta que foi recebida '
  'em parte e continua pendente com o saldo.';
comment on column contas_receber.valor_abatido is
  '#1195 (parecer de 14/12). O que foi perdoado no recebimento a menos, com a escolha explícita '
  'de abater na tela. A conta fecha com valor = o que entrou no Caixa.';
comment on column contas_receber.abatido_por_id is
  '#1195. Quem abateu (do login, nunca da tela).';
comment on column contas_receber.abatido_em is
  '#1195. Quando abateu.';
comment on column contas_receber.valor_excedente is
  '#1195 (parecer de 14/12). O que entrou a mais que a conta, com o excedente confirmado na '
  'tela. A conta fecha com valor = o que entrou no Caixa.';

-- ---------------------------------------------------------------------------
-- 7. A taxa da maquininha no "Receber" (policies da 0089)
-- ---------------------------------------------------------------------------
-- Quem só tem Contas a Receber: lê a tabela de taxas (pra calcular) e grava
-- a taxa SÓ de uma Entrada ligada a uma conta a receber da loja. Os outros
-- casos ficam iguais aos da 0089.

drop policy if exists "configuracoes_taxas_maquininha_leitura" on configuracoes_taxas_maquininha;
create policy "configuracoes_taxas_maquininha_leitura" on configuracoes_taxas_maquininha
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('relatorios'))
      or (select operador_tem_permissao('ordens_servico'))
      or (select operador_tem_permissao('contas_receber'))
    )
  );

drop policy if exists "caixa_taxas_cartao_insercao" on caixa_taxas_cartao;
create policy "caixa_taxas_cartao_insercao" on caixa_taxas_cartao
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('ordens_servico'))
      or (
        (select operador_tem_permissao('contas_receber'))
        and caixa_movimento_de_conta_receber(movimento_id, loja_id)
      )
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_taxas_cartao.movimento_id
         and m.loja_id = caixa_taxas_cartao.loja_id
         and m.tipo = 'entrada'
    )
  );

drop policy if exists "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber;
create policy "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('ordens_servico'))
      or (
        (select operador_tem_permissao('contas_receber'))
        and caixa_movimento_de_conta_receber(movimento_id, loja_id)
      )
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_cartao_a_receber.movimento_id
         and m.loja_id = caixa_cartao_a_receber.loja_id
         and m.tipo = 'entrada'
    )
  );

-- ---------------------------------------------------------------------------
-- 3. A correção (a da 0092, com as ligações e a forma conferida)
-- ---------------------------------------------------------------------------

drop function if exists corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid);

create or replace function corrigir_os_faturada(
  p_ordem uuid,
  p_itens jsonb,
  p_motivo text,
  p_hoje date,
  p_total_faturado numeric,
  p_acerto text,
  p_forma_pagamento text,
  p_vencimento date,
  p_chave uuid,
  p_aceita_estoque_negativo boolean,
  p_operador uuid
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_forma text := nullif(trim(coalesce(p_forma_pagamento, '')), '');
  v_nome text;
  v_existente record;
  v_antes jsonb;
  v_depois jsonb;
  v_total_antes numeric;
  v_total_depois numeric;
  v_diferenca numeric(12,2);
  v_ids_lista uuid[];
  v_item jsonb;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_referencia text;
  v_dif record;
  v_negativas text;
  v_conta contas_receber%rowtype;
  v_conta_em_aberto boolean;
  v_pendente_correcao numeric := 0;
  v_resto numeric;
  v_abate numeric;
  v_c record;
  v_acerto_vale boolean;
  v_categoria uuid;
  v_movimento uuid;
  v_conta_id uuid;
  v_linha uuid;
  v_contas uuid[] := '{}';
begin
  if p_chave is null then
    raise exception 'Faltou a identificação desta correção. Feche a janela, abra de novo e tente outra vez.';
  end if;

  -- 1. A trava (decisão 1 da 0071).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  -- 2. Só o gerente (admin da loja da OS).
  if not operador_e_admin_da_loja(v_ordem.loja_id) then
    raise exception 'Só quem é gerente (administrador da loja) pode corrigir uma OS já faturada.';
  end if;

  -- 3. A mesma correção de novo (clique duplo, ou a resposta se perdeu):
  -- devolve a linha que já foi gravada e não faz mais nada. Vem DEPOIS da
  -- trava: uma segunda chamada simultânea espera a primeira terminar e então
  -- enxerga a linha dela.
  select id, ordem_servico_id into v_existente
    from ordens_servico_trocas
   where chave = p_chave;
  if found then
    if v_existente.ordem_servico_id <> v_ordem.id then
      raise exception 'Esta correção já foi usada em outra OS. Feche a janela, abra de novo e tente outra vez.';
    end if;
    return v_existente.id;
  end if;

  -- #1195: o id da linha do histórico nasce AGORA, pra Entrada, Devolução e
  -- conta nova da diferença já nascerem ligadas a ela (a chave estrangeira
  -- só confere no fim da transação, quando a linha já existe).
  v_linha := gen_random_uuid();

  -- 4. Só OS faturada: as outras corrigem item pelo caminho comum.
  if v_ordem.status <> 'faturada' then
    raise exception 'Esta OS ainda não foi faturada: corrija os itens direto na OS.';
  end if;

  -- 5. Nota fiscal emitida (não cancelada) bloqueia: a nota ficaria
  -- diferente da OS. A tela leva à janela de cancelar a nota.
  if exists (
    select 1 from notas_fiscais_arquivos
     where ordem_servico_id = v_ordem.id
       and coalesce(status, '') <> 'cancelado'
  ) then
    raise exception 'Esta OS já tem nota fiscal emitida: não dá pra corrigir, porque a nota ficaria diferente da OS. Cancele a nota antes (o cancelamento tem prazo) e depois corrija.'
      using errcode = 'SKNOT';
  end if;

  -- 6. O caixa de HOJE (o dia no relógio da loja) fechado bloqueia: a
  -- diferença entraria nele. O do dia da fatura não trava mais.
  if p_hoje is null
     or abs(p_hoje - (now() at time zone 'UTC')::date) > 1 then
    raise exception 'Não deu pra saber o dia de hoje (confira a data e a hora deste computador) e tente de novo.';
  end if;
  if exists (
    select 1 from fechamentos_caixa
     where loja_id = v_ordem.loja_id and data = p_hoje
  ) then
    raise exception 'O caixa de hoje já foi fechado: desfaça o fechamento de hoje no Caixa antes de corrigir a OS.'
      using errcode = 'SKCXH';
  end if;

  -- 7. O motivo.
  if length(v_motivo) < 3 then
    raise exception 'Diga o motivo da correção (por exemplo: "faltou lançar o alinhamento").';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A OS precisa continuar com pelo menos um item.';
  end if;

  if p_acerto is not null
     and p_acerto not in ('conta_aberta', 'pago_agora', 'a_receber', 'devolvido') then
    raise exception 'Jeito de acertar a diferença desconhecido. Atualize o programa e tente de novo.';
  end if;

  -- 8. Os itens como estão AGORA no banco (presos até o fim), e o total
  -- faturado que a tela mostrou tem que ser este (a folga de meio centavo da
  -- 0086).
  perform 1 from ordens_servico_itens where ordem_servico_id = v_ordem.id for update;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_antes, v_antes
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  if p_total_faturado is null or abs(v_total_antes - p_total_faturado) > 0.005 then
    raise exception 'A OS mudou em outro computador. Atualize e tente de novo.'
      using errcode = 'SKMUD';
  end if;

  -- Os ids da lista precisam ser desta OS, e cada um uma vez só.
  select coalesce(array_agg((e ->> 'id')::uuid), '{}')
    into v_ids_lista
    from jsonb_array_elements(p_itens) e
   where nullif(e ->> 'id', '') is not null;
  if (select count(distinct x) from unnest(v_ids_lista) x) <> coalesce(array_length(v_ids_lista, 1), 0) then
    raise exception 'A lista de itens veio com um item repetido. Atualize a OS e tente de novo.';
  end if;
  if exists (
    select 1 from unnest(v_ids_lista) x
     where not exists (select 1 from ordens_servico_itens i where i.id = x and i.ordem_servico_id = v_ordem.id)
  ) then
    raise exception 'Um dos itens não é mais desta OS (talvez tenha mudado em outro computador). Atualize a OS e tente de novo.';
  end if;

  -- 9. Sai o que não está na lista; corrige os que ficam e grava os novos
  -- (igual à 0087).
  delete from ordens_servico_itens
   where ordem_servico_id = v_ordem.id
     and not (id = any (v_ids_lista));

  for v_item in select e from jsonb_array_elements(p_itens) e loop
    if nullif(v_item ->> 'id', '') is not null then
      select * into v_original from ordens_servico_itens where id = (v_item ->> 'id')::uuid;
      v_novo := jsonb_populate_record(v_original, v_item - 'id' - 'ordem_servico_id');
      update ordens_servico_itens
         set tipo           = v_novo.tipo,
             peca_id        = v_novo.peca_id,
             servico_id     = v_novo.servico_id,
             tecnico_id     = v_novo.tecnico_id,
             descricao      = v_novo.descricao,
             quantidade     = v_novo.quantidade,
             preco_unitario = v_novo.preco_unitario,
             desconto       = v_novo.desconto,
             custo_unitario = v_novo.custo_unitario
       where id = v_original.id;
    else
      v_novo := jsonb_populate_record(null::ordens_servico_itens, v_item - 'id');
      insert into ordens_servico_itens
        (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao,
         quantidade, preco_unitario, desconto, custo_unitario)
      values
        (v_ordem.id, v_novo.tipo, v_novo.peca_id, v_novo.servico_id, v_novo.tecnico_id, v_novo.descricao,
         v_novo.quantidade, coalesce(v_novo.preco_unitario, 0), coalesce(v_novo.desconto, 0), v_novo.custo_unitario);
    end if;
  end loop;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', tipo, 'peca_id', peca_id, 'servico_id', servico_id, 'tecnico_id', tecnico_id,
           'descricao', descricao, 'quantidade', quantidade,
           'preco_unitario', preco_unitario, 'desconto', desconto) order by id), '[]'::jsonb)
    into v_total_depois, v_depois
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;

  -- Peça sem cadastro (avulsa, 0066) só se já estava na OS assim (igual à 0087).
  if exists (
    select 1 from jsonb_array_elements(v_depois) d
     where d ->> 'tipo' = 'peca' and nullif(d ->> 'peca_id', '') is null
       and not exists (
         select 1 from jsonb_array_elements(v_antes) a
          where a ->> 'id' = d ->> 'id' and a ->> 'tipo' = 'peca' and nullif(a ->> 'peca_id', '') is null
       )
  ) then
    raise exception 'Escolha a peça do cadastro em cada linha de peça.';
  end if;

  -- 10. A diferença, no centavo (até meio centavo é zero, como na 0086), e o
  -- acerto que vale pro caso, decidido AQUI com a conta do faturamento presa.
  if abs(v_total_depois - v_total_antes) <= 0.005 then
    v_diferenca := 0;
  else
    v_diferenca := round(v_total_depois - v_total_antes, 2);
  end if;

  select * into v_conta
    from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'faturamento'
   for update;
  v_conta_em_aberto := found and v_conta.status = 'pendente';

  -- O que ainda falta receber de correções ANTERIORES ("fica a receber").
  -- Quando o total desce, isso é abatido antes de qualquer devolução: senão
  -- sairia do Caixa um dinheiro que o cliente nunca pagou, e a conta da
  -- diferença continuaria em aberto.
  perform 1 from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente'
   for update;
  select coalesce(sum(valor), 0) into v_pendente_correcao
    from contas_receber
   where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente';

  if v_diferenca = 0 then
    v_acerto_vale := p_acerto is null;
  elsif v_conta_em_aberto then
    v_acerto_vale := p_acerto = 'conta_aberta';
  elsif v_diferenca > 0 then
    v_acerto_vale := p_acerto in ('pago_agora', 'a_receber');
  elsif v_pendente_correcao >= -v_diferenca then
    -- Desce e cabe no que ainda falta receber das correções: abate a(s)
    -- conta(s), nada sai do Caixa.
    v_acerto_vale := p_acerto = 'conta_aberta';
  else
    -- Desce mais do que falta receber (ou não falta nada): devolve. O que
    -- ainda faltava receber das correções é abatido antes, no passo 12, e só
    -- o excesso sai do Caixa (a dona, 24/11/2026: numa correção só).
    v_acerto_vale := p_acerto = 'devolvido';
  end if;
  if not coalesce(v_acerto_vale, false) then
    raise exception 'A situação desta OS mudou (o total, ou a conta a receber dela, mudou em outro computador). Atualize e tente de novo.'
      using errcode = 'SKMUD';
  end if;

  -- O que cada acerto precisa, antes de mexer em estoque e dinheiro.
  if p_acerto in ('pago_agora', 'devolvido') and v_forma is null then
    raise exception 'Escolha a forma de pagamento.';
  end if;
  -- #1195, decisão 2: só as formas que o programa conhece (src/types/os.ts,
  -- FORMA_PAGAMENTO_LABEL). Antes só a tela restringia.
  if p_acerto in ('pago_agora', 'devolvido')
     and v_forma not in ('dinheiro', 'pix', 'cartao_debito', 'cartao_credito') then
    raise exception 'Forma de pagamento desconhecida (%). Atualize o programa e tente de novo.', v_forma;
  end if;
  if p_acerto = 'a_receber' then
    if p_vencimento is null then
      raise exception 'Informe o vencimento da diferença.';
    end if;
    if p_vencimento < p_hoje then
      raise exception 'O vencimento não pode ser antes de hoje.';
    end if;
  end if;

  -- 11. O estoque, pela diferença de cada peça do cadastro (igual à 0087).
  v_nome := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo);
  v_referencia := v_nome || ' (correção depois de faturada)';
  for v_dif in
    select d.peca_id, sum(d.quantidade) as diferenca
      from (
        select (e ->> 'peca_id')::uuid as peca_id, (e ->> 'quantidade')::numeric as quantidade
          from jsonb_array_elements(v_depois) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
        union all
        select (e ->> 'peca_id')::uuid, -(e ->> 'quantidade')::numeric
          from jsonb_array_elements(v_antes) e
         where e ->> 'tipo' = 'peca' and nullif(e ->> 'peca_id', '') is not null
      ) d
     group by d.peca_id
    having sum(d.quantidade) <> 0
     order by d.peca_id
  loop
    if v_deposito is null then
      v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
    end if;
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    values (
      v_dif.peca_id,
      v_deposito,
      case when v_dif.diferenca > 0 then 'saida' else 'entrada' end,
      abs(v_dif.diferenca),
      case when v_dif.diferenca > 0 then 'uso_em_os' else 'ajuste' end,
      v_referencia,
      v_ordem.loja_id
    );

    -- Peça que baixou e ficou negativa, sem a pessoa ter confirmado.
    if v_dif.diferenca > 0 and not coalesce(p_aceita_estoque_negativo, false) then
      if (select coalesce(sum(case tipo when 'entrada' then quantidade else -quantidade end), 0)
            from estoque_movimentos
           where peca_id = v_dif.peca_id and loja_id = v_ordem.loja_id) < 0 then
        v_negativas := concat_ws(', ', v_negativas,
          (select descricao from pecas where id = v_dif.peca_id));
      end if;
    end if;
  end loop;

  if v_negativas is not null then
    raise exception 'O estoque ficaria negativo: %. Confira e confirme de novo se quiser seguir assim.', v_negativas
      using errcode = 'SKNEG';
  end if;

  -- 12. O dinheiro. `now()` é o momento de agora, que no relógio da loja é
  -- `p_hoje`: a diferença cai no Caixa de hoje, nunca no dia da fatura.
  -- Desceu sem a conta do faturamento em aberto: primeiro abate o que falta
  -- receber das correções anteriores, da mais nova pra mais velha. A conta
  -- que zera NÃO é apagada (a dona, 24/11/2026): fica encerrada ("recebido",
  -- valor zero, sem lançamento no Caixa), e o histórico guarda a ligação. O
  -- que passar do abatido (v_resto) é devolvido no 'devolvido', abaixo.
  v_resto := 0;
  if v_diferenca < 0 and not v_conta_em_aberto and p_acerto in ('conta_aberta', 'devolvido') then
    v_resto := -v_diferenca;
    for v_c in
      select id, valor from contas_receber
       where ordem_servico_id = v_ordem.id and origem = 'correcao' and status = 'pendente'
       order by criado_em desc, id desc
    loop
      exit when v_resto <= 0;
      v_abate := least(v_c.valor, v_resto);
      if v_c.valor - v_abate <= 0 then
        update contas_receber
           set valor = 0,
               status = 'recebido',
               data_recebimento = now(),
               descricao = descricao || ' (abatida na correção)'
         where id = v_c.id;
      else
        update contas_receber set valor = v_c.valor - v_abate where id = v_c.id;
      end if;
      if not found then
        raise exception 'Você não tem permissão pra mudar a conta a receber desta OS.';
      end if;
      -- A primeira mexida (a mais nova) é a que `conta_receber_id` aponta (a
      -- versão anterior do programa lê ela); TODAS vão em `contas_receber_ids`
      -- (#1195, decisão 4).
      v_conta_id := coalesce(v_conta_id, v_c.id);
      v_contas := v_contas || v_c.id;
      v_resto := round(v_resto - v_abate, 2);
    end loop;
  end if;

  if p_acerto = 'conta_aberta' and not v_conta_em_aberto then
    -- Já abatido acima: cabia inteiro no que faltava receber.
    if v_resto > 0 then
      raise exception 'A situação desta OS mudou (a conta a receber dela mudou em outro computador). Atualize e tente de novo.'
        using errcode = 'SKMUD';
    end if;

  elsif p_acerto = 'conta_aberta' then
    if v_conta.valor + v_diferenca < 0 then
      raise exception 'A conta a receber desta OS ficaria negativa (% + %). Confira os itens.',
        dinheiro_br(v_conta.valor), dinheiro_br(v_diferenca);
    end if;
    update contas_receber
       set valor = v_conta.valor + v_diferenca
     where id = v_conta.id;
    if not found then
      raise exception 'Você não tem permissão pra mudar a conta a receber desta OS.';
    end if;
    v_conta_id := v_conta.id;
    v_contas := v_contas || v_conta.id;

  elsif p_acerto = 'pago_agora' then
    insert into caixa_movimentos
      (loja_id, data, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id, correcao_id)
    values
      (v_ordem.loja_id, now(), v_ordem.id, 'entrada', v_forma, v_diferenca,
       'Correção da ' || v_nome, null, v_linha)
    returning id into v_movimento;

  elsif p_acerto = 'a_receber' then
    insert into contas_receber
      (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, status, origem, correcao_id)
    values
      (v_ordem.loja_id, v_ordem.cliente_id, v_ordem.id, 'Diferença da correção da ' || v_nome,
       v_diferenca, p_vencimento, 'pendente', 'correcao', v_linha)
    returning id into v_conta_id;
    v_contas := v_contas || v_conta_id;

  elsif p_acerto = 'devolvido' then
    select id into v_categoria
      from categorias_caixa
     where nome = 'Devolução ao cliente' and tipo = 'saida';
    if v_categoria is null then
      -- A primeira devolução cria a categoria, "a classificar" (0088: o grupo
      -- do DRE é a loja que escolhe; nada é classificado sozinho).
      insert into categorias_caixa (nome, tipo, grupo)
      values ('Devolução ao cliente', 'saida', 'a_classificar')
      on conflict (nome, tipo) do nothing
      returning id into v_categoria;
      if v_categoria is null then
        select id into v_categoria
          from categorias_caixa
         where nome = 'Devolução ao cliente' and tipo = 'saida';
      end if;
    end if;
    -- LIGADA à OS (a dona, 24/11/2026): é "recebido a menos" daquela OS. O
    -- programa trata a saída ligada a uma OS assim: desconta do recebido nas
    -- Relações (não é despesa), aparece nas Saídas do Caixa (é dinheiro que
    -- saiu da gaveta) e fica fora dos pagamentos da OS (NFC-e, garantia).
    -- Só o que passou do abatido (sem correção a receber: a diferença toda).
    insert into caixa_movimentos
      (loja_id, data, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id, correcao_id)
    values
      (v_ordem.loja_id, now(), v_ordem.id, 'saida', v_forma, v_resto,
       'Devolução da correção da ' || v_nome, v_categoria, v_linha)
    returning id into v_movimento;
  end if;

  -- 13. O histórico, e quem mexeu por último.
  insert into ordens_servico_trocas
    (id, ordem_servico_id, loja_id, tipo, operador_id, operador_nome, motivo, itens_antes, itens_depois,
     total, total_antes, total_depois, acerto, caixa_movimento_id, conta_receber_id, contas_receber_ids, chave)
  values (
    v_linha, v_ordem.id, v_ordem.loja_id,
    case when v_diferenca = 0 then 'troca' else 'correcao_valor' end,
    auth.uid(),
    (select nome from operadores where id = auth.uid()),
    v_motivo, v_antes, v_depois,
    round(v_total_depois, 2), round(v_total_antes, 2), round(v_total_depois, 2),
    case when v_diferenca = 0 then null else p_acerto end,
    v_movimento, v_conta_id, v_contas, p_chave
  )
  returning id into v_linha;

  -- Quem mexeu vem do login, nunca da tela (parecer de 14/12): o
  -- `p_operador` fica só pra manter a assinatura da 0092 e é ignorado.
  update ordens_servico set atualizado_por_id = auth.uid() where id = v_ordem.id;

  return v_linha;
end;
$$;

comment on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) is
  '#1182/#1195. Corrige peça, serviço e valor de uma OS FATURADA, com a OS travada, numa '
  'transação só. Só admin da loja; nota fiscal não cancelada (SKNOT), caixa de hoje '
  'fechado (SKCXH) e sem motivo recusam; total faturado diferente do banco ou acerto que '
  'não vale pro caso: SKMUD; estoque negativo sem confirmação: SKNEG. A diferença: conta '
  'do faturamento em aberto muda de valor; senão Entrada no Caixa de hoje, conta nova só '
  'da diferença, ou Saída "Devolução ao cliente". Mesma p_chave de novo devolve a mesma '
  'linha sem lançar nada. Grava o histórico em ordens_servico_trocas (todas as contas mexidas '
  'em contas_receber_ids) e liga a Entrada, a Devolução e a conta nova a ele (correcao_id). '
  'Só as formas dinheiro, pix, cartao_debito e cartao_credito. Pela RLS de quem chama.';

revoke all on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) from public, anon;
grant execute on function corrigir_os_faturada(uuid, jsonb, text, date, numeric, text, text, date, uuid, boolean, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. O "Receber" de Contas a Receber, numa transação só
-- ---------------------------------------------------------------------------
-- p_valor_esperado: o valor da conta que a tela mostrou.
-- p_valor_recebido: o que o cliente pagou.
-- p_diferenca: o que fazer quando o recebido não é o valor da conta (a tela
--   pergunta; nunca implícito, parecer de 14/12/2026):
--     'fica_pendente' (a menos): a conta continua pendente com o saldo;
--     'abater'        (a menos): perdoa o restante, registrado na conta;
--     'excedente'     (a mais):  o cliente pagou a mais, registrado na conta.
--   Recebido igual à conta: ignorado.
-- Quem recebeu vem do login (auth.uid()), nunca da tela.
-- Devolve o id da Entrada lançada no Caixa.

-- A assinatura de antes (com p_operador) nunca chegou a uma loja, mas sai
-- pelo nome certo se esta migration rodar de novo por cima de um ensaio.
drop function if exists receber_conta_receber(uuid, numeric, numeric, text, uuid);
drop function if exists receber_conta_receber(uuid, numeric, numeric, text, text);

create or replace function receber_conta_receber(
  p_conta uuid,
  p_valor_esperado numeric,
  p_valor_recebido numeric,
  p_forma_pagamento text,
  p_diferenca text default null
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_conta contas_receber%rowtype;
  v_forma text := nullif(trim(coalesce(p_forma_pagamento, '')), '');
  v_movimento uuid := gen_random_uuid();
  v_operador uuid := auth.uid();
  v_recebido numeric := round(coalesce(p_valor_recebido, 0), 2);
  v_falta numeric;
begin
  if v_operador is null then
    raise exception 'Entre de novo no programa e tente outra vez.';
  end if;
  if v_recebido <= 0 then
    raise exception 'Informe o valor recebido (maior que zero).';
  end if;
  -- As formas que a janela do Receber oferece (src/schemas/caixa.ts,
  -- FORMAS_DO_LANCAMENTO). Vazia não vale: a janela sempre manda uma.
  if v_forma is null then
    raise exception 'Escolha a forma de pagamento.';
  end if;
  if v_forma not in ('dinheiro', 'pix', 'cartao_debito', 'cartao_credito', 'transferencia', 'outro') then
    raise exception 'Forma de pagamento desconhecida (%). Atualize o programa e tente de novo.', v_forma;
  end if;

  -- A trava: uma correção da OS (ou outro computador recebendo a mesma conta)
  -- espera este recebimento terminar, e vice-versa.
  select * into v_conta from contas_receber where id = p_conta for update;
  if not found then
    raise exception 'Esta conta não foi encontrada (talvez tenha sido apagada em outro computador, ou você não tem acesso a ela). Atualize a tela.';
  end if;

  if v_conta.status <> 'pendente' then
    raise exception 'Esta conta já foi recebida (ou foi abatida numa correção da OS) em outro computador. Atualize a tela.'
      using errcode = 'SKMUD';
  end if;

  -- O valor que a tela mostrou tem que ser o de agora (a folga de meio
  -- centavo da 0086).
  if p_valor_esperado is null or abs(v_conta.valor - p_valor_esperado) > 0.005 then
    raise exception 'O valor desta conta mudou em outro computador (uma correção da OS mexeu nela): agora é %. Atualize a tela e confira antes de receber.',
      dinheiro_br(v_conta.valor)
      using errcode = 'SKMUD';
  end if;

  -- A menos ou a mais: só com a escolha explícita, nunca em silêncio.
  v_falta := round(v_conta.valor - v_recebido, 2);
  if v_falta > 0 and p_diferenca is distinct from 'fica_pendente' and p_diferenca is distinct from 'abater' then
    raise exception 'Foram recebidos % de uma conta de %: escolha se o restante (%) fica a receber ou é abatido.',
      dinheiro_br(v_recebido), dinheiro_br(v_conta.valor), dinheiro_br(v_falta);
  end if;
  if v_falta < 0 and p_diferenca is distinct from 'excedente' then
    raise exception 'Foram recebidos % de uma conta de % (% a mais): confirme o valor a mais antes de receber.',
      dinheiro_br(v_recebido), dinheiro_br(v_conta.valor), dinheiro_br(-v_falta);
  end if;

  -- Sem `data`: o padrão é agora, como a tela fazia.
  insert into caixa_movimentos
    (id, loja_id, ordem_servico_id, tipo, forma_pagamento, valor, descricao, categoria_id, correcao_id)
  values
    (v_movimento, v_conta.loja_id, v_conta.ordem_servico_id, 'entrada', v_forma,
     v_recebido, v_conta.descricao, null, v_conta.correcao_id);

  if v_falta > 0 and p_diferenca = 'fica_pendente' then
    -- A parte recebida vira uma linha recebida (com a Entrada); a própria
    -- conta continua pendente com o saldo, visível na lista e na ficha. A
    -- conta do faturamento continua uma só por OS (a linha nova é de outra
    -- origem), e a correção da OS segue mexendo nela.
    insert into contas_receber
      (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento, status, origem,
       correcao_id, parcial_de_id, data_recebimento, caixa_movimento_id, operador_id)
    values
      (v_conta.loja_id, v_conta.cliente_id, v_conta.ordem_servico_id,
       v_conta.descricao || ' (parte recebida)', v_recebido, v_conta.vencimento, 'recebido',
       'recebimento_parcial', v_conta.correcao_id, v_conta.id, now(), v_movimento, v_operador);
    update contas_receber set valor = v_falta where id = v_conta.id;
  else
    -- Recebida: `valor` passa a ser o que entrou (igual à Entrada); o
    -- abatimento ou o excedente ficam registrados na própria conta.
    update contas_receber
       set status = 'recebido',
           data_recebimento = now(),
           caixa_movimento_id = v_movimento,
           operador_id = v_operador,
           valor = v_recebido,
           valor_abatido = case when v_falta > 0 then v_falta end,
           abatido_por_id = case when v_falta > 0 then v_operador end,
           abatido_em = case when v_falta > 0 then now() end,
           valor_excedente = case when v_falta < 0 then -v_falta end
     where id = v_conta.id;
  end if;
  if not found then
    raise exception 'Você não tem permissão pra marcar esta conta como recebida.';
  end if;

  return v_movimento;
end;
$$;

comment on function receber_conta_receber(uuid, numeric, numeric, text, text) is
  '#1195. Recebe uma conta a receber numa transação só: trava a conta, confere que ainda '
  'está pendente e com o valor que a tela mostrou (senão SKMUD, sem lançar nada), lança a '
  'Entrada no Caixa (ligada à correção da OS, se a conta veio de uma) e marca a conta '
  'recebida. A menos: o restante fica pendente na conta (a parte recebida vira linha '
  'recebimento_parcial) ou é abatido com registro; a mais: só confirmado, com registro. '
  'Só as formas da janela; quem recebeu vem do login. Pela RLS de quem chama.';

revoke all on function receber_conta_receber(uuid, numeric, numeric, text, text) from public, anon;
grant execute on function receber_conta_receber(uuid, numeric, numeric, text, text) to authenticated;

insert into schema_versao (versao) values (99) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0100_estoquista_ajustes.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0100: os ajustes do Estoquista, por loja e por peça (tarefa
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
--   4. `juntar_pecas` recriada pra levar o ajuste da parte 3 (ver abaixo).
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
-- elas. Na JUNÇÃO de peças (`juntar_pecas`, 0067), que esta migration
-- recria no fim (parte 4), o ajuste vai junto: na loja onde só a peça que
-- sai tem ajuste, ele passa pra peça que fica; na loja onde as duas têm,
-- vale o da peça que fica e o da que sai é apagado, guardado inteiro na
-- linha da junção da auditoria. Sem isso, a rede de segurança da 0067
-- recusaria qualquer junção de peça com ajuste (docs/banco.md: tabela nova
-- com chave pra `pecas` entra na `juntar_pecas`).
--
-- ORDEM DE SUBIR. Só cria coisa nova e opcional: o programa antigo nem sabe
-- que ela existe. A `juntar_pecas` recriada tem a mesma assinatura e a mesma
-- resposta, então o programa antigo continua chamando igual. Sobe ANTES da versão do programa, como as outras, e por
-- isso NÃO declara versão mínima do programa. O botão "Atualizar o banco de
-- todas as empresas" aplica em ordem: ela entra depois da 0099 (fila da Leva 8).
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

-- ===================================================================
-- 4. juntar_pecas (0067) passa a levar o ajuste de reposição
-- ===================================================================
-- A mesma função da 0067 (nenhuma migration depois dela a recriou), com duas
-- mudanças, marcadas "0100" no corpo: o tratamento de `pecas_reposicao_loja`
-- antes da rede de segurança, e os ajustes da peça que sai guardados na linha
-- da junção da auditoria (`reposicao_da_que_saiu`). O resto (só admin, as
-- lojas conferidas, a prévia velha, tudo ou nada, security definer e
-- search_path) é igual. A prévia (`resumo_peca_para_juntar`) não muda.
-- Mesma assinatura: `create or replace` mantém quem pode chamar, e o
-- revoke/grant logo abaixo repete o da 0067 por garantia.

create or replace function juntar_pecas(
  p_fica uuid,
  p_sai uuid,
  p_campos_da_que_sai text[] default '{}',
  p_esperado jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Os campos que a peça que fica pode herdar da que sai. Fica de fora o que
  -- não é "dado da peça": id, criado_em e ativo (ativo tem regra própria:
  -- se qualquer uma das duas estava ativa, a que fica fica ativa).
  v_permitidos constant text[] := array[
    'codigo_interno', 'codigo_barras', 'descricao', 'marca', 'modelo',
    'aplicacao', 'unidade', 'preco_custo', 'preco_venda', 'ncm', 'cest',
    'cfop_padrao', 'origem', 'cst_ou_csosn', 'aliquota_icms', 'categoria_id',
    'prazo_garantia_dias', 'estoque_minimo', 'medida',
    'indice_carga_velocidade', 'dot'
  ];
  v_campo text;
  v_copias text := '';
  v_achadas int;
  v_resumo_sai jsonb;
  v_resumo_fica jsonb;
  v_ref record;
  v_resta boolean;
  v_lado text;
  v_atual jsonb;
  v_previa jsonb;
  v_mudou boolean;
  v_peca_vista jsonb;
  v_peca_agora jsonb;
  v_campos jsonb;
  v_ids jsonb;
  v_peca_sai jsonb;
begin
  if not operador_atual_e_admin() then
    raise exception 'Só um administrador pode juntar peças.';
  end if;

  if p_fica is null or p_sai is null then
    raise exception 'Escolha as duas peças: a que fica e a que vai sumir.';
  end if;

  if p_fica = p_sai then
    raise exception 'Escolha duas peças diferentes: não dá pra juntar uma peça com ela mesma.';
  end if;

  -- Lista fechada: o nome do campo vira pedaço de SQL logo abaixo, então
  -- nada fora desta lista passa. `distinct` porque o mesmo campo duas vezes
  -- daria erro no update.
  for v_campo in
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c
  loop
    if v_campo is null or not (v_campo = any (v_permitidos)) then
      raise exception 'O campo "%" não pode ser trazido da peça que vai sumir.', coalesce(v_campo, '(vazio)');
    end if;
    v_copias := v_copias || format('%I = s.%I, ', v_campo, v_campo);
  end loop;
  v_campos := to_jsonb(array(
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c order by 1
  ));

  -- Trava as duas peças até o fim (ninguém edita nem junta elas ao mesmo
  -- tempo). Em ordem de id, pra duas junções cruzadas não se travarem.
  perform 1 from pecas where id in (p_fica, p_sai) order by id for update;

  select count(*) into v_achadas from pecas where id in (p_fica, p_sai);
  if v_achadas <> 2 then
    raise exception 'Uma das peças não existe mais (pode ter sido apagada ou já juntada). Recarregue a tela e tente de novo.';
  end if;

  -- A peça que sai leva o histórico de cada loja onde aparece: quem não
  -- administra alguma delas não junta. (A mesma conta da prévia.)
  v_resumo_sai := resumo_peca_para_juntar(p_sai);
  if (v_resumo_sai ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que vai sumir tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_sai ->> 'lojas_sem_acesso')::int;
  end if;

  -- E a que fica também: o cadastro dela muda (campos escolhidos), e ela é a
  -- mesma peça que as outras lojas dela usam.
  v_resumo_fica := resumo_peca_para_juntar(p_fica);
  if (v_resumo_fica ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que fica tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_fica ->> 'lojas_sem_acesso')::int;
  end if;

  -- A prévia que a tela mostrou ainda vale? (decisão 5 do cabeçalho)
  if p_esperado is not null then
    foreach v_lado in array array['fica', 'sai'] loop
      v_atual := case v_lado when 'fica' then v_resumo_fica else v_resumo_sai end;
      v_previa := p_esperado -> v_lado;
      begin
        select exists (
                 select 1
                   from unnest(array['movimentos', 'itens_os', 'contagens', 'itens_compra', 'cotacoes']) as k
                  where (v_previa ->> k)::numeric is distinct from (v_atual ->> k)::numeric
               )
            or exists (
                 select 1
                   from (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(coalesce(v_previa -> 'estoque', '[]'::jsonb)) e) p
                   full join
                        (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(v_atual -> 'estoque') e) a
                     on a.loja = p.loja
                  where p.saldo is distinct from a.saldo
               )
          into v_mudou;
      exception when others then
        -- prévia num formato que não dá pra ler (número torto, estoque que
        -- não é lista): não dá pra garantir que é a mesma, então não junta.
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os números das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;

      -- E os campos que a tela mostrou pra escolher (`peca`): o update logo
      -- abaixo copia o valor de AGORA da peça que sai, então, se alguém mudou
      -- o preço de 250 pra 280 com a tela aberta, a pessoa escolheria
      -- "R$ 250,00" e ficaria gravado 280. Campo que hoje é número compara
      -- como número (250 e "250.00" são iguais); o resto, como texto ("0012"
      -- não é "12"). Sem `peca` na prévia, não dá pra garantir: recusa.
      v_peca_vista := v_previa -> 'peca';
      select to_jsonb(p) into v_peca_agora from pecas p
       where p.id = case v_lado when 'fica' then p_fica else p_sai end;
      begin
        v_mudou := v_peca_vista is null
          or jsonb_typeof(v_peca_vista) <> 'object'
          or exists (
               select 1
                 from unnest(v_permitidos) as k
                where case jsonb_typeof(v_peca_agora -> k)
                        when 'number' then (v_peca_vista ->> k)::numeric is distinct from (v_peca_agora ->> k)::numeric
                        else (v_peca_vista ->> k) is distinct from (v_peca_agora ->> k)
                      end
             );
      exception when others then
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os dados das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;
    end loop;
  end if;

  -- O que era da peça que sai, guardado ANTES de repor (decisão 4).
  select to_jsonb(p) into v_peca_sai from pecas p where p.id = p_sai;
  v_ids := jsonb_build_object(
    'ids_movimentos',   (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from estoque_movimentos   where peca_id = p_sai),
    'ids_itens_os',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from ordens_servico_itens where peca_id = p_sai),
    'ids_itens_compra', (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from pedidos_compra_itens where peca_id = p_sai),
    'ids_cotacoes',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from cotacoes_pecas       where peca_id = p_sai),
    'ids_contagens',    (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from contagens_estoque    where peca_id = p_sai),
    -- 0100: o ajuste de reposição não tem id (a chave é peça × loja), então
    -- vai a linha inteira; o que for apagado logo abaixo só fica aqui.
    'reposicao_da_que_saiu', (select coalesce(jsonb_agg(to_jsonb(r) order by r.loja_id), '[]'::jsonb) from pecas_reposicao_loja r where r.peca_id = p_sai)
  );

  -- A peça que fica: os campos escolhidos vêm da que sai, e ativo é "ou".
  -- Atualizada sempre, mesmo sem campo escolhido, pra trilha de auditoria
  -- guardar como ela estava antes e depois da junção.
  execute format(
    'update pecas f set %s ativo = (f.ativo or s.ativo) from pecas s where f.id = $1 and s.id = $2',
    v_copias
  ) using p_fica, p_sai;

  -- Tudo que apontava pra peça que sai passa a apontar pra que fica.
  update estoque_movimentos   set peca_id = p_fica where peca_id = p_sai;
  update contagens_estoque    set peca_id = p_fica where peca_id = p_sai;
  update ordens_servico_itens set peca_id = p_fica where peca_id = p_sai;
  update pedidos_compra_itens set peca_id = p_fica where peca_id = p_sai;
  update cotacoes_pecas       set peca_id = p_fica where peca_id = p_sai;

  -- 0100: o ajuste de reposição por loja (chave peça × loja). Na loja onde as
  -- duas têm ajuste, vale o da peça que fica e o da que sai é apagado (fica
  -- guardado na linha da junção da auditoria, acima). Na loja onde só a que
  -- sai tem, o ajuste passa pra que fica, igual.
  delete from pecas_reposicao_loja s
   where s.peca_id = p_sai
     and exists (select 1 from pecas_reposicao_loja f where f.peca_id = p_fica and f.loja_id = s.loja_id);
  update pecas_reposicao_loja set peca_id = p_fica where peca_id = p_sai;

  -- A rede de segurança (decisão 3 do cabeçalho): pergunta ao banco TODAS as
  -- tabelas que apontam pra `pecas`, não só as seis acima.
  for v_ref in
    select c.conrelid::regclass as tabela, a.attname as coluna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'pecas'::regclass
       and array_length(c.conkey, 1) = 1
  loop
    execute format('select exists (select 1 from %s where %I = $1)', v_ref.tabela, v_ref.coluna)
      into v_resta using p_sai;
    if v_resta then
      raise exception 'A tabela "%" ainda tem registro da peça que vai sumir, e esta função não sabe mexer nela. Nada foi alterado. (Avise o suporte: a tabela precisa entrar em juntar_pecas.)',
        v_ref.tabela;
    end if;
  end loop;

  -- A linha da junção na trilha de auditoria (decisão 4 do cabeçalho).
  insert into auditoria
    (tabela, registro_id, acao, operador_id, operador_nome, dados_antes, dados_depois)
  values (
    'pecas',
    p_fica,
    'atualizar',
    auth.uid(),
    (select nome from operadores where id = auth.uid()),
    jsonb_build_object(
      'juntada', true,
      'peca_que_saiu', v_peca_sai,
      'resumo_fica', v_resumo_fica,
      'resumo_sai', v_resumo_sai,
      'campos_da_que_sai', v_campos
    ) || v_ids,
    (select to_jsonb(p) from pecas p where p.id = p_fica)
  );

  delete from pecas where id = p_sai;

  return resumo_peca_para_juntar(p_fica);
end;
$$;

comment on function juntar_pecas(uuid, uuid, text[], jsonb) is
  '#656. Junta a peça p_sai na p_fica: repõe peca_id em todo o histórico, copia '
  'os campos escolhidos (lista fechada), ativo = fica ou sai, grava a junção na '
  'auditoria (com os ids do que era de p_sai) e apaga p_sai. Tudo ou nada; só '
  'admin de todas as lojas onde as duas aparecem; recusa se p_esperado (a prévia '
  'que a tela mostrou) não bate mais, ou se sobrar qualquer tabela apontando pra '
  'p_sai. Devolve resumo_peca_para_juntar(p_fica). Desde a 0100 (#1111) leva o '
  'ajuste de reposição por loja: só a p_sai tem na loja, passa pra p_fica; as '
  'duas têm, fica o da p_fica.';

revoke all on function juntar_pecas(uuid, uuid, text[], jsonb) from public, anon;
grant execute on function juntar_pecas(uuid, uuid, text[], jsonb) to authenticated;

insert into schema_versao (versao) values (100) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0101_liberacoes_da_conferencia.sql
-- -------------------------------------------------------------------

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
--   5. O gatilho `trigger_trava_conferencia_ao_encerrar`, ANTES do insert e
--      do update do status. Confere quando a OS NASCE concluída ou faturada
--      (insert de quem está logado) e quando PASSA pra concluída ou
--      faturada, inclusive de
--      concluída pra faturada (parecer da dona de 14/12/2026: eram os dois
--      atalhos pela API — inserir a OS já encerrada, e concluir certo,
--      apagar a km e faturar). Assim:
--        • OS já faturada, inclusive antiga e sem km, não é tocada: pode ser
--          aberta e atualizada noutros campos como sempre (dado antigo);
--        • a venda de balcão fica fora da trava inteira (nasce concluída na
--          0064, ou vem do orçamento de balcão da #888): não tem carro, e
--          item de R$ 0,00 no balcão não prende a venda. E uma OS não vira
--          venda de balcão depois de criada (23514,
--          ck_ordens_servico_tipo_balcao): trocar o tipo não escapa;
--        • trocar/corrigir itens de OS faturada (0087/0092) não muda o status.
--      Confere as três regras com a MESMA conta do programa (km zero conta
--      como faltando; item com valor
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
-- muda o status com um update, que passa pela trava (de concluída ou de em
-- andamento pra faturada). A OS liberada ao concluir continua liberada ao
-- faturar (a liberação fica na OS). A recusa SK108 sai pela própria função,
-- sem nada gravado (é tudo uma transação). O Caixa só é lançado depois de
-- ela dar certo. Só a OS concluída ANTES desta migration, sem km e ainda
-- não faturada, pede a liberação ao faturar.
--
-- ORDEM AO SUBIR. Esta migration APERTA uma regra que as versões até a
-- 0.9.65 deixavam passar: com ela no banco, um programa sem a tela da #1108
-- encerrando OS sem km, sem veículo ou com item de R$ 0,00 recebe a recusa
-- crua, sem o botão de liberar, e o balcão fica parado. A 0.9.62 já saiu SEM
-- esta tela (parecer de 14/12/2026). Decisão da dona (14/12): a tela vai na
-- PRÓXIMA versão acima da 0.9.65, a 0.9.66. Por isso a linha abaixo: o botão
-- "Atualizar o banco de todas as empresas" espera os computadores em uso
-- chegarem nela. Ou seja, AO CONTRÁRIO do normal:
--   1. publicar e liberar a 0.9.66 (com a tela da #1108). Ela funciona SEM
--      esta migration: lê as liberações à parte e, se a tabela ainda não
--      existe, segue como hoje (src/lib/ordensServico.ts);
--   2. só então rodar esta (o botão a solta quando todos estão na 0.9.66).
-- Se a versão com esta tela sair com outro número, mudar esta linha E o
-- `101:` de src/schemas/versaoEsquema.ts (um teste confere que os dois batem).
-- versao-minima-do-programa: 0.9.66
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
  v_balcao boolean;
begin
  -- Uma OS não vira venda de balcão depois de nascer: o balcão fica fora da
  -- trava, então trocar o tipo antes de encerrar seria um terceiro atalho.
  -- O programa nunca troca o tipo (o balcão, inclusive o orçamento de balcão
  -- da #888, já nasce venda_balcao). O contrário (balcão → OS) só aperta.
  if tg_op = 'UPDATE'
     and coalesce(old.tipo, 'os') <> 'venda_balcao'
     and coalesce(new.tipo, 'os') = 'venda_balcao' then
    raise exception using
      errcode    = 'check_violation',
      message    = 'new row for relation "ordens_servico" violates check constraint "ck_ordens_servico_tipo_balcao"',
      detail     = 'Uma OS não vira venda de balcão depois de criada.',
      table      = 'ordens_servico',
      constraint = 'ck_ordens_servico_tipo_balcao';
  end if;

  -- Quando confere (parecer da dona, 14/12/2026: os dois atalhos pela API):
  --   • INSERT já encerrada: uma OS não nasce concluída nem faturada sem
  --     passar pela conferência (antes, só o update era olhado);
  --   • UPDATE que muda o status PRA concluída ou faturada, inclusive de
  --     concluída pra faturada: concluir certo, depois apagar a km, tirar o
  --     veículo ou zerar um item e faturar não passa mais.
  -- O que já está faturado e não muda de status não é tocado (OS antiga).
  if new.status not in ('concluida', 'faturada') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  -- O INSERT é conferido quando vem de quem está logado (o programa e a API:
  -- auth.uid() preenchido). O dono do banco (migrations, os scripts de teste
  -- e de exemplo que montam OS antigas, o SQL Editor) já passa por cima de
  -- qualquer gatilho e não é atalho de operador; a chave de serviço também
  -- não tem login. O programa nunca insere OS (que não seja venda de balcão)
  -- já encerrada: aqui só chega quem tenta contornar a conferência.
  if tg_op = 'INSERT' and auth.uid() is null then
    return new;
  end if;

  -- Venda de balcão fica FORA da trava (não tem carro, e item de R$ 0,00 no
  -- balcão, inclusive no orçamento de balcão que vira venda, não prende a
  -- venda: achado 3 do parecer de 14/12). No UPDATE vale o tipo de ANTES e o
  -- de depois juntos: trocar uma OS pra "venda_balcao" antes de encerrar não
  -- tira ela da trava.
  if tg_op = 'INSERT' then
    v_balcao := coalesce(new.tipo, 'os') = 'venda_balcao';
  else
    v_balcao := coalesce(old.tipo, 'os') = 'venda_balcao'
            and coalesce(new.tipo, 'os') = 'venda_balcao';
  end if;
  if v_balcao then
    return new;
  end if;

  -- A km é o que prova a garantia; zero não prova nada.
  if new.veiculo_id is not null and coalesce(new.km_entrada, 0) <= 0 then
    v_falta := array_append(v_falta, 'km_faltando');
  end if;
  if new.veiculo_id is null then
    v_falta := array_append(v_falta, 'os_sem_veiculo');
  end if;

  -- A mesma conta do programa (centavosDoItem). No INSERT a OS ainda não
  -- tem itens: o item zerado é pego ao faturar.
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
  before insert or update of status, tipo on ordens_servico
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


-- -------------------------------------------------------------------
-- 0102_operador_inativo_sem_acesso.sql
-- -------------------------------------------------------------------

-- Migration 0102: operador inativo perde o acesso na hora, ninguém deixa uma loja
-- sem admin, quem administra quem fica estrito, e os catálogos abertos se fecham
-- (Leva 9 · onda 0 · 0.2, #1317; dobra os achados #1370 e #1366 da auditoria)
--
-- ⚠️ NÚMERO PROVISÓRIO: renumerar na hora do merge, decisão da dona (a fila da
-- Leva 8 vai primeiro).
--
-- Quatro coisas, todas sobre "quem é operador e o que a conta dele alcança":
--
-- 1. INATIVO. `operador_tem_permissao()` já exige `ativo = true` desde a 0054, e
--    as funções de admin também (0031). `operador_tem_acesso_loja()` não: só
--    olhava `operador_lojas`. Toda policy "da loja" que não passa por módulo
--    deixava um operador INATIVO ler e gravar até o login dele vencer. Aqui
--    `ativo = true` entra nessa função.
--
-- 2. NENHUMA LOJA SEM ADMIN ATIVO (decisão da dona, 17/12). Gatilho em
--    `operadores`: um admin ativo não pode se inativar nem deixar de ser admin se
--    isso deixar alguma loja DELE sem outro admin ativo (loja A com 1 admin não
--    inativa o admin, mesmo com admin ativo na loja B). A tela só mostra a frase.
--    Só UPDATE: o programa não apaga operador e os scripts de limpeza apagam
--    tudo. Fora do alcance (anotado no PR): tirar o vínculo `operador_lojas` do
--    único admin de uma loja.
--
-- 3. QUEM ADMINISTRA QUEM (#1370, achado 8), com o DONO EXPLÍCITO (decisão da
--    dona no #1377, 19/12). Nova coluna `operadores.dono`: no máximo um por
--    empresa, e ele é admin. `operador_administra(alvo)`: o chamador é admin
--    ATIVO, o alvo tem loja, não é o próprio chamador nem o dono. O dono alcança
--    todos os outros; os outros admins só alcançam quem NÃO é admin e tem TODAS
--    as lojas entre as do chamador. Antes era "admin alvo só por quem tem lojas a
--    mais": travava a empresa de 1 loja com 2 admins, fazia o dono perder o
--    controle de quem recebia todas as lojas dele, e um admin criava uma loja de
--    fachada pra mandar no colega (#1395). O campo `dono` não muda pela API
--    (gatilho): só por SQL direto, pelo suporte. A Edge Function
--    `redefinir-senha-operador` ainda usa a regra antiga: fica com a #1395.
--    E ninguém altera o PRÓPRIO `admin`, `ativo` ou `permissoes` (gatilho):
--    quem edita a si mesmo pode mudar nome e usuário, não os próprios poderes.
--
-- 4. CATÁLOGOS (#1366, achado 7). `categorias`, `categorias_servicos`,
--    `categorias_caixa` e `servicos` tinham UMA policy `for all using
--    (auth.uid() is not null)`: qualquer logado, inclusive inativo e sem loja,
--    lia e gravava. Agora a leitura exige `operador_ativo_com_loja()` (0068) e a
--    escrita, além disso, o módulo dono: Estoque (categorias), Serviços
--    (categorias_servicos e servicos), Caixa (categorias_caixa); o administrador
--    passa em todos. `lojas`, `operadores` e `operador_lojas` só mudam a
--    LEITURA: operador ativo com loja lê, e cada um continua lendo a PRÓPRIA
--    linha mesmo sem loja ou inativo (o programa lê a própria linha logo depois
--    do login pra explicar o bloqueio: src/lib/auth.ts, `buscarOperadorAtual`).
--    `schema_versao` continua aberta (o aviso de banco desatualizado).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. Inativo perde o acesso
-- ===================================================================
create or replace function operador_tem_acesso_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from operador_lojas ol
      join operadores o on o.id = ol.operador_id
     where ol.operador_id = auth.uid()
       and ol.loja_id = p_loja_id
       and o.ativo = true
  );
$$;

comment on function operador_tem_acesso_loja(uuid) is
  'Leva 9 / 0.2 (0102). Verdadeiro se quem está logado é operador ATIVO e tem '
  'vínculo com a loja. Inativo = falso na hora, em toda policy que usa esta função.';

-- ===================================================================
-- 2. Nenhuma loja fica sem admin ativo
-- ===================================================================
create or replace function operadores_guardar_ultimo_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loja text;
begin
  -- Só importa quando um admin ATIVO deixa de ser admin ou de estar ativo.
  if not (old.admin = true and old.ativo = true) then
    return new;
  end if;
  if new.admin = true and new.ativo = true then
    return new;
  end if;

  -- Serializa: duas pessoas se inativando ao mesmo tempo não passam juntas.
  perform pg_advisory_xact_lock(hashtextextended('operadores.ultimo_admin', 0));

  select l.nome into v_loja
    from operador_lojas ol
    join lojas l on l.id = ol.loja_id
   where ol.operador_id = old.id
     and not exists (
       select 1
         from operador_lojas o2
         join operadores a on a.id = o2.operador_id
        where o2.loja_id = ol.loja_id
          and o2.operador_id <> old.id
          and a.admin = true and a.ativo = true
     )
   order by l.nome
   limit 1;

  if found then
    raise exception 'A loja "%" ficaria sem administrador ativo. Torne outra pessoa administradora dela antes de desativar ou rebaixar este operador.', v_loja
      using errcode = 'check_violation',
            hint = 'ultimo_admin_da_loja';
  end if;
  return new;
end;
$$;

comment on function operadores_guardar_ultimo_admin() is
  'Leva 9 / 0.2 (0102). Gatilho: um admin ativo não se inativa nem é rebaixado se alguma loja dele ficar sem outro admin ativo.';

-- O nome começa com 2_ de propósito: os gatilhos disparam em ordem alfabética, e
-- "ninguém muda os próprios poderes" (1_) tem que falar antes de "nenhuma loja
-- sem admin" (2_).
drop trigger if exists trigger_operadores_guardar_ultimo_admin on operadores;
drop trigger if exists trigger_operadores_2_guardar_ultimo_admin on operadores;
create trigger trigger_operadores_2_guardar_ultimo_admin
  before update of ativo, admin on operadores
  for each row
  execute function operadores_guardar_ultimo_admin();

revoke all on function operadores_guardar_ultimo_admin() from public, anon, authenticated;

-- ===================================================================
-- 3. O dono explícito e quem administra quem
-- ===================================================================
alter table operadores add column if not exists dono boolean not null default false;

comment on column operadores.dono is
  'Leva 9 / 0.2 (0102). O dono da empresa: alcança todos os outros operadores. '
  'No máximo um, e é admin. Não muda pela API, só por SQL direto (suporte).';

-- Um dono só por empresa (um projeto do Supabase = uma empresa).
create unique index if not exists operadores_um_dono on operadores (dono) where dono;

alter table operadores drop constraint if exists operadores_dono_e_admin;

-- Quem já instalou: o dono passa a ser o admin ativo ligado a MAIS lojas (o mais
-- antigo, se empatar). Só se ainda não houver dono. A dona confere antes de
-- aplicar: select usuario, nome from operadores where dono;
do $$
declare
  v_id uuid;
begin
  if not exists (select 1 from operadores where dono) then
    select o.id into v_id
      from operadores o
      left join operador_lojas ol on ol.operador_id = o.id
     where o.admin = true and o.ativo = true
     group by o.id, o.criado_em
     order by count(ol.loja_id) desc, o.criado_em asc
     limit 1;
    if v_id is not null then
      update operadores set dono = true where id = v_id;
    end if;
  end if;
end;
$$;

alter table operadores add constraint operadores_dono_e_admin check (not dono or admin);

create or replace function operador_administra(p_operador_alvo_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  with chamador as (
    select o.id, o.dono
      from operadores o
     where o.id = auth.uid() and o.admin = true and o.ativo = true
  ),
  alvo as (
    select t.id, t.admin, t.dono from operadores t where t.id = p_operador_alvo_id
  )
  select exists (select 1 from chamador)
     and exists (select 1 from alvo)
     -- ninguém administra a si mesmo (a própria linha tem policy à parte), nem o dono
     and p_operador_alvo_id <> auth.uid()
     and not (select a.dono from alvo a)
     -- o alvo tem loja (o órfão não é editado nem apagado por ninguém)
     and exists (select 1 from operador_lojas ol where ol.operador_id = p_operador_alvo_id)
     and (
       -- o dono alcança todos os outros
       (select c.dono from chamador c)
       -- os outros admins: só quem não é admin e tem TODAS as lojas entre as dele
       or (
         not (select a.admin from alvo a)
         and not exists (
           select 1 from operador_lojas la
            where la.operador_id = p_operador_alvo_id
              and la.loja_id not in (select ol.loja_id from operador_lojas ol where ol.operador_id = auth.uid())
         )
       )
     );
$$;

comment on function operador_administra(uuid) is
  'Leva 9 / 0.2 (0102, #1370, dono explícito). O chamador é admin ativo; o alvo tem loja, '
  'não é o chamador nem o dono. O dono alcança todos; os outros admins só quem não é admin '
  'e tem todas as lojas entre as do chamador. A Edge Function redefinir-senha-operador '
  'ainda usa a regra antiga ("lojas a mais"): #1395.';

-- O campo `dono` não muda pela API: nem o próprio dono se desmarca, nem um admin
-- marca alguém, nem quem cria operador já o cria marcado. SQL direto (suporte) e
-- a função de serviço ficam de fora.
create or replace function operadores_proteger_o_dono()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and ((tg_op = 'INSERT' and new.dono)
          or (tg_op = 'UPDATE' and new.dono is distinct from old.dono)) then
    raise exception 'Quem é o dono da empresa só muda pelo suporte.'
      using errcode = 'insufficient_privilege',
            hint = 'dono_da_empresa';
  end if;
  return new;
end;
$$;

comment on function operadores_proteger_o_dono() is
  'Leva 9 / 0.2 (0102). Gatilho: o campo dono não muda pela conta de API.';

drop trigger if exists trigger_operadores_0_proteger_o_dono on operadores;
create trigger trigger_operadores_0_proteger_o_dono
  before insert or update of dono on operadores
  for each row
  execute function operadores_proteger_o_dono();

revoke all on function operadores_proteger_o_dono() from public, anon, authenticated;

-- As policies de `operadores`: o administrador ainda edita a PRÓPRIA linha (nome e
-- usuário; os poderes o gatilho abaixo protege), e os outros casos seguem a regra
-- acima. Operador que não é admin continua sem editar nem a própria linha.
drop policy if exists "operadores_atualizacao_admins" on operadores;
create policy "operadores_atualizacao_admins" on operadores
  for update
  using ((id = auth.uid() and operador_atual_e_admin()) or operador_administra(id))
  with check ((id = auth.uid() and operador_atual_e_admin()) or operador_administra(id));

-- Ninguém altera o próprio admin/ativo/permissoes (nem o dono): SQL Editor e
-- função de serviço (auth.uid() nulo) ficam de fora.
create or replace function operadores_proteger_os_proprios_poderes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Só a conta de API (`authenticated`): SQL direto (SQL Editor, scripts) e a função
  -- de serviço ficam de fora, mesmo que a sessão ainda traga o id de um login.
  if current_setting('role', true) = 'authenticated'
     and auth.uid() is not null and old.id = auth.uid()
     and (new.admin is distinct from old.admin
          or new.ativo is distinct from old.ativo
          or new.permissoes is distinct from old.permissoes) then
    raise exception 'Ninguém altera as próprias permissões. Peça a outro administrador.'
      using errcode = 'insufficient_privilege',
            hint = 'proprios_poderes';
  end if;
  return new;
end;
$$;

comment on function operadores_proteger_os_proprios_poderes() is
  'Leva 9 / 0.2 (0102, #1370). Gatilho: o operador logado não muda o próprio admin, ativo nem permissoes.';

drop trigger if exists trigger_operadores_proteger_os_proprios_poderes on operadores;
drop trigger if exists trigger_operadores_1_proteger_os_proprios_poderes on operadores;
create trigger trigger_operadores_1_proteger_os_proprios_poderes
  before update of admin, ativo, permissoes on operadores
  for each row
  execute function operadores_proteger_os_proprios_poderes();

revoke all on function operadores_proteger_os_proprios_poderes() from public, anon, authenticated;

-- ===================================================================
-- 4. Catálogos: leitura só de operador ativo com loja, escrita pelo módulo dono
-- ===================================================================
-- categorias (peças): módulo Estoque
drop policy if exists "categorias_acesso_autenticados" on categorias;
drop policy if exists "categorias_leitura" on categorias;
drop policy if exists "categorias_insercao" on categorias;
drop policy if exists "categorias_alteracao" on categorias;
drop policy if exists "categorias_exclusao" on categorias;
create policy "categorias_leitura" on categorias
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "categorias_insercao" on categorias
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')));
create policy "categorias_alteracao" on categorias
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')));
create policy "categorias_exclusao" on categorias
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')));

-- categorias_servicos: módulo Serviços
drop policy if exists "categorias_servicos_acesso_autenticados" on categorias_servicos;
drop policy if exists "categorias_servicos_leitura" on categorias_servicos;
drop policy if exists "categorias_servicos_insercao" on categorias_servicos;
drop policy if exists "categorias_servicos_alteracao" on categorias_servicos;
drop policy if exists "categorias_servicos_exclusao" on categorias_servicos;
create policy "categorias_servicos_leitura" on categorias_servicos
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "categorias_servicos_insercao" on categorias_servicos
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "categorias_servicos_alteracao" on categorias_servicos
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "categorias_servicos_exclusao" on categorias_servicos
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));

-- categorias_caixa: módulo Caixa
drop policy if exists "categorias_caixa_acesso_autenticados" on categorias_caixa;
drop policy if exists "categorias_caixa_leitura" on categorias_caixa;
drop policy if exists "categorias_caixa_insercao" on categorias_caixa;
drop policy if exists "categorias_caixa_alteracao" on categorias_caixa;
drop policy if exists "categorias_caixa_exclusao" on categorias_caixa;
create policy "categorias_caixa_leitura" on categorias_caixa
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "categorias_caixa_insercao" on categorias_caixa
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')));
create policy "categorias_caixa_alteracao" on categorias_caixa
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')));
create policy "categorias_caixa_exclusao" on categorias_caixa
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')));

-- servicos: módulo Serviços (o custo do serviço sai da leitura comum na 0.13)
drop policy if exists "servicos_acesso_autenticados" on servicos;
drop policy if exists "servicos_leitura" on servicos;
drop policy if exists "servicos_insercao" on servicos;
drop policy if exists "servicos_alteracao" on servicos;
drop policy if exists "servicos_exclusao" on servicos;
create policy "servicos_leitura" on servicos
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "servicos_insercao" on servicos
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "servicos_alteracao" on servicos
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "servicos_exclusao" on servicos
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));

-- lojas, operadores, operador_lojas: só a LEITURA muda
drop policy if exists "lojas_leitura_autenticados" on lojas;
create policy "lojas_leitura_autenticados" on lojas
  for select to authenticated using ((select operador_ativo_com_loja()));

drop policy if exists "operador_lojas_leitura_autenticados" on operador_lojas;
create policy "operador_lojas_leitura_autenticados" on operador_lojas
  for select to authenticated
  -- Sem o `(select …)` em volta: a policy de INSERT desta tabela (0034) consulta a
  -- própria `operador_lojas`, e um `select` dentro da policy de leitura dá
  -- "infinite recursion detected in policy".
  using (operador_ativo_com_loja() or operador_id = auth.uid());

do $$
declare
  p record;
begin
  -- A policy de leitura de `operadores` tem nome diferente conforme a história do
  -- banco (0007/0031); troca todas as de SELECT de uma vez, deixando uma só.
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'operadores' and cmd = 'SELECT' loop
    execute format('drop policy if exists %I on operadores', p.policyname);
  end loop;
end;
$$;
create policy "operadores_leitura_autenticados" on operadores
  for select to authenticated
  using (operador_ativo_com_loja() or id = auth.uid());

insert into schema_versao (versao) values (102) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0103_sair_de_todos_os_aparelhos.sql
-- -------------------------------------------------------------------

-- Migration 0103: "Sair de todos os aparelhos" e senha trocada derrubam a sessão
-- (Leva 9 · onda 0 · 0.3, #1318; depende da 0102, #1317)
--
-- ⚠️ NÚMERO PROVISÓRIO: renumerar na hora do merge, decisão da dona (a fila da
-- Leva 8 vai primeiro).
--
-- O PROBLEMA. O login do Supabase é um "crachá" (o token) que vale por até
-- 1 hora e se renova sozinho. Trocar a senha ou sair num aparelho não apaga o
-- crachá que já está na mão dos outros aparelhos: o PC que ficou aberto no
-- balcão continuava lendo e gravando até o crachá vencer.
--
-- A TRAVA. Nova coluna `operadores.sessoes_validas_desde`. Toda função de
-- permissão (as 7 que as policies usam) passa a exigir que o crachá tenha sido
-- emitido A PARTIR dessa hora (o campo `iat` do token). Crachá mais velho:
-- a função diz "não", e a policy filtra a zero linhas / recusa a gravação, na
-- hora, em todo aparelho.
--
-- AS DUAS HORAS SÃO DO SERVIDOR. A data é gravada com `now()` do banco, e o
-- `iat` é escrito pelo servidor de login do Supabase. O relógio do celular ou
-- do PC não entra na conta (pior caso do Pronto quando).
--
-- A TOLERÂNCIA. O `iat` vem em segundos inteiros; a data tem microssegundos.
-- A regra é `to_timestamp(iat) >= sessoes_validas_desde`: um crachá emitido no
-- MESMO segundo da saída, antes da fração, é recusado (lado seguro). Ninguém
-- digita a senha de novo em menos de 1 segundo.
--
-- QUEM GRAVA A DATA (só por estas funções; pela API, ninguém — item 4):
--   • `sair_de_todos_os_aparelhos()`: o próprio operador, com crachá válido;
--     data = agora. O programa primeiro faz `signOut({ scope: 'others' })`, que
--     apaga a renovação dos outros aparelhos (sem isso, o crachá renovado
--     nasceria com `iat` novo e voltaria a valer), depois chama esta função
--     (mata os crachás que já estão na mão, até os renovados no meio), e por
--     fim sai deste aparelho.
--   • `encerrar_minhas_outras_sessoes()`: o próprio operador, depois de trocar
--     a senha e RENOVAR o crachá (o programa renova antes de chamar); data = a
--     hora do crachá DELE, então este aparelho continua e todo crachá emitido
--     antes da troca morre. Nunca volta a data pra trás.
--   • `encerrar_sessoes_do_operador(id)`: só a função de serviço (Edge Function
--     `redefinir-senha-operador`, ação "redefinir"); data = agora.
--
-- A view `estoque_saldos` (0073) tem o filtro escrito à mão e ganha a mesma
-- conferência (item 3b).
--
-- O QUE FICA DE FORA (anotado no PR): a leitura da PRÓPRIA linha de
-- `operadores` e dos próprios vínculos em `operador_lojas` (`id = auth.uid()`,
-- 0102), `registrar_computador` (0063, só confere `ativo`) e o bucket de XML
-- das notas (0023, #1364) não passam por função de permissão.
--
-- Sem `versao-minima-do-programa`: o programa antigo não lê a coluna nova nem
-- chama as funções novas; com a migration aplicada, ele só deixa de ver dado
-- com crachá velho, que é a trava.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A coluna
-- ===================================================================
alter table operadores add column if not exists sessoes_validas_desde timestamptz;

comment on column operadores.sessoes_validas_desde is
  'Leva 9 / 0.3 (0103, #1318). Crachá (token) emitido antes desta hora não vale em '
  'nenhuma função de permissão. Nulo = nunca saiu de todos. Hora do servidor (now()). '
  'Só muda pelas funções sair_de_todos_os_aparelhos, encerrar_minhas_outras_sessoes e '
  'encerrar_sessoes_do_operador.';

-- ===================================================================
-- 2. A conferência do crachá
-- ===================================================================
-- Verdadeiro se nunca houve "sair de todos" (data nula) ou se o crachá de quem
-- chama foi emitido a partir da data. Sem `iat` no crachá e com data gravada:
-- falso (na dúvida, recusa).
-- `create or replace` (sem drop antes) de propósito: toda policy das lojas passa
-- por esta função, e um drop no meio de uma reaplicação fora de transação
-- deixaria as lojas com "function does not exist" por um instante. A
-- assinatura não muda, então o replace é idempotente.
create or replace function sessao_do_operador_vale(p_desde timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_desde is null
      or coalesce(
           to_timestamp(nullif(auth.jwt() ->> 'iat', '')::double precision) >= p_desde,
           false
         );
$$;

comment on function sessao_do_operador_vale(timestamptz) is
  'Leva 9 / 0.3 (0103, #1318). Verdadeiro se a data é nula ou se o iat do crachá de quem '
  'chama é >= a data. Usada dentro das 7 funções de permissão.';

-- `authenticated` executa: a view `estoque_saldos` (item 3b) chama esta função, e
-- função dentro de view confere o EXECUTE de quem consulta, não do dono. Ela só
-- lê o próprio crachá de quem chama; não abre nada.
revoke all on function sessao_do_operador_vale(timestamptz) from public, anon;
grant execute on function sessao_do_operador_vale(timestamptz) to authenticated;

-- ===================================================================
-- 3. As 7 funções de permissão passam a conferir o crachá
-- ===================================================================
-- Cada corpo é o da última versão (0008, 0031, 0054, 0068, 0102), com uma
-- linha a mais: `sessao_do_operador_vale(<operador>.sessoes_validas_desde)`.

-- 0008
create or replace function operador_atual_e_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
    where id = auth.uid()
      and admin = true
      and ativo = true
      and sessao_do_operador_vale(sessoes_validas_desde)
  );
$$;

-- 0102
create or replace function operador_tem_acesso_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from operador_lojas ol
      join operadores o on o.id = ol.operador_id
     where ol.operador_id = auth.uid()
       and ol.loja_id = p_loja_id
       and o.ativo = true
       and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

comment on function operador_tem_acesso_loja(uuid) is
  'Leva 9 / 0.2 e 0.3 (0102, 0103). Verdadeiro se quem está logado é operador ATIVO, tem '
  'vínculo com a loja e o crachá não é anterior a sessoes_validas_desde.';

-- 0031
create or replace function operador_e_admin_da_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from operador_lojas ol
    join operadores o on o.id = ol.operador_id
    where ol.operador_id = auth.uid()
      and ol.loja_id = p_loja_id
      and o.admin = true
      and o.ativo = true
      and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

-- 0031
create or replace function operador_atual_e_admin_de_alguma_loja()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from operador_lojas ol
    join operadores o on o.id = ol.operador_id
    where ol.operador_id = auth.uid()
      and o.admin = true
      and o.ativo = true
      and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

-- 0054
create or replace function operador_tem_permissao(modulo text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
    where id = auth.uid()
      and ativo = true
      and sessao_do_operador_vale(sessoes_validas_desde)
      and (admin = true or modulo = any (permissoes))
  );
$$;

-- 0068
create or replace function operador_ativo_com_loja()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from operadores o
      join operador_lojas ol on ol.operador_id = o.id
     where o.id = auth.uid()
       and o.ativo = true
       and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

-- 0102 (só o `chamador` ganha a linha: é o crachá de quem chama que importa)
create or replace function operador_administra(p_operador_alvo_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  with chamador as (
    select o.id, o.dono
      from operadores o
     where o.id = auth.uid() and o.admin = true and o.ativo = true
       and sessao_do_operador_vale(o.sessoes_validas_desde)
  ),
  alvo as (
    select t.id, t.admin, t.dono from operadores t where t.id = p_operador_alvo_id
  )
  select exists (select 1 from chamador)
     and exists (select 1 from alvo)
     -- ninguém administra a si mesmo (a própria linha tem policy à parte), nem o dono
     and p_operador_alvo_id <> auth.uid()
     and not (select a.dono from alvo a)
     -- o alvo tem loja (o órfão não é editado nem apagado por ninguém)
     and exists (select 1 from operador_lojas ol where ol.operador_id = p_operador_alvo_id)
     and (
       -- o dono alcança todos os outros
       (select c.dono from chamador c)
       -- os outros admins: só quem não é admin e tem TODAS as lojas entre as dele
       or (
         not (select a.admin from alvo a)
         and not exists (
           select 1 from operador_lojas la
            where la.operador_id = p_operador_alvo_id
              and la.loja_id not in (select ol.loja_id from operador_lojas ol where ol.operador_id = auth.uid())
         )
       )
     );
$$;

-- ===================================================================
-- 3b. A view estoque_saldos (0073) tem o filtro de loja escrito à mão
-- ===================================================================
-- Ela roda com os direitos do dono e não passa pelas 7 funções: sem esta linha,
-- um crachá velho de operador ativo continuava lendo o saldo das lojas dele
-- (achado da revisão final). Corpo igual ao da 0073, com a linha nova.
drop view if exists estoque_saldos;

create view estoque_saldos
with (security_invoker = false, security_barrier = true)
as
  select m.peca_id,
         m.loja_id,
         sum(case m.tipo when 'entrada' then m.quantidade else -m.quantidade end) as saldo
    from estoque_movimentos m
   where m.loja_id in (
           select ol.loja_id
             from operador_lojas ol
             join operadores o on o.id = ol.operador_id
            where ol.operador_id = auth.uid()
              and o.ativo
              and sessao_do_operador_vale(o.sessoes_validas_desde)
         )
   group by m.peca_id, m.loja_id;

comment on view estoque_saldos is
  'TR-04.1 lote 5 (0073); 0103 (#1318). O saldo de cada peça em cada loja (entrada soma, '
  'saída subtrai — a conta de calcularSaldoPorPeca), só das lojas de quem '
  'está logado, ativo e com crachá válido. Roda com os direitos do dono: o filtro de loja é o '
  'where daqui. Só SELECT. Nunca acrescentar custo nem o movimento em si.';

revoke all on estoque_saldos from anon, authenticated;
grant select on estoque_saldos to authenticated;

-- ===================================================================
-- 4. A data só muda pelas funções abaixo, nunca pela API
-- ===================================================================
-- Sem isto, um crachá roubado de admin que ainda vale (ou outro admin) poderia
-- zerar a data e ressuscitar os crachás velhos. O gatilho NÃO é security
-- definer de propósito: dentro das funções abaixo (security definer) o
-- `current_user` é o dono delas e passa; pela API ele é `authenticated`/`anon`.
create or replace function operadores_proteger_sessoes_validas_desde()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.sessoes_validas_desde is distinct from old.sessoes_validas_desde then
    raise exception 'A hora de "sair de todos os aparelhos" só muda pelo botão.'
      using errcode = 'insufficient_privilege',
            hint = 'sessoes_validas_desde';
  end if;
  return new;
end;
$$;

comment on function operadores_proteger_sessoes_validas_desde() is
  'Leva 9 / 0.3 (0103, #1318). Gatilho: pela API ninguém muda sessoes_validas_desde; só as '
  'funções sair_de_todos_os_aparelhos, encerrar_minhas_outras_sessoes e encerrar_sessoes_do_operador.';

-- No INSERT pela API, a data nasce `now()`: sem isto, quem alcança o operador
-- apagaria a linha e criaria de novo com o mesmo id e a data nula, e os
-- crachás velhos daquele login voltariam. O primeiro login vem depois do
-- cadastro, então não atrapalha ninguém.
create or replace function operadores_sessoes_validas_desde_ao_criar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.sessoes_validas_desde := now();
  end if;
  return new;
end;
$$;

revoke all on function operadores_sessoes_validas_desde_ao_criar() from public, anon, authenticated;

drop trigger if exists trigger_operadores_sessoes_validas_desde_ao_criar on operadores;
create trigger trigger_operadores_sessoes_validas_desde_ao_criar
  before insert on operadores
  for each row
  execute function operadores_sessoes_validas_desde_ao_criar();

drop trigger if exists trigger_operadores_2_proteger_sessoes_validas_desde on operadores;
create trigger trigger_operadores_2_proteger_sessoes_validas_desde
  before update of sessoes_validas_desde on operadores
  for each row
  execute function operadores_proteger_sessoes_validas_desde();

revoke all on function operadores_proteger_sessoes_validas_desde() from public, anon, authenticated;

-- ===================================================================
-- 5. Quem grava a data
-- ===================================================================

-- "Sair de todos os aparelhos": o próprio operador, data = agora (este
-- aparelho também sai; o programa chama signOut global logo depois).
drop function if exists sair_de_todos_os_aparelhos();
create function sair_de_todos_os_aparelhos()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Faça login para sair de todos os aparelhos.'
      using errcode = 'insufficient_privilege';
  end if;
  -- Crachá já recusado não derruba ninguém: sem isto, um crachá roubado e
  -- revogado chamaria em laço e derrubaria o dono da conta a cada login.
  update operadores
     set sessoes_validas_desde = now()
   where id = auth.uid()
     and sessao_do_operador_vale(sessoes_validas_desde);
end;
$$;

comment on function sair_de_todos_os_aparelhos() is
  'Leva 9 / 0.3 (0103, #1318). O operador logado derruba todos os crachás dele, inclusive o '
  'deste aparelho (sessoes_validas_desde = now()).';

revoke all on function sair_de_todos_os_aparelhos() from public, anon;
grant execute on function sair_de_todos_os_aparelhos() to authenticated;

-- Depois de trocar a própria senha: derruba os crachás MAIS VELHOS que o deste
-- aparelho, que continua. Nunca volta a data pra trás (um crachá já recusado
-- não se ressuscita chamando isto).
drop function if exists encerrar_minhas_outras_sessoes();
create function encerrar_minhas_outras_sessoes()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_iat timestamptz := to_timestamp(nullif(auth.jwt() ->> 'iat', '')::double precision);
begin
  if auth.uid() is null or v_iat is null then
    raise exception 'Faça login para encerrar os outros aparelhos.'
      using errcode = 'insufficient_privilege';
  end if;
  update operadores
     set sessoes_validas_desde = greatest(coalesce(sessoes_validas_desde, v_iat), v_iat)
   where id = auth.uid();
end;
$$;

comment on function encerrar_minhas_outras_sessoes() is
  'Leva 9 / 0.3 (0103, #1318). Depois da troca da própria senha: sessoes_validas_desde = a '
  'hora do crachá de quem chama (nunca pra trás). Este aparelho continua; os mais velhos caem.';

revoke all on function encerrar_minhas_outras_sessoes() from public, anon;
grant execute on function encerrar_minhas_outras_sessoes() to authenticated;

-- Senha redefinida pelo admin: só a função de serviço (a Edge Function já
-- conferiu quem administra quem antes de chegar aqui).
drop function if exists encerrar_sessoes_do_operador(uuid);
create function encerrar_sessoes_do_operador(p_operador_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update operadores
     set sessoes_validas_desde = now()
   where id = p_operador_id;
end;
$$;

comment on function encerrar_sessoes_do_operador(uuid) is
  'Leva 9 / 0.3 (0103, #1318). Só service_role (Edge Function redefinir-senha-operador): '
  'derruba todos os crachás do operador (sessoes_validas_desde = now()).';

revoke all on function encerrar_sessoes_do_operador(uuid) from public, anon, authenticated;
grant execute on function encerrar_sessoes_do_operador(uuid) to service_role;

insert into schema_versao (versao) values (103) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0104_revoga_expurgar_auditoria.sql
-- -------------------------------------------------------------------

-- Migration 0104: fecha a expurgar_auditoria pra quem não é
-- backend (#1396).
--
-- Furou a fila por segurança, decisão da Sofia em 21/12/2026: entra
-- logo depois da 0103 (#1398), antes da fila antiga (#1379 -> #1381
-- -> #1383 -> #1382, que renumera a partir da 0105 no merge de cada um).
--
-- O PROBLEMA. expurgar_auditoria(meses) é security definer: apaga a
-- auditoria mais velha que N meses com o poder do dono da função. A 0053
-- só fez `revoke all ... from public`, mas no Supabase as funções novas do
-- schema public ganham EXECUTE direto pra anon e authenticated
-- (privilégio padrão), e o revoke de public não tira esse.
--
-- A PROVA. Conferência de leitura no ssace-teste em 21/12/2026 (só
-- catálogo, a função não foi chamada):
--   expurgar_auditoria(integer), security_definer = true,
--   EXECUTE para postgres, anon, authenticated e service_role.
-- Ou seja: sem login e qualquer logado podiam chamar pela API e apagar o
-- histórico com mais de 6 meses. Auditoria que o auditado apaga não é
-- auditoria.
--
-- O QUE ESTA MIGRATION FAZ. Revoga tudo de public, anon e authenticated e
-- garante EXECUTE pra service_role (backend/suporte). O dono (postgres,
-- SQL Editor) continua podendo rodar o expurgo manual documentado. Não
-- chama a função e não apaga dado nenhum. Idempotente: rodar de novo não
-- quebra nem muda nada.
--
-- Quem chama hoje: ninguém no programa — a busca no repo só acha a
-- definição, o teste de auditoria e a documentação do expurgo manual no
-- SQL Editor. Revogar não quebra caminho da tela.
--
-- AVISO pra quem mexer depois: se um dia a função for apagada e recriada
-- (drop + create), os privilégios padrão devolvem EXECUTE pra anon e
-- authenticated e este revoke se perde. Recriar expurgar_auditoria exige
-- repetir os revokes na mesma migration. (create or replace mantém as
-- permissões; esse é seguro.)

revoke all on function public.expurgar_auditoria(int) from public, anon, authenticated;
grant execute on function public.expurgar_auditoria(int) to service_role;

insert into schema_versao (versao) values (104) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0105_permissoes_finas_backfill.sql
-- -------------------------------------------------------------------

-- Migration 0105: as 4 permissões finas em coluna própria, sem esperar
-- computador nenhum (Leva 9 · onda 0 · 0.4, #1319)
--
-- NUMERAÇÃO. Escrita como 0103 e renumerada no merge, decisão da dona
-- (21/12/2026): a 0103 (#1398) e a 0104 (#1396) entraram antes; esta é a 0105.
--
-- REDESENHO COMPATÍVEL (decisão da dona, 22/12/2026). A primeira versão desta
-- migration, já mesclada, guardava as 4 chaves finas na MESMA lista
-- `operadores.permissoes` dos módulos e declarava versão mínima 0.9.67: o
-- formulário de operador até a 0.9.66 só tem as caixinhas de módulo e, ao
-- salvar, reescreve a lista só com módulos — apagaria as 4 chaves. Por isso
-- ela ficou segurada nas lojas (na 104), esperando todo computador atualizar,
-- e travando a fila atrás dela. Só entrou no banco de teste.
--
-- O desenho novo: estado novo em lugar novo. As chaves finas moram numa
-- coluna própria, `operadores.permissoes_finas`, que o programa velho não
-- enxerga e não toca. Programa velho não apaga o que ele nem enxerga, então
-- esta migration NÃO declara versão mínima do programa: aplica em todas as
-- lojas sem esperar PC nenhum. Ordem:
--   1. mesclar este redesenho;
--   2. a rodada de atualização aplica a 0105 em todas as lojas, com qualquer
--      versão do programa aberta;
--   3. a próxima versão do programa passa a ler e gravar as caixinhas na
--      coluna nova.
-- Até o passo 3, as caixinhas da 0.9.67 deixam de mandar: elas gravam na
-- lista velha, e quem manda é a coluna. Desmarcar uma caixinha na 0.9.67 não
-- tira a permissão que a coluna guarda; ajuste fino de permissão espera a
-- versão nova. Ninguém perde nada nesse meio-tempo — o backfill abaixo dá a
-- cada um o que ele já tinha.
--
-- BANCO DE TESTE. Lá a versão velha desta migration já rodou e o
-- `schema_versao` já marca 105, então a rodada não reaplica este arquivo
-- sozinha: ele precisa ser rodado UMA vez à mão no teste, pra coluna nascer
-- e as chaves mudarem de lugar. Nas lojas, onde a 0105 nunca entrou, ela
-- entra pela rodada normal, uma vez só, pelo `schema_versao`.
--
-- O QUE ELA FAZ, na ordem:
--   1. cria a coluna `permissoes_finas` (`text[]`, padrão `{}`);
--   2. preserva chave fina que já esteja na lista `permissoes` — o banco de
--      teste rodou a 0105 velha, e a 0.9.67 pode ter salvo caixinha na lista
--      — movendo pra coluna, sem duplicar;
--   3. backfill na coluna, com as mesmas regras da versão velha, pra que as
--      travas das issues seguintes (0.6, 0.9, 0.12, 0.13, 0.14) não tirem
--      nada de ninguém no dia em que ligarem:
--        • `os_comercial` ("Preço, desconto e aprovar orçamento"): todo
--          operador que tem o módulo Ordens de Serviço;
--        • `os_faturar` ("Faturar e receber"): todo operador que tem Ordens
--          de Serviço, Contas a Receber OU Caixa (decisão da dona, 17/12:
--          ninguém perde o receber; quem hoje recebe pelo Contas a Receber
--          ou pelo Caixa ganha);
--        • `ver_custo` ("Ver custo e lucro"): todo operador que hoje vê
--          custo, ou seja, que tem OS, Caixa, Estoque, Relações ou
--          Funcionários;
--        • `so_consulta`: ninguém ganha pelo backfill. É a trava que
--          RESTRINGE. (Se alguém já tinha a chave na lista, o passo 2 a
--          preserva na coluna: preservar não é dar.)
--      Administrador não ganha nada pelo backfill: ele passa em tudo pela
--      própria marca `admin`. Se um admin por acaso já tinha chave fina na
--      lista, ela só muda de lugar no passo 2, como a de todo mundo;
--   4. tira as chaves finas da lista `permissoes`: a fonte única passa a ser
--      a coluna nova. Módulo nenhum sai da lista;
--   5. `operador_tem_permissao(text)` passa a enxergar os dois lugares: o
--      módulo na lista OU a chave fina na coluna. O corpo é o da 0103 com
--      uma linha a mais.
-- Operador criado DEPOIS desta migration nasce com as duas listas vazias
-- (o padrão das duas colunas é `{}`): quem cria marca as caixinhas na tela.
--
-- IDEMPOTÊNCIA, COM UM AVISO. Rodar de novo logo em seguida não muda nada:
-- a coluna já existe, a lista não tem mais chave fina pra mover nem pra
-- tirar, e o backfill só acrescenta a chave que falta, nunca duplica. MAS
-- rodar de novo DEPOIS que alguém desmarcou à mão uma chave que o backfill
-- deriva de módulo (ex.: tirou `os_faturar` de quem tem Caixa) RESSUSCITA a
-- chave: o backfill olha o módulo e não tem como distinguir "nunca teve" de
-- "tiraram de propósito". Por isso esta migration roda uma vez só — nas
-- lojas pelo `schema_versao`, no teste o ajuste à mão também é uma vez só —
-- e nunca vira rotina de conserto.

-- ===================================================================
-- 1. A coluna nova, que o programa velho não enxerga
-- ===================================================================
alter table operadores
  add column if not exists permissoes_finas text[] not null default '{}';

comment on column operadores.permissoes_finas is
  'Leva 9 / 0.4 (0105, #1319). As 4 permissões finas (os_comercial, os_faturar, '
  'ver_custo, so_consulta), em coluna própria pra o programa velho, que reescreve '
  'operadores.permissoes só com módulos, não apagar o que não enxerga. Fonte única '
  'das chaves finas; a lista permissoes guarda só módulos.';

-- ===================================================================
-- 2. Preserva a chave fina que já está na lista (teste / 0.9.67)
-- ===================================================================
-- Move pra coluna sem duplicar: o que já está na coluna fica, e da lista só
-- entra a chave que falta, na ordem em que aparece na lista.
update operadores o
   set permissoes_finas = o.permissoes_finas || array(
         select k
           from unnest(o.permissoes) with ordinality as u (k, pos)
          where k = any (array['os_comercial', 'os_faturar', 'ver_custo', 'so_consulta'])
            and not (k = any (o.permissoes_finas))
          group by k
          order by min(pos)
       )
 where o.permissoes && array['os_comercial', 'os_faturar', 'ver_custo', 'so_consulta'];

-- ===================================================================
-- 3. Backfill na coluna: ninguém perde o que já tinha
-- ===================================================================
update operadores o
   set permissoes_finas = o.permissoes_finas || array['os_comercial']
 where o.admin = false
   and 'ordens_servico' = any (o.permissoes)
   and not ('os_comercial' = any (o.permissoes_finas));

update operadores o
   set permissoes_finas = o.permissoes_finas || array['os_faturar']
 where o.admin = false
   and o.permissoes && array['ordens_servico', 'contas_receber', 'caixa']
   and not ('os_faturar' = any (o.permissoes_finas));

update operadores o
   set permissoes_finas = o.permissoes_finas || array['ver_custo']
 where o.admin = false
   and o.permissoes && array['ordens_servico', 'caixa', 'estoque', 'relatorios', 'funcionarios']
   and not ('ver_custo' = any (o.permissoes_finas));

-- ===================================================================
-- 4. A lista volta a guardar só módulos
-- ===================================================================
-- Tira só as 4 chaves finas, na ordem em que o resto está: módulo nenhum
-- sai, nenhum entra, nenhum muda de lugar.
update operadores o
   set permissoes = array(
         select k
           from unnest(o.permissoes) as k
          where not (k = any (array['os_comercial', 'os_faturar', 'ver_custo', 'so_consulta']))
       )
 where o.permissoes && array['os_comercial', 'os_faturar', 'ver_custo', 'so_consulta'];

-- ===================================================================
-- 5. A conferência enxerga a lista e a coluna
-- ===================================================================
-- Corpo igual ao da 0103, com uma linha a mais: `modulo = any
-- (permissoes_finas)`. `create or replace` (sem drop antes) de propósito,
-- como na 0103: toda policy das lojas passa por esta função, e a assinatura
-- não muda, então o replace é idempotente e mantém as permissões de execução.
create or replace function operador_tem_permissao(modulo text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
    where id = auth.uid()
      and ativo = true
      and sessao_do_operador_vale(sessoes_validas_desde)
      and (admin = true
           or modulo = any (permissoes)
           or modulo = any (permissoes_finas))
  );
$$;

comment on function operador_tem_permissao(text) is
  'Leva 9 / 0.4 (0054, 0103, 0105, #1319). Verdadeiro se quem está logado é operador '
  'ATIVO, com crachá válido, e é admin ou tem a chave: módulo em operadores.permissoes '
  'ou permissão fina em operadores.permissoes_finas. Usar sempre como '
  '(select operador_tem_permissao(...)) nas policies, pra avaliar uma vez.';

insert into schema_versao (versao) values (105) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0106_faturar_ordem_transacao.sql
-- -------------------------------------------------------------------

-- Migration 0106: faturar a OS numa transação só — OS, Caixa, taxa da maquininha
-- e Contas a Receber juntos ou nada (Leva 9 · onda 0 · 0.5, #1320)
--
-- NUMERAÇÃO. Escrita como 0104 e renumerada pra 0106 (a 0104 e a 0105 entraram
-- na main antes). Se outra entrar na frente, renumerar de novo no merge.
--
-- O problema. Hoje o programa chama `marcar_ordem_faturada` (0086) e SÓ DEPOIS
-- lança o Caixa, a taxa da maquininha e a conta a receber, em chamadas soltas
-- (`faturarOrdem`, src/lib/ordensServico.ts). Se a rede cai no meio, a OS
-- fica faturada sem Caixa, e ninguém é avisado.
--
-- A regra do dinheiro (recomendação da coordenação): o SQL é a ÚNICA fonte da
-- verdade. O programa manda só os FATOS (cada forma de pagamento, quanto o
-- cliente combinou pagar nela antes dos juros, em quantas parcelas, o dia e se
-- é pra receber depois) e esta função calcula: o juro do parcelamento (tabela
-- `configuracoes_juros_parcelas`, da loja da OS), o valor cobrado de cada forma, o total, a
-- taxa da maquininha (`configuracoes_taxas_maquininha`), o líquido e as datas
-- em que o cartão cai. O que a tela mostra antes de confirmar é só prévia, e o
-- teste de paridade (`supabase/scripts/casos-faturamento.json`, o mesmo arquivo
-- lido pelo vitest e por `testar-faturar-ordem-transacao.sql`) impede as duas
-- contas de divergir. Valor já calculado vindo do cliente NÃO é aceito.
--
-- Convivência. `marcar_ordem_faturada` (0086) continua existindo, sem mudança,
-- pra versão do programa que ainda não conhece a função nova. Quando todas as
-- lojas estiverem na versão nova, a função antiga sai (item 0.10).
--
-- ORDEM DE SUBIR: migration ANTES da versão (o normal). Esta só ACRESCENTA uma
-- função: nada muda pra quem está numa versão antiga do programa, então não
-- espera computador nenhum. ATENÇÃO: o programa que chama `faturar_ordem` NÃO
-- fatura num banco sem esta migration. Então:
--   1. mesclar, e a rodada "Atualizar o banco de todas as empresas" aplicar esta;
--   2. conferir que TODAS as empresas estão na 0106 ou depois;
--   3. só então PUBLICAR e liberar a versão que traz a função nova (publicar já
--      entrega a versão pro computador do canal de teste).
--
-- Arredondamento: o SQL arredonda meio centavo EXATO pra cima (numeric); o
-- programa, em ponto flutuante, pode cair um fio abaixo (`dinheiro.ts`, "1,005
-- vira 1,00"). Só aparece em conta que cai em meio centavo exato; o valor
-- gravado é sempre o do SQL.
--
-- Quem faturou vem do LOGIN (`auth.uid()`), nunca da tela: `p_operador` fica na
-- assinatura só pra não mudar a função, e é IGNORADO (mesmo parecer do #1280).
--
-- OS de total R$ 0,00: como hoje (a dona confirmou, 21/12/2026). A função aceita
-- forma de valor zero SÓ quando o total dos itens é zero, e grava a linha de
-- R$ 0,00 no Caixa, ou a conta de R$ 0,00: é por essa linha que o Caixa e o
-- Início descontam o custo da OS do lucro do dia (`resumirMovimentos`). Por isso
-- lista SEM forma nenhuma é sempre recusada, também no total zero: a tela manda
-- uma forma até no pagamento dividido. A regra de cortesia (item
-- de graça de propósito, com motivo) é da 0.7 (#1322), decisão da dona.
--
-- A soma das formas fecha com o total com a MESMA folga da tela (menos de 1
-- centavo, `FaturamentoCard.tsx`): 1,5 x 85,35 = 128,025 não fecha exato com
-- nenhum pagamento dividido em valores de 2 casas.
--
-- Juros mudados com a janela aberta: vale a tabela da hora de gravar. O programa
-- compara o `valor_cobrado` devolvido com o que a tela mostrou e avisa.
--
-- Segurança: roda COMO QUEM CHAMA (`security invoker`): a RLS do Caixa, da taxa
-- e de Contas a Receber vale como se a pessoa gravasse cada linha à mão.
--
-- Idempotente: seguro rodar de novo.

drop function if exists faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid);

create or replace function faturar_ordem(
  p_ordem uuid,
  -- [{"forma":"pix","valor":300.00,"parcelas":1}, ...]: `valor` é o que o cliente
  -- combinou pagar naquela forma ANTES dos juros; `parcelas` só vale no crédito.
  p_linhas jsonb,
  -- null = recebido agora (lança no Caixa); uma data = receber depois (conta a receber).
  p_receber_em date,
  -- O "Total dos itens" que a tela mostrou: o banco confere e recusa se a OS mudou (SK803).
  p_total_da_tela numeric,
  -- O dia de calendário do faturamento (hojeLocal() do programa): serve de base
  -- pras datas em que o cartão cai. Calendário, sem fuso.
  p_dia date,
  -- O texto da lista de OS ("Pix + Cartão de crédito"): só exibição.
  p_forma_resumo text,
  -- IGNORADO: quem faturou é o login (auth.uid()). Fica só pra não mudar a assinatura.
  p_operador uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_total_do_banco numeric;
  v_zero boolean;
  v_nome text;
  v_linha jsonb;
  v_forma text;
  v_base numeric;
  v_parcelas integer;
  v_juros numeric;
  v_cobrado_linha numeric;
  v_soma_base numeric := 0;
  v_soma_cobrado numeric := 0;
  v_parcelas_os integer := 1;
  v_calculadas jsonb := '[]'::jsonb;
  v_mov uuid;
  v_taxa configuracoes_taxas_maquininha%rowtype;
  v_valor_taxa numeric;
  v_liquido numeric;
  v_quantas integer;
  v_centavos bigint;
  v_base_parcela bigint;
  v_sobra bigint;
  i integer;
begin
  -- A trava (mesma da 0086): a OS presa até o fim da transação.
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;
  if v_ordem.status in ('orcamento', 'recusado') then
    raise exception 'Orçamento não é faturado: aprove o orçamento antes (ele vira OS).';
  end if;
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador). Atualize a lista.';
  end if;

  select coalesce(sum(quantidade * preco_unitario - desconto), 0)
    into v_total_do_banco
    from ordens_servico_itens
   where ordem_servico_id = v_ordem.id;
  if p_total_da_tela is null or abs(v_total_do_banco - p_total_da_tela) > 0.005 then
    raise exception 'Esta OS mudou em outro computador. Atualize a tela e fature de novo.'
      using errcode = 'SK803';
  end if;

  -- As formas de pagamento: valida e calcula o cobrado de cada uma. OS de total
  -- zero aceita forma de valor zero, mas nunca lista vazia: sem forma não há
  -- linha no Caixa, e o custo da OS não sairia do lucro do dia.
  v_zero := abs(v_total_do_banco) < 0.005;
  if p_linhas is null or jsonb_typeof(p_linhas) <> 'array'
     or jsonb_array_length(p_linhas) = 0 then
    raise exception 'Informe como a OS foi paga.';
  end if;
  for v_linha in select * from jsonb_array_elements(p_linhas) loop
    v_forma := btrim(coalesce(v_linha->>'forma', ''));
    if v_forma not in ('dinheiro', 'pix', 'cartao_debito', 'cartao_credito') then
      raise exception 'Forma de pagamento desconhecida: "%".', v_forma;
    end if;
    v_base := (v_linha->>'valor')::numeric;
    if v_base is null or v_base < 0 or (v_base = 0 and not v_zero) then
      raise exception 'Cada forma de pagamento precisa ter um valor maior que zero.';
    end if;
    v_parcelas := case
      when v_forma = 'cartao_credito' then greatest(coalesce((v_linha->>'parcelas')::integer, 1), 1)
      else 1
    end;
    if v_parcelas > 12 then
      raise exception 'O cartão de crédito parcela em até 12 vezes.';
    end if;
    v_juros := case
      when v_parcelas > 1 then coalesce(
        (select juros_percentual from configuracoes_juros_parcelas
          where loja_id = v_ordem.loja_id and numero_parcelas = v_parcelas), 0)
      else 0
    end;
    v_cobrado_linha := round(v_base * (1 + v_juros / 100), 2);

    v_soma_base := v_soma_base + v_base;
    v_soma_cobrado := v_soma_cobrado + v_cobrado_linha;
    v_parcelas_os := greatest(v_parcelas_os, v_parcelas);
    v_calculadas := v_calculadas || jsonb_build_object(
      'forma', v_forma, 'base', v_base, 'parcelas', v_parcelas,
      'juros', v_juros, 'cobrado', v_cobrado_linha);
  end loop;

  -- A soma do que o cliente combinou pagar fecha com o total da OS (a folga da tela).
  if abs(v_soma_base - v_total_do_banco) >= 0.01 then
    raise exception 'A soma das formas de pagamento (R$ %) precisa bater com o total dos itens (R$ %).',
      to_char(v_soma_base, 'FM999999990.00'), to_char(v_total_do_banco, 'FM999999990.00');
  end if;

  v_nome := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo);

  update ordens_servico
     set status = 'faturada',
         forma_pagamento = p_forma_resumo,
         parcelas = v_parcelas_os,
         data_fechamento = now(),
         atualizado_por_id = auth.uid()   -- quem faturou vem do login, não da tela
   where id = v_ordem.id;
  -- Defesa barata (como na 0086): se a RLS deixasse travar e ler mas não gravar,
  -- o update passaria calado e o Caixa seria lançado de uma OS que não faturou.
  if not found then
    raise exception 'Você não tem permissão pra faturar esta OS.';
  end if;

  if p_receber_em is null then
    -- Recebido agora: um lançamento no Caixa por forma, e a taxa de cada cartão.
    for v_linha in select * from jsonb_array_elements(v_calculadas) loop
      v_forma := v_linha->>'forma';
      v_parcelas := (v_linha->>'parcelas')::integer;
      v_cobrado_linha := (v_linha->>'cobrado')::numeric;

      v_mov := gen_random_uuid();
      insert into caixa_movimentos (id, ordem_servico_id, tipo, forma_pagamento, valor, descricao, loja_id)
      values (v_mov, v_ordem.id, 'entrada', v_forma, v_cobrado_linha,
              'Faturamento da ' || v_nome, v_ordem.loja_id);

      if v_forma in ('cartao_debito', 'cartao_credito') then
        -- Sem a linha na tabela da loja = taxa "não informada": não grava nada.
        select * into v_taxa
          from configuracoes_taxas_maquininha
         where loja_id = v_ordem.loja_id and forma = v_forma and parcelas = v_parcelas;
        if found then
          v_valor_taxa := round(v_cobrado_linha * v_taxa.taxa_percentual / 100, 2);
          v_liquido := v_cobrado_linha - v_valor_taxa;
          v_quantas := case when v_taxa.recebe_tudo_de_uma_vez then 1 else v_parcelas end;

          insert into caixa_taxas_cartao (
            movimento_id, loja_id, forma, parcelas, taxa_percentual, prazo_dias,
            recebe_tudo_de_uma_vez, valor_bruto, valor_taxa, valor_liquido
          ) values (
            v_mov, v_ordem.loja_id, v_forma, v_parcelas, v_taxa.taxa_percentual, v_taxa.prazo_dias,
            v_taxa.recebe_tudo_de_uma_vez, v_cobrado_linha, v_valor_taxa, v_liquido
          );

          -- O líquido em partes iguais, em centavos; o que sobra vai uma a uma
          -- pras últimas parcelas (a mesma regra de `repartirEmCentavos`).
          v_centavos := round(v_liquido * 100);
          v_base_parcela := v_centavos / v_quantas;
          v_sobra := v_centavos - v_base_parcela * v_quantas;
          for i in 1 .. v_quantas loop
            insert into caixa_cartao_a_receber (movimento_id, loja_id, numero, data_prevista, valor)
            values (
              v_mov, v_ordem.loja_id, i, p_dia + (v_taxa.prazo_dias * i),
              (v_base_parcela + case when i > v_quantas - v_sobra then 1 else 0 end)::numeric / 100
            );
          end loop;
        end if;
      end if;
    end loop;
  else
    -- Receber depois: uma conta a receber com o total cobrado (juros incluídos).
    insert into contas_receber (loja_id, cliente_id, ordem_servico_id, descricao, valor, vencimento)
    values (v_ordem.loja_id, v_ordem.cliente_id, v_ordem.id, 'Faturamento da ' || v_nome,
            v_soma_cobrado, p_receber_em);
  end if;

  return jsonb_build_object(
    'total_dos_itens', v_total_do_banco,
    'valor_cobrado', v_soma_cobrado,
    'juros', v_soma_cobrado - v_total_do_banco
  );
end;
$$;

comment on function faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid) is
  'Leva 9 / 0.5 (0106). Fatura a OS, lança o Caixa por forma de pagamento (com a taxa da maquininha e as datas do cartão) ou a conta a receber, TUDO NUMA TRANSAÇÃO. Juros, taxa e totais são calculados aqui; o programa manda só as formas, o dia e o total da tela (SK803 se a OS mudou). Pela RLS de quem chama.';

revoke all on function faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid) from public, anon;
grant execute on function faturar_ordem(uuid, jsonb, date, numeric, date, text, uuid) to authenticated;

insert into schema_versao (versao) values (106) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0107_desconto_motivo_e_autor.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0107: o desconto do item ganha motivo e autor, e o limite dele vale
-- em todo banco (Leva 9 · onda 0 · 0.8, #1323)
--
-- NUMERAÇÃO. Provisória: pega o próximo número livre na hora do merge (decisão
-- da dona, 11/12/2026). A 0108 (a exigência do motivo) anda sempre junto, logo
-- depois desta.
--
-- O PROBLEMA. O limite do desconto (`ck_ordens_servico_itens_desconto`, 0060)
-- só foi criado no banco que estava limpo naquele dia; no que tinha item fora
-- da regra ele falta até hoje. E nenhum desconto diz por que foi dado nem por
-- quem.
--
-- O QUE ESTA MIGRATION FAZ (e nada disto atrapalha a versão antiga do programa):
--   1. `ordens_servico_itens` ganha `desconto_motivo`, `desconto_por` (o login)
--      e `desconto_por_nome` (o nome gravado junto, como na auditoria da 0053 e
--      no histórico da 0087: continua certo se o operador mudar ou sair, e a
--      tela mostra sem depender de ler a tabela de operadores).
--   2. Um gatilho no item (`ordens_servico_itens_regra_do_desconto`), pra
--      qualquer caminho (as funções da 0071, o insert direto da OS nova, a
--      correção da OS faturada):
--        • recusa desconto negativo ou maior que quantidade x preço, com o
--          nome da trava da 0060 (a tela já traduz). Vale no banco sem ela;
--        • quem deu o desconto vem do LOGIN, nunca da tela;
--        • sem desconto, o motivo e o autor ficam vazios;
--        • na OS JÁ FATURADA (a correção da 0087/0099, que tem o motivo dela no
--          histórico), o desconto novo ganha um motivo que aponta pro histórico.
--   3. Um gatilho na OS: item com desconto maior que o próprio valor trava o
--      FATURAR (por `faturar_ordem`, por `marcar_ordem_faturada` ou por update
--      direto) até alguém corrigir o item. OS já faturada não é tocada.
--   4. As duas funções de item (0071) passam a gravar o motivo que o programa
--      manda. Mesma assinatura; o resto delas é igual.
--   5. A trava da 0060 é criada se faltava e o banco está limpo hoje. Se não
--      está, a migration LISTA quantos itens há (sem número de OS nem cliente)
--      e NÃO MUDA NADA. Pra ver um a um: `listar-itens-fora-da-regra.sql`.
--
-- POR QUE GATILHO, E NÃO `check ... not valid`. O `not valid` confere a linha
-- velha em QUALQUER update dela. Num banco com item fora da regra, juntar duas
-- peças ou ligar uma peça avulsa ao cadastro (que só mexem no `peca_id`)
-- passaria a falhar por causa de um desconto antigo. O gatilho só olha quem
-- mexe em quantidade, preço ou desconto.
--
-- ORDEM DE SUBIR: ANTES da versão do programa que manda o motivo (senão a OS
-- nova com desconto falha, porque a coluna não existe, e sobra uma OS vazia a
-- cada "Salvar"). Só acrescenta; sem
-- versao-minima-do-programa.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. As colunas
-- ---------------------------------------------------------------------------

alter table ordens_servico_itens add column if not exists desconto_motivo text;
alter table ordens_servico_itens add column if not exists desconto_por uuid;
alter table ordens_servico_itens add column if not exists desconto_por_nome text;

alter table ordens_servico_itens drop constraint if exists ordens_servico_itens_desconto_por_fkey;
alter table ordens_servico_itens add constraint ordens_servico_itens_desconto_por_fkey
  foreign key (desconto_por) references operadores (id) on delete set null;

alter table ordens_servico_itens drop constraint if exists ck_ordens_servico_itens_desconto_motivo;
alter table ordens_servico_itens add constraint ck_ordens_servico_itens_desconto_motivo
  check (desconto_motivo is null or length(desconto_motivo) between 3 and 200);

comment on column ordens_servico_itens.desconto_motivo is
  '#1323. Por que o desconto foi dado. Vazio sem desconto, e nos descontos de antes da 0107.';
comment on column ordens_servico_itens.desconto_por is
  '#1323. O login de quem deu (ou mudou) o desconto. Preenchido pelo gatilho; o que vier da tela é ignorado.';
comment on column ordens_servico_itens.desconto_por_nome is
  '#1323. O nome de quem deu o desconto, gravado na hora.';

-- ---------------------------------------------------------------------------
-- 2. O gatilho do item
-- ---------------------------------------------------------------------------

create or replace function ordens_servico_itens_regra_do_desconto()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_mudou boolean;
begin
  if tg_op = 'UPDATE' then
    -- As funções citam todas as colunas no `set`; se nada disto mudou de valor,
    -- o item antigo fica exatamente como está, mesmo fora da regra.
    v_mudou := (new.quantidade, new.preco_unitario, new.desconto)
               is distinct from (old.quantidade, old.preco_unitario, old.desconto);
  else
    v_mudou := true;
  end if;

  -- O limite: a mesma regra (e o mesmo nome) da 0060, pro banco que não tem a
  -- trava. O `greatest` é o de lá: preço negativo é da trava de preço.
  if v_mudou
     and (new.desconto < 0 or new.desconto > greatest(new.quantidade * new.preco_unitario, 0)) then
    raise exception using
      errcode    = 'check_violation',
      message    = 'new row for relation "ordens_servico_itens" violates check constraint "ck_ordens_servico_itens_desconto"',
      detail     = 'O desconto não pode ser negativo nem maior que quantidade x preço.',
      table      = 'ordens_servico_itens',
      constraint = 'ck_ordens_servico_itens_desconto';
  end if;

  new.desconto_motivo := nullif(btrim(new.desconto_motivo, E' \t\r\n'), '');

  -- Sem desconto não há motivo nem autor.
  if new.desconto is null or new.desconto <= 0 then
    new.desconto_motivo := null;
    new.desconto_por := null;
    new.desconto_por_nome := null;
    return new;
  end if;

  -- OS já faturada: a correção (0087/0099, só do gerente) tem o motivo dela no
  -- histórico. De quem não é gerente a frase seria falsa: não é escrita. Desconto
  -- que não mudou fica como está.
  if (tg_op = 'INSERT' and new.desconto_motivo is null)
     or (tg_op = 'UPDATE'
         and new.desconto is distinct from old.desconto
         and new.desconto_motivo is not distinct from old.desconto_motivo) then
    if exists (
      select 1 from ordens_servico o
       where o.id = new.ordem_servico_id and o.status = 'faturada'
         and operador_e_admin_da_loja(o.loja_id)
    ) then
      new.desconto_motivo := 'Correção depois de faturada (motivo no histórico da OS)';
    end if;
  end if;

  -- Quem deu: o login de quem criou ou mudou o desconto (ou o motivo dele). Se
  -- nenhum dos dois mudou, continua quem era, e não o que veio no pedido.
  if tg_op = 'INSERT'
     or new.desconto is distinct from old.desconto
     or new.desconto_motivo is distinct from old.desconto_motivo then
    select id, nome into new.desconto_por, new.desconto_por_nome
      from operadores where id = auth.uid();
  else
    new.desconto_por_nome := old.desconto_por_nome;
    -- Apagar um operador esvazia o `desconto_por` dele (on delete set null): é o
    -- próprio banco mexendo, e tem que passar (o nome fica). De quem está
    -- logado, o autor não se muda nem se apaga.
    if new.desconto_por is not null or current_user in ('authenticated', 'anon') then
      new.desconto_por := old.desconto_por;
    end if;
  end if;

  return new;
end;
$$;

comment on function ordens_servico_itens_regra_do_desconto() is
  '#1323 (0107). Gatilho do item da OS: recusa desconto negativo ou maior que a linha (nome da '
  'trava da 0060), grava quem deu pelo login e limpa motivo e autor quando não há desconto. Só '
  'dispara pra quem mexe em quantidade, preço, desconto, motivo ou autor.';

revoke all on function ordens_servico_itens_regra_do_desconto() from public, anon, authenticated;

-- O "1" e o "2" (0108) no nome são a ordem: o Postgres roda os gatilhos em
-- ordem alfabética, e a exigência do motivo vem depois desta.
drop trigger if exists trigger_desconto_1_regra on ordens_servico_itens;
create trigger trigger_desconto_1_regra
  before insert or update of quantidade, preco_unitario, desconto,
                             desconto_motivo, desconto_por, desconto_por_nome
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_regra_do_desconto();

-- ---------------------------------------------------------------------------
-- 3. O faturar
-- ---------------------------------------------------------------------------
-- Item a R$ 0,00 não é daqui: quem trava é a conferência `item_zerado` (0101),
-- que alguém pode liberar. Desconto maior que o item não se libera: corrige.

create or replace function ordens_servico_desconto_trava_faturar()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_descricao text;
begin
  if new.status = 'faturada' and old.status is distinct from 'faturada' then
    select descricao into v_descricao
      from ordens_servico_itens
     where ordem_servico_id = new.id
       and (desconto < 0 or desconto > greatest(quantidade * preco_unitario, 0))
     order by id
     limit 1;
    if found then
      raise exception 'O item "%" está com desconto maior que o valor dele. Abra a OS e corrija o item antes de faturar.', v_descricao;
    end if;
  end if;
  return new;
end;
$$;

comment on function ordens_servico_desconto_trava_faturar() is
  '#1323 (0107). Gatilho: a OS não vira faturada com item de desconto maior que o próprio valor '
  '(só existe em banco que não tinha a trava da 0060). OS já faturada não é tocada.';

revoke all on function ordens_servico_desconto_trava_faturar() from public, anon, authenticated;

drop trigger if exists trigger_desconto_trava_faturar on ordens_servico;
create trigger trigger_desconto_trava_faturar
  before update of status on ordens_servico
  for each row
  execute function ordens_servico_desconto_trava_faturar();

-- ---------------------------------------------------------------------------
-- 4. As duas funções de item (0071), agora com o motivo
-- ---------------------------------------------------------------------------
-- Iguais às da 0071, só com `desconto_motivo` a mais (marcado com #1323).
-- `create or replace` com a mesma assinatura: as permissões continuam.

create or replace function adicionar_itens_ordem(
  p_ordem uuid,
  p_itens jsonb,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem ordens_servico%rowtype;
  v_pecas ordens_servico_itens[];
  v_deposito uuid;
begin
  -- A trava (decisão 1 do cabeçalho).
  select * into v_ordem from ordens_servico where id = p_ordem for update;
  if not found then
    raise exception 'Esta ordem não foi encontrada (talvez tenha sido apagada em outro computador). Atualize a lista.';
  end if;

  -- OS faturada não aceita item: o pagamento já entrou no Caixa pelo total
  -- de antes. A tela esconde o botão, mas outro computador pode ter faturado
  -- com ela aberta; com a trava, a situação lida aqui é a de verdade.
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador): não dá mais pra acrescentar ou corrigir peça ou serviço nela. Atualize a OS.';
  end if;

  -- p_itens é lido uma vez só: o insert devolve as peças do cadastro que
  -- gravou (já com a quantidade como ficou na tabela), e é delas que sai o
  -- estoque. preco_unitario e desconto têm padrão 0 na tabela; item que não
  -- disser fica com o padrão, como num insert comum.
  with gravados as (
    insert into ordens_servico_itens
      (ordem_servico_id, tipo, peca_id, servico_id, tecnico_id, descricao,
       quantidade, preco_unitario, desconto, custo_unitario, desconto_motivo)  -- #1323
    select p_ordem, i.tipo, i.peca_id, i.servico_id, i.tecnico_id, i.descricao,
           i.quantidade, coalesce(i.preco_unitario, 0), coalesce(i.desconto, 0), i.custo_unitario,
           i.desconto_motivo  -- #1323
      from jsonb_populate_recordset(null::ordens_servico_itens, coalesce(p_itens, '[]'::jsonb)) i
    returning *
  )
  select array_agg(g order by g.id) into v_pecas
    from gravados g
   where g.tipo = 'peca' and g.peca_id is not null;

  -- Já é OS: as peças do cadastro saem do estoque agora, um movimento por
  -- item (como o programa sempre fez). Peça avulsa e serviço não mexem.
  if v_ordem.status not in ('orcamento', 'recusado') and v_pecas is not null then
    v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
    insert into estoque_movimentos
      (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
    select i.peca_id, v_deposito, 'saida', i.quantidade, 'uso_em_os',
           nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo),
           v_ordem.loja_id
      from unnest(v_pecas) i;
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = p_ordem;
end;
$$;

create or replace function editar_item_ordem(
  p_item uuid,
  p_patch jsonb,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem_id uuid;
  v_ordem ordens_servico%rowtype;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_dif record;
begin
  select ordem_servico_id into v_ordem_id from ordens_servico_itens where id = p_item;
  if v_ordem_id is not null then
    -- A trava (decisão 1 do cabeçalho).
    select * into v_ordem from ordens_servico where id = v_ordem_id for update;
  end if;
  if v_ordem_id is null or v_ordem.id is null then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  -- OS faturada não aceita item: o pagamento já entrou no Caixa pelo total
  -- de antes. A tela esconde o botão, mas outro computador pode ter faturado
  -- com ela aberta; com a trava, a situação lida aqui é a de verdade.
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador): não dá mais pra acrescentar ou corrigir peça ou serviço nela. Atualize a OS.';
  end if;

  -- Só agora, com a ordem presa, o item como está. O `for update` do item
  -- cobre também quem mexe nele sem passar por aqui (a versão anterior do
  -- programa): a conta parte sempre da última versão gravada.
  select * into v_original
    from ordens_servico_itens
   where id = p_item and ordem_servico_id = v_ordem_id
     for update;
  if not found then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  v_novo := jsonb_populate_record(v_original, coalesce(p_patch, '{}'::jsonb));

  -- O item vai antes do estoque (tudo na mesma transação de qualquer jeito).
  -- O `returning` traz o que ficou gravado (quantidade já com 2 casas), que
  -- é o que a conta do estoque usa.
  update ordens_servico_itens
     set tipo           = v_novo.tipo,
         peca_id        = v_novo.peca_id,
         servico_id     = v_novo.servico_id,
         tecnico_id     = v_novo.tecnico_id,
         descricao      = v_novo.descricao,
         quantidade     = v_novo.quantidade,
         preco_unitario = v_novo.preco_unitario,
         desconto       = v_novo.desconto,
         custo_unitario = v_novo.custo_unitario,
         desconto_motivo = v_novo.desconto_motivo  -- #1323
   where id = p_item
  returning * into v_novo;

  -- Já é OS: lança só a diferença, peça por peça (a mesma conta de
  -- diferencasDeEstoque em src/lib/ordensServico.ts). Mudou só o preço: nada.
  -- Saiu mais peça: "saida"/"uso_em_os". Voltou peça pra prateleira:
  -- "entrada"/"ajuste" (não existe "des-uso em OS").
  if v_ordem.status not in ('orcamento', 'recusado') then
    for v_dif in
      select d.peca_id, sum(d.quantidade) as diferenca
        from (
          select v_novo.peca_id as peca_id, v_novo.quantidade as quantidade
           where v_novo.tipo = 'peca' and v_novo.peca_id is not null
          union all
          select v_original.peca_id, -v_original.quantidade
           where v_original.tipo = 'peca' and v_original.peca_id is not null
        ) d
       group by d.peca_id
      having sum(d.quantidade) <> 0
       order by d.peca_id
    loop
      if v_deposito is null then
        v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
      end if;
      insert into estoque_movimentos
        (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
      values (
        v_dif.peca_id,
        v_deposito,
        case when v_dif.diferenca > 0 then 'saida' else 'entrada' end,
        abs(v_dif.diferenca),
        case when v_dif.diferenca > 0 then 'uso_em_os' else 'ajuste' end,
        nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo)
          || ' (correção de item)',
        v_ordem.loja_id
      );
    end loop;
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = v_ordem_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. A trava da 0060, onde faltava e dá
-- ---------------------------------------------------------------------------

do $$
declare
  v_fora bigint;
begin
  if exists (
    select 1 from pg_constraint
     where conrelid = 'ordens_servico_itens'::regclass
       and conname = 'ck_ordens_servico_itens_desconto'
  ) then
    return;
  end if;
  select count(*) into v_fora
    from ordens_servico_itens
   where desconto < 0 or desconto > greatest(quantidade * preco_unitario, 0);
  if v_fora > 0 then
    raise notice 'ck_ordens_servico_itens_desconto NÃO criada: % item(ns) antigo(s) fora da regra. Nada foi alterado; o gatilho segura os novos.', v_fora;
    return;
  end if;
  alter table ordens_servico_itens add constraint ck_ordens_servico_itens_desconto
    check (desconto >= 0 and desconto <= greatest(quantidade * preco_unitario, 0));
end;
$$;

insert into schema_versao (versao) values (107) on conflict do nothing;

-- O que aparece no SQL Editor depois do Run: quantos itens antigos estão fora
-- da regra, por situação da OS (nenhuma linha = banco limpo).
select o.status as situacao_da_os, count(*) as itens_com_desconto_maior_que_o_valor
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
 where i.desconto < 0 or i.desconto > greatest(i.quantidade * i.preco_unitario, 0)
 group by o.status
 order by o.status;


-- -------------------------------------------------------------------
-- 0108_desconto_so_com_motivo.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0108: desconto com motivo, e fila do desconto que veio sem
-- (Leva 9 · onda 0 · 0.8, #1323)
--
-- classe: ponte
-- compativel-com: 0.9.68
-- degradacao-no-anterior: a 0.9.68 não tem o campo do motivo; o desconto dela entra e vira pendência pro administrador da loja, com o login de quem deu
-- contrato-do-anterior: desconto-maior-com-motivo-velho, desconto-na-os-nova, desconto-em-item-novo, desconto-ao-editar, desconto-no-balcao
--
-- A REGRA. Item de OS, de orçamento ou de venda de balcão (decisão da dona,
-- 23/12/2026) com desconto maior que zero, gravado por alguém logado, tem motivo.
--
-- COMO O BANCO SABE QUEM NÃO TEM O CAMPO. O programa a partir da 0.9.69 manda
-- `desconto_motivo` em todo item com desconto, nem que seja texto vazio. O
-- anterior nem manda a chave, e ela chega nula. Então:
--   • texto em branco: é quem tem o campo e não preencheu. Recusa (SKDES);
--   • nulo: é quem não tem o campo. Entra, e nasce uma pendência em
--     `descontos_sem_motivo` com o autor tirado do login;
--   • motivo que já existia não se apaga: a versão antiga, ao editar o item, não
--     mexe nele (a função mantém a coluna), e apagar de propósito é recusado.
--   • mudou o desconto de um item que já tinha motivo, sem mandar o campo: o motivo
--     velho fica, e a pendência nasce do mesmo jeito (ele não explica o novo).
-- Pela API dá pra mandar nulo de propósito: entra na fila do mesmo jeito, com o
-- nome de quem mandou. Quando a 0.9.68 sair da janela suportada, uma migration
-- nova troca a fila pela recusa.
--
-- A PENDÊNCIA SE RESOLVE quando o item ganha motivo ou perde o desconto, ou por
-- `resolver_desconto_sem_motivo()` (administrador da loja), que serve também pra
-- OS já faturada, onde o item não muda mais.
--
-- O QUE FICA DE FORA, de propósito:
--   • OS já faturada, pelo gerente: a correção (0087/0099) tem o motivo dela no
--     histórico; o gatilho da 0107 escreve isso no item;
--   • o item que já estava gravado sem motivo: continua como está;
--   • quem não tem login (SQL Editor, dados de exemplo, chave de serviço).
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. A fila
-- ---------------------------------------------------------------------------

create table if not exists descontos_sem_motivo (
  item_id            uuid primary key references ordens_servico_itens (id) on delete cascade,
  ordem_servico_id   uuid not null references ordens_servico (id) on delete cascade,
  loja_id            uuid not null references lojas (id) on delete cascade,
  desconto           numeric(12, 2) not null,
  operador_id        uuid references operadores (id) on delete set null,
  operador_nome      text,
  criado_em          timestamptz not null default now(),
  motivo             text,
  resolvido_em       timestamptz,
  resolvido_por      uuid references operadores (id) on delete set null,
  resolvido_por_nome text
);

create index if not exists idx_descontos_sem_motivo_abertos
  on descontos_sem_motivo (loja_id, criado_em) where resolvido_em is null;

comment on table descontos_sem_motivo is
  '#1323 (0108). Desconto dado por um programa que não tem o campo do motivo: quem deu (o login), '
  'quanto e quando. Só o administrador da loja lê; quem grava é o gatilho do item.';

alter table descontos_sem_motivo enable row level security;

drop policy if exists "descontos_sem_motivo_leitura" on descontos_sem_motivo;
create policy "descontos_sem_motivo_leitura" on descontos_sem_motivo
  for select to authenticated
  using (operador_e_admin_da_loja(loja_id));

-- ---------------------------------------------------------------------------
-- 2. Quem tem o campo e não preencheu: recusa
-- ---------------------------------------------------------------------------

create or replace function ordens_servico_itens_exigir_motivo()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_em_branco boolean := new.desconto_motivo is not null
                         and btrim(new.desconto_motivo, E' \t\r\n') = '';
  v_apagou boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_apagou := old.desconto_motivo is not null and new.desconto_motivo is null;
  end if;
  if new.desconto > 0 and (v_em_branco or v_apagou) and auth.uid() is not null
     and not exists (
       select 1 from ordens_servico o
        where o.id = new.ordem_servico_id
          and o.status = 'faturada' and operador_e_admin_da_loja(o.loja_id)
     ) then
    raise exception 'Diga o motivo do desconto do item "%" (pelo menos 3 letras).', new.descricao
      using errcode = 'SKDES';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_itens_exigir_motivo() is
  '#1323 (0108). Gatilho do item da OS: motivo em branco num desconto, ou motivo apagado, é recusado '
  '(SKDES). Nulo é o programa que não tem o campo: vira pendência (descontos_sem_motivo).';

revoke all on function ordens_servico_itens_exigir_motivo() from public, anon, authenticated;

-- O "0" no nome: antes do trigger_desconto_1_regra (0107), que troca o texto em
-- branco por nulo e apagaria a diferença entre os dois programas.
drop trigger if exists trigger_desconto_2_motivo on ordens_servico_itens;
drop trigger if exists trigger_desconto_0_motivo on ordens_servico_itens;
create trigger trigger_desconto_0_motivo
  before insert or update of quantidade, preco_unitario, desconto, desconto_motivo,
                             ordem_servico_id
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_exigir_motivo();

-- ---------------------------------------------------------------------------
-- 3. Quem não tem o campo: entra, e a pendência nasce
-- ---------------------------------------------------------------------------
-- Depois de gravar (o item já existe e a 0107 já pôs o autor). security definer:
-- ninguém escreve na fila pela API.

create or replace function ordens_servico_itens_desconto_pendente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_motivo_velho boolean := false;
begin
  if auth.uid() is null then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    v_motivo_velho := new.desconto is distinct from old.desconto
      and new.desconto_motivo is not distinct from old.desconto_motivo
      and current_setting('sakura.item_sem_campo_de_motivo', true) = new.id::text;
  end if;

  if new.desconto > 0 and (new.desconto_motivo is null or v_motivo_velho) then
    -- Item antigo em que só mudou outra coisa não é desconto novo.
    if tg_op = 'UPDATE' then
      if (new.desconto, new.ordem_servico_id) is not distinct from (old.desconto, old.ordem_servico_id) then
        return null;
      end if;
    end if;
    insert into descontos_sem_motivo
      (item_id, ordem_servico_id, loja_id, desconto, operador_id, operador_nome)
    select new.id, o.id, o.loja_id, new.desconto, op.id, op.nome
      from ordens_servico o
      left join operadores op on op.id = auth.uid()
     where o.id = new.ordem_servico_id
    on conflict (item_id) do update
      set ordem_servico_id = excluded.ordem_servico_id, loja_id = excluded.loja_id,
          desconto = excluded.desconto,
          operador_id = excluded.operador_id, operador_nome = excluded.operador_nome,
          criado_em = now(), motivo = null,
          resolvido_em = null, resolvido_por = null, resolvido_por_nome = null;
  -- Editar outra coisa do item não resolve nada: só motivo novo ou desconto novo.
  elsif tg_op = 'UPDATE'
        and (new.desconto, new.desconto_motivo) is distinct from (old.desconto, old.desconto_motivo) then
    update descontos_sem_motivo d
       set motivo = new.desconto_motivo, resolvido_em = now(), resolvido_por = auth.uid(),
           resolvido_por_nome = (select nome from operadores where id = auth.uid())
     where d.item_id = new.id and d.resolvido_em is null;
  end if;
  return null;
end;
$$;

revoke all on function ordens_servico_itens_desconto_pendente() from public, anon, authenticated;

drop trigger if exists trigger_desconto_pendente on ordens_servico_itens;
create trigger trigger_desconto_pendente
  after insert or update of desconto, desconto_motivo, ordem_servico_id
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_desconto_pendente();

-- A da 0107, com uma linha a mais (marcada "0108"). Mesma assinatura: as
-- permissões continuam.
create or replace function editar_item_ordem(
  p_item uuid,
  p_patch jsonb,
  p_operador uuid
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ordem_id uuid;
  v_ordem ordens_servico%rowtype;
  v_original ordens_servico_itens%rowtype;
  v_novo ordens_servico_itens%rowtype;
  v_deposito uuid;
  v_dif record;
begin
  select ordem_servico_id into v_ordem_id from ordens_servico_itens where id = p_item;
  if v_ordem_id is not null then
    -- A trava (decisão 1 do cabeçalho).
    select * into v_ordem from ordens_servico where id = v_ordem_id for update;
  end if;
  if v_ordem_id is null or v_ordem.id is null then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  -- OS faturada não aceita item: o pagamento já entrou no Caixa pelo total
  -- de antes. A tela esconde o botão, mas outro computador pode ter faturado
  -- com ela aberta; com a trava, a situação lida aqui é a de verdade.
  if v_ordem.status = 'faturada' then
    raise exception 'Esta OS já foi faturada (talvez em outro computador): não dá mais pra acrescentar ou corrigir peça ou serviço nela. Atualize a OS.';
  end if;

  -- Só agora, com a ordem presa, o item como está. O `for update` do item
  -- cobre também quem mexe nele sem passar por aqui (a versão anterior do
  -- programa): a conta parte sempre da última versão gravada.
  select * into v_original
    from ordens_servico_itens
   where id = p_item and ordem_servico_id = v_ordem_id
     for update;
  if not found then
    raise exception 'Este item não foi encontrado (talvez tenha sido apagado em outro computador). Atualize a OS.';
  end if;

  v_novo := jsonb_populate_record(v_original, coalesce(p_patch, '{}'::jsonb));
  -- 0108: este programa nem mandou o campo do motivo. O gatilho do item precisa
  -- saber, porque o motivo que já estava lá não é o deste desconto.
  perform set_config('sakura.item_sem_campo_de_motivo',
                     case when coalesce(p_patch, '{}'::jsonb) ? 'desconto_motivo' then '' else p_item::text end, true);

  -- O item vai antes do estoque (tudo na mesma transação de qualquer jeito).
  -- O `returning` traz o que ficou gravado (quantidade já com 2 casas), que
  -- é o que a conta do estoque usa.
  update ordens_servico_itens
     set tipo           = v_novo.tipo,
         peca_id        = v_novo.peca_id,
         servico_id     = v_novo.servico_id,
         tecnico_id     = v_novo.tecnico_id,
         descricao      = v_novo.descricao,
         quantidade     = v_novo.quantidade,
         preco_unitario = v_novo.preco_unitario,
         desconto       = v_novo.desconto,
         custo_unitario = v_novo.custo_unitario,
         desconto_motivo = v_novo.desconto_motivo  -- #1323
   where id = p_item
  returning * into v_novo;

  -- Já é OS: lança só a diferença, peça por peça (a mesma conta de
  -- diferencasDeEstoque em src/lib/ordensServico.ts). Mudou só o preço: nada.
  -- Saiu mais peça: "saida"/"uso_em_os". Voltou peça pra prateleira:
  -- "entrada"/"ajuste" (não existe "des-uso em OS").
  if v_ordem.status not in ('orcamento', 'recusado') then
    for v_dif in
      select d.peca_id, sum(d.quantidade) as diferenca
        from (
          select v_novo.peca_id as peca_id, v_novo.quantidade as quantidade
           where v_novo.tipo = 'peca' and v_novo.peca_id is not null
          union all
          select v_original.peca_id, -v_original.quantidade
           where v_original.tipo = 'peca' and v_original.peca_id is not null
        ) d
       group by d.peca_id
      having sum(d.quantidade) <> 0
       order by d.peca_id
    loop
      if v_deposito is null then
        v_deposito := deposito_padrao_da_loja(v_ordem.loja_id);
      end if;
      insert into estoque_movimentos
        (peca_id, deposito_id, tipo, quantidade, motivo, referencia, loja_id)
      values (
        v_dif.peca_id,
        v_deposito,
        case when v_dif.diferenca > 0 then 'saida' else 'entrada' end,
        abs(v_dif.diferenca),
        case when v_dif.diferenca > 0 then 'uso_em_os' else 'ajuste' end,
        nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo)
          || ' (correção de item)',
        v_ordem.loja_id
      );
    end loop;
  end if;

  update ordens_servico set atualizado_por_id = p_operador where id = v_ordem_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Resolver pela fila (o item não muda, nem o autor do desconto)
-- ---------------------------------------------------------------------------

create or replace function resolver_desconto_sem_motivo(p_item uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
begin
  if length(v_motivo) not between 3 and 200 then
    raise exception 'O motivo do desconto precisa ter de 3 a 200 letras.' using errcode = 'SKDES';
  end if;
  update descontos_sem_motivo d
     set motivo = v_motivo, resolvido_em = now(), resolvido_por = auth.uid(),
         resolvido_por_nome = (select nome from operadores where id = auth.uid())
   where d.item_id = p_item and d.resolvido_em is null
     and operador_e_admin_da_loja(d.loja_id);
  if not found then
    raise exception 'Este desconto não está na fila, ou você não administra a loja dele.'
      using errcode = '42501';
  end if;
end;
$$;

comment on function resolver_desconto_sem_motivo(uuid, text) is
  '#1323 (0108). O administrador da loja diz o motivo de um desconto da fila, inclusive em OS já '
  'faturada. O item e o autor do desconto não mudam.';

revoke all on function resolver_desconto_sem_motivo(uuid, text) from public, anon;
grant execute on function resolver_desconto_sem_motivo(uuid, text) to authenticated;

insert into schema_versao (versao) values (108) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0109_excluir_loja_so_dono.sql
-- -------------------------------------------------------------------

-- Migration 0109: só o dono da empresa exclui loja, e a recusa não apaga nada
-- (Leva 9, #1418)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: o administrador que não é o dono recebe a recusa no primeiro passo do "excluir loja" e nada é apagado; o dono segue igual
-- contrato-do-anterior: excluir-loja-recusa-antes-de-apagar
--
-- O PROBLEMA. Excluir loja só pedia ser administrador dela (0031), e os vínculos
-- de todos (inclusive o do dono) saíam junto em cascata. Inativar não muda.
--
-- POR QUE A POLICY SOZINHA NÃO BASTA. O programa até a 0.9.69 apaga, um pedido
-- por tabela, os depósitos e mais 12 tabelas de configuração ANTES da loja, e a
-- policy recusa a loja calada (zero linhas). Quem não é o dono ficaria sem a
-- configuração da loja. Por isso `depositos`, o PRIMEIRO pedido, recusa com erro:
-- o programa velho para ali e nada se perde.
--
-- Sem `versao-minima-do-programa`: o programa velho do dono segue igual.
--
-- Idempotente: seguro rodar de novo.

-- 1. O dono logado, ativo e com crachá válido.
create or replace function operador_e_dono()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
     where id = auth.uid()
       and dono = true
       and ativo = true
       and sessao_do_operador_vale(sessoes_validas_desde)
  );
$$;

comment on function operador_e_dono() is
  'Leva 9 (0109, #1418). Verdadeiro se quem está logado é o dono da empresa, ativo e com crachá válido.';

revoke all on function operador_e_dono() from public, anon;
grant execute on function operador_e_dono() to authenticated;

-- 2. Excluir loja: o dono, ligado a ela.
drop policy if exists "lojas_exclusao_admins" on lojas;
drop policy if exists "lojas_exclusao_dono" on lojas;
create policy "lojas_exclusao_dono" on lojas
  for delete to authenticated
  using ((select operador_e_dono()) and operador_e_admin_da_loja(id));

-- 3. Depósito: pela API só o dono apaga. O programa não tem botão de excluir
-- depósito (só inativar); o único pedido desses é o começo de "excluir loja".
-- Por COMANDO, e não por linha: vale também na loja que já não tem depósito, onde
-- nenhuma linha seria tocada e o programa velho seguiria apagando o resto.
create or replace function depositos_so_o_dono_apaga()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- SQL direto (suporte, scripts de limpeza) fica de fora.
  if current_user in ('authenticated', 'anon') and not operador_e_dono() then
    raise exception 'Só o dono da empresa exclui uma loja. Se ela não vai mais ser usada, deixe-a inativa.'
      using errcode = 'insufficient_privilege',
            hint = 'excluir_loja_so_dono';
  end if;
  return null;
end;
$$;

comment on function depositos_so_o_dono_apaga() is
  'Leva 9 (0109, #1418). Gatilho: pela API só o dono apaga depósito; barra o programa velho no '
  'primeiro passo do "excluir loja", antes de ele apagar a configuração.';

revoke all on function depositos_so_o_dono_apaga() from public, anon, authenticated;

drop trigger if exists trigger_depositos_so_o_dono_apaga on depositos;
create trigger trigger_depositos_so_o_dono_apaga
  before delete on depositos
  for each statement
  execute function depositos_so_o_dono_apaga();

-- 4. O programa novo exclui por aqui: tudo ou nada, numa transação só. Antes, a
-- loja com OS ficava sem a configuração e a exclusão era recusada no fim.
-- SECURITY INVOKER de propósito: cada delete continua passando pela RLS.
-- Tabela nova de configuração por loja entra aqui (o teste
-- src/lib/lojas.tabelasDaLoja.test.ts lê esta função).
drop function if exists excluir_loja(uuid);
create function excluir_loja(p_loja_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_apagadas int;
begin
  if not (operador_e_dono() and operador_e_admin_da_loja(p_loja_id)) then
    raise exception 'Só o dono da empresa exclui uma loja, e só uma loja em que ele está. Se ela não vai mais ser usada, deixe-a inativa.'
      using errcode = 'insufficient_privilege',
            hint = 'excluir_loja_so_dono';
  end if;

  delete from depositos where loja_id = p_loja_id;
  delete from configuracoes_garantia where loja_id = p_loja_id;
  delete from configuracoes_fiscais_loja where loja_id = p_loja_id;
  delete from configuracoes_painel_inicio where loja_id = p_loja_id;
  delete from configuracoes_juros_parcelas where loja_id = p_loja_id;
  delete from configuracoes_pix where loja_id = p_loja_id;
  delete from configuracoes_avaliacao where loja_id = p_loja_id;
  delete from configuracoes_whatsapp where loja_id = p_loja_id;
  delete from configuracoes_contabilidade where loja_id = p_loja_id;
  delete from configuracoes_taxas_maquininha where loja_id = p_loja_id;
  delete from configuracoes_atendimento where loja_id = p_loja_id;
  delete from saldos_informados where loja_id = p_loja_id;
  delete from ativacao_fiscal_passos where loja_id = p_loja_id;

  delete from lojas where id = p_loja_id;
  get diagnostics v_apagadas = row_count;
  if v_apagadas = 0 then
    raise exception 'A loja não foi excluída. Atualize a tela e confira.';
  end if;
end;
$$;

comment on function excluir_loja(uuid) is
  'Leva 9 (0109, #1418). Exclui a loja vazia e a configuração dela numa transação só. Só o dono '
  'ligado à loja; loja com movimento é recusada pela chave estrangeira (23503) sem perder nada.';

revoke all on function excluir_loja(uuid) from public, anon;
grant execute on function excluir_loja(uuid) to authenticated;

insert into schema_versao (versao) values (109) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0110_notas_e_configuracoes_so_com_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0110: arquivos de nota só com o módulo, configurações da loja só
-- gravadas pelo administrador dela.
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: quem não é administrador recebe a recusa no botão "Já cadastrei" do Início; emitir a nota não depende disso
-- contrato-do-anterior: nota-gravada-por-quem-tem-os, aliquota-recusa-com-erro
--
-- Achados da auditoria de segurança de dez/2026 (issues #1364 e #1365).
--
-- O QUE ESTA MIGRATION FAZ:
--   1. O bucket `notas-fiscais` (XML e PDF das notas) deixa de aceitar "qualquer
--      logado" (0023). Agora exige o módulo de Notas Fiscais ou de Ordens de
--      Serviço (os dois que usam nota no programa) e, pra ler, mudar e apagar,
--      que o arquivo seja de uma loja do operador. O caminho que o programa
--      grava (`tipo/AAAA-MM/uuid-nome.xml`) NÃO tem a loja dentro, então a loja
--      vem da linha de `notas_fiscais_arquivos` que aponta pra ele; o arquivinho
--      de valores (`...valores.json`) segue o XML.
--   2. A tabela `notas_fiscais_arquivos` (0032) passa a exigir o mesmo módulo.
--   3. As tabelas `configuracoes_*` (fiscais, garantia, juros, painel do Início,
--      WhatsApp, avaliação, contabilidade e atendimento) separam leitura (quem
--      tem acesso à loja, como hoje) de escrita (só o admin da loja), como o
--      Pix (0081) e a taxa da maquininha (0089) já faziam.
--   4. `confirmar_competencia_fiscal()`: o único jeito de um operador que NÃO é
--      admin gravar na configuração fiscal. É o "confirmei a alíquota do mês",
--      que o programa grava ao autorizar uma NFS-e e no botão do Início; sem
--      esta função, a trava do item 3 quebraria isso.
--
-- Arquivo órfão (subiu, e a linha de `notas_fiscais_arquivos` não gravou): fica
-- visível e apagável por quem tem o módulo, porque o Postgres exige que a
-- policy de LEITURA também deixe ver a linha pra um DELETE achá-la, e o programa
-- apaga o órfão logo depois da falha. O nome é um UUID sorteado; sem linha, não
-- há loja a que ele pertença.
--
-- Residual declarado: o arquivo novo ainda não tem linha (o programa sobe
-- ANTES de gravar), então o INSERT no bucket não tem como saber a loja dele;
-- quem tem o módulo sobe arquivo solto, e o órfão é visível a quem tem o módulo
-- em qualquer loja da empresa.
--
-- Programa antigo com o banco novo (por isso NÃO há versao-minima-do-programa):
-- a única escrita de operador comum que passa a ser recusada é o "confirmei o
-- mês", e ela dá erro (42501), não some calada; nada é apagado.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. Funções de apoio
-- ===================================================================

create or replace function operador_pode_usar_notas()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select (select operador_tem_permissao('notas_fiscais'))
      or (select operador_tem_permissao('ordens_servico'));
$$;

comment on function operador_pode_usar_notas() is
  '#1364. Verdadeiro se o operador logado é ativo e tem o módulo Notas Fiscais ou Ordens de Serviço (admin ativo passa).';

revoke all on function operador_pode_usar_notas() from public, anon;
grant execute on function operador_pode_usar_notas() to authenticated;

-- De que loja é este arquivo do bucket? A linha do XML (ou, pro arquivinho de
-- valores, a linha do XML a que ele pertence) diz. `null` = nenhuma linha
-- aponta pra ele (arquivo órfão: subiu e a linha não gravou).
create or replace function nota_fiscal_arquivo_da_loja(p_nome text)
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select a.loja_id
    from notas_fiscais_arquivos a
   where a.storage_path = p_nome
      or regexp_replace(a.storage_path, '\.xml$', '', 'i') || '.valores.json' = p_nome
   limit 1;
$$;

-- Pode MEXER (ler, trocar, apagar)? Arquivo de uma loja do operador; ou órfão
-- quando `p_orfao_ok` (ver o aviso do cabeçalho).
create or replace function operador_acessa_arquivo_de_nota(p_nome text, p_orfao_ok boolean)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_loja uuid := nota_fiscal_arquivo_da_loja(p_nome);
begin
  if v_loja is null then
    return p_orfao_ok;
  end if;
  return operador_tem_acesso_loja(v_loja);
end;
$$;

comment on function operador_acessa_arquivo_de_nota(text, boolean) is
  '#1364. Verdadeiro se o arquivo do bucket notas-fiscais é de uma loja do operador (a loja vem da linha de notas_fiscais_arquivos). Sem linha: só se p_orfao_ok.';

revoke all on function nota_fiscal_arquivo_da_loja(text) from public, anon, authenticated;
revoke all on function operador_acessa_arquivo_de_nota(text, boolean) from public, anon;
grant execute on function operador_acessa_arquivo_de_nota(text, boolean) to authenticated;

-- Como a loja do arquivo vem da linha, uma linha de outra loja apontando pro
-- mesmo caminho "tomaria" o arquivo. Esta função diz se o caminho (ou o
-- arquivinho de valores dele) já é de uma nota de OUTRA loja.
create or replace function caminho_de_nota_de_outra_loja(p_caminho text, p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from notas_fiscais_arquivos a,
           lateral (select regexp_replace(a.storage_path, '\.xml$', '', 'i') || '.valores.json' as dele,
                           regexp_replace(p_caminho, '\.xml$', '', 'i') || '.valores.json' as novo) v
     where a.loja_id is distinct from p_loja_id
       and (a.storage_path = p_caminho or v.dele = p_caminho or v.dele = v.novo)
  );
$$;

revoke all on function caminho_de_nota_de_outra_loja(text, uuid) from public, anon;
grant execute on function caminho_de_nota_de_outra_loja(text, uuid) to authenticated;

-- ===================================================================
-- 2. O bucket
-- ===================================================================

drop policy if exists "notas_fiscais_storage_acesso_autenticados" on storage.objects;

drop policy if exists "notas_fiscais_storage_leitura" on storage.objects;
create policy "notas_fiscais_storage_leitura" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  );

drop policy if exists "notas_fiscais_storage_insercao" on storage.objects;
create policy "notas_fiscais_storage_insercao" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and (select operador_ativo_com_loja())
    -- o arquivo novo ainda não tem linha; o arquivinho de valores já tem a do
    -- XML, e aí só a loja dela planta
    and operador_acessa_arquivo_de_nota(name, true)
  );

drop policy if exists "notas_fiscais_storage_alteracao" on storage.objects;
create policy "notas_fiscais_storage_alteracao" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  )
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  );

drop policy if exists "notas_fiscais_storage_exclusao" on storage.objects;
create policy "notas_fiscais_storage_exclusao" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  );

-- ===================================================================
-- 3. A tabela de arquivos de nota
-- ===================================================================

drop policy if exists "notas_fiscais_arquivos_acesso_por_loja" on notas_fiscais_arquivos;

drop policy if exists "notas_fiscais_arquivos_leitura" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_leitura" on notas_fiscais_arquivos
  for select to authenticated
  using (operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas()));

drop policy if exists "notas_fiscais_arquivos_insercao" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_insercao" on notas_fiscais_arquivos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas())
    and not caminho_de_nota_de_outra_loja(storage_path, loja_id)
  );

drop policy if exists "notas_fiscais_arquivos_alteracao" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_alteracao" on notas_fiscais_arquivos
  for update to authenticated
  using (operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas()))
  with check (
    operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas())
    and not caminho_de_nota_de_outra_loja(storage_path, loja_id)
  );

drop policy if exists "notas_fiscais_arquivos_exclusao" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_exclusao" on notas_fiscais_arquivos
  for delete to authenticated
  using (operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas()));

-- ===================================================================
-- 4. As configurações da loja: todo mundo da loja lê, só o admin da loja grava
-- ===================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'configuracoes_fiscais_loja', 'configuracoes_garantia', 'configuracoes_juros_parcelas',
    'configuracoes_painel_inicio', 'configuracoes_whatsapp', 'configuracoes_avaliacao',
    'configuracoes_contabilidade', 'configuracoes_atendimento'
  ] loop
    execute format('drop policy if exists %I on %I', t || '_acesso_por_loja', t);

    execute format('drop policy if exists %I on %I', t || '_leitura', t);
    execute format(
      'create policy %I on %I for select to authenticated using (operador_tem_acesso_loja(loja_id))',
      t || '_leitura', t);

    execute format('drop policy if exists %I on %I', t || '_insercao', t);
    execute format(
      'create policy %I on %I for insert to authenticated with check (operador_e_admin_da_loja(loja_id))',
      t || '_insercao', t);

    execute format('drop policy if exists %I on %I', t || '_alteracao', t);
    execute format(
      'create policy %I on %I for update to authenticated using (operador_e_admin_da_loja(loja_id)) with check (operador_e_admin_da_loja(loja_id))',
      t || '_alteracao', t);

    execute format('drop policy if exists %I on %I', t || '_exclusao', t);
    execute format(
      'create policy %I on %I for delete to authenticated using (operador_e_admin_da_loja(loja_id))',
      t || '_exclusao', t);
  end loop;
end
$$;

-- ===================================================================
-- 5. "Confirmei a alíquota do mês": o que o operador comum ainda grava
-- ===================================================================

-- O programa manda o mês do relógio da loja; o banco está em UTC. Compara com o
-- fuso mais adiantado do Brasil (Noronha, UTC-2): nenhuma loja é recusada na
-- virada do mês.
create or replace function competencia_ja_comecou(p_competencia date, p_agora timestamptz)
returns boolean
language sql
set search_path = public
stable
as $$
  select date_trunc('month', p_competencia)::date
      <= date_trunc('month', timezone('America/Noronha', p_agora))::date;
$$;

revoke all on function competencia_ja_comecou(date, timestamptz) from public, anon, authenticated;

create or replace function confirmar_competencia_fiscal(p_loja_id uuid, p_campo text, p_competencia date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (select operador_ativo_com_loja()) or not operador_tem_acesso_loja(p_loja_id) then
    raise exception 'Sem acesso a esta loja.' using errcode = '42501';
  end if;
  if p_campo is null or p_campo not in ('competencia_aliquota_confirmada', 'competencia_tributos_confirmada') then
    raise exception 'Campo não permitido: %', p_campo using errcode = '22023';
  end if;

  -- Mês que não começou calaria o aviso antes da hora.
  if p_competencia is null or not competencia_ja_comecou(p_competencia, now()) then
    raise exception 'Só dá pra confirmar o mês atual (confira a data deste computador).' using errcode = '22023';
  end if;

  if p_campo = 'competencia_aliquota_confirmada' then
    insert into configuracoes_fiscais_loja (loja_id, competencia_aliquota_confirmada, atualizado_em)
    values (p_loja_id, p_competencia, now())
    on conflict (loja_id) do update
      set competencia_aliquota_confirmada = excluded.competencia_aliquota_confirmada,
          atualizado_em = now();
  else
    insert into configuracoes_fiscais_loja (loja_id, competencia_tributos_confirmada, atualizado_em)
    values (p_loja_id, p_competencia, now())
    on conflict (loja_id) do update
      set competencia_tributos_confirmada = excluded.competencia_tributos_confirmada,
          atualizado_em = now();
  end if;
end;
$$;

comment on function confirmar_competencia_fiscal(uuid, text, date) is
  '#1365. Grava só "o mês da alíquota/dos tributos já foi confirmado" na configuração fiscal da loja, pra qualquer operador ativo da loja (autorizar uma NFS-e e o botão do Início). O resto da configuração fiscal é só do admin da loja.';

revoke all on function confirmar_competencia_fiscal(uuid, text, date) from public, anon;
grant execute on function confirmar_competencia_fiscal(uuid, text, date) to authenticated;

insert into schema_versao (versao) values (110) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0111_fecha_funcoes_de_gatilho.sql
-- -------------------------------------------------------------------

-- Migration 0111: higiene da #1396 nas funções security definer.
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: só funções de gatilho, que ninguém chama
-- contrato-do-anterior: os-nova
--
-- Sobravam 8 com EXECUTE pra quem não fez login. Só as 2 DE GATILHO são
-- fechadas aqui: ninguém as chama pela mão, e o gatilho não confere EXECUTE
-- na hora de disparar.
--
-- As outras 6 (operador_atual_e_admin, operador_atual_e_admin_de_alguma_loja,
-- operador_tem_acesso_loja, operador_e_admin_da_loja, operador_administra,
-- operador_tem_permissao) FICAM abertas de propósito: policies `to public`
-- chamam essas funções, e revogar de anon trocaria "zero linhas" por erro
-- 42501 nas leituras sem login, sem ganho (sem login elas respondem false).
-- A lista e a prova estão em scripts/testar-funcoes-definer-fechadas.sql.

revoke all on function public.sincroniza_funcionario_operador() from public, anon, authenticated;
revoke all on function public.registrar_auditoria() from public, anon, authenticated;
grant execute on function public.sincroniza_funcionario_operador() to service_role;
grant execute on function public.registrar_auditoria() to service_role;

insert into schema_versao (versao) values (111) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0112_vinculo_de_loja_protegido.sql
-- -------------------------------------------------------------------

-- Migration 0112: quem tira o vínculo de quem em `operador_lojas` (#1395, parte 2)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: só o dono tira o vínculo de um administrador; a tela mostra o erro que já tinha
-- contrato-do-anterior: vinculo-do-balconista
--
-- Até aqui bastava ser admin da loja pra apagar QUALQUER vínculo dela: o do dono,
-- o de outro admin, ou o próprio quando era o único (a loja ficava sem ninguém e
-- qualquer admin de outra loja se ligava a ela). Agora, pela conta de API:
--   • o vínculo de um administrador (o dono é sempre um) só o dono apaga;
--   • o próprio vínculo de admin só sai se a loja ficar com outro admin ativo;
--   • o resto continua: o admin da loja tira quem não é admin, mesmo que a
--     pessoa também esteja em outra loja. Exigir `operador_administra` aqui
--     tiraria essa função.
--   • UPDATE deixa de existir: o programa só insere e apaga.
-- A cascata de excluir operador ou loja, o SQL direto e a função de serviço não
-- passam por policy. O INSERT fica como estava (só soma lojas ao alvo).
-- Programa antigo com este banco: ele confere quantas linhas apagou e dá erro.
--
-- Idempotente: seguro rodar de novo.

-- `security definer` pra olhar os outros vínculos da loja sem cair na RLS.
-- `operador_e_admin_da_loja` já recusa inativo e crachá velho.
create or replace function operador_pode_tirar_vinculo(p_operador_id uuid, p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_e_admin_da_loja(p_loja_id)
     and case
       when p_operador_id = auth.uid() then exists (
         select 1
           from operador_lojas ol
           join operadores o on o.id = ol.operador_id
          where ol.loja_id = p_loja_id
            and ol.operador_id <> p_operador_id
            and o.admin = true and o.ativo = true
       )
       else exists (select 1 from operadores c where c.id = auth.uid() and c.dono)
         or exists (select 1 from operadores t where t.id = p_operador_id and not t.admin)
     end;
$$;

comment on function operador_pode_tirar_vinculo(uuid, uuid) is
  '0112 (#1395). Pode apagar este vínculo? Admin ativo da loja; vínculo de outro admin só o '
  'dono; o próprio só se a loja ficar com outro admin ativo.';

-- O revoke de `public` sozinho não basta: no Supabase o anon ganha EXECUTE direto (#1396).
revoke all on function operador_pode_tirar_vinculo(uuid, uuid) from public, anon;
grant execute on function operador_pode_tirar_vinculo(uuid, uuid) to authenticated;

drop policy if exists "operador_lojas_atualizacao" on operador_lojas;

drop policy if exists "operador_lojas_exclusao" on operador_lojas;
create policy "operador_lojas_exclusao" on operador_lojas
  for delete to authenticated
  using (operador_pode_tirar_vinculo(operador_id, loja_id));

insert into schema_versao (versao) values (112) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0113_faturar_so_com_a_permissao.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0113: faturar e receber só com a permissão "Faturar e receber"
-- (Leva 9 · onda 0 · 0.6, #1321)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: quem está sem "Faturar e receber" vê o botão e recebe a frase do banco; quem tem a permissão fatura igual
-- contrato-do-anterior: faturar-os, venda-de-balcao, orcamento-aprovado
--
-- NUMERAÇÃO. Provisória: pega o próximo número livre na hora do merge (decisão
-- da dona, 11/12/2026).
--
-- PRÉ-VOO. Quem tem a permissão não sente nada, em versão nenhuma. O risco é
-- alguém que fatura todo dia e está SEM ela: o balcão dele pararia. Por isso a
-- migration confere antes de apertar: se algum operador ativo faturou, ou gravou
-- venda de balcão, nos últimos 30 dias e está sem "Faturar e receber", ela PARA no
-- ensaio, com quantos são (sem nome: o registro da rodada é público), e nada é
-- aplicado. Só na primeira vez; depois de aplicada, rodar de novo não confere.
--
-- DEPENDE DO BACKFILL DA 0105, que deu `os_faturar` a quem já tinha Ordens de
-- Serviço, Contas a Receber ou Caixa. Quem foi cadastrado DEPOIS dela só tem a
-- permissão se alguém marcou a caixinha: a migration CONTA quantos estão sem (o
-- aviso no fim) e não muda ninguém, porque pode ter sido desmarcada de propósito.
--
-- A REGRA. Quem não tem `os_faturar` não fatura a OS nem lança no Caixa ou em
-- Contas a Receber pela OS, nem pela API:
--   • um gatilho em `ordens_servico`: virar `faturada` exige a permissão. Vale
--     pras duas funções de faturar (`marcar_ordem_faturada`, 0086, que ainda
--     existe pro programa antigo, e `faturar_ordem`, 0106) e pro `update` direto:
--     por morar na tabela, nenhuma delas vira porta dos fundos. Administrador
--     passa; operador inativo não. Só vale pra conta de API (`authenticated`):
--     SQL direto e chave de serviço ficam de fora;
--   • VENDA DE BALCÃO: aprovar o orçamento de balcão, ou gravar a venda direto,
--     também exige. A venda baixa o estoque e só termina cobrando; sem isso
--     sobraria uma venda com a peça fora da prateleira e sem cobrança. Guardar
--     orçamento de balcão e aprovar orçamento de OS seguem como estão;
--   • as portas da OS no Caixa e em Contas a Receber (0075) e as da taxa do
--     cartão (0099) passam a exigir o módulo Ordens de Serviço E `os_faturar`. As
--     duas, e não só a permissão: a 0105 a deu também a quem só tem Caixa, que
--     sem isso ganharia a porta de Contas a Receber, que nunca teve. Quem tem o
--     módulo Caixa ou Contas a Receber continua igual.
--
-- Idempotente: seguro rodar de novo.

do $$
declare
  v_parariam integer;
begin
  if exists (select 1 from pg_trigger
              where tgrelid = 'ordens_servico'::regclass
                and tgname = 'trigger_ordens_servico_exigir_os_faturar') then
    return;
  end if;
  select count(*) into v_parariam
    from operadores o
   where o.ativo and not o.admin
     and 'ordens_servico' = any (o.permissoes)
     and not ('os_faturar' = any (o.permissoes_finas) or 'os_faturar' = any (o.permissoes))
     and exists (
       select 1 from auditoria a
        where a.tabela = 'ordens_servico' and a.operador_id = o.id
          and a.criado_em > now() - interval '30 days'
          and (
            (a.dados_depois->>'status' = 'faturada'
              and a.dados_antes->>'status' is distinct from 'faturada')
            or (a.dados_depois->>'tipo' = 'venda_balcao'
              and a.dados_depois->>'status' in ('em_andamento', 'concluida')
              and coalesce(a.dados_antes->>'status', 'orcamento') in ('orcamento', 'recusado'))
          )
          -- Alguém tirou a permissão dele DEPOIS: foi de propósito, não para nada.
          and not exists (
            select 1 from auditoria t
             where t.tabela = 'operadores' and t.registro_id = o.id and t.criado_em > a.criado_em
               and ((t.dados_antes->'permissoes_finas') ? 'os_faturar' or (t.dados_antes->'permissoes') ? 'os_faturar')
               and not (coalesce((t.dados_depois->'permissoes_finas') ? 'os_faturar', false)
                     or coalesce((t.dados_depois->'permissoes') ? 'os_faturar', false))
          )
     );
  if v_parariam > 0 then
    raise exception 'Pré-voo da 0113: % operador(es) faturaram nos últimos 30 dias e estão sem "Faturar e receber". Marque a permissão deles em Configurações → Operadores (ou confirme que não devem faturar, tirando o módulo Ordens de Serviço) e rode de novo. Nada foi mudado.', v_parariam;
  end if;
end;
$$;

create or replace function ordens_servico_exigir_os_faturar()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and auth.uid() is not null
     and (
       -- virar faturada
       (new.status = 'faturada'
         and (tg_op = 'INSERT' or old.status is distinct from 'faturada'))
       -- a venda de balcão nasce (aprovando o orçamento, ou gravada direto): ela
       -- baixa o estoque e só termina cobrando
       or (new.tipo = 'venda_balcao'
           and new.status in ('em_andamento', 'concluida')
           and (tg_op = 'INSERT' or old.status in ('orcamento', 'recusado')))
     )
     and not (select operador_tem_permissao('os_faturar')) then
    raise exception 'Você não tem a permissão "Faturar e receber". Peça a um administrador.'
      using errcode = 'insufficient_privilege',
            hint = 'os_faturar';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_exigir_os_faturar() is
  'Leva 9 / 0.6 (0113). Gatilho: a OS só vira faturada, e a venda de balcão só nasce, por quem tem a permissão os_faturar (ou é admin), por qualquer caminho da API: faturar_ordem, marcar_ordem_faturada, aprovar_orcamento ou direto na tabela.';

revoke all on function ordens_servico_exigir_os_faturar() from public, anon, authenticated;

drop trigger if exists trigger_ordens_servico_exigir_os_faturar on ordens_servico;
create trigger trigger_ordens_servico_exigir_os_faturar
  before insert or update of status on ordens_servico
  for each row
  execute function ordens_servico_exigir_os_faturar();

-- ----------------------------------------------------------------------------
-- BLOCO À PARTE: faturada não sai (#1325, item 0.10, passo 3, adiantado)
-- ----------------------------------------------------------------------------
-- Nenhuma conta de API tira a OS de 'faturada', nem a do admin: nada estorna o
-- Caixa nem a conta a receber, então refaturar lançaria em dobro. Nenhuma tela
-- desfatura, mas o "Encerrar OS" de um computador aberto antes de o outro
-- faturar gravava 'concluida' por cima. Corrigir valor é `corrigir_os_faturada`,
-- que não troca o status; SQL direto e chave de serviço seguem livres.
create or replace function ordens_servico_faturada_nao_sai()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and old.status = 'faturada'
     and new.status is distinct from 'faturada' then
    raise exception 'Esta OS já foi faturada e não pode voltar atrás. Atualize a lista.'
      using errcode = 'check_violation',
            hint = 'os_faturada';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_faturada_nao_sai() is
  '#1325 (0113). Gatilho: OS faturada não muda de status por nenhuma conta de API.';

revoke all on function ordens_servico_faturada_nao_sai() from public, anon, authenticated;

drop trigger if exists trigger_ordens_servico_faturada_nao_sai on ordens_servico;
create trigger trigger_ordens_servico_faturada_nao_sai
  before update of status on ordens_servico
  for each row
  execute function ordens_servico_faturada_nao_sai();
-- ---- fim do bloco ----------------------------------------------------------

-- As portas da OS no Caixa e em Contas a Receber (a 0075, com 'os_faturar' junto do módulo OS)
drop policy if exists "caixa_movimentos_insercao" on caixa_movimentos;
create policy "caixa_movimentos_insercao" on caixa_movimentos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
        and tipo = 'entrada'
        and ordem_servico_id is not null
        and ordem_servico_da_loja(ordem_servico_id, loja_id)
      )
      or (
        (select operador_tem_permissao('contas_pagar'))
        and tipo = 'saida'
        and ordem_servico_id is null
      )
      or (
        (select operador_tem_permissao('contas_receber'))
        and tipo = 'entrada'
        and (
          ordem_servico_id is null
          or ordem_servico_da_loja(ordem_servico_id, loja_id)
        )
      )
    )
  );

drop policy if exists "contas_receber_insercao" on contas_receber;
create policy "contas_receber_insercao" on contas_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('contas_receber'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
        and ordem_servico_id is not null
        and ordem_servico_da_loja(ordem_servico_id, loja_id)
      )
    )
  );

-- A taxa do cartão e as datas em que ele cai (a 0099, com 'os_faturar' junto do módulo OS)
drop policy if exists "caixa_taxas_cartao_insercao" on caixa_taxas_cartao;
create policy "caixa_taxas_cartao_insercao" on caixa_taxas_cartao
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
      )
      or (
        (select operador_tem_permissao('contas_receber'))
        and caixa_movimento_de_conta_receber(movimento_id, loja_id)
      )
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_taxas_cartao.movimento_id
         and m.loja_id = caixa_taxas_cartao.loja_id
         and m.tipo = 'entrada'
    )
  );

drop policy if exists "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber;
create policy "caixa_cartao_a_receber_insercao" on caixa_cartao_a_receber
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('caixa'))
      or (
        (select operador_tem_permissao('ordens_servico'))
        and (select operador_tem_permissao('os_faturar'))
      )
      or (
        (select operador_tem_permissao('contas_receber'))
        and caixa_movimento_de_conta_receber(movimento_id, loja_id)
      )
    )
    and exists (
      select 1 from caixa_movimentos m
       where m.id = caixa_cartao_a_receber.movimento_id
         and m.loja_id = caixa_cartao_a_receber.loja_id
         and m.tipo = 'entrada'
    )
  );

comment on table caixa_taxas_cartao is
  'A taxa da maquininha de cada lançamento de cartão do Caixa (#387), como estava no dia da venda. Nunca muda; some junto com o lançamento. Lê quem tem Caixa ou Relações; grava quem tem Caixa, quem tem OS com "Faturar e receber" (0113) ou, no recebimento de uma conta, Contas a Receber.';
comment on table caixa_cartao_a_receber is
  'O que a maquininha vai depositar de cada lançamento de cartão (#387), uma linha por data. Nunca muda; some junto com o lançamento. Lê quem tem Caixa ou Relações; grava quem tem Caixa, quem tem OS com "Faturar e receber" (0113) ou, no recebimento de uma conta, Contas a Receber.';

-- Só conta (sem nome): quem usa Ordens de Serviço e está sem a permissão (quem
-- só tem Caixa ou Contas a Receber não precisa dela pras portas do módulo).
-- Conferir em Configurações se foi de propósito.
do $$
declare
  v_sem integer;
begin
  select count(*) into v_sem
    from operadores
   where ativo and not admin
     and 'ordens_servico' = any (permissoes)
     and not ('os_faturar' = any (permissoes_finas) or 'os_faturar' = any (permissoes));
  if v_sem > 0 then
    raise notice '% operador(es) ativo(s) com Ordens de Serviço estão SEM "Faturar e receber". Nada foi alterado; conferir em Configurações.', v_sem;
  end if;
end;
$$;

insert into schema_versao (versao) values (113) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0114_criar_ordem.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0114: criar a ordem (cabeçalho + itens + baixa de estoque) numa
-- transação só (#1326, item 0.11 da Leva 9, parte 1).
--
-- classe: expandir
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: função nova, que o anterior não chama
-- contrato-do-anterior: os-nova
--
-- NUMERAÇÃO. Vem depois da 0113 (#1411); confirmar o número na hora do merge.
--
-- O problema. O programa gravava a OS, depois os itens, depois a baixa das
-- peças, cada um num pedido. Se o segundo ou o terceiro falhava, sobrava OS sem
-- item (ou item sem baixa), e o "desfazer" do programa apagava a OS (só no
-- orçamento e na venda de balcão). Agora é uma chamada: tudo ou nada.
--
-- A regra de item e estoque NÃO é reescrita: quem grava os itens e baixa é a
-- `adicionar_itens_ordem` (0071/0107), a mesma de acrescentar item depois.
-- Os gatilhos de sempre valem (número, desconto, conferência, origem,
-- auditoria). Ela grava o `atualizado_por` de novo, então a auditoria da ordem
-- ganha uma linha "atualizar" sem mudança logo depois do "criar".
--
-- O cabeçalho vem como jsonb com as MESMAS chaves que o programa mandava no
-- insert: só elas são gravadas (o resto fica com o padrão da tabela), e chave
-- que o banco não conhece dá erro, nunca some calada.
--
-- REPETIR NÃO DUPLICA. O programa manda o `id` da ordem (uma chave por janela
-- aberta). Se a resposta se perdeu e a pessoa repete, a função vê que o id já
-- existe e recusa (SKJAG), dizendo qual foi a ordem gravada.
--
-- Roda como quem chama (`security invoker`): RLS vale igual à de hoje.
--
-- ORDEM DE SUBIR: migration ANTES da versão (o normal). Só acrescenta uma
-- função, então não espera computador. O programa que a chama NÃO cria OS num
-- banco sem ela: publicar só depois de todos os bancos estarem com ela (como a
-- 0106).
--
-- Idempotente: seguro rodar de novo.

drop function if exists criar_ordem(jsonb, jsonb);

create function criar_ordem(p_ordem jsonb, p_itens jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_id uuid := (p_ordem->>'id')::uuid;
  v_colunas text;
  v_ordem ordens_servico%rowtype;
  v_nome text;
begin
  if v_id is null then
    raise exception 'A ordem veio sem identificação. Atualize o programa e tente de novo.';
  end if;

  -- Duas chamadas com a mesma chave ao mesmo tempo: a segunda espera aqui.
  perform pg_advisory_xact_lock(hashtextextended('criar_ordem:' || v_id::text, 0));

  select * into v_ordem from ordens_servico where id = v_id;
  if found then
    v_nome := nome_documento_ordem(v_ordem.status, v_ordem.numero, v_ordem.numero_orcamento, v_ordem.tipo);
    raise exception using
      errcode = 'SKJAG',
      message = case
        when v_ordem.tipo = 'venda_balcao' and v_ordem.status not in ('orcamento', 'recusado') then
          format('A %s já tinha sido gravada (a resposta anterior se perdeu). Nada foi gravado de novo: '
                 'ela está em "Vendas de balcão"; se ainda não foi faturada, fature por lá.', v_nome)
        else
          format('A %s já tinha sido gravada (a resposta anterior se perdeu). Nada foi gravado de novo: '
                 'confira na lista.', v_nome)
      end;
  end if;

  select string_agg(format('%I', chave), ', ') into v_colunas
    from jsonb_object_keys(p_ordem) as chave;

  execute format(
    'insert into ordens_servico (%1$s) '
    'select %1$s from jsonb_populate_record(null::ordens_servico, $1) returning *',
    v_colunas)
    into v_ordem
    using p_ordem;

  if jsonb_array_length(coalesce(p_itens, '[]'::jsonb)) > 0 then
    perform adicionar_itens_ordem(v_id, p_itens, v_ordem.atualizado_por_id);
  end if;

  select * into v_ordem from ordens_servico where id = v_id;
  return to_jsonb(v_ordem);
end;
$$;

comment on function criar_ordem(jsonb, jsonb) is
  '#1326 (0114). Cria a ordem, os itens e a baixa de estoque numa transação (itens e '
  'estoque pela adicionar_itens_ordem). O id vem do programa e não se repete (SKJAG). '
  'Pela RLS de quem chama.';

revoke all on function criar_ordem(jsonb, jsonb) from public, anon;
grant execute on function criar_ordem(jsonb, jsonb) to authenticated;

insert into schema_versao (versao) values (114) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0115_apagar_os_so_dono.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0115: apagar OS deixa de ser de qualquer um com o módulo (#1326,
-- item 0.11 da Leva 9, parte 2).
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma tela apaga OS; o "desfazer" de quem acabou de criar continua
-- contrato-do-anterior: desfazer-orcamento
--
-- NUMERAÇÃO. Vem depois da 0114; confirmar o número na hora do merge. Usa
-- `operador_e_dono()`, da 0109.
--
-- O problema. A policy da 0076 deixava quem tem o módulo OS apagar qualquer
-- ordem da loja pela API. OS faturada "a receber" saía e a conta a receber
-- ficava solta (a ligação vira nula); OS com peça baixada saía e o estoque
-- ficava sem explicação. Nenhuma tela tem botão de apagar OS.
--
-- A regra:
--   • ninguém apaga, pela API, ordem faturada nem ordem com lançamento no
--     Caixa, conta a receber ou nota fiscal ligados;
--   • só o dono da empresa, ligado à loja, apaga o resto. Outro administrador
--     não apaga (decisão da dona, 24/12/2026);
--   • o "desfazer" do programa até a 0.9.69 continua: ele apaga, logo depois de
--     criar, o orçamento ou a venda de balcão que falhou no meio. Vale só pra
--     quem criou, nos 10 minutos seguintes (a hora vem da auditoria, que o
--     operador não escreve), sem nenhuma baixa de estoque da ordem e sem nenhuma
--     alteração nela depois de criada: aquele programa não altera nada antes de
--     desfazer, e trocar o número ou corrigir um item esconderia a baixa.
-- Sem a terceira linha, o programa antigo deixaria a ordem pela metade calado
-- (recusa de RLS não é erro). Por isso NÃO há versão mínima do programa.
-- Quando todas as lojas estiverem na versão que usa `criar_ordem` (0114), a
-- terceira linha pode sair.
--
-- A conferência mora numa função `security definer`: dentro da policy, quem não
-- tem o módulo Caixa não enxergaria o lançamento e a trava abriria.
--
-- SQL direto (suporte, scripts de limpeza) não passa por RLS: segue apagando.
--
-- Idempotente: seguro rodar de novo.

drop policy if exists "ordens_servico_exclusao" on ordens_servico;
drop function if exists ordem_servico_pode_apagar(uuid);

create function ordem_servico_pode_apagar(p_ordem uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from ordens_servico o
     where o.id = p_ordem
       and o.status <> 'faturada'
       and not exists (select 1 from caixa_movimentos c where c.ordem_servico_id = o.id)
       and not exists (select 1 from contas_receber r where r.ordem_servico_id = o.id)
       and not exists (select 1 from notas_fiscais_arquivos n where n.ordem_servico_id = o.id)
       and (
         (operador_e_dono() and operador_e_admin_da_loja(o.loja_id))
         -- O desfazer do programa até a 0.9.69.
         or (
           operador_tem_acesso_loja(o.loja_id)
           and (o.status = 'orcamento' or (o.tipo = 'venda_balcao' and o.status = 'concluida'))
           and exists (
             select 1 from auditoria a
              where a.tabela = 'ordens_servico'
                and a.registro_id = o.id
                and a.acao = 'criar'
                and a.operador_id = auth.uid()
                and a.criado_em > now() - interval '10 minutes'
                and not exists (
                  select 1 from estoque_movimentos m
                   where m.loja_id = o.loja_id
                     and m.criado_em >= a.criado_em
                     and m.referencia = nome_documento_ordem(o.status, o.numero, o.numero_orcamento, o.tipo)
                )
                and not exists (
                  select 1 from auditoria u
                   where u.tabela = 'ordens_servico' and u.registro_id = o.id and u.acao = 'atualizar'
                )
                and not exists (
                  select 1 from auditoria u
                    join ordens_servico_itens i on i.id = u.registro_id
                   where u.tabela = 'ordens_servico_itens' and u.acao = 'atualizar'
                     and i.ordem_servico_id = o.id
                )
           )
         )
       )
  );
$$;

comment on function ordem_servico_pode_apagar(uuid) is
  '#1326 (0115). A conferência da policy de exclusão de ordens_servico: nada de faturada nem de '
  'ordem com Caixa, conta a receber ou nota; só o dono apaga o resto; quem criou desfaz, '
  'em 10 minutos e sem baixa de estoque, orçamento ou venda de balcão que falhou no meio.';

revoke all on function ordem_servico_pode_apagar(uuid) from public, anon;
grant execute on function ordem_servico_pode_apagar(uuid) to authenticated;

create policy "ordens_servico_exclusao" on ordens_servico
  for delete to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
    and ordem_servico_pode_apagar(id)
  );

-- DOIS COMPUTADORES. Se outro está faturando a mesma ordem, o delete espera a
-- linha soltar, mas a policy responde com a foto de antes (ainda "concluída") e
-- deixaria a conta a receber solta. O gatilho roda com a linha já presa e
-- pergunta de novo, com o que vale agora. Recusa calada, como a da policy.
create or replace function ordens_servico_reconfere_ao_apagar()
returns trigger
language plpgsql
volatile
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated' and not ordem_servico_pode_apagar(old.id) then
    return null;
  end if;
  return old;
end;
$$;

revoke all on function ordens_servico_reconfere_ao_apagar() from public, anon, authenticated;

drop trigger if exists trigger_reconfere_ao_apagar on ordens_servico;
create trigger trigger_reconfere_ao_apagar
  before delete on ordens_servico
  for each row
  execute function ordens_servico_reconfere_ao_apagar();

insert into schema_versao (versao) values (115) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0116_transicoes_e_cabecalho_da_os.sql
-- -------------------------------------------------------------------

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


-- -------------------------------------------------------------------
-- 0117_ver_custo_leitura.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0117: o custo dos itens da OS por função, pra quem tem "Ver custo e
-- lucro" (Leva 9 · onda 0 · 0.12, #1327). Parte 1 de 2: SÓ ACRESCENTA.
--
-- classe: expandir
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: funções novas
-- contrato-do-anterior: desconto-ao-editar
--
-- NUMERAÇÃO. Vem depois da 0116; confirmar o número na hora do merge. A 0118 (a tranca) anda
-- sempre depois desta.
--
-- O QUE FAZ. Nada muda pra quem usa a versão 0.9.69 com a permissão: nenhuma
-- coluna, função ou janela existente é alterada.
--   1. `operador_ve_custo()`: "Ver custo e lucro", OU Relações, OU Funcionários
--      (os relatórios e a comissão são feitos de custo), OU administrador.
--   2. `custo_dos_itens(ordens)`: o custo de cada item, só pra quem vê custo.
--   3. `limpar_custo_do_item(item)`: apagar o custo de propósito. Depois da
--      0118, mandar o custo vazio quer dizer "não mexa" (quem não vê não apaga),
--      então apagar precisa de um pedido próprio.
--   4. Quem NÃO vê o custo e cadastra a peça avulsa como peça nova não tem como
--      copiar o custo pro cadastro (a tela não mostra). O banco copia, senão o
--      custo sumiria do lucro.
--
-- Idempotente: seguro rodar de novo.

create or replace function operador_ve_custo()
returns boolean
language sql
stable
set search_path = public
as $$
  select operador_tem_permissao('ver_custo')
      or operador_tem_permissao('relatorios')
      or operador_tem_permissao('funcionarios')
$$;

revoke all on function operador_ve_custo() from public, anon;
grant execute on function operador_ve_custo() to authenticated;

drop function if exists custo_dos_itens(uuid[]);
create function custo_dos_itens(p_ordens uuid[])
returns table (item_id uuid, custo_unitario numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not operador_ve_custo() then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select i.id, i.custo_unitario
      from ordens_servico o
      join ordens_servico_itens i on i.ordem_servico_id = o.id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
       and i.custo_unitario is not null;
end;
$$;

revoke all on function custo_dos_itens(uuid[]) from public, anon;
grant execute on function custo_dos_itens(uuid[]) to authenticated;

drop function if exists limpar_custo_do_item(uuid);
create function limpar_custo_do_item(p_item uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('ordens_servico')) then
    raise exception 'Apagar o custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  -- A mesma regra da edição do item: só OS das minhas lojas, e nunca faturada.
  update ordens_servico_itens i
     set custo_unitario = null
    from ordens_servico o
   where i.id = p_item and o.id = i.ordem_servico_id
     and o.status <> 'faturada' and operador_tem_acesso_loja(o.loja_id);
end;
$$;

revoke all on function limpar_custo_do_item(uuid) from public, anon;
grant execute on function limpar_custo_do_item(uuid) to authenticated;

-- A peça avulsa que acabou de ganhar cadastro (criado há menos de um dia e sem
-- custo), ligada por quem não vê custo: o custo do item vai pro cadastro.
create or replace function ordens_servico_itens_custo_no_cadastro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not operador_ve_custo() and new.custo_unitario > 0 then
    update pecas set preco_custo = new.custo_unitario
     where id = new.peca_id and coalesce(preco_custo, 0) = 0
       and criado_em > now() - interval '1 day';
  end if;
  return null;
end;
$$;

revoke all on function ordens_servico_itens_custo_no_cadastro() from public, anon, authenticated;

drop trigger if exists trigger_custo_no_cadastro on ordens_servico_itens;
create trigger trigger_custo_no_cadastro
  after update of peca_id on ordens_servico_itens
  for each row when (old.peca_id is null and new.peca_id is not null)
  execute function ordens_servico_itens_custo_no_cadastro();

insert into schema_versao (versao) values (117) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0118_ver_custo_tranca.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0118: custo, ganho e sobra só pra quem tem "Ver custo e lucro",
-- também pela API (Leva 9 · onda 0 · 0.12, #1327). Parte 2 de 2: a TRANCA.
--
-- classe: ponte
-- compativel-com: 0.9.68
-- degradacao-no-anterior: a peça avulsa aparece como "custo não informado"; o Início e o Caixa de quem não vê o custo mostram o lucro sem descontar o custo, como incompleto
-- contrato-do-anterior: custo-das-ordens-sem-erro, desconto-ao-editar, custo-digitado-nao-se-perde, comissoes-janela
--
-- PRO PROGRAMA ANTERIOR. Ele chama `custo_das_ordens` no Início, no Caixa e na
-- lista de OS pra todo mundo, e um erro ali derrubaria a tela. Quem não vê o
-- custo recebe zero e "incompleto" pra cada OS: nada quebra e nada vaza.
--
-- NUMERAÇÃO. Provisória, sempre depois da 0117 (ver o cabeçalho de lá).
--
-- COMO. O custo sai da linha do item e vai pra uma tabela à parte, sem porta
-- nenhuma pela API (só as funções leem). A coluna `custo_unitario` CONTINUA na
-- tabela, sempre vazia: serve de entrada, e um gatilho leva o que chegar nela
-- pra tabela nova. Assim todo caminho de gravação segue igual.
--
-- POR QUE NÃO TIRAR SÓ A LEITURA DA COLUNA. Privilégio de coluna vale pro papel
-- inteiro (todo mundo logado, o dono também), e as funções de item (0071, 0092,
-- 0107) leem a linha inteira com os direitos de quem chama: adicionar, editar,
-- cadastrar a peça, trocar e corrigir item passariam a falhar pra TODOS.
--
-- VAZIO NÃO APAGA. Custo vazio chegando quer dizer "não mexa": quem não vê o
-- custo manda vazio. Pra apagar de propósito: `limpar_custo_do_item`.
--
-- Idempotente: seguro rodar de novo.

create table if not exists ordens_servico_itens_custos (
  item_id        uuid primary key,
  custo_unitario numeric(12, 2) not null
);

-- A conferência da chave fica pro fim da transação: o gatilho grava o custo
-- ANTES de o item novo existir.
alter table ordens_servico_itens_custos drop constraint if exists ordens_servico_itens_custos_item_fkey;
alter table ordens_servico_itens_custos add constraint ordens_servico_itens_custos_item_fkey
  foreign key (item_id) references ordens_servico_itens (id) on delete cascade
  deferrable initially deferred;

-- O mesmo nome da trava da 0066, que é o que a tela traduz.
alter table ordens_servico_itens_custos drop constraint if exists ck_ordens_servico_itens_custo;
alter table ordens_servico_itens_custos add constraint ck_ordens_servico_itens_custo
  check (custo_unitario >= 0);

-- RLS ligada SEM policy nenhuma (como o cofre dos segredos fiscais): pela API
-- ninguém lê nem escreve, nem o dono. Só as funções (security definer).
alter table ordens_servico_itens_custos enable row level security;

comment on table ordens_servico_itens_custos is
  '#1327 (0118). O custo digitado da peça avulsa. Sem porta pela API: lê-se por '
  'custo_dos_itens()/custo_das_ordens(), que exigem "Ver custo e lucro".';

-- ---------------------------------------------------------------------------
-- A mudança dos custos que já existem (nada se perde; só troca de lugar)
-- ---------------------------------------------------------------------------

drop trigger if exists trigger_guardar_custo on ordens_servico_itens;

insert into ordens_servico_itens_custos (item_id, custo_unitario)
  select id, custo_unitario from ordens_servico_itens where custo_unitario is not null
  on conflict (item_id) do update set custo_unitario = excluded.custo_unitario;

-- Sem auditoria nesta limpeza: seria uma linha "atualizar" por item, sem que
-- ninguém tenha mudado nada.
alter table ordens_servico_itens disable trigger trigger_auditoria;
update ordens_servico_itens set custo_unitario = null where custo_unitario is not null;
alter table ordens_servico_itens enable trigger trigger_auditoria;

drop trigger if exists trigger_auditoria on ordens_servico_itens_custos;
create trigger trigger_auditoria
  after insert or update or delete on ordens_servico_itens_custos
  for each row execute function registrar_auditoria('item_id');

comment on column ordens_servico_itens.custo_unitario is
  'Só entrada (#1327, 0118): o gatilho leva o valor pra ordens_servico_itens_custos '
  'e deixa a coluna vazia.';

create or replace function ordens_servico_itens_guardar_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.custo_unitario is null then
    return new;
  end if;
  -- "insert ... on conflict do nothing" em item que já existe não pode mexer
  -- no custo dele.
  -- Custo já gravado só troca quem vê (decisão da dona de 24/12/2026 na #1328, a
  -- mesma regra aqui): zero ou outro número às cegas mudaria o ganho da OS. O
  -- banco mantém o que estava, calado, pra não dar pra descobrir por tentativa.
  if not (tg_op = 'INSERT' and exists (select 1 from ordens_servico_itens where id = new.id))
     and not (auth.uid() is not null and not operador_ve_custo()
              and exists (select 1 from ordens_servico_itens_custos where item_id = new.id and custo_unitario > 0)) then
    insert into ordens_servico_itens_custos (item_id, custo_unitario)
      values (new.id, new.custo_unitario)
      on conflict (item_id) do update set custo_unitario = excluded.custo_unitario;
  end if;
  new.custo_unitario := null;
  return new;
end;
$$;

revoke all on function ordens_servico_itens_guardar_custo() from public, anon, authenticated;

create trigger trigger_guardar_custo
  before insert or update of custo_unitario on ordens_servico_itens
  for each row execute function ordens_servico_itens_guardar_custo();

-- ---------------------------------------------------------------------------
-- Quem lê o custo passa a ler da tabela nova
-- ---------------------------------------------------------------------------

create or replace function custo_dos_itens(p_ordens uuid[])
returns table (item_id uuid, custo_unitario numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not operador_ve_custo() then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select c.item_id, c.custo_unitario
      from ordens_servico o
      join ordens_servico_itens i on i.ordem_servico_id = o.id
      join ordens_servico_itens_custos c on c.item_id = i.id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id);
end;
$$;

create or replace function limpar_custo_do_item(p_item uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('ordens_servico')) then
    raise exception 'Apagar o custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  delete from ordens_servico_itens_custos c
   using ordens_servico_itens i, ordens_servico o
   where c.item_id = p_item and i.id = c.item_id and o.id = i.ordem_servico_id
     and operador_tem_acesso_loja(o.loja_id)
     -- o custo saiu da linha do item, então a trava dos itens (#1325) não o vê:
     -- faturada, recusada e com nota ficam como estão
     and o.status not in ('faturada', 'recusado')
     and not exists (select 1 from notas_fiscais_arquivos n
                      where n.ordem_servico_id = o.id and coalesce(n.status, '') <> 'cancelado');
end;
$$;

create or replace function ordens_servico_itens_custo_no_cadastro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Quem vê o custo também: no programa até a 0.9.69 nem ele o vê mais, e a ficha
  -- nasce sem custo. O custo do item deixaria de contar, com a OS dita completa.
  if auth.uid() is not null then
    update pecas p set preco_custo = c.custo_unitario
      from ordens_servico_itens_custos c
     where c.item_id = new.id and c.custo_unitario > 0
       and p.id = new.peca_id and coalesce(p.preco_custo, 0) = 0
       and p.criado_em > now() - interval '1 day';
  end if;
  return null;
end;
$$;

-- A da 0073, com duas mudanças: o custo da peça avulsa vem da tabela nova, e quem
-- tem o módulo mas não vê o custo recebe zero e incompleto (nunca erro: o programa
-- anterior chama isto pra todo mundo).
create or replace function custo_das_ordens(p_ordens uuid[])
returns table (ordem_servico_id uuid, custo double precision, custo_completo boolean)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not (
       (select operador_tem_permissao('caixa'))
    or (select operador_tem_permissao('relatorios'))
    or (select operador_tem_permissao('ordens_servico'))
    or (select operador_tem_permissao('estoque'))
    or (select operador_tem_permissao('funcionarios'))
  ) then
    raise exception 'O custo das ordens é só de quem tem Caixa, Relações, Ordens de Serviço, Estoque ou Funcionários.'
      using errcode = '42501';
  end if;

  if not operador_ve_custo() then
    return query
      select o.id, 0::double precision, false
        from ordens_servico o
       where o.id = any (p_ordens)
         and operador_tem_acesso_loja(o.loja_id);
    return;
  end if;

  return query
    select o.id,
           -- double precision de propósito (ver a 0073).
           coalesce(sum(
             i.quantidade::double precision *
             (case
               when i.tipo = 'servico' then coalesce(s.custo, 0)
               when i.peca_id is null  then coalesce(c.custo_unitario, 0)
               else coalesce(p.preco_custo, 0)
             end)::double precision
           ), 0),
           coalesce(bool_and(not (i.tipo = 'peca' and i.peca_id is null and c.custo_unitario is null)), true)
      from ordens_servico o
      left join ordens_servico_itens i on i.ordem_servico_id = o.id
      left join ordens_servico_itens_custos c on c.item_id = i.id
      left join servicos s on i.tipo = 'servico' and s.id = i.servico_id
      left join pecas p    on i.tipo <> 'servico' and p.id = i.peca_id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
     group by o.id;
end;
$$;

-- A janela das comissões (0075; só de Funcionários, que vê custo): o custo vem
-- da tabela nova. Mesmas colunas, mesmas concessões.
create or replace view ordens_servico_comissoes
with (security_invoker = false, security_barrier = true)
as
  select o.id,
         o.loja_id,
         o.numero,
         o.tipo,
         o.status,
         o.data_abertura,
         o.data_fechamento,
         o.vendedor_id,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome,
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'id',             i.id,
                     'tipo',           i.tipo,
                     'peca_id',        i.peca_id,
                     'servico_id',     i.servico_id,
                     'quantidade',     i.quantidade,
                     'preco_unitario', i.preco_unitario,
                     'desconto',       i.desconto,
                     'custo_unitario', (select c.custo_unitario from ordens_servico_itens_custos c where c.item_id = i.id),
                     'tecnico_id',     i.tecnico_id))
              from ordens_servico_itens i
             where i.ordem_servico_id = o.id),
           '[]'::jsonb
         ) as itens
    from ordens_servico o
   where o.status = 'faturada'
     and operador_tem_acesso_loja(o.loja_id)
     and (select operador_tem_permissao('funcionarios'));
insert into schema_versao (versao) values (118) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0119_custo_do_cadastro_leitura.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0119: o custo do cadastro de peças e de serviços por função, pra
-- quem tem "Ver custo e lucro" (Leva 9 · onda 0 · 0.13, #1328). Parte 1 de 2:
-- SÓ ACRESCENTA.
--
-- classe: expandir
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: funções novas
-- contrato-do-anterior: estoque-le-e-grava
--
-- NUMERAÇÃO. Vem depois da 0118; confirmar o número na hora do merge. A 0120 (a tranca) anda sempre depois desta. As duas
-- dependem de `operador_ve_custo()`, da 0117 (#1327).
--
-- O QUE FAZ. Duas funções de leitura. Nada muda pra versão 0.9.69: nenhuma
-- coluna, policy ou função existente é alterada.
--   • `custo_das_pecas(peças)`: exige ver custo E poder ler o cadastro de peças
--     (Estoque, Relações ou Funcionários, a mesma regra da 0074). Sem a lista,
--     devolve todas.
--   • `custo_dos_servicos()`: exige ver custo e ser operador ativo com loja (o
--     cadastro de serviços é lido por todos eles, 0102).
--
-- Idempotente: seguro rodar de novo.

drop function if exists custo_das_pecas(uuid[]);
create function custo_das_pecas(p_pecas uuid[] default null)
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and (
         operador_tem_permissao('estoque')
      or operador_tem_permissao('relatorios')
      or operador_tem_permissao('funcionarios'))) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select p.id, p.preco_custo
      from pecas p
     where p.preco_custo is not null
       and (p_pecas is null or p.id = any (p_pecas));
end;
$$;

revoke all on function custo_das_pecas(uuid[]) from public, anon;
grant execute on function custo_das_pecas(uuid[]) to authenticated;

drop function if exists custo_dos_servicos();
create function custo_dos_servicos()
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and operador_ativo_com_loja()) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select s.id, s.custo from servicos s where s.custo is not null;
end;
$$;

revoke all on function custo_dos_servicos() from public, anon;
grant execute on function custo_dos_servicos() to authenticated;

insert into schema_versao (versao) values (119) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0120_custo_do_cadastro_tranca.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0120: o custo de peças e de serviços sai da leitura comum (Leva 9 ·
-- onda 0 · 0.13, #1328). Parte 2 de 2: a TRANCA.
--
-- classe: ponte
-- compativel-com: 0.9.68
-- degradacao-no-anterior: o custo do cadastro aparece vazio pra todo mundo, até pro administrador, e a Lucratividade, o DRE e a comissão na tela saem sem descontar esse custo; registrar pagamento de comissão é recusado pelo banco, pra não gravar valor errado
-- contrato-do-anterior: estoque-le-e-grava, servicos-le-e-grava, peca-da-nota, juntar-pecas, custo-das-ordens-sem-erro, comissao-nao-grava-errada, custo-da-avulsa-vai-pro-cadastro
--
-- NUMERAÇÃO. Vem depois da 0119 (as funções de leitura).
--
-- COMO. Igual à 0118: o custo vai pra uma tabela à parte (`pecas_custos` e
-- `servicos_custos`), sem porta nenhuma pela API. A coluna antiga CONTINUA no
-- lugar, sempre vazia: serve de entrada, e um gatilho leva o que chegar nela pra
-- tabela nova. Quem vê o custo lê pelas funções da 0119.
--
-- POR QUE NÃO PRIVILÉGIO DE COLUNA (o desenho anterior desta migration). O
-- programa até a 0.9.69 pede a linha inteira (`select *`), e tirar a leitura de
-- uma coluna faria o Estoque, os Serviços e a OS darem erro pra TODO MUNDO.
--
-- VAZIO NÃO APAGA. O programa anterior abre a ficha com o custo vazio e, ao
-- salvar, manda vazio de volta: isso quer dizer "não mexa". Pra apagar de
-- propósito: `limpar_custo_da_peca` e `limpar_custo_do_servico`.
--
-- CUSTO JÁ GRAVADO SÓ TROCA QUEM VÊ (decisão da dona, 24/12/2026). Quem não vê o
-- custo continua gravando o de cadastro novo, da nota de compra e do XML, e o de
-- um cadastro que ainda não tem custo (ou tem zero). Num que já tem, o banco
-- mantém o que estava, calado: um erro só quando o número difere deixaria
-- descobrir o custo por tentativa.
--
-- A COMISSÃO. No programa até a 0.9.69 a conta da comissão usa o custo da linha da
-- peça: com ele vazio, a venda da peça inteira vira lucro (pagaria a mais), e o
-- serviço sai da conta (pagaria a menos). A tela é só tela, mas o "Registrar
-- pagamento" gravaria o valor errado. O programa novo diz, em `custo_conferido`, que
-- leu o custo pelas funções; sem isso, o registro é recusado quando alguma OS do
-- funcionário no período tem peça ou serviço com custo no cadastro.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. As duas tabelas, sem policy nenhuma: pela API ninguém lê nem escreve
-- ---------------------------------------------------------------------------
-- A chave confere no fim da transação: o gatilho grava o custo ANTES de a peça
-- nova existir. As travas têm o nome das da 0060, que é o que a tela traduz.

create table if not exists pecas_custos (
  peca_id uuid primary key,
  preco_custo numeric(12, 2) not null
);

alter table pecas_custos drop constraint if exists pecas_custos_peca_id_fkey;
alter table pecas_custos add constraint pecas_custos_peca_id_fkey
  foreign key (peca_id) references pecas (id) on delete cascade
  deferrable initially deferred;

alter table pecas_custos drop constraint if exists ck_pecas_preco_custo;
alter table pecas_custos add constraint ck_pecas_preco_custo check (preco_custo >= 0);

alter table pecas_custos enable row level security;

create table if not exists servicos_custos (
  servico_id uuid primary key,
  custo numeric(12, 2) not null
);

alter table servicos_custos drop constraint if exists servicos_custos_servico_id_fkey;
alter table servicos_custos add constraint servicos_custos_servico_id_fkey
  foreign key (servico_id) references servicos (id) on delete cascade
  deferrable initially deferred;

alter table servicos_custos drop constraint if exists ck_servicos_custo;
alter table servicos_custos add constraint ck_servicos_custo check (custo >= 0);

alter table servicos_custos enable row level security;

comment on table pecas_custos is
  '#1328 (0120). O custo da peça. Sem porta pela API: lê-se por custo_das_pecas() e '
  'custo_das_ordens(), que exigem "Ver custo e lucro".';
comment on table servicos_custos is
  '#1328 (0120). O custo do serviço. Sem porta pela API: lê-se por custo_dos_servicos() e '
  'custo_das_ordens(), que exigem "Ver custo e lucro".';

-- ---------------------------------------------------------------------------
-- 2. O gatilho de entrada
-- ---------------------------------------------------------------------------
-- Sem `of <coluna>`: gatilho preso à coluna impede a 0048 de rodar de novo (ela
-- acerta o tipo do custo) e quebraria a reaplicação da instalação.

create or replace function pecas_guardar_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.preco_custo is null then
    return new;
  end if;
  if not (tg_op = 'INSERT' and exists (select 1 from pecas where id = new.id))
     and not (auth.uid() is not null and not operador_ve_custo()
              and exists (select 1 from pecas_custos where peca_id = new.id and preco_custo > 0)) then
    insert into pecas_custos (peca_id, preco_custo) values (new.id, new.preco_custo)
      on conflict (peca_id) do update set preco_custo = excluded.preco_custo
      where pecas_custos.preco_custo is distinct from excluded.preco_custo;
  end if;
  new.preco_custo := null;
  return new;
end;
$$;

revoke all on function pecas_guardar_custo() from public, anon, authenticated;

create or replace function servicos_guardar_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.custo is null then
    return new;
  end if;
  if not (tg_op = 'INSERT' and exists (select 1 from servicos where id = new.id))
     and not (auth.uid() is not null and not operador_ve_custo()
              and exists (select 1 from servicos_custos where servico_id = new.id and custo > 0)) then
    insert into servicos_custos (servico_id, custo) values (new.id, new.custo)
      on conflict (servico_id) do update set custo = excluded.custo
      where servicos_custos.custo is distinct from excluded.custo;
  end if;
  new.custo := null;
  return new;
end;
$$;

revoke all on function servicos_guardar_custo() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. A mudança dos custos que já existem (nada se perde; só troca de lugar)
-- ---------------------------------------------------------------------------
-- Sem auditoria na limpeza da coluna: seria uma linha por peça sem ninguém ter
-- mudado nada.

drop trigger if exists trigger_guardar_custo on pecas;
insert into pecas_custos (peca_id, preco_custo)
  select id, preco_custo from pecas where preco_custo is not null
  on conflict (peca_id) do update set preco_custo = excluded.preco_custo;
alter table pecas disable trigger trigger_auditoria;
update pecas set preco_custo = null where preco_custo is not null;
alter table pecas enable trigger trigger_auditoria;
create trigger trigger_guardar_custo
  before insert or update on pecas
  for each row execute function pecas_guardar_custo();

drop trigger if exists trigger_auditoria on pecas_custos;
create trigger trigger_auditoria
  after insert or update or delete on pecas_custos
  for each row execute function registrar_auditoria('peca_id');

comment on column pecas.preco_custo is
  'Só entrada (#1328, 0120): o gatilho leva o valor pra pecas_custos e deixa a coluna vazia.';

drop trigger if exists trigger_guardar_custo on servicos;
insert into servicos_custos (servico_id, custo)
  select id, custo from servicos where custo is not null
  on conflict (servico_id) do update set custo = excluded.custo;
alter table servicos disable trigger trigger_auditoria;
update servicos set custo = null where custo is not null;
alter table servicos enable trigger trigger_auditoria;
create trigger trigger_guardar_custo
  before insert or update on servicos
  for each row execute function servicos_guardar_custo();

drop trigger if exists trigger_auditoria on servicos_custos;
create trigger trigger_auditoria
  after insert or update or delete on servicos_custos
  for each row execute function registrar_auditoria('servico_id');

comment on column servicos.custo is
  'Só entrada (#1328, 0120): o gatilho leva o valor pra servicos_custos e deixa a coluna vazia.';

-- ---------------------------------------------------------------------------
-- 4. Apagar de propósito
-- ---------------------------------------------------------------------------

create or replace function limpar_custo_da_peca(p_peca uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('estoque') and operador_ativo_com_loja()) then
    raise exception 'Apagar o custo é só de quem tem Estoque e "Ver custo e lucro".' using errcode = '42501';
  end if;
  delete from pecas_custos where peca_id = p_peca;
end;
$$;

revoke all on function limpar_custo_da_peca(uuid) from public, anon;
grant execute on function limpar_custo_da_peca(uuid) to authenticated;

create or replace function limpar_custo_do_servico(p_servico uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('servicos') and operador_ativo_com_loja()) then
    raise exception 'Apagar o custo é só de quem tem Serviços e "Ver custo e lucro".' using errcode = '42501';
  end if;
  delete from servicos_custos where servico_id = p_servico;
end;
$$;

revoke all on function limpar_custo_do_servico(uuid) from public, anon;
grant execute on function limpar_custo_do_servico(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Quem lia o custo da linha passa a ler da tabela nova
-- ---------------------------------------------------------------------------

create or replace function custo_das_pecas(p_pecas uuid[] default null)
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and (
         operador_tem_permissao('estoque')
      or operador_tem_permissao('relatorios')
      or operador_tem_permissao('funcionarios'))) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select c.peca_id, c.preco_custo
      from pecas_custos c
     where p_pecas is null or c.peca_id = any (p_pecas);
end;
$$;

create or replace function custo_dos_servicos()
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and operador_ativo_com_loja()) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query select c.servico_id, c.custo from servicos_custos c;
end;
$$;

-- A janela das peças (0073): SE falta o custo, nunca quanto é.
create or replace view pecas_janela
with (security_invoker = false, security_barrier = true)
as
  select p.id,
         p.codigo_interno,
         p.codigo_barras,
         p.descricao,
         p.unidade,
         p.preco_venda,
         p.prazo_garantia_dias,
         p.ativo,
         p.marca,
         p.modelo,
         p.medida,
         not exists (select 1 from pecas_custos c where c.peca_id = p.id and c.preco_custo > 0) as sem_custo
    from pecas p
   where (select operador_ativo_com_loja());

-- A da 0118, com o custo do cadastro vindo das tabelas novas.
create or replace function custo_das_ordens(p_ordens uuid[])
returns table (ordem_servico_id uuid, custo double precision, custo_completo boolean)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not (
       (select operador_tem_permissao('caixa'))
    or (select operador_tem_permissao('relatorios'))
    or (select operador_tem_permissao('ordens_servico'))
    or (select operador_tem_permissao('estoque'))
    or (select operador_tem_permissao('funcionarios'))
  ) then
    raise exception 'O custo das ordens é só de quem tem Caixa, Relações, Ordens de Serviço, Estoque ou Funcionários.'
      using errcode = '42501';
  end if;

  if not operador_ve_custo() then
    return query
      select o.id, 0::double precision, false
        from ordens_servico o
       where o.id = any (p_ordens)
         and operador_tem_acesso_loja(o.loja_id);
    return;
  end if;

  return query
    select o.id,
           -- double precision de propósito (ver a 0073).
           coalesce(sum(
             i.quantidade::double precision *
             (case
               when i.tipo = 'servico' then coalesce(s.custo, 0)
               when i.peca_id is null  then coalesce(c.custo_unitario, 0)
               else coalesce(p.preco_custo, 0)
             end)::double precision
           ), 0),
           coalesce(bool_and(not (i.tipo = 'peca' and i.peca_id is null and c.custo_unitario is null)), true)
      from ordens_servico o
      left join ordens_servico_itens i on i.ordem_servico_id = o.id
      left join ordens_servico_itens_custos c on c.item_id = i.id
      left join servicos_custos s on i.tipo = 'servico' and s.servico_id = i.servico_id
      left join pecas_custos p    on i.tipo <> 'servico' and p.peca_id = i.peca_id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
     group by o.id;
end;
$$;

-- A da 0118: a peça avulsa que ganhou cadastro leva o custo, se o cadastro não tem.
create or replace function ordens_servico_itens_custo_no_cadastro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Quem vê o custo também: no programa até a 0.9.69 nem ele o vê mais, e a ficha
  -- nasce sem custo. O custo do item deixaria de contar, com a OS dita completa.
  if auth.uid() is not null then
    update pecas p set preco_custo = c.custo_unitario
      from ordens_servico_itens_custos c
     where c.item_id = new.id and c.custo_unitario > 0
       and p.id = new.peca_id
       and not exists (select 1 from pecas_custos k where k.peca_id = p.id and k.preco_custo > 0)
       and p.criado_em > now() - interval '1 day';
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Juntar peças repetidas (a da 0100, com o que mudou marcado "0120")
-- ---------------------------------------------------------------------------

create or replace function juntar_pecas(
  p_fica uuid,
  p_sai uuid,
  p_campos_da_que_sai text[] default '{}',
  p_esperado jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Os campos que a peça que fica pode herdar da que sai. Fica de fora o que
  -- não é "dado da peça": id, criado_em e ativo (ativo tem regra própria:
  -- se qualquer uma das duas estava ativa, a que fica fica ativa).
  v_permitidos constant text[] := array[
    'codigo_interno', 'codigo_barras', 'descricao', 'marca', 'modelo',
    'aplicacao', 'unidade', 'preco_custo', 'preco_venda', 'ncm', 'cest',
    'cfop_padrao', 'origem', 'cst_ou_csosn', 'aliquota_icms', 'categoria_id',
    'prazo_garantia_dias', 'estoque_minimo', 'medida',
    'indice_carga_velocidade', 'dot'
  ];
  v_campo text;
  v_copias text := '';
  v_achadas int;
  v_resumo_sai jsonb;
  v_resumo_fica jsonb;
  v_ref record;
  v_resta boolean;
  v_lado text;
  v_atual jsonb;
  v_previa jsonb;
  v_mudou boolean;
  v_peca_vista jsonb;
  v_peca_agora jsonb;
  v_campos jsonb;
  v_ids jsonb;
  v_peca_sai jsonb;
  -- 0120: o custo mora em `pecas_custos`, não na linha da peça
  v_custo_fica numeric;
  v_custo_sai numeric;
  v_custo_agora numeric;
begin
  if not operador_atual_e_admin() then
    raise exception 'Só um administrador pode juntar peças.';
  end if;

  if p_fica is null or p_sai is null then
    raise exception 'Escolha as duas peças: a que fica e a que vai sumir.';
  end if;

  if p_fica = p_sai then
    raise exception 'Escolha duas peças diferentes: não dá pra juntar uma peça com ela mesma.';
  end if;

  -- Lista fechada: o nome do campo vira pedaço de SQL logo abaixo, então
  -- nada fora desta lista passa. `distinct` porque o mesmo campo duas vezes
  -- daria erro no update.
  for v_campo in
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c
  loop
    if v_campo is null or not (v_campo = any (v_permitidos)) then
      raise exception 'O campo "%" não pode ser trazido da peça que vai sumir.', coalesce(v_campo, '(vazio)');
    end if;
    -- 0120: o custo não se copia por aqui (a coluna está sempre vazia)
    if v_campo <> 'preco_custo' then
      v_copias := v_copias || format('%I = s.%I, ', v_campo, v_campo);
    end if;
  end loop;
  v_campos := to_jsonb(array(
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c order by 1
  ));

  -- Trava as duas peças até o fim (ninguém edita nem junta elas ao mesmo
  -- tempo). Em ordem de id, pra duas junções cruzadas não se travarem.
  perform 1 from pecas where id in (p_fica, p_sai) order by id for update;

  select count(*) into v_achadas from pecas where id in (p_fica, p_sai);
  if v_achadas <> 2 then
    raise exception 'Uma das peças não existe mais (pode ter sido apagada ou já juntada). Recarregue a tela e tente de novo.';
  end if;

  -- 0120
  select c.preco_custo into v_custo_fica from pecas_custos c where c.peca_id = p_fica;
  select c.preco_custo into v_custo_sai  from pecas_custos c where c.peca_id = p_sai;

  -- A peça que sai leva o histórico de cada loja onde aparece: quem não
  -- administra alguma delas não junta. (A mesma conta da prévia.)
  v_resumo_sai := resumo_peca_para_juntar(p_sai);
  if (v_resumo_sai ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que vai sumir tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_sai ->> 'lojas_sem_acesso')::int;
  end if;

  -- E a que fica também: o cadastro dela muda (campos escolhidos), e ela é a
  -- mesma peça que as outras lojas dela usam.
  v_resumo_fica := resumo_peca_para_juntar(p_fica);
  if (v_resumo_fica ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que fica tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_fica ->> 'lojas_sem_acesso')::int;
  end if;

  -- A prévia que a tela mostrou ainda vale? (decisão 5 do cabeçalho)
  if p_esperado is not null then
    foreach v_lado in array array['fica', 'sai'] loop
      v_atual := case v_lado when 'fica' then v_resumo_fica else v_resumo_sai end;
      v_previa := p_esperado -> v_lado;
      begin
        select exists (
                 select 1
                   from unnest(array['movimentos', 'itens_os', 'contagens', 'itens_compra', 'cotacoes']) as k
                  where (v_previa ->> k)::numeric is distinct from (v_atual ->> k)::numeric
               )
            or exists (
                 select 1
                   from (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(coalesce(v_previa -> 'estoque', '[]'::jsonb)) e) p
                   full join
                        (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(v_atual -> 'estoque') e) a
                     on a.loja = p.loja
                  where p.saldo is distinct from a.saldo
               )
          into v_mudou;
      exception when others then
        -- prévia num formato que não dá pra ler (número torto, estoque que
        -- não é lista): não dá pra garantir que é a mesma, então não junta.
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os números das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;

      -- E os campos que a tela mostrou pra escolher (`peca`): o update logo
      -- abaixo copia o valor de AGORA da peça que sai, então, se alguém mudou
      -- o preço de 250 pra 280 com a tela aberta, a pessoa escolheria
      -- "R$ 250,00" e ficaria gravado 280. Campo que hoje é número compara
      -- como número (250 e "250.00" são iguais); o resto, como texto ("0012"
      -- não é "12"). Sem `peca` na prévia, não dá pra garantir: recusa.
      v_peca_vista := v_previa -> 'peca';
      select to_jsonb(p) into v_peca_agora from pecas p
       where p.id = case v_lado when 'fica' then p_fica else p_sai end;
      begin
        v_mudou := v_peca_vista is null
          or jsonb_typeof(v_peca_vista) <> 'object'
          or exists (
               select 1
                 from unnest(array_remove(v_permitidos, 'preco_custo')) as k  -- 0120
                where case jsonb_typeof(v_peca_agora -> k)
                        when 'number' then (v_peca_vista ->> k)::numeric is distinct from (v_peca_agora ->> k)::numeric
                        else (v_peca_vista ->> k) is distinct from (v_peca_agora ->> k)
                      end
             );
        -- 0120: o custo que a tela mostrou confere com a tabela dele. Vazio é o
        -- programa que não enxerga o custo: não há o que conferir, e a regra
        -- logo abaixo não deixa o custo se perder.
        if not v_mudou and v_peca_vista ->> 'preco_custo' is not null then
          v_custo_agora := case v_lado when 'fica' then v_custo_fica else v_custo_sai end;
          v_mudou := (v_peca_vista ->> 'preco_custo')::numeric is distinct from v_custo_agora;
        end if;
      exception when others then
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os dados das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;
    end loop;
  end if;

  -- O que era da peça que sai, guardado ANTES de repor (decisão 4).
  -- 0120: com o custo dela, que não está mais na linha.
  select to_jsonb(p) || jsonb_build_object('preco_custo', v_custo_sai) into v_peca_sai from pecas p where p.id = p_sai;
  v_ids := jsonb_build_object(
    'ids_movimentos',   (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from estoque_movimentos   where peca_id = p_sai),
    'ids_itens_os',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from ordens_servico_itens where peca_id = p_sai),
    'ids_itens_compra', (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from pedidos_compra_itens where peca_id = p_sai),
    'ids_cotacoes',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from cotacoes_pecas       where peca_id = p_sai),
    'ids_contagens',    (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from contagens_estoque    where peca_id = p_sai),
    -- 0100: o ajuste de reposição não tem id (a chave é peça × loja), então
    -- vai a linha inteira; o que for apagado logo abaixo só fica aqui.
    'reposicao_da_que_saiu', (select coalesce(jsonb_agg(to_jsonb(r) order by r.loja_id), '[]'::jsonb) from pecas_reposicao_loja r where r.peca_id = p_sai)
  );

  -- A peça que fica: os campos escolhidos vêm da que sai, e ativo é "ou".
  -- Atualizada sempre, mesmo sem campo escolhido, pra trilha de auditoria
  -- guardar como ela estava antes e depois da junção.
  execute format(
    'update pecas f set %s ativo = (f.ativo or s.ativo) from pecas s where f.id = $1 and s.id = $2',
    v_copias
  ) using p_fica, p_sai;

  -- 0120: o custo nunca se perde. Vale o da que sai se a pessoa escolheu ele, ou se
  -- a que fica não tem custo (vazio ou zero); custo vazio nunca apaga o outro. O
  -- que não ficou está na linha da junção da auditoria.
  if v_custo_sai is not null
     and ('preco_custo' = any (coalesce(p_campos_da_que_sai, '{}'::text[])) or coalesce(v_custo_fica, 0) = 0) then
    insert into pecas_custos (peca_id, preco_custo) values (p_fica, v_custo_sai)
      on conflict (peca_id) do update set preco_custo = excluded.preco_custo;
  end if;
  delete from pecas_custos where peca_id = p_sai;

  -- Tudo que apontava pra peça que sai passa a apontar pra que fica.
  update estoque_movimentos   set peca_id = p_fica where peca_id = p_sai;
  update contagens_estoque    set peca_id = p_fica where peca_id = p_sai;
  update ordens_servico_itens set peca_id = p_fica where peca_id = p_sai;
  update pedidos_compra_itens set peca_id = p_fica where peca_id = p_sai;
  update cotacoes_pecas       set peca_id = p_fica where peca_id = p_sai;

  -- 0100: o ajuste de reposição por loja (chave peça × loja). Na loja onde as
  -- duas têm ajuste, vale o da peça que fica e o da que sai é apagado (fica
  -- guardado na linha da junção da auditoria, acima). Na loja onde só a que
  -- sai tem, o ajuste passa pra que fica, igual.
  delete from pecas_reposicao_loja s
   where s.peca_id = p_sai
     and exists (select 1 from pecas_reposicao_loja f where f.peca_id = p_fica and f.loja_id = s.loja_id);
  update pecas_reposicao_loja set peca_id = p_fica where peca_id = p_sai;

  -- A rede de segurança (decisão 3 do cabeçalho): pergunta ao banco TODAS as
  -- tabelas que apontam pra `pecas`, não só as seis acima.
  for v_ref in
    select c.conrelid::regclass as tabela, a.attname as coluna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'pecas'::regclass
       and array_length(c.conkey, 1) = 1
  loop
    execute format('select exists (select 1 from %s where %I = $1)', v_ref.tabela, v_ref.coluna)
      into v_resta using p_sai;
    if v_resta then
      raise exception 'A tabela "%" ainda tem registro da peça que vai sumir, e esta função não sabe mexer nela. Nada foi alterado. (Avise o suporte: a tabela precisa entrar em juntar_pecas.)',
        v_ref.tabela;
    end if;
  end loop;

  -- A linha da junção na trilha de auditoria (decisão 4 do cabeçalho).
  insert into auditoria
    (tabela, registro_id, acao, operador_id, operador_nome, dados_antes, dados_depois)
  values (
    'pecas',
    p_fica,
    'atualizar',
    auth.uid(),
    (select nome from operadores where id = auth.uid()),
    jsonb_build_object(
      'juntada', true,
      'peca_que_saiu', v_peca_sai,
      'resumo_fica', v_resumo_fica,
      'resumo_sai', v_resumo_sai,
      'campos_da_que_sai', v_campos,
      'custo_da_que_ficou', v_custo_fica  -- 0120
    ) || v_ids,
    (select to_jsonb(p) || jsonb_build_object('preco_custo',
              (select c.preco_custo from pecas_custos c where c.peca_id = p_fica))  -- 0120
       from pecas p where p.id = p_fica)
  );

  delete from pecas where id = p_sai;

  return resumo_peca_para_juntar(p_fica);
end;
$$;

revoke all on function juntar_pecas(uuid, uuid, text[], jsonb) from public, anon;
grant execute on function juntar_pecas(uuid, uuid, text[], jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Pagamento de comissão calculado sem o custo não é gravado
-- ---------------------------------------------------------------------------

alter table comissoes_fechamentos add column if not exists custo_conferido boolean;
comment on column comissoes_fechamentos.custo_conferido is
  '#1328 (0120). O programa leu o custo do cadastro pelas funções ao calcular este pagamento. '
  'Vazio nos pagamentos de antes da 0120.';

create or replace function comissoes_fechamentos_exigir_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and new.custo_conferido is not true and exists (
    select 1
      from ordens_servico o
      join ordens_servico_itens i on i.ordem_servico_id = o.id
     where (
         exists (
           select 1 from jsonb_array_elements(case jsonb_typeof(new.snapshot) when 'array' then new.snapshot else '[]'::jsonb end) r
            where r ->> 'ordemId' = o.id::text)
         -- As do período que ficaram FORA do retrato: sem o custo do serviço o
         -- programa tira o serviço da conta, e a OS some do pagamento. Um dia de
         -- folga de cada lado: o banco não sabe o fuso da loja.
         or (o.loja_id = new.loja_id and o.status = 'faturada'
             and coalesce(o.data_fechamento, o.data_abertura)::date
                 between new.periodo_inicio - 1 and new.periodo_fim + 1
             and new.funcionario_id in (o.vendedor_id, i.tecnico_id))
       )
       and ((i.tipo <> 'servico' and exists (select 1 from pecas_custos c where c.peca_id = i.peca_id and c.preco_custo > 0))
         or (i.tipo = 'servico' and exists (select 1 from servicos_custos c where c.servico_id = i.servico_id and c.custo > 0)))
  ) then
    raise exception 'Este programa está numa versão que não enxerga mais o custo das peças e dos serviços, e a comissão sairia errada. Nada foi gravado: atualize o programa (feche e abra) e registre de novo.'
      using errcode = 'check_violation', hint = 'comissao_sem_custo';
  end if;
  return new;
end;
$$;

revoke all on function comissoes_fechamentos_exigir_custo() from public, anon, authenticated;

drop trigger if exists trigger_exigir_custo on comissoes_fechamentos;
create trigger trigger_exigir_custo
  before insert on comissoes_fechamentos
  for each row execute function comissoes_fechamentos_exigir_custo();

insert into schema_versao (versao) values (120) on conflict do nothing;


-- -------------------------------------------------------------------
-- 0121_liberacao_cobre_os_itens.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0121: a liberação de "item por R$ 0,00" vale só pros itens que
-- existiam quando ela foi dada (#1322, Leva 9 · onda 0 · 0.7)
--
-- NUMERAÇÃO. A última da fila, depois da 0120; confirmar o número na hora do merge.
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: ao encerrar com peça sem cadastro a R$ 0,00 ele diz "falta conferir um item", sem o nome da regra; pôr o preço resolve
-- contrato-do-anterior: encerrar-os, liberar-item-zerado
--
-- O PROBLEMA. A 0101 já recusa concluir e faturar com item a R$ 0,00, mas a
-- liberação vale pra OS inteira: liberada uma cortesia, uma peça sem preço
-- lançada depois faturava calada.
--
-- FALTA PREÇO (decisão da dona, 24/12/2026). Peça sem cadastro a R$ 0,00 não é
-- cortesia: é preço esquecido. Ganha uma pendência própria, `falta_preco`, que
-- NINGUÉM libera (a lista de `ck_liberacoes_regra`, da 0101, não a aceita). Só
-- sai pondo o preço, ou ligando a peça ao cadastro. Serviço, peça do cadastro e
-- desconto de 100% sobre um preço posto seguem a regra da liberação.
--
-- O CONSERTO.
--   1. `liberacoes.cobre`: a foto dos itens zerados na hora da liberação (quem
--      preenche é o banco, nunca a tela).
--   2. `liberacao_vale()`: item zerado fora da foto (novo, ou zerado depois),
--      com mais quantidade, com desconto de 100% sobre valor maior, ou trocado
--      por outra coisa, faz a liberação deixar de valer. Pôr preço nele faz ela
--      voltar a valer: nada é apagado, ninguém fica preso.
--   3. A liberação que não vale some da LEITURA. Assim o programa 0.9.69, que
--      não sabe de `cobre`, mostra o "Liberar mesmo assim" outra vez.
--   4. Liberar de novo troca a linha vencida por uma nova, e guarda o motivo e
--      o autor anteriores em `anteriores`.
--
-- Não muda nenhum item. OS faturada não é tocada. Venda de balcão continua fora
-- da trava (decisão da dona de 14/12).
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. O que a liberação cobre
-- ---------------------------------------------------------------------------

alter table liberacoes add column if not exists cobre jsonb;
alter table liberacoes add column if not exists anteriores jsonb;

comment on column liberacoes.cobre is
  '#1322. Só em item_zerado: {id do item: {q: quantidade, b: quantidade x preço, t: tipo, '
  'd: descrição, p: peça}} dos itens a R$ 0,00 na hora. Preenchido pelo banco.';
comment on column liberacoes.anteriores is
  '#1322. Motivo, autor, hora e cobertura das liberações que esta substituiu.';

-- Peça sem cadastro e sem preço (antes do desconto): o "Falta preço".
create or replace function item_sem_preco(p_tipo text, p_peca uuid, p_quantidade numeric, p_preco numeric)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_tipo = 'peca' and p_peca is null and round(p_quantidade * p_preco * 100) <= 0;
$$;

revoke all on function item_sem_preco(text, uuid, numeric, numeric) from public, anon, authenticated;

-- Os itens a R$ 0,00 que dá pra liberar (os sem preço ficam de fora).
-- security definer: quem libera pode não ler os itens pela RLS.
create or replace function itens_zerados_da_ordem(p_ordem uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(i.id, jsonb_build_object(
           'q', i.quantidade, 'b', i.quantidade * i.preco_unitario,
           't', i.tipo, 'd', i.descricao, 'p', i.peca_id)), '{}'::jsonb)
    from ordens_servico_itens i
   where i.ordem_servico_id = p_ordem
     and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0
     and not item_sem_preco(i.tipo, i.peca_id, i.quantidade, i.preco_unitario);
$$;

revoke all on function itens_zerados_da_ordem(uuid) from public, anon, authenticated;

-- A liberação que já existia cobre o que está zerado hoje (ninguém fica preso
-- ao subir). Só preenche o que está vazio: rodar de novo não muda nada.
update liberacoes set cobre = itens_zerados_da_ordem(ordem_id)
 where regra = 'item_zerado' and cobre is null;

-- Recebe as colunas, e não o id: a leitura confere também a linha que acabou de
-- entrar. OS faturada: nada vence (fica como está).
create or replace function liberacao_vale(p_regra text, p_ordem uuid, p_cobre jsonb)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    -- Chamada direta por quem não é da loja da OS não conta nada dos itens dela.
    when auth.uid() is not null and not exists (
      select 1 from ordens_servico o where o.id = p_ordem and operador_tem_acesso_loja(o.loja_id)
    ) then false
    else p_regra <> 'item_zerado'
      or exists (select 1 from ordens_servico o where o.id = p_ordem and o.status = 'faturada')
      or not exists (
        select 1
          from jsonb_each(itens_zerados_da_ordem(p_ordem)) agora
         where not coalesce(
                     (agora.value->>'q')::numeric <= (p_cobre->agora.key->>'q')::numeric
                 and (agora.value->>'b')::numeric <= (p_cobre->agora.key->>'b')::numeric
                 and agora.value->>'t' = p_cobre->agora.key->>'t'
                 and agora.value->>'d' = p_cobre->agora.key->>'d'
                 -- ligar a peça avulsa ao cadastro (null -> peça) não vence; nem
                 -- juntar fichas repetidas (a junção fica na auditoria)
                 and (p_cobre->agora.key->>'p' is null
                      or p_cobre->agora.key->>'p' = agora.value->>'p'
                      or exists (
                            select 1 from auditoria j
                             where j.tabela = 'pecas'
                               and j.registro_id = (agora.value->>'p')::uuid
                               and j.dados_antes->'peca_que_saiu'->>'id' = p_cobre->agora.key->>'p')),
                 false)
      )
    end;
$$;

comment on function liberacao_vale(text, uuid, jsonb) is
  '#1322 (0121). A liberação ainda vale? Só item_zerado vence: quando há item a R$ 0,00 que '
  'ela não cobre, em OS não faturada.';

revoke all on function liberacao_vale(text, uuid, jsonb) from public, anon;
grant execute on function liberacao_vale(text, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Ao liberar (de novo)
-- ---------------------------------------------------------------------------
-- Gatilho BEFORE INSERT: roda antes do "on conflict do nothing" do programa,
-- então a linha vencida sai do caminho. security definer porque não há policy
-- de delete. Se a policy de inserção recusar, a transação desfaz o delete.

create or replace function liberacoes_o_que_cobre()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_velha liberacoes%rowtype;
begin
  new.anteriores := null;
  new.cobre := null;
  if new.regra <> 'item_zerado' then
    return new;
  end if;
  new.cobre := itens_zerados_da_ordem(new.ordem_id);
  -- Só há peça sem preço: não existe cortesia pra registrar.
  if new.cobre = '{}'::jsonb and exists (
    select 1 from ordens_servico_itens i
     where i.ordem_servico_id = new.ordem_id
       and item_sem_preco(i.tipo, i.peca_id, i.quantidade, i.preco_unitario)
  ) then
    raise exception 'Peça sem cadastro e sem preço não se libera: ponha o preço dela, ou ligue ao cadastro.'
      using errcode = 'check_violation', hint = 'falta_preco';
  end if;
  select * into v_velha from liberacoes
   where ordem_id = new.ordem_id and regra = new.regra for update;
  if found and not liberacao_vale(v_velha.regra, v_velha.ordem_id, v_velha.cobre) then
    new.anteriores := coalesce(v_velha.anteriores, '[]'::jsonb) || jsonb_build_object(
      'motivo', v_velha.motivo, 'operador_id', v_velha.operador_id,
      'criado_em', v_velha.criado_em, 'cobre', v_velha.cobre);
    delete from liberacoes where id = v_velha.id;
  end if;
  return new;
end;
$$;

revoke all on function liberacoes_o_que_cobre() from public, anon, authenticated;

drop trigger if exists trigger_liberacoes_o_que_cobre on liberacoes;
create trigger trigger_liberacoes_o_que_cobre
  before insert on liberacoes
  for each row execute function liberacoes_o_que_cobre();

-- ---------------------------------------------------------------------------
-- 3. A leitura: liberação vencida não aparece
-- ---------------------------------------------------------------------------

drop policy if exists "liberacoes_leitura" on liberacoes;
create policy "liberacoes_leitura" on liberacoes
  for select to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (
      (select operador_tem_permissao('liberar_conferencia'))
      or (select operador_tem_permissao('ordens_servico'))
    )
    and liberacao_vale(regra, ordem_id, cobre)
  );

-- ---------------------------------------------------------------------------
-- 4. A trava (a da 0101, agora olhando se a liberação ainda vale)
-- ---------------------------------------------------------------------------

create or replace function trava_conferencia_ao_encerrar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_falta text[] := '{}';
  v_balcao boolean;
begin
  -- Uma OS não vira venda de balcão depois de nascer: o balcão fica fora da
  -- trava, então trocar o tipo antes de encerrar seria um terceiro atalho.
  -- O programa nunca troca o tipo (o balcão, inclusive o orçamento de balcão
  -- da #888, já nasce venda_balcao). O contrário (balcão → OS) só aperta.
  if tg_op = 'UPDATE'
     and coalesce(old.tipo, 'os') <> 'venda_balcao'
     and coalesce(new.tipo, 'os') = 'venda_balcao' then
    raise exception using
      errcode    = 'check_violation',
      message    = 'new row for relation "ordens_servico" violates check constraint "ck_ordens_servico_tipo_balcao"',
      detail     = 'Uma OS não vira venda de balcão depois de criada.',
      table      = 'ordens_servico',
      constraint = 'ck_ordens_servico_tipo_balcao';
  end if;

  -- Quando confere (parecer da dona, 14/12/2026: os dois atalhos pela API):
  --   • INSERT já encerrada: uma OS não nasce concluída nem faturada sem
  --     passar pela conferência (antes, só o update era olhado);
  --   • UPDATE que muda o status PRA concluída ou faturada, inclusive de
  --     concluída pra faturada: concluir certo, depois apagar a km, tirar o
  --     veículo ou zerar um item e faturar não passa mais.
  -- O que já está faturado e não muda de status não é tocado (OS antiga).
  if new.status not in ('concluida', 'faturada') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  -- O INSERT é conferido quando vem de quem está logado (o programa e a API:
  -- auth.uid() preenchido). O dono do banco (migrations, os scripts de teste
  -- e de exemplo que montam OS antigas, o SQL Editor) já passa por cima de
  -- qualquer gatilho e não é atalho de operador; a chave de serviço também
  -- não tem login. O programa nunca insere OS (que não seja venda de balcão)
  -- já encerrada: aqui só chega quem tenta contornar a conferência.
  if tg_op = 'INSERT' and auth.uid() is null then
    return new;
  end if;

  -- Venda de balcão fica FORA da trava (não tem carro, e item de R$ 0,00 no
  -- balcão, inclusive no orçamento de balcão que vira venda, não prende a
  -- venda: achado 3 do parecer de 14/12). No UPDATE vale o tipo de ANTES e o
  -- de depois juntos: trocar uma OS pra "venda_balcao" antes de encerrar não
  -- tira ela da trava.
  if tg_op = 'INSERT' then
    v_balcao := coalesce(new.tipo, 'os') = 'venda_balcao';
  else
    v_balcao := coalesce(old.tipo, 'os') = 'venda_balcao'
            and coalesce(new.tipo, 'os') = 'venda_balcao';
  end if;
  if v_balcao then
    return new;
  end if;

  -- A km é o que prova a garantia; zero não prova nada.
  if new.veiculo_id is not null and coalesce(new.km_entrada, 0) <= 0 then
    v_falta := array_append(v_falta, 'km_faltando');
  end if;
  if new.veiculo_id is null then
    v_falta := array_append(v_falta, 'os_sem_veiculo');
  end if;

  -- A mesma conta do programa (centavosDoItem). No INSERT a OS ainda não
  -- tem itens: o item zerado é pego ao faturar. O sem preço não se libera.
  if exists (
    select 1 from ordens_servico_itens i
     where i.ordem_servico_id = new.id
       and item_sem_preco(i.tipo, i.peca_id, i.quantidade, i.preco_unitario)
  ) then
    v_falta := array_append(v_falta, 'falta_preco');
  end if;
  if itens_zerados_da_ordem(new.id) <> '{}'::jsonb then
    v_falta := array_append(v_falta, 'item_zerado');
  end if;

  -- Tira as que alguém já liberou nesta OS, mantendo a ordem. `falta_preco`
  -- nunca tem liberação: o check da tabela não aceita.
  select coalesce(array_agg(f.regra order by f.posicao), '{}')
    into v_falta
    from unnest(v_falta) with ordinality as f(regra, posicao)
   where not exists (
     select 1 from liberacoes l
      where l.ordem_id = new.id and l.regra = f.regra
        and liberacao_vale(l.regra, l.ordem_id, l.cobre)  -- #1322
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
  '#1108 (0101), #1322 (0121). Gatilho de ordens_servico: quando a OS passa pra concluída ou '
  'faturada, confere km_faltando, os_sem_veiculo, falta_preco e item_zerado e recusa com '
  '"trava_conferencia:<ids>" (SK108) as que não têm liberação que ainda valha (liberacao_vale). '
  'OS já encerrada que não muda de status não é tocada.';

revoke all on function trava_conferencia_ao_encerrar() from public, anon, authenticated;

insert into schema_versao (versao) values (121) on conflict do nothing;

-- O que aparece no SQL Editor depois do Run: quantos itens a R$ 0,00 há em OS e
-- orçamentos não faturados, e quais são (decisão da dona, 25/12/2026: só os IDs
-- da OS e do item, sem nome de cliente, pra dar pra corrigir; nada foi mudado).
select o.status as situacao_da_os, count(*) as itens_a_zero, count(distinct o.id) as ordens
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
 where o.status not in ('faturada', 'recusado')
   and coalesce(o.tipo, 'os') <> 'venda_balcao'
   and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0
 group by o.status
 order by o.status;

select o.id as ordem_servico_id, i.id as item_id, o.status as situacao_da_os
  from ordens_servico_itens i
  join ordens_servico o on o.id = i.ordem_servico_id
 where o.status not in ('faturada', 'recusado')
   and coalesce(o.tipo, 'os') <> 'venda_balcao'
   and round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0
 order by o.status, o.id, i.id;


-- -------------------------------------------------------------------
-- 0122_preco_e_orcamento_so_com_a_permissao.sql
-- -------------------------------------------------------------------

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


-- -------------------------------------------------------------------
-- 0123_so_consulta_nao_grava.sql
-- -------------------------------------------------------------------

-- Sakura System — AutoCenter Edition
-- Migration 0123: "Só consulta" vê e não grava (Leva 9 · onda 0 · 0.14, #1329)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: os botões de gravar continuam ligados pra quem é só consulta; ao salvar, aparece a recusa em português (em algumas funções da OS, "não foi encontrada") e nada é gravado
-- contrato-do-anterior: so-consulta-ve-e-nao-grava, os-nova, encerrar-os, faturar-os, estoque-le-e-grava, nota-gravada-por-quem-tem-os
--
-- NUMERAÇÃO. Renumerada de 0122 pra 0123 depois que a do #1324 entrou antes
-- (26/12/2026): ela recria policies de `ordens_servico`, e a parte 2 daqui lê a
-- regra que está no banco e troca só a função. Na ordem contrária, essas duas
-- voltariam à pergunta antiga.
--
-- A REGRA. Quem tem a permissão fina `so_consulta` lê o que os módulos dele
-- deixam e não grava nada, nem pela API. Administrador passa, como nas outras
-- finas. Três camadas, porque nenhuma cobre tudo sozinha:
--   1. as policies de escrita perguntam `operador_pode_alterar(modulo)`: tem o
--      módulo E não é só consulta;
--   2. um gatilho por comando em cada tabela. Ele pega as funções
--      `security definer` (cadastro rápido, mês confirmado, limpar custo), que
--      passam por cima da RLS, e dá a frase: a RLS sozinha faz `update` e
--      `delete` "funcionarem" mexendo em zero linhas. Função que começa com
--      `select ... for update` para antes (a RLS esconde a linha) e responde
--      "não foi encontrada" ou falso: também não grava, só não dá a frase;
--   3. emitir e cancelar nota: quem grava é a função da internet, com a chave de
--      serviço, que não passa por 1 nem por 2. Ela pergunta antes a
--      `pode_usar_focus_nfe`, que passa a recusar.
--
-- O QUE QUEM É SÓ CONSULTA AINDA GRAVA, de propósito: a própria sessão (sair de
-- todos os aparelhos, trocar a senha: `operadores`) e o registro do computador
-- que abriu o programa (`computadores`). `auditoria` é o banco que escreve.
--
-- Só restringe, e só quem está com a caixinha "Só consulta" marcada. A 0105 não
-- a deu a ninguém; o aviso no fim CONTA quem está com ela (sem nome).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. As duas perguntas
-- ===================================================================
-- Olha também a lista antiga (`permissoes`), como `operador_tem_permissao`: a
-- 0.9.67 gravava a caixinha lá.
create or replace function operador_so_consulta()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
     where id = auth.uid()
       and admin = false
       and ('so_consulta' = any (permissoes_finas) or 'so_consulta' = any (permissoes))
  );
$$;

comment on function operador_so_consulta() is
  'Leva 9 / 0.14 (0123, #1329). Verdadeiro se quem está logado tem a permissão fina so_consulta e não é administrador.';

revoke all on function operador_so_consulta() from public, anon;
grant execute on function operador_so_consulta() to authenticated;

create or replace function operador_pode_alterar(modulo text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_tem_permissao(modulo) and not operador_so_consulta();
$$;

comment on function operador_pode_alterar(text) is
  'Leva 9 / 0.14 (0123, #1329). Tem o módulo (ou a permissão fina) E não é só consulta. É a pergunta de toda policy de ESCRITA; a de leitura continua em operador_tem_permissao(). Usar como (select operador_pode_alterar(...)).';

revoke all on function operador_pode_alterar(text) from public, anon;
grant execute on function operador_pode_alterar(text) to authenticated;

-- ===================================================================
-- 2. As policies de escrita
-- ===================================================================
-- As duas `for all` viram uma por comando: a leitura fica igual, a escrita trava.
drop policy if exists "funcionario_filhos_acesso" on funcionario_filhos;
drop policy if exists "funcionario_filhos_leitura" on funcionario_filhos;
create policy "funcionario_filhos_leitura" on funcionario_filhos
  for select to authenticated
  using (
    (select operador_tem_permissao('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );
drop policy if exists "funcionario_filhos_insercao" on funcionario_filhos;
create policy "funcionario_filhos_insercao" on funcionario_filhos
  for insert to authenticated
  with check (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );
drop policy if exists "funcionario_filhos_alteracao" on funcionario_filhos;
create policy "funcionario_filhos_alteracao" on funcionario_filhos
  for update to authenticated
  using (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  )
  with check (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );
drop policy if exists "funcionario_filhos_exclusao" on funcionario_filhos;
create policy "funcionario_filhos_exclusao" on funcionario_filhos
  for delete to authenticated
  using (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );

drop policy if exists "whatsapp_mensagens_acesso_por_loja" on whatsapp_mensagens;
drop policy if exists "whatsapp_mensagens_leitura" on whatsapp_mensagens;
create policy "whatsapp_mensagens_leitura" on whatsapp_mensagens
  for select to authenticated
  using (operador_tem_acesso_loja(loja_id));
drop policy if exists "whatsapp_mensagens_insercao" on whatsapp_mensagens;
create policy "whatsapp_mensagens_insercao" on whatsapp_mensagens
  for insert to authenticated
  with check (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()));
drop policy if exists "whatsapp_mensagens_alteracao" on whatsapp_mensagens;
create policy "whatsapp_mensagens_alteracao" on whatsapp_mensagens
  for update to authenticated
  using (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()))
  with check (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()));
drop policy if exists "whatsapp_mensagens_exclusao" on whatsapp_mensagens;
create policy "whatsapp_mensagens_exclusao" on whatsapp_mensagens
  for delete to authenticated
  using (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()));

-- Todas as outras: a regra que está no banco, trocando só a função. Copiar aqui
-- o texto de cada uma (são mais de 60) desfaria calado o que outra migration da
-- fila mudou nelas. Na segunda rodada não acha mais nada pra trocar.
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and cmd in ('INSERT', 'UPDATE', 'DELETE')
       and concat(qual, with_check) like '%operador_tem_permissao%'
  loop
    execute format('alter policy %I on %I', p.policyname, p.tablename)
      || coalesce(' using (' || replace(p.qual, 'operador_tem_permissao', 'operador_pode_alterar') || ')', '')
      || coalesce(' with check (' || replace(p.with_check, 'operador_tem_permissao', 'operador_pode_alterar') || ')', '');
  end loop;

  -- Os arquivos de nota perguntam por `operador_pode_usar_notas()`, que a
  -- leitura também usa: aqui a trava entra ao lado.
  for p in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and tablename = 'notas_fiscais_arquivos'
       and cmd in ('INSERT', 'UPDATE', 'DELETE')
       and concat(qual, with_check) not like '%operador_so_consulta%'
  loop
    execute format('alter policy %I on %I', p.policyname, p.tablename)
      || coalesce(' using ((' || p.qual || ') and not (select operador_so_consulta()))', '')
      || coalesce(' with check ((' || p.with_check || ') and not (select operador_so_consulta()))', '');
  end loop;
end;
$$;

-- O bucket das notas (as da 0110, com a trava). A leitura não muda.
drop policy if exists "notas_fiscais_storage_insercao" on storage.objects;
create policy "notas_fiscais_storage_insercao" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and (select operador_ativo_com_loja())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  );
drop policy if exists "notas_fiscais_storage_alteracao" on storage.objects;
create policy "notas_fiscais_storage_alteracao" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  )
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  );
drop policy if exists "notas_fiscais_storage_exclusao" on storage.objects;
create policy "notas_fiscais_storage_exclusao" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  );

-- ===================================================================
-- 3. O gatilho: as funções que gravam, e a frase
-- ===================================================================
-- Por comando, e não por linha: dispara uma vez, e dispara mesmo quando a RLS
-- deixaria zero linhas. A chave de serviço e o SQL direto não têm `auth.uid()`:
-- passam. A frase é a de TEXTO_SO_CONSULTA, no programa.
create or replace function so_consulta_nao_grava()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is not null and operador_so_consulta() then
    raise exception 'Seu usuário é "Só consulta": pode ver, mas não grava.'
      using errcode = 'insufficient_privilege', hint = 'so_consulta';
  end if;
  return null;
end;
$$;

comment on function so_consulta_nao_grava() is
  'Leva 9 / 0.14 (0123, #1329). Gatilho por comando em toda tabela (menos auditoria, computadores, operadores e schema_versao): quem é só consulta não grava, nem por função security definer.';

revoke all on function so_consulta_nao_grava() from public, anon, authenticated;

-- Tabela que nascer depois desta precisa do gatilho na migration dela:
-- testar-so-consulta.sql reprova se faltar.
do $$
declare
  t record;
begin
  for t in
    select relname from pg_class
     where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
       and relname not in ('auditoria', 'computadores', 'operadores', 'schema_versao')
  loop
    execute format('drop trigger if exists trigger_so_consulta_nao_grava on %I', t.relname);
    execute format('create trigger trigger_so_consulta_nao_grava before insert or update or delete on %I '
                   'for each statement execute function so_consulta_nao_grava()', t.relname);
  end loop;
end;
$$;

-- ===================================================================
-- 4. Emitir e cancelar nota
-- ===================================================================
-- O corpo é o da 0057; muda só a trava em 'emitir' e 'cancelar'.
create or replace function pode_usar_focus_nfe(p_loja_id uuid, p_acao text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_tem_acesso_loja(p_loja_id)
     and case p_acao
           when 'cancelar' then operador_pode_alterar('notas_fiscais')
           when 'emitir'   then operador_pode_alterar('ordens_servico')
                             or operador_pode_alterar('notas_fiscais')
           when 'consultar' then operador_tem_permissao('ordens_servico')
                             or operador_tem_permissao('notas_fiscais')
           when 'baixar'   then operador_tem_permissao('ordens_servico')
                             or operador_tem_permissao('notas_fiscais')
           else false
         end;
$$;

-- ===================================================================
-- 5. Só conta (sem nome) quem para de gravar
-- ===================================================================
do $$
declare
  v_quantos integer;
begin
  select count(*) into v_quantos from operadores
   where ativo and not admin
     and ('so_consulta' = any (permissoes_finas) or 'so_consulta' = any (permissoes));
  if v_quantos > 0 then
    raise notice '% operador(es) ativo(s) com "Só consulta" marcada param de gravar agora. Conferir em Configurações se é de propósito.', v_quantos;
  end if;
end;
$$;

insert into schema_versao (versao) values (123) on conflict do nothing;
