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
