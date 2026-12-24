-- Sakura System — AutoCenter Edition
-- TESTE da migration 0110 (número provisório): o bucket e os arquivos de nota
-- fiscal só com o módulo (e por loja), e as configurações da loja só gravadas
-- pelo admin da loja (#1364 e #1365). NÃO é migration e NUNCA deve ser rodado
-- no Supabase de verdade: grava dado de teste. Só dado inventado.
--
-- A promessa:
--   • estrutura: as policies certas, uma por comando, e nenhuma `for all`
--     sobrando (as policies se somam com OU: uma que sobrasse reabriria tudo);
--   • o bucket: quem não tem Notas Fiscais nem Ordens de Serviço não lê, não
--     troca nem apaga; quem é de outra loja não lê nem apaga o arquivo (a loja
--     vem da linha de notas_fiscais_arquivos; o arquivinho de valores segue o
--     XML); o desligado não lê; o operador certo continua lendo, subindo e
--     apagando o do jeito que o programa faz (inclusive o órfão);
--   • a tabela notas_fiscais_arquivos: mesma regra de módulo;
--   • as configurações: o balconista lê e NÃO grava (nem fiscal, nem garantia);
--     o admin da loja grava só na loja dele;
--   • confirmar_competencia_fiscal: o balconista da loja grava SÓ o mês
--     confirmado, nada mais, e só na loja dele; o anônimo não chama.
--
-- As checagens de "não altera / não apaga" são SEM filtro de loja e contam com
-- `get diagnostics ... = row_count` (§6 item 74): um `where` faria a regra de
-- LEITURA valer junto, e o teste passaria pelo motivo errado.
-- Como rodar: `npm run test:sql -- testar-notas-e-configuracoes`.

\ir ../migrations/0110_notas_e_configuracoes_so_com_permissao.sql

do $$
declare
  loja_a    uuid := '0e060000-0000-0000-0000-00000000000a';
  loja_b    uuid := '0e060000-0000-0000-0000-00000000000b';
  o_admin_a uuid := '0e061111-0000-0000-0000-000000000001'; -- admin só da A
  o_notas_a uuid := '0e061111-0000-0000-0000-000000000002'; -- Notas Fiscais, loja A
  o_os_a    uuid := '0e061111-0000-0000-0000-000000000003'; -- Ordens de Serviço, loja A
  o_caixa_a uuid := '0e061111-0000-0000-0000-000000000004'; -- só Caixa, loja A
  o_notas_b uuid := '0e061111-0000-0000-0000-000000000005'; -- Notas Fiscais, loja B
  o_deslig  uuid := '0e061111-0000-0000-0000-000000000006'; -- Notas Fiscais, loja A, desligado
  p_a   text := 'nfe/2026-12/aaaa-nota-a.xml';
  p_a_v text := 'nfe/2026-12/aaaa-nota-a.valores.json';
  p_b   text := 'nfe/2026-12/bbbb-nota-b.xml';
  p_orf text := 'nfe/2026-12/orfao.xml';
  o_velho uuid := '0e061111-0000-0000-0000-000000000007'; -- Notas Fiscais, loja A, login anterior ao "sair de todos"
  p_a2  text := 'nfe/2026-12/dddd-nota-a2.xml';            -- nota da A ainda sem o arquivinho de valores
  saiu  bigint := 1700000000;                              -- a hora do "sair de todos os aparelhos"
  mes   date := date_trunc('month', timezone('America/Sao_Paulo', now()))::date;
  quantas int;
  linhas  int;
  t       text;
  quem    record;
begin
  -- 1. a versão
  if not exists (select 1 from schema_versao where versao = 110) then
    raise exception 'FALHOU 1: a 0110 não gravou a versão 110';
  end if;

  -- 2. as policies: oito tabelas de configuração + a de arquivos, quatro cada, nenhuma `for all`
  foreach t in array array[
    'configuracoes_fiscais_loja', 'configuracoes_garantia', 'configuracoes_juros_parcelas',
    'configuracoes_painel_inicio', 'configuracoes_whatsapp', 'configuracoes_avaliacao',
    'configuracoes_contabilidade', 'configuracoes_atendimento', 'notas_fiscais_arquivos'
  ] loop
    select count(*) into quantas from pg_policies where schemaname = 'public' and tablename = t;
    if quantas <> 4 then
      raise exception 'FALHOU 2: % tem % policies (deviam ser 4, uma por comando)', t, quantas;
    end if;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and cmd = 'ALL') then
      raise exception 'FALHOU 2b: % ainda tem policy for all', t;
    end if;
  end loop;
  -- 2e. o conteúdo: gravar, alterar e apagar as 8 configurações é do admin DA LOJA
  -- (a matriz só prova update/delete onde o cenário tem linha)
  select count(*) into quantas from pg_policies
   where schemaname = 'public'
     and tablename in ('configuracoes_fiscais_loja', 'configuracoes_garantia', 'configuracoes_juros_parcelas',
                       'configuracoes_painel_inicio', 'configuracoes_whatsapp', 'configuracoes_avaliacao',
                       'configuracoes_contabilidade', 'configuracoes_atendimento')
     and ((cmd = 'INSERT' and with_check = 'operador_e_admin_da_loja(loja_id)')
       or (cmd = 'UPDATE' and qual = 'operador_e_admin_da_loja(loja_id)' and with_check = 'operador_e_admin_da_loja(loja_id)')
       or (cmd = 'DELETE' and qual = 'operador_e_admin_da_loja(loja_id)'));
  if quantas <> 24 then
    raise exception 'FALHOU 2e: % de 24 policies de inserir/alterar/apagar exigem o admin da loja', quantas;
  end if;
  select count(*) into quantas from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'notas_fiscais_storage_%';
  if quantas <> 4 then
    raise exception 'FALHOU 2c: o bucket de notas tem % policies (deviam ser 4)', quantas;
  end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
              and policyname = 'notas_fiscais_storage_acesso_autenticados') then
    raise exception 'FALHOU 2d: a policy aberta do bucket (0023) continua lá';
  end if;

  -- Preparo (como dono do banco). O stub local não liga a RLS do storage nem
  -- dá os GRANTs que o Supabase dá; aqui sim, pra medir a policy de verdade.
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.objects to authenticated;
  insert into storage.buckets (id, name, public) values ('notas-fiscais', 'notas-fiscais', false)
    on conflict do nothing;

  insert into lojas (id, nome, cidade, uf) values
    (loja_a, 'Loja A (teste 0110)', 'Araraquara', 'SP'),
    (loja_b, 'Loja B (teste 0110)', 'Araraquara', 'SP');
  insert into auth.users (id) values (o_admin_a), (o_notas_a), (o_os_a), (o_caixa_a), (o_notas_b), (o_deslig), (o_velho)
    on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_admin_a, 't0110_admin_a', 'Dono da A (teste 0110)',  true,  array[]::text[], true),
    (o_notas_a, 't0110_notas_a', 'Notas da A (teste 0110)', false, array['notas_fiscais'], true),
    (o_os_a,    't0110_os_a',    'OS da A (teste 0110)',    false, array['ordens_servico'], true),
    (o_caixa_a, 't0110_caixa_a', 'Caixa da A (teste 0110)', false, array['caixa'], true),
    (o_notas_b, 't0110_notas_b', 'Notas da B (teste 0110)', false, array['notas_fiscais'], true),
    (o_deslig,  't0110_deslig',  'Desligado (teste 0110)',  false, array['notas_fiscais'], false),
    (o_velho,   't0110_velho',   'Login velho (teste 0110)', false, array['notas_fiscais'], true);
  update operadores set sessoes_validas_desde = to_timestamp(saiu) where id = o_velho;
  insert into operador_lojas (operador_id, loja_id) values
    (o_admin_a, loja_a), (o_notas_a, loja_a), (o_os_a, loja_a), (o_caixa_a, loja_a), (o_notas_b, loja_b), (o_deslig, loja_a), (o_velho, loja_a);

  insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
    values (loja_a, 'nfe', '2026-12-01', 'nota-a.xml', p_a),
           (loja_b, 'nfe', '2026-12-01', 'nota-b.xml', p_b),
           (loja_a, 'nfe', '2026-12-01', 'nota-a2.xml', p_a2);
  insert into storage.objects (bucket_id, name) values
    ('notas-fiscais', p_a), ('notas-fiscais', p_a_v), ('notas-fiscais', p_b), ('notas-fiscais', p_orf);
  insert into configuracoes_garantia (loja_id, texto) values (loja_a, 'teste'), (loja_b, 'teste') on conflict do nothing;
  insert into configuracoes_fiscais_loja (loja_id, cnpj) values (loja_a, '00000000000000'), (loja_b, '00000000000000')
    on conflict do nothing;

  set local role authenticated;

  -- 3. quem tem Notas Fiscais, na loja A: lê o XML e o arquivinho de valores da A, e NÃO os da B
  perform set_config('request.jwt.claim.sub', o_notas_a::text, true);
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais' and name in (p_a, p_a_v);
  if quantas <> 2 then raise exception 'FALHOU 3a: Notas da A leu % de 2 arquivos da loja A', quantas; end if;
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais' and name = p_b;
  if quantas <> 0 then raise exception 'FALHOU 3b: Notas da A leu o arquivo da loja B'; end if;
  -- (o órfão, sem linha que aponte pra ele, fica visível: ver o cabeçalho da migration)
  select count(*) into quantas from notas_fiscais_arquivos;
  if quantas <> 2 then raise exception 'FALHOU 3d: Notas da A viu % linhas de notas_fiscais_arquivos (devia ser 2)', quantas; end if;

  -- 4. ... e sobe arquivo novo e apaga o órfão, como o programa faz
  insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/cccc-nova.xml');
  delete from storage.objects where bucket_id = 'notas-fiscais' and name = p_orf;
  get diagnostics linhas = row_count;
  if linhas <> 1 then raise exception 'FALHOU 4: não conseguiu apagar o arquivo órfão (apagou %)', linhas; end if;
  -- ... e NÃO apaga o da loja B
  delete from storage.objects where bucket_id = 'notas-fiscais' and name = p_b;
  get diagnostics linhas = row_count;
  if linhas <> 0 then raise exception 'FALHOU 4b: apagou % arquivo(s) da loja B', linhas; end if;

  -- 5. quem tem Ordens de Serviço também lê (é quem abre a nota na OS)
  perform set_config('request.jwt.claim.sub', o_os_a::text, true);
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais' and name = p_a;
  if quantas <> 1 then raise exception 'FALHOU 5: a OS da A não leu o XML da loja A'; end if;

  -- 6. só Caixa: não lê o bucket, não lê a tabela, não sobe, não apaga
  perform set_config('request.jwt.claim.sub', o_caixa_a::text, true);
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais';
  if quantas <> 0 then raise exception 'FALHOU 6a: o balconista só de Caixa leu % arquivo(s) de nota', quantas; end if;
  select count(*) into quantas from notas_fiscais_arquivos;
  if quantas <> 0 then raise exception 'FALHOU 6b: o balconista só de Caixa leu % linha(s) de notas_fiscais_arquivos', quantas; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/caixa.xml');
    raise exception 'FALHOU 6c: o balconista só de Caixa subiu arquivo de nota';
  exception when insufficient_privilege then null;
  end;
  delete from storage.objects where bucket_id = 'notas-fiscais';
  get diagnostics linhas = row_count;
  if linhas <> 0 then raise exception 'FALHOU 6d: o balconista só de Caixa apagou % arquivo(s)', linhas; end if;
  delete from notas_fiscais_arquivos;
  get diagnostics linhas = row_count;
  if linhas <> 0 then raise exception 'FALHOU 6e: o balconista só de Caixa apagou % linha(s) de notas_fiscais_arquivos', linhas; end if;
  begin
    insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
      values (loja_a, 'nfe', '2026-12-01', 'x.xml', 'nfe/2026-12/x.xml');
    raise exception 'FALHOU 6f: o balconista só de Caixa gravou linha em notas_fiscais_arquivos';
  exception when insufficient_privilege then null;
  end;

  -- 7. outra loja (Notas da B): vê só o da B
  perform set_config('request.jwt.claim.sub', o_notas_b::text, true);
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais' and name in (p_a, p_a_v);
  if quantas <> 0 then raise exception 'FALHOU 7a: Notas da B leu arquivo da loja A'; end if;
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais' and name = p_b;
  if quantas <> 1 then raise exception 'FALHOU 7b: Notas da B não leu o arquivo da loja B'; end if;

  -- 7c. outra loja não "toma" o arquivo gravando uma linha dela com o caminho alheio
  -- (nem o XML, nem o arquivinho, nem um final que dê no mesmo arquivinho)
  foreach t in array array[p_a, p_a_v, 'nfe/2026-12/aaaa-nota-a.XML', 'nfe/2026-12/aaaa-nota-a'] loop
    begin
      insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
        values (loja_b, 'nfe', '2026-12-01', 'x.xml', t);
      raise exception 'FALHOU 7c: a loja B gravou linha apontando pro arquivo da A (%)', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    update notas_fiscais_arquivos set storage_path = p_a where storage_path = p_b;
    raise exception 'FALHOU 7d: a loja B trocou o caminho de uma linha dela pelo da A';
  exception when insufficient_privilege then null;
  end;
  -- ... nem planta o arquivinho de valores de uma nota da A que ainda não tem
  begin
    insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/dddd-nota-a2.valores.json');
    raise exception 'FALHOU 7e: a loja B subiu o arquivinho de valores de uma nota da loja A';
  exception when insufficient_privilege then null;
  end;
  -- o que continua valendo: a linha própria muda (cancelar) e o arquivo novo sobe e registra
  update notas_fiscais_arquivos set status = 'cancelado' where storage_path = p_b;
  get diagnostics linhas = row_count;
  if linhas <> 1 then raise exception 'FALHOU 7f: a loja B não conseguiu cancelar a própria nota'; end if;
  insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/eeee-b.xml');
  insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
    values (loja_b, 'nfe', '2026-12-01', 'b.xml', 'nfe/2026-12/eeee-b.xml');
  -- e a própria loja sobe o arquivinho da nota dela
  perform set_config('request.jwt.claim.sub', o_os_a::text, true);
  insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/dddd-nota-a2.valores.json');

  -- 8. desligado: nada
  perform set_config('request.jwt.claim.sub', o_deslig::text, true);
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais';
  if quantas <> 0 then raise exception 'FALHOU 8a: o operador desligado leu % arquivo(s)', quantas; end if;
  select count(*) into quantas from notas_fiscais_arquivos;
  if quantas <> 0 then raise exception 'FALHOU 8b: o operador desligado leu notas_fiscais_arquivos'; end if;

  -- 8c. desligado e login velho: nem sobem, nem trocam, nem apagam arquivo de nota
  for quem in select * from (values (o_deslig, 'o desligado', saiu + 1), (o_velho, 'o login velho', saiu - 1)) as v(id, nome, iat) loop
    perform set_config('request.jwt.claim.sub', quem.id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', quem.id, 'iat', quem.iat)::text, true);
    -- auth.jwt() do stub lê request.jwt.claim antes de .claims: esvazia o primeiro
    perform set_config('request.jwt.claim', '', true);
    select (select count(*) from storage.objects where bucket_id = 'notas-fiscais')
         + (select count(*) from notas_fiscais_arquivos) into quantas;
    if quantas <> 0 then raise exception 'FALHOU 8c: % leu % arquivo(s)/linha(s) de nota', quem.nome, quantas; end if;
    begin
      insert into storage.objects (bucket_id, name) values ('notas-fiscais', 'nfe/2026-12/' || quem.id || '.xml');
      raise exception 'FALHOU 8d: % subiu arquivo de nota', quem.nome;
    exception when insufficient_privilege then null;
    end;
    update storage.objects set name = name where bucket_id = 'notas-fiscais';
    get diagnostics linhas = row_count;
    if linhas <> 0 then raise exception 'FALHOU 8e: % alterou % arquivo(s)', quem.nome, linhas; end if;
    delete from storage.objects where bucket_id = 'notas-fiscais';
    get diagnostics linhas = row_count;
    if linhas <> 0 then raise exception 'FALHOU 8f: % apagou % arquivo(s)', quem.nome, linhas; end if;
    begin
      perform confirmar_competencia_fiscal(loja_a, 'competencia_aliquota_confirmada', mes);
      raise exception 'FALHOU 8g: % confirmou o mês', quem.nome;
    exception when insufficient_privilege then null;
    end;
  end loop;
  -- o mesmo operador com login novo lê: a recusa acima era do login velho
  perform set_config('request.jwt.claims', json_build_object('sub', o_velho, 'iat', saiu + 1)::text, true);
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais' and name = p_a;
  if quantas <> 1 then raise exception 'FALHOU 8h: com login novo o operador de Notas não leu o XML'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 9. as configurações: o balconista LÊ e NÃO grava
  perform set_config('request.jwt.claim.sub', o_caixa_a::text, true);
  select count(*) into quantas from configuracoes_fiscais_loja where loja_id = loja_a;
  if quantas <> 1 then raise exception 'FALHOU 9a: o balconista não lê a configuração fiscal da própria loja (%)', quantas; end if;
  update configuracoes_fiscais_loja set cnpj = '99999999999999';
  get diagnostics linhas = row_count;
  if linhas <> 0 then raise exception 'FALHOU 9b: o balconista alterou % configuração fiscal', linhas; end if;
  update configuracoes_garantia set texto = 'mudou';
  get diagnostics linhas = row_count;
  if linhas <> 0 then raise exception 'FALHOU 9c: o balconista alterou a garantia'; end if;
  delete from configuracoes_fiscais_loja;
  get diagnostics linhas = row_count;
  if linhas <> 0 then raise exception 'FALHOU 9d: o balconista apagou configuração fiscal'; end if;
  begin
    insert into configuracoes_juros_parcelas (loja_id, numero_parcelas, juros_percentual) values (loja_a, 2, 1);
    raise exception 'FALHOU 9e: o balconista gravou os juros da loja';
  exception when insufficient_privilege then null;
  end;

  -- 10. o admin da A grava a da A, e não toca a da B
  perform set_config('request.jwt.claim.sub', o_admin_a::text, true);
  update configuracoes_fiscais_loja set cnpj = '11111111111111';
  get diagnostics linhas = row_count;
  if linhas <> 1 then raise exception 'FALHOU 10: o admin da A alterou % configuração(ões) fiscal(is) (devia ser só a da A)', linhas; end if;

  -- 11. confirmar_competencia_fiscal: o balconista grava SÓ o mês, só na loja dele
  perform set_config('request.jwt.claim.sub', o_caixa_a::text, true);
  perform confirmar_competencia_fiscal(loja_a, 'competencia_aliquota_confirmada', mes);
  perform confirmar_competencia_fiscal(loja_a, 'competencia_tributos_confirmada', mes);
  reset role;
  if not exists (select 1 from configuracoes_fiscais_loja
                  where loja_id = loja_a and competencia_aliquota_confirmada = mes
                    and competencia_tributos_confirmada = mes and cnpj = '11111111111111') then
    raise exception 'FALHOU 11a: a confirmação não gravou, ou mexeu em outra coluna';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_caixa_a::text, true);
  begin
    perform confirmar_competencia_fiscal(loja_b, 'competencia_aliquota_confirmada', mes);
    raise exception 'FALHOU 11b: gravou a confirmação na loja B';
  exception when insufficient_privilege then null;
  end;
  begin
    perform confirmar_competencia_fiscal(loja_a, 'cnpj', mes);
    raise exception 'FALHOU 11c: aceitou gravar outra coluna';
  exception when invalid_parameter_value then null;
  end;
  -- 11d. mês que ainda não começou não se confirma (calaria o aviso antes da hora);
  -- nem vazio, nem sem dizer o campo. O mês passado continua aceito.
  foreach t in array array[(mes + interval '1 month')::date::text, (mes + interval '2 months')::date::text, null] loop
    begin
      perform confirmar_competencia_fiscal(loja_a, 'competencia_aliquota_confirmada', t::date);
      raise exception 'FALHOU 11d: aceitou a competência %', coalesce(t, '(vazia)');
    exception when invalid_parameter_value then null;
    end;
  end loop;
  begin
    perform confirmar_competencia_fiscal(loja_a, null, mes);
    raise exception 'FALHOU 11f: aceitou campo vazio';
  exception when invalid_parameter_value then null;
  end;
  perform confirmar_competencia_fiscal(loja_a, 'competencia_tributos_confirmada', (mes - interval '1 month')::date);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    perform confirmar_competencia_fiscal(loja_a, 'competencia_aliquota_confirmada', mes);
    raise exception 'FALHOU 11e: o anônimo chamou a função';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- 12. a virada do mês, com a hora na mão: o programa manda o mês do relógio da
  -- loja, e o banco (em UTC) não pode recusar o mês que já começou na loja
  if not competencia_ja_comecou(date '2027-01-01', timestamptz '2027-01-01 00:00:00-03')   -- Brasília, 1º minuto
     or not competencia_ja_comecou(date '2027-01-01', timestamptz '2027-01-01 00:00:00-02') -- Noronha, o mais adiantado
     or not competencia_ja_comecou(date '2026-12-01', timestamptz '2026-12-31 22:00:00-03') -- já é janeiro em UTC
     or not competencia_ja_comecou(date '2026-12-01', timestamptz '2027-01-01 00:00:00-05') -- Acre, ainda dezembro
     or competencia_ja_comecou(date '2027-01-01', timestamptz '2026-12-31 22:00:00-03')     -- véspera às 22h
     or competencia_ja_comecou(date '2027-02-01', timestamptz '2027-01-31 12:00:00-03') then
    raise exception 'FALHOU 12: a regra do mês recusou o mês que já começou, ou aceitou um que não começou';
  end if;

  -- Limpeza
  delete from storage.objects where bucket_id = 'notas-fiscais';
  delete from notas_fiscais_arquivos where loja_id in (loja_a, loja_b);
  delete from configuracoes_juros_parcelas where loja_id in (loja_a, loja_b);
  delete from configuracoes_garantia where loja_id in (loja_a, loja_b);
  delete from configuracoes_fiscais_loja where loja_id in (loja_a, loja_b);
  delete from operador_lojas where loja_id in (loja_a, loja_b);
  delete from operadores where id in (o_admin_a, o_notas_a, o_os_a, o_caixa_a, o_notas_b, o_deslig, o_velho);
  delete from auth.users where id in (o_admin_a, o_notas_a, o_os_a, o_caixa_a, o_notas_b, o_deslig, o_velho);
  delete from lojas where id in (loja_a, loja_b);

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end
$$;
