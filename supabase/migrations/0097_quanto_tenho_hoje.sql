-- Sakura System — AutoCenter Edition
-- Migration 0097: o "quanto tenho hoje" de cada loja (#1177).
--
-- NÚMERO PROVISÓRIO. A 0095 e a 0096 estão em PRs abertos; esta nasceu 0097
-- pra não colidir com elas. O número final é a Sofia quem confirma, na hora de
-- mesclar (o teste de numeração não aceita buraco, então enquanto a 0095 e a
-- 0096 não entram na `main`, esta não fica verde sozinha).
--
-- O PROBLEMA. O cartão "Próximos 30 dias" de Relações começa do zero e se
-- chama "quanto falta cobrir", porque o programa não sabe quanto dinheiro a
-- loja tem hoje. Sem esse número, ele não consegue dizer "vai faltar dinheiro?
-- quando?" — só quanto entra e sai.
--
-- A DECISÃO (desenho da #1086; Sofia, 24/11/2026). O dono digita, no próprio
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
