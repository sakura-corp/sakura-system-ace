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
