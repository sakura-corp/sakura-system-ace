-- Migration 0105: as 4 permissões finas existem, sem tirar nada de ninguém
-- (Leva 9 · onda 0 · 0.4, #1319)
--
-- NUMERAÇÃO. Escrita como 0103 e renumerada no merge, decisão da dona
-- (21/12/2026): a 0103 (#1398) e a 0104 (#1396) entraram antes; esta é a 0105.
--
-- ESPERA OS COMPUTADORES. O formulário de operador até a 0.9.66 só tem as
-- caixinhas de módulo: quem clica em qualquer caixinha e salva apaga as chaves
-- que não têm caixinha (as 4 desta migration). A 0.9.67 traz as 4 caixinhas.
-- Então, ao contrário do normal:
--   1. publicar e liberar a 0.9.67. Ela funciona SEM esta migration (as
--      caixinhas aparecem desmarcadas e nada trava ainda);
--   2. só então rodar esta (o botão a solta quando todos estão na 0.9.67).
-- Se a versão com as caixinhas sair com outro número, mudar esta linha E o
-- `105:` de src/schemas/versaoEsquema.ts (um teste confere que os dois batem).
-- Decisão da dona, 21/12/2026.
-- versao-minima-do-programa: 0.9.67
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

insert into schema_versao (versao) values (105) on conflict do nothing;
