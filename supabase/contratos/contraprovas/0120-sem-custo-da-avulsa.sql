-- Sem levar o custo da peça avulsa pro cadastro (0118/0120).
-- reprova: 0.9.68 custo-da-avulsa-vai-pro-cadastro
-- reprova: 0.9.69 custo-da-avulsa-vai-pro-cadastro
drop trigger trigger_custo_no_cadastro on ordens_servico_itens;
