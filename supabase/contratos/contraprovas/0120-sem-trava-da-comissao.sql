-- Sem a trava da comissão (0120): o programa que não vê o custo grava o valor errado.
-- reprova: 0.9.68 comissao-nao-grava-errada
-- reprova: 0.9.69 comissao-nao-grava-errada
drop trigger trigger_exigir_custo on comissoes_fechamentos;
