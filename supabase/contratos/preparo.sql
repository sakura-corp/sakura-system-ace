-- A loja de mentira dos contratos (scripts/testar-contratos.mjs). NUNCA rodar no
-- Supabase de verdade: troca funções do schema `auth` e grava dado de teste.

-- O PostgREST de hoje entrega o crachá inteiro numa variável só; o Supabase de
-- verdade lê as duas. Sem isto, todo mundo seria "sem login" pela API.
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
$$;

insert into lojas (id, nome, cidade, uf) values
  ('c0000000-0000-4000-8000-00000000000a', 'Loja Exemplo', 'Araraquara', 'SP'),
  ('c0000000-0000-4000-8000-00000000000b', 'Loja Exemplo Vazia', 'Araraquara', 'SP');
insert into depositos (loja_id, nome, ativo) values
  ('c0000000-0000-4000-8000-00000000000a', 'Principal', true),
  ('c0000000-0000-4000-8000-00000000000b', 'Principal', true);
insert into configuracoes_garantia (loja_id, texto) values ('c0000000-0000-4000-8000-00000000000b', 'Garantia exemplo') on conflict do nothing;

insert into auth.users (id) select ('c1000000-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 7) n;
insert into operadores (id, usuario, nome, admin, dono, permissoes, permissoes_finas, ativo) values
  ('c1000000-0000-4000-8000-000000000001', 'ct_dono',   'Dona Exemplo',        true,  true,  array['painel'], '{}', true),
  ('c1000000-0000-4000-8000-000000000002', 'ct_gerente','Gerente Exemplo',     true,  false, array['painel'], '{}', true),
  ('c1000000-0000-4000-8000-000000000003', 'ct_balcao', 'Operadora Exemplo',   false, false, array['painel','ordens_servico','caixa'], array['os_faturar','os_comercial'], true),
  ('c1000000-0000-4000-8000-000000000004', 'ct_estoque','Estoquista Exemplo',  false, false, array['painel','estoque','servicos','fornecedores'], '{}', true),
  ('c1000000-0000-4000-8000-000000000005', 'ct_rh',     'Funcionários Exemplo',false, false, array['painel','funcionarios'], '{}', true),
  ('c1000000-0000-4000-8000-000000000006', 'ct_mec',    'Mecânico Exemplo',    false, false, array['painel','ordens_servico'], array['os_comercial'], true),
  ('c1000000-0000-4000-8000-000000000007', 'ct_auxiliar','Auxiliar Exemplo',   false, false, array['painel','ordens_servico'], '{}', true);
insert into operador_lojas (operador_id, loja_id)
  select ('c1000000-0000-4000-8000-00000000000' || n)::uuid, 'c0000000-0000-4000-8000-00000000000a' from generate_series(1, 7) n;
insert into operador_lojas (operador_id, loja_id) values
  ('c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000b'),
  ('c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-00000000000b');

insert into clientes (id, nome) values ('c2000000-0000-4000-8000-000000000001', 'Cliente Exemplo');
insert into veiculos (id, cliente_id, placa) values
  ('c3000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'TST1C68'),
  ('c3000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000001', 'TST2C68');
insert into pecas (id, descricao, unidade, preco_custo, preco_venda, ativo) values
  ('c4000000-0000-4000-8000-000000000001', 'Pneu Exemplo', 'UN', 60, 100, true);
insert into servicos (id, descricao, custo, preco_padrao, ativo) values
  ('c5000000-0000-4000-8000-000000000001', 'Alinhamento Exemplo', 12, 80, true);
insert into funcionarios (id, loja_id, nome) values
  ('c6000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000a', 'Vendedor Exemplo');
