-- Sakura System — AutoCenter Edition
-- Migration 0110: arquivos de nota só com o módulo, configurações da loja só
-- gravadas pelo administrador dela.
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: quem não é administrador recebe a recusa no botão "Já cadastrei" do Início; emitir a nota não depende disso
-- contrato-do-anterior: nota-gravada-por-quem-tem-os, aliquota-recusa-com-erro
--
-- Achados da auditoria de segurança de dez/2026 (issues #1364 e #1365).
--
-- O QUE ESTA MIGRATION FAZ:
--   1. O bucket `notas-fiscais` (XML e PDF das notas) deixa de aceitar "qualquer
--      logado" (0023). Agora exige o módulo de Notas Fiscais ou de Ordens de
--      Serviço (os dois que usam nota no programa) e, pra ler, mudar e apagar,
--      que o arquivo seja de uma loja do operador. O caminho que o programa
--      grava (`tipo/AAAA-MM/uuid-nome.xml`) NÃO tem a loja dentro, então a loja
--      vem da linha de `notas_fiscais_arquivos` que aponta pra ele; o arquivinho
--      de valores (`...valores.json`) segue o XML.
--   2. A tabela `notas_fiscais_arquivos` (0032) passa a exigir o mesmo módulo.
--   3. As tabelas `configuracoes_*` (fiscais, garantia, juros, painel do Início,
--      WhatsApp, avaliação, contabilidade e atendimento) separam leitura (quem
--      tem acesso à loja, como hoje) de escrita (só o admin da loja), como o
--      Pix (0081) e a taxa da maquininha (0089) já faziam.
--   4. `confirmar_competencia_fiscal()`: o único jeito de um operador que NÃO é
--      admin gravar na configuração fiscal. É o "confirmei a alíquota do mês",
--      que o programa grava ao autorizar uma NFS-e e no botão do Início; sem
--      esta função, a trava do item 3 quebraria isso.
--
-- Arquivo órfão (subiu, e a linha de `notas_fiscais_arquivos` não gravou): fica
-- visível e apagável por quem tem o módulo, porque o Postgres exige que a
-- policy de LEITURA também deixe ver a linha pra um DELETE achá-la, e o programa
-- apaga o órfão logo depois da falha. O nome é um UUID sorteado; sem linha, não
-- há loja a que ele pertença.
--
-- Residual declarado: o arquivo novo ainda não tem linha (o programa sobe
-- ANTES de gravar), então o INSERT no bucket não tem como saber a loja dele;
-- quem tem o módulo sobe arquivo solto, e o órfão é visível a quem tem o módulo
-- em qualquer loja da empresa.
--
-- Programa antigo com o banco novo (por isso NÃO há versao-minima-do-programa):
-- a única escrita de operador comum que passa a ser recusada é o "confirmei o
-- mês", e ela dá erro (42501), não some calada; nada é apagado.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. Funções de apoio
-- ===================================================================

create or replace function operador_pode_usar_notas()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select (select operador_tem_permissao('notas_fiscais'))
      or (select operador_tem_permissao('ordens_servico'));
$$;

comment on function operador_pode_usar_notas() is
  '#1364. Verdadeiro se o operador logado é ativo e tem o módulo Notas Fiscais ou Ordens de Serviço (admin ativo passa).';

revoke all on function operador_pode_usar_notas() from public, anon;
grant execute on function operador_pode_usar_notas() to authenticated;

-- De que loja é este arquivo do bucket? A linha do XML (ou, pro arquivinho de
-- valores, a linha do XML a que ele pertence) diz. `null` = nenhuma linha
-- aponta pra ele (arquivo órfão: subiu e a linha não gravou).
create or replace function nota_fiscal_arquivo_da_loja(p_nome text)
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select a.loja_id
    from notas_fiscais_arquivos a
   where a.storage_path = p_nome
      or regexp_replace(a.storage_path, '\.xml$', '', 'i') || '.valores.json' = p_nome
   limit 1;
$$;

-- Pode MEXER (ler, trocar, apagar)? Arquivo de uma loja do operador; ou órfão
-- quando `p_orfao_ok` (ver o aviso do cabeçalho).
create or replace function operador_acessa_arquivo_de_nota(p_nome text, p_orfao_ok boolean)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_loja uuid := nota_fiscal_arquivo_da_loja(p_nome);
begin
  if v_loja is null then
    return p_orfao_ok;
  end if;
  return operador_tem_acesso_loja(v_loja);
end;
$$;

comment on function operador_acessa_arquivo_de_nota(text, boolean) is
  '#1364. Verdadeiro se o arquivo do bucket notas-fiscais é de uma loja do operador (a loja vem da linha de notas_fiscais_arquivos). Sem linha: só se p_orfao_ok.';

revoke all on function nota_fiscal_arquivo_da_loja(text) from public, anon, authenticated;
revoke all on function operador_acessa_arquivo_de_nota(text, boolean) from public, anon;
grant execute on function operador_acessa_arquivo_de_nota(text, boolean) to authenticated;

-- Como a loja do arquivo vem da linha, uma linha de outra loja apontando pro
-- mesmo caminho "tomaria" o arquivo. Esta função diz se o caminho (ou o
-- arquivinho de valores dele) já é de uma nota de OUTRA loja.
create or replace function caminho_de_nota_de_outra_loja(p_caminho text, p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from notas_fiscais_arquivos a,
           lateral (select regexp_replace(a.storage_path, '\.xml$', '', 'i') || '.valores.json' as dele,
                           regexp_replace(p_caminho, '\.xml$', '', 'i') || '.valores.json' as novo) v
     where a.loja_id is distinct from p_loja_id
       and (a.storage_path = p_caminho or v.dele = p_caminho or v.dele = v.novo)
  );
$$;

revoke all on function caminho_de_nota_de_outra_loja(text, uuid) from public, anon;
grant execute on function caminho_de_nota_de_outra_loja(text, uuid) to authenticated;

-- ===================================================================
-- 2. O bucket
-- ===================================================================

drop policy if exists "notas_fiscais_storage_acesso_autenticados" on storage.objects;

drop policy if exists "notas_fiscais_storage_leitura" on storage.objects;
create policy "notas_fiscais_storage_leitura" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  );

drop policy if exists "notas_fiscais_storage_insercao" on storage.objects;
create policy "notas_fiscais_storage_insercao" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and (select operador_ativo_com_loja())
    -- o arquivo novo ainda não tem linha; o arquivinho de valores já tem a do
    -- XML, e aí só a loja dela planta
    and operador_acessa_arquivo_de_nota(name, true)
  );

drop policy if exists "notas_fiscais_storage_alteracao" on storage.objects;
create policy "notas_fiscais_storage_alteracao" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  )
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  );

drop policy if exists "notas_fiscais_storage_exclusao" on storage.objects;
create policy "notas_fiscais_storage_exclusao" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
  );

-- ===================================================================
-- 3. A tabela de arquivos de nota
-- ===================================================================

drop policy if exists "notas_fiscais_arquivos_acesso_por_loja" on notas_fiscais_arquivos;

drop policy if exists "notas_fiscais_arquivos_leitura" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_leitura" on notas_fiscais_arquivos
  for select to authenticated
  using (operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas()));

drop policy if exists "notas_fiscais_arquivos_insercao" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_insercao" on notas_fiscais_arquivos
  for insert to authenticated
  with check (
    operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas())
    and not caminho_de_nota_de_outra_loja(storage_path, loja_id)
  );

drop policy if exists "notas_fiscais_arquivos_alteracao" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_alteracao" on notas_fiscais_arquivos
  for update to authenticated
  using (operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas()))
  with check (
    operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas())
    and not caminho_de_nota_de_outra_loja(storage_path, loja_id)
  );

drop policy if exists "notas_fiscais_arquivos_exclusao" on notas_fiscais_arquivos;
create policy "notas_fiscais_arquivos_exclusao" on notas_fiscais_arquivos
  for delete to authenticated
  using (operador_tem_acesso_loja(loja_id) and (select operador_pode_usar_notas()));

-- ===================================================================
-- 4. As configurações da loja: todo mundo da loja lê, só o admin da loja grava
-- ===================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'configuracoes_fiscais_loja', 'configuracoes_garantia', 'configuracoes_juros_parcelas',
    'configuracoes_painel_inicio', 'configuracoes_whatsapp', 'configuracoes_avaliacao',
    'configuracoes_contabilidade', 'configuracoes_atendimento'
  ] loop
    execute format('drop policy if exists %I on %I', t || '_acesso_por_loja', t);

    execute format('drop policy if exists %I on %I', t || '_leitura', t);
    execute format(
      'create policy %I on %I for select to authenticated using (operador_tem_acesso_loja(loja_id))',
      t || '_leitura', t);

    execute format('drop policy if exists %I on %I', t || '_insercao', t);
    execute format(
      'create policy %I on %I for insert to authenticated with check (operador_e_admin_da_loja(loja_id))',
      t || '_insercao', t);

    execute format('drop policy if exists %I on %I', t || '_alteracao', t);
    execute format(
      'create policy %I on %I for update to authenticated using (operador_e_admin_da_loja(loja_id)) with check (operador_e_admin_da_loja(loja_id))',
      t || '_alteracao', t);

    execute format('drop policy if exists %I on %I', t || '_exclusao', t);
    execute format(
      'create policy %I on %I for delete to authenticated using (operador_e_admin_da_loja(loja_id))',
      t || '_exclusao', t);
  end loop;
end
$$;

-- ===================================================================
-- 5. "Confirmei a alíquota do mês": o que o operador comum ainda grava
-- ===================================================================

-- O programa manda o mês do relógio da loja; o banco está em UTC. Compara com o
-- fuso mais adiantado do Brasil (Noronha, UTC-2): nenhuma loja é recusada na
-- virada do mês.
create or replace function competencia_ja_comecou(p_competencia date, p_agora timestamptz)
returns boolean
language sql
set search_path = public
stable
as $$
  select date_trunc('month', p_competencia)::date
      <= date_trunc('month', timezone('America/Noronha', p_agora))::date;
$$;

revoke all on function competencia_ja_comecou(date, timestamptz) from public, anon, authenticated;

create or replace function confirmar_competencia_fiscal(p_loja_id uuid, p_campo text, p_competencia date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (select operador_ativo_com_loja()) or not operador_tem_acesso_loja(p_loja_id) then
    raise exception 'Sem acesso a esta loja.' using errcode = '42501';
  end if;
  if p_campo is null or p_campo not in ('competencia_aliquota_confirmada', 'competencia_tributos_confirmada') then
    raise exception 'Campo não permitido: %', p_campo using errcode = '22023';
  end if;

  -- Mês que não começou calaria o aviso antes da hora.
  if p_competencia is null or not competencia_ja_comecou(p_competencia, now()) then
    raise exception 'Só dá pra confirmar o mês atual (confira a data deste computador).' using errcode = '22023';
  end if;

  if p_campo = 'competencia_aliquota_confirmada' then
    insert into configuracoes_fiscais_loja (loja_id, competencia_aliquota_confirmada, atualizado_em)
    values (p_loja_id, p_competencia, now())
    on conflict (loja_id) do update
      set competencia_aliquota_confirmada = excluded.competencia_aliquota_confirmada,
          atualizado_em = now();
  else
    insert into configuracoes_fiscais_loja (loja_id, competencia_tributos_confirmada, atualizado_em)
    values (p_loja_id, p_competencia, now())
    on conflict (loja_id) do update
      set competencia_tributos_confirmada = excluded.competencia_tributos_confirmada,
          atualizado_em = now();
  end if;
end;
$$;

comment on function confirmar_competencia_fiscal(uuid, text, date) is
  '#1365. Grava só "o mês da alíquota/dos tributos já foi confirmado" na configuração fiscal da loja, pra qualquer operador ativo da loja (autorizar uma NFS-e e o botão do Início). O resto da configuração fiscal é só do admin da loja.';

revoke all on function confirmar_competencia_fiscal(uuid, text, date) from public, anon;
grant execute on function confirmar_competencia_fiscal(uuid, text, date) to authenticated;

insert into schema_versao (versao) values (110) on conflict do nothing;
