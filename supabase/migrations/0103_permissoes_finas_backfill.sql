-- Migration 0103: as 4 permissões finas existem, sem tirar nada de ninguém
-- (Leva 9 · onda 0 · 0.4, #1319)
--
-- ⚠️ NÚMERO PROVISÓRIO: renumerar na hora do merge, decisão da dona (a fila da
-- Leva 8 vai primeiro).
--
-- As permissões finas moram na MESMA lista `operadores.permissoes` dos módulos
-- (é um `text[]`, e `operador_tem_permissao(text)` aceita qualquer texto): não
-- há coluna nova nem função nova. O que esta migration faz é só dar as chaves
-- a quem já tinha o acesso, pra que as travas das issues seguintes
-- (0.6, 0.9, 0.12, 0.13, 0.14) não tirem nada de ninguém no dia em que ligarem:
--   • `os_comercial` ("Preço, desconto e aprovar orçamento"): todo operador que
--     tem o módulo Ordens de Serviço;
--   • `os_faturar` ("Faturar e receber"): todo operador que tem Ordens de
--     Serviço, Contas a Receber OU Caixa (decisão da dona, 17/12: ninguém perde
--     o receber; quem hoje recebe pelo Contas a Receber ou pelo Caixa ganha);
--   • `ver_custo` ("Ver custo e lucro"): todo operador que hoje vê custo, ou
--     seja, que tem OS, Caixa, Estoque, Relações ou Funcionários;
--   • `so_consulta`: ninguém. É a trava que RESTRINGE.
-- Administrador não entra: ele passa em tudo pela própria marca `admin`.
-- Operador criado DEPOIS desta migration nasce sem as chaves (o padrão da
-- coluna continua `{}`): quem cria marca as caixinhas na tela.
--
-- Idempotente: só acrescenta a chave que falta, nunca duplica nem remove.

update operadores o
   set permissoes = o.permissoes || array(
         select k
           from unnest(array['os_comercial']) as k
          where not (k = any (o.permissoes))
       )
 where o.admin = false
   and 'ordens_servico' = any (o.permissoes)
   and not (o.permissoes @> array['os_comercial']);

update operadores o
   set permissoes = o.permissoes || array['os_faturar']
 where o.admin = false
   and o.permissoes && array['ordens_servico', 'contas_receber', 'caixa']
   and not ('os_faturar' = any (o.permissoes));

update operadores o
   set permissoes = o.permissoes || array['ver_custo']
 where o.admin = false
   and o.permissoes && array['ordens_servico', 'caixa', 'estoque', 'relatorios', 'funcionarios']
   and not ('ver_custo' = any (o.permissoes));

insert into schema_versao (versao) values (103) on conflict do nothing;
