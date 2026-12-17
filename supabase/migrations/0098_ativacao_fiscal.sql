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
