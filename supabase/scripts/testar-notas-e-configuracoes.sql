-- Sakura System — AutoCenter Edition
-- TESTE da migration 0106 (número provisório): o bucket e os arquivos de nota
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

\ir ../migrations/0106_notas_e_configuracoes_so_com_permissao.sql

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
  quantas int;
  linhas  int;
  t       text;
begin
  -- 1. a versão
  if not exists (select 1 from schema_versao where versao = 106) then
    raise exception 'FALHOU 1: a 0106 não gravou a versão 106';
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
    (loja_a, 'Loja A (teste 0106)', 'Araraquara', 'SP'),
    (loja_b, 'Loja B (teste 0106)', 'Araraquara', 'SP');
  insert into auth.users (id) values (o_admin_a), (o_notas_a), (o_os_a), (o_caixa_a), (o_notas_b), (o_deslig)
    on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_admin_a, 't0106_admin_a', 'Dono da A (teste 0106)',  true,  array[]::text[], true),
    (o_notas_a, 't0106_notas_a', 'Notas da A (teste 0106)', false, array['notas_fiscais'], true),
    (o_os_a,    't0106_os_a',    'OS da A (teste 0106)',    false, array['ordens_servico'], true),
    (o_caixa_a, 't0106_caixa_a', 'Caixa da A (teste 0106)', false, array['caixa'], true),
    (o_notas_b, 't0106_notas_b', 'Notas da B (teste 0106)', false, array['notas_fiscais'], true),
    (o_deslig,  't0106_deslig',  'Desligado (teste 0106)',  false, array['notas_fiscais'], false);
  insert into operador_lojas (operador_id, loja_id) values
    (o_admin_a, loja_a), (o_notas_a, loja_a), (o_os_a, loja_a), (o_caixa_a, loja_a), (o_notas_b, loja_b), (o_deslig, loja_a);

  insert into notas_fiscais_arquivos (loja_id, tipo, competencia, nome_arquivo, storage_path)
    values (loja_a, 'nfe', '2026-12-01', 'nota-a.xml', p_a),
           (loja_b, 'nfe', '2026-12-01', 'nota-b.xml', p_b);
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
  if quantas <> 1 then raise exception 'FALHOU 3d: Notas da A viu % linhas de notas_fiscais_arquivos (devia ser 1)', quantas; end if;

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

  -- 8. desligado: nada
  perform set_config('request.jwt.claim.sub', o_deslig::text, true);
  select count(*) into quantas from storage.objects where bucket_id = 'notas-fiscais';
  if quantas <> 0 then raise exception 'FALHOU 8a: o operador desligado leu % arquivo(s)', quantas; end if;
  select count(*) into quantas from notas_fiscais_arquivos;
  if quantas <> 0 then raise exception 'FALHOU 8b: o operador desligado leu notas_fiscais_arquivos'; end if;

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
  perform confirmar_competencia_fiscal(loja_a, 'competencia_aliquota_confirmada', date '2026-12-01');
  perform confirmar_competencia_fiscal(loja_a, 'competencia_tributos_confirmada', date '2026-12-01');
  reset role;
  if not exists (select 1 from configuracoes_fiscais_loja
                  where loja_id = loja_a and competencia_aliquota_confirmada = date '2026-12-01'
                    and competencia_tributos_confirmada = date '2026-12-01' and cnpj = '11111111111111') then
    raise exception 'FALHOU 11a: a confirmação não gravou, ou mexeu em outra coluna';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', o_caixa_a::text, true);
  begin
    perform confirmar_competencia_fiscal(loja_b, 'competencia_aliquota_confirmada', date '2026-12-01');
    raise exception 'FALHOU 11b: gravou a confirmação na loja B';
  exception when insufficient_privilege then null;
  end;
  begin
    perform confirmar_competencia_fiscal(loja_a, 'cnpj', date '2026-12-01');
    raise exception 'FALHOU 11c: aceitou gravar outra coluna';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub', o_deslig::text, true);
  begin
    perform confirmar_competencia_fiscal(loja_a, 'competencia_aliquota_confirmada', date '2026-11-01');
    raise exception 'FALHOU 11d: o desligado gravou a confirmação';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    perform confirmar_competencia_fiscal(loja_a, 'competencia_aliquota_confirmada', date '2026-11-01');
    raise exception 'FALHOU 11e: o anônimo chamou a função';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Limpeza
  delete from storage.objects where bucket_id = 'notas-fiscais';
  delete from notas_fiscais_arquivos where loja_id in (loja_a, loja_b);
  delete from configuracoes_juros_parcelas where loja_id in (loja_a, loja_b);
  delete from configuracoes_garantia where loja_id in (loja_a, loja_b);
  delete from configuracoes_fiscais_loja where loja_id in (loja_a, loja_b);
  delete from operador_lojas where loja_id in (loja_a, loja_b);
  delete from operadores where id in (o_admin_a, o_notas_a, o_os_a, o_caixa_a, o_notas_b, o_deslig);
  delete from auth.users where id in (o_admin_a, o_notas_a, o_os_a, o_caixa_a, o_notas_b, o_deslig);
  delete from lojas where id in (loja_a, loja_b);

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end
$$;
