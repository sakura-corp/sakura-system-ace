-- Sakura System — AutoCenter Edition
-- Migration 0122: "Só consulta" vê e não grava (Leva 9 · onda 0 · 0.14, #1329)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: os botões de gravar continuam ligados pra quem é só consulta; ao salvar, aparece a recusa em português (em algumas funções da OS, "não foi encontrada") e nada é gravado
-- contrato-do-anterior: so-consulta-ve-e-nao-grava, os-nova, encerrar-os, faturar-os, estoque-le-e-grava, nota-gravada-por-quem-tem-os
--
-- NUMERAÇÃO. Provisória: pega o próximo número livre na hora do merge (decisão
-- da dona, 11/12/2026). A do #1324 também é 0122 e tem que entrar ANTES: ela recria
-- policies de `ordens_servico`, e a parte 2 daqui lê a regra que está no banco e
-- troca só a função. Na ordem contrária, essas duas voltariam à pergunta antiga.
--
-- A REGRA. Quem tem a permissão fina `so_consulta` lê o que os módulos dele
-- deixam e não grava nada, nem pela API. Administrador passa, como nas outras
-- finas. Três camadas, porque nenhuma cobre tudo sozinha:
--   1. as policies de escrita perguntam `operador_pode_alterar(modulo)`: tem o
--      módulo E não é só consulta;
--   2. um gatilho por comando em cada tabela. Ele pega as funções
--      `security definer` (cadastro rápido, mês confirmado, limpar custo), que
--      passam por cima da RLS, e dá a frase: a RLS sozinha faz `update` e
--      `delete` "funcionarem" mexendo em zero linhas. Função que começa com
--      `select ... for update` para antes (a RLS esconde a linha) e responde
--      "não foi encontrada" ou falso: também não grava, só não dá a frase;
--   3. emitir e cancelar nota: quem grava é a função da internet, com a chave de
--      serviço, que não passa por 1 nem por 2. Ela pergunta antes a
--      `pode_usar_focus_nfe`, que passa a recusar.
--
-- O QUE QUEM É SÓ CONSULTA AINDA GRAVA, de propósito: a própria sessão (sair de
-- todos os aparelhos, trocar a senha: `operadores`) e o registro do computador
-- que abriu o programa (`computadores`). `auditoria` é o banco que escreve.
--
-- Só restringe, e só quem está com a caixinha "Só consulta" marcada. A 0105 não
-- a deu a ninguém; o aviso no fim CONTA quem está com ela (sem nome).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. As duas perguntas
-- ===================================================================
-- Olha também a lista antiga (`permissoes`), como `operador_tem_permissao`: a
-- 0.9.67 gravava a caixinha lá.
create or replace function operador_so_consulta()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
     where id = auth.uid()
       and admin = false
       and ('so_consulta' = any (permissoes_finas) or 'so_consulta' = any (permissoes))
  );
$$;

comment on function operador_so_consulta() is
  'Leva 9 / 0.14 (0122, #1329). Verdadeiro se quem está logado tem a permissão fina so_consulta e não é administrador.';

revoke all on function operador_so_consulta() from public, anon;
grant execute on function operador_so_consulta() to authenticated;

create or replace function operador_pode_alterar(modulo text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_tem_permissao(modulo) and not operador_so_consulta();
$$;

comment on function operador_pode_alterar(text) is
  'Leva 9 / 0.14 (0122, #1329). Tem o módulo (ou a permissão fina) E não é só consulta. É a pergunta de toda policy de ESCRITA; a de leitura continua em operador_tem_permissao(). Usar como (select operador_pode_alterar(...)).';

revoke all on function operador_pode_alterar(text) from public, anon;
grant execute on function operador_pode_alterar(text) to authenticated;

-- ===================================================================
-- 2. As policies de escrita
-- ===================================================================
-- As duas `for all` viram uma por comando: a leitura fica igual, a escrita trava.
drop policy if exists "funcionario_filhos_acesso" on funcionario_filhos;
drop policy if exists "funcionario_filhos_leitura" on funcionario_filhos;
create policy "funcionario_filhos_leitura" on funcionario_filhos
  for select to authenticated
  using (
    (select operador_tem_permissao('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );
drop policy if exists "funcionario_filhos_insercao" on funcionario_filhos;
create policy "funcionario_filhos_insercao" on funcionario_filhos
  for insert to authenticated
  with check (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );
drop policy if exists "funcionario_filhos_alteracao" on funcionario_filhos;
create policy "funcionario_filhos_alteracao" on funcionario_filhos
  for update to authenticated
  using (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  )
  with check (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );
drop policy if exists "funcionario_filhos_exclusao" on funcionario_filhos;
create policy "funcionario_filhos_exclusao" on funcionario_filhos
  for delete to authenticated
  using (
    (select operador_pode_alterar('funcionarios'))
    and exists (select 1 from funcionarios f
                 where f.id = funcionario_filhos.funcionario_id and operador_tem_acesso_loja(f.loja_id))
  );

drop policy if exists "whatsapp_mensagens_acesso_por_loja" on whatsapp_mensagens;
drop policy if exists "whatsapp_mensagens_leitura" on whatsapp_mensagens;
create policy "whatsapp_mensagens_leitura" on whatsapp_mensagens
  for select to authenticated
  using (operador_tem_acesso_loja(loja_id));
drop policy if exists "whatsapp_mensagens_insercao" on whatsapp_mensagens;
create policy "whatsapp_mensagens_insercao" on whatsapp_mensagens
  for insert to authenticated
  with check (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()));
drop policy if exists "whatsapp_mensagens_alteracao" on whatsapp_mensagens;
create policy "whatsapp_mensagens_alteracao" on whatsapp_mensagens
  for update to authenticated
  using (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()))
  with check (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()));
drop policy if exists "whatsapp_mensagens_exclusao" on whatsapp_mensagens;
create policy "whatsapp_mensagens_exclusao" on whatsapp_mensagens
  for delete to authenticated
  using (operador_tem_acesso_loja(loja_id) and not (select operador_so_consulta()));

-- Todas as outras: a regra que está no banco, trocando só a função. Copiar aqui
-- o texto de cada uma (são mais de 60) desfaria calado o que outra migration da
-- fila mudou nelas. Na segunda rodada não acha mais nada pra trocar.
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and cmd in ('INSERT', 'UPDATE', 'DELETE')
       and concat(qual, with_check) like '%operador_tem_permissao%'
  loop
    execute format('alter policy %I on %I', p.policyname, p.tablename)
      || coalesce(' using (' || replace(p.qual, 'operador_tem_permissao', 'operador_pode_alterar') || ')', '')
      || coalesce(' with check (' || replace(p.with_check, 'operador_tem_permissao', 'operador_pode_alterar') || ')', '');
  end loop;

  -- Os arquivos de nota perguntam por `operador_pode_usar_notas()`, que a
  -- leitura também usa: aqui a trava entra ao lado.
  for p in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and tablename = 'notas_fiscais_arquivos'
       and cmd in ('INSERT', 'UPDATE', 'DELETE')
       and concat(qual, with_check) not like '%operador_so_consulta%'
  loop
    execute format('alter policy %I on %I', p.policyname, p.tablename)
      || coalesce(' using ((' || p.qual || ') and not (select operador_so_consulta()))', '')
      || coalesce(' with check ((' || p.with_check || ') and not (select operador_so_consulta()))', '');
  end loop;
end;
$$;

-- O bucket das notas (as da 0110, com a trava). A leitura não muda.
drop policy if exists "notas_fiscais_storage_insercao" on storage.objects;
create policy "notas_fiscais_storage_insercao" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and (select operador_ativo_com_loja())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  );
drop policy if exists "notas_fiscais_storage_alteracao" on storage.objects;
create policy "notas_fiscais_storage_alteracao" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  )
  with check (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  );
drop policy if exists "notas_fiscais_storage_exclusao" on storage.objects;
create policy "notas_fiscais_storage_exclusao" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'notas-fiscais'
    and (select operador_pode_usar_notas())
    and operador_acessa_arquivo_de_nota(name, true)
    and not (select operador_so_consulta())
  );

-- ===================================================================
-- 3. O gatilho: as funções que gravam, e a frase
-- ===================================================================
-- Por comando, e não por linha: dispara uma vez, e dispara mesmo quando a RLS
-- deixaria zero linhas. A chave de serviço e o SQL direto não têm `auth.uid()`:
-- passam. A frase é a de TEXTO_SO_CONSULTA, no programa.
create or replace function so_consulta_nao_grava()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is not null and operador_so_consulta() then
    raise exception 'Seu usuário é "Só consulta": pode ver, mas não grava.'
      using errcode = 'insufficient_privilege', hint = 'so_consulta';
  end if;
  return null;
end;
$$;

comment on function so_consulta_nao_grava() is
  'Leva 9 / 0.14 (0122, #1329). Gatilho por comando em toda tabela (menos auditoria, computadores, operadores e schema_versao): quem é só consulta não grava, nem por função security definer.';

revoke all on function so_consulta_nao_grava() from public, anon, authenticated;

-- Tabela que nascer depois desta precisa do gatilho na migration dela:
-- testar-so-consulta.sql reprova se faltar.
do $$
declare
  t record;
begin
  for t in
    select relname from pg_class
     where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
       and relname not in ('auditoria', 'computadores', 'operadores', 'schema_versao')
  loop
    execute format('drop trigger if exists trigger_so_consulta_nao_grava on %I', t.relname);
    execute format('create trigger trigger_so_consulta_nao_grava before insert or update or delete on %I '
                   'for each statement execute function so_consulta_nao_grava()', t.relname);
  end loop;
end;
$$;

-- ===================================================================
-- 4. Emitir e cancelar nota
-- ===================================================================
-- O corpo é o da 0057; muda só a trava em 'emitir' e 'cancelar'.
create or replace function pode_usar_focus_nfe(p_loja_id uuid, p_acao text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_tem_acesso_loja(p_loja_id)
     and case p_acao
           when 'cancelar' then operador_pode_alterar('notas_fiscais')
           when 'emitir'   then operador_pode_alterar('ordens_servico')
                             or operador_pode_alterar('notas_fiscais')
           when 'consultar' then operador_tem_permissao('ordens_servico')
                             or operador_tem_permissao('notas_fiscais')
           when 'baixar'   then operador_tem_permissao('ordens_servico')
                             or operador_tem_permissao('notas_fiscais')
           else false
         end;
$$;

-- ===================================================================
-- 5. Só conta (sem nome) quem para de gravar
-- ===================================================================
do $$
declare
  v_quantos integer;
begin
  select count(*) into v_quantos from operadores
   where ativo and not admin
     and ('so_consulta' = any (permissoes_finas) or 'so_consulta' = any (permissoes));
  if v_quantos > 0 then
    raise notice '% operador(es) ativo(s) com "Só consulta" marcada param de gravar agora. Conferir em Configurações se é de propósito.', v_quantos;
  end if;
end;
$$;

insert into schema_versao (versao) values (122) on conflict do nothing;
