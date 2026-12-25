-- Sem a trava da comissão (0120): o programa que não vê o custo grava a mais.
-- reprova: 0.9.68 comissao-nao-grava-a-mais
-- reprova: 0.9.69 comissao-nao-grava-a-mais
drop trigger trigger_exigir_custo on comissoes_fechamentos;
