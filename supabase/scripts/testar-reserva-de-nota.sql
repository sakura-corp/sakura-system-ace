-- Sakura System — AutoCenter Edition
-- TESTE do rascunho `supabase/rascunhos/reserva-de-nota.sql` (#369). NÃO é
-- migration e NUNCA deve ser rodado no Supabase de verdade: grava dado de teste
-- e abre ligações (dblink) de volta pro próprio banco descartável.
--
-- Como rodar: `npm run test:sql -- testar-reserva-de-nota`.

\set ON_ERROR_STOP 1
-- Duas vezes: tem que ser idempotente.
\ir ../rascunhos/reserva-de-nota.sql
\ir ../rascunhos/reserva-de-nota.sql

create extension if not exists dblink;

insert into lojas (id, nome, cidade, uf) values
  ('36900000-0000-0000-0000-00000000000a', 'Loja A (teste reserva)', 'Cidade', 'SP'),
  ('36900000-0000-0000-0000-00000000000b', 'Loja B (teste reserva)', 'Cidade', 'SP');
insert into auth.users (id) select ('36911111-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 4) n;
insert into operadores (id, usuario, nome, admin, permissoes, permissoes_finas, ativo) values
  ('36911111-0000-0000-0000-000000000001', 'tres_os', 'Operadora Exemplo', false, array['painel','ordens_servico'], '{}', true),
  ('36911111-0000-0000-0000-000000000002', 'tres_caixa', 'Caixa Exemplo', false, array['painel','caixa'], '{}', true),
  ('36911111-0000-0000-0000-000000000003', 'tres_consulta', 'Consulta Exemplo', false, array['painel','ordens_servico'], array['so_consulta'], true),
  ('36911111-0000-0000-0000-000000000004', 'tres_b', 'Operadora da B', false, array['painel','ordens_servico'], '{}', true);
insert into operador_lojas (operador_id, loja_id) values
  ('36911111-0000-0000-0000-000000000001', '36900000-0000-0000-0000-00000000000a'),
  ('36911111-0000-0000-0000-000000000002', '36900000-0000-0000-0000-00000000000a'),
  ('36911111-0000-0000-0000-000000000003', '36900000-0000-0000-0000-00000000000a'),
  ('36911111-0000-0000-0000-000000000004', '36900000-0000-0000-0000-00000000000b');
insert into clientes (id, nome) values ('36922222-0000-0000-0000-000000000001', 'Cliente (teste reserva)');
insert into veiculos (id, cliente_id, placa) values
  ('36933333-0000-0000-0000-000000000001', '36922222-0000-0000-0000-000000000001', 'TST3G69');
insert into ordens_servico (id, loja_id, cliente_id, veiculo_id, km_entrada, status)
  select ('36944444-0000-0000-0000-00000000000' || n)::uuid, '36900000-0000-0000-0000-00000000000a',
         '36922222-0000-0000-0000-000000000001', '36933333-0000-0000-0000-000000000001', 1000, 'concluida'
    from generate_series(1, 5) n;

-- Roda como o operador e devolve 'ok' ou a dica/frase da recusa.
create function pg_temp.como(p_quem int, p_sql text) returns text language plpgsql as $$
declare v_dica text; v_frase text;
begin
  perform set_config('request.jwt.claim.sub', '36911111-0000-0000-0000-00000000000' || p_quem, true);
  set local role authenticated;
  execute p_sql;
  reset role;
  return 'ok';
exception when others then
  get stacked diagnostics v_dica = pg_exception_hint, v_frase = message_text;
  reset role;
  return coalesce(nullif(v_dica, ''), v_frase);
end $$;

create function pg_temp.reservar(p_quem int, p_os int, p_tipo text, p_ref text) returns text language sql as $$
  select pg_temp.como(p_quem, format('select reservar_nota(%L, %L, %L)', '36944444-0000-0000-0000-00000000000' || p_os, p_tipo, p_ref));
$$;
create function pg_temp.exige(p_nome text, p_veio text, p_esperado text) returns void language plpgsql as $$
begin
  if p_veio is null or p_veio !~ p_esperado then raise exception 'FALHOU (%): esperava "%", veio "%"', p_nome, p_esperado, p_veio; end if;
end $$;
create function pg_temp.guardar_nota(p_os int, p_ref text, p_origem text default 'automatica', p_status text default 'autorizado') returns void language sql as $$
  insert into notas_fiscais_arquivos (tipo, competencia, nome_arquivo, storage_path, ordem_servico_id, loja_id, origem, status, focus_nfe_ref)
  values ('nfe', current_date, 'n.xml', 'nfe/2026-12/' || coalesce(p_ref, gen_random_uuid()::text) || '.xml',
          ('36944444-0000-0000-0000-00000000000' || p_os)::uuid, '36900000-0000-0000-0000-00000000000a', p_origem, p_status, p_ref);
$$;

do $$
declare n int;
begin
  -- 1. A segunda nota da mesma venda é recusada; a de outro tipo e a de outra OS, não.
  perform pg_temp.exige('1a', pg_temp.reservar(1, 1, 'nfe', 'r1'), '^ok$');
  perform pg_temp.exige('1b', pg_temp.reservar(1, 1, 'nfe', 'r2'), '^nota_em_andamento$');
  perform pg_temp.exige('1c mesma tentativa', pg_temp.reservar(1, 1, 'nfe', 'r1'), '^ok$');
  perform pg_temp.exige('1d outro tipo', pg_temp.reservar(1, 1, 'nfse', 's1'), '^ok$');
  perform pg_temp.exige('1e outra OS', pg_temp.reservar(1, 2, 'nfe', 'r3'), '^ok$');

  -- 2. Autorizada continua segurando; cancelada solta, e dá pra emitir de novo.
  perform pg_temp.guardar_nota(1, 'r1');
  perform pg_temp.exige('2a', (select situacao from notas_fiscais_reservas where ref = 'r1'), '^autorizada$');
  perform pg_temp.exige('2b', pg_temp.reservar(1, 1, 'nfe', 'r4'), '^nota_ja_emitida$');
  perform pg_temp.exige('2c autorizada não se solta', pg_temp.como(1, $q$select soltar_reserva_de_nota('36900000-0000-0000-0000-00000000000a', 'r1', 'teste')$q$), '^ok$');
  perform pg_temp.exige('2d', (select situacao from notas_fiscais_reservas where ref = 'r1'), '^autorizada$');
  update notas_fiscais_arquivos set status = 'cancelado' where focus_nfe_ref = 'r1';
  perform pg_temp.exige('2e', (select situacao from notas_fiscais_reservas where ref = 'r1'), '^cancelada$');
  perform pg_temp.exige('2f reemitir', pg_temp.reservar(1, 1, 'nfe', 'r5'), '^ok$');

  -- 3. Recusada pela SEFAZ: solta com motivo, e só com motivo.
  perform pg_temp.exige('3a', pg_temp.como(1, $q$select soltar_reserva_de_nota('36900000-0000-0000-0000-00000000000a', 'r5', ' ')$q$), 'por que');
  perform pg_temp.exige('3b', pg_temp.reservar(1, 1, 'nfe', 'r6'), '^nota_em_andamento$');
  perform pg_temp.exige('3c', pg_temp.como(1, $q$select soltar_reserva_de_nota('36900000-0000-0000-0000-00000000000a', 'r5', 'Rejeição 778')$q$), '^ok$');
  perform pg_temp.exige('3d', pg_temp.reservar(1, 1, 'nfe', 'r6'), '^ok$');

  -- 4. A resposta atrasada: a nota saiu depois de solta. O registro entra do
  --    mesmo jeito (a nota vale lá fora) e nada trava, mesmo com outra reserva viva.
  perform pg_temp.guardar_nota(1, 'r5');
  perform pg_temp.exige('4a', (select situacao from notas_fiscais_reservas where ref = 'r5'), '^duplicada$');
  perform pg_temp.exige('4b a outra segue viva', (select situacao from notas_fiscais_reservas where ref = 'r6'), '^processando$');
  --    Solta a outra: a que saiu continua segurando a venda, até ser cancelada.
  perform pg_temp.exige('4c', pg_temp.como(1, $q$select soltar_reserva_de_nota('36900000-0000-0000-0000-00000000000a', 'r6', 'não chegou')$q$), '^ok$');
  perform pg_temp.exige('4d', pg_temp.reservar(1, 1, 'nfe', 'r9'), '^nota_ja_emitida$');
  update notas_fiscais_arquivos set status = 'cancelado' where focus_nfe_ref = 'r5';
  perform pg_temp.exige('4e', pg_temp.reservar(1, 1, 'nfe', 'r9'), '^ok$');

  -- 5. Nota que a versão anterior do programa emitiu, sem reserva, também segura;
  --    a enviada à mão e a cancelada não.
  perform pg_temp.guardar_nota(3, null, 'manual', null);
  perform pg_temp.guardar_nota(3, 'velha-1', 'automatica', 'cancelado');
  perform pg_temp.exige('5a', pg_temp.reservar(1, 3, 'nfe', 'r7'), '^ok$');
  perform pg_temp.guardar_nota(4, 'velha-2');
  perform pg_temp.exige('5b', pg_temp.reservar(1, 4, 'nfe', 'r8'), '^nota_ja_emitida$');

  -- 6. Quem pode: só quem emite nota, na loja dele, e só pelas funções.
  perform pg_temp.exige('6a caixa', pg_temp.reservar(2, 5, 'nfe', 'x1'), 'não tem permissão');
  perform pg_temp.exige('6b só consulta', pg_temp.reservar(3, 5, 'nfe', 'x2'), 'permissão|consulta');
  perform pg_temp.exige('6c outra loja', pg_temp.reservar(4, 5, 'nfe', 'x3'), 'não tem permissão');
  perform pg_temp.exige('6d OS que não existe', pg_temp.reservar(1, 9, 'nfe', 'x4'), 'não tem permissão');
  perform pg_temp.exige('6e outra loja solta', pg_temp.como(4, $q$select soltar_reserva_de_nota('36900000-0000-0000-0000-00000000000a', 'r6', 'x')$q$), 'não tem permissão');
  perform pg_temp.exige('6f direto na tabela', pg_temp.como(1, $q$update notas_fiscais_reservas set situacao = 'recusada'$q$), 'permission denied');
  perform pg_temp.exige('6g tipo errado', pg_temp.reservar(1, 5, 'nfce', 'x5'), 'sem o tipo');
  if has_function_privilege('anon', 'reservar_nota(uuid,text,text,text)', 'execute')
     or has_function_privilege('anon', 'soltar_reserva_de_nota(uuid,text,text)', 'execute') then
    raise exception 'FALHOU (6h): quem não fez login alcança as funções';
  end if;
  perform set_config('request.jwt.claim.sub', '36911111-0000-0000-0000-000000000004', true);
  set local role authenticated;
  select count(*) into n from notas_fiscais_reservas;
  reset role;
  if n <> 0 then raise exception 'FALHOU (6i): a loja B enxerga % reserva(s) da A', n; end if;
end $$;

-- 7. Dois computadores no MESMO instante: o segundo espera o primeiro e recebe a
--    recusa. E se o primeiro desiste (rollback), o segundo consegue.
create function pg_temp.corrida(p_os int, p_primeiro text) returns text language plpgsql as $$
declare v_pid int; v_res text; nome text; esperou boolean := false;
begin
  foreach nome in array array['um', 'dois'] loop
    perform dblink_connect(nome, format('host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres',
      coalesce(inet_server_port(), 5432), current_database()));
    perform dblink_exec(nome, 'begin');
    perform dblink_exec(nome, 'set local role authenticated');
    perform * from dblink(nome, $q$select set_config('request.jwt.claim.sub', '36911111-0000-0000-0000-000000000001', true)$q$) as t(x text);
  end loop;
  select p into v_pid from dblink('dois', 'select pg_backend_pid()') as t(p int);
  perform * from dblink('um', format('select reservar_nota(%L, ''nfe'', ''um'')::text', '36944444-0000-0000-0000-00000000000' || p_os)) as t(x text);
  perform dblink_send_query('dois', format('select reservar_nota(%L, ''nfe'', ''dois'')::text', '36944444-0000-0000-0000-00000000000' || p_os));
  for i in 1..100 loop
    esperou := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when esperou;
    perform pg_sleep(0.05);
  end loop;
  if not esperou then raise exception 'FALHOU (7): o segundo computador não esperou'; end if;
  perform dblink_exec('um', p_primeiro);
  begin
    perform * from dblink_get_result('dois') as t(x text);
    perform * from dblink_get_result('dois') as t(x text);
    perform dblink_exec('dois', 'commit');
    v_res := 'ok';
  exception when others then v_res := sqlerrm;
  end;
  perform dblink_disconnect('um');
  perform dblink_disconnect('dois');
  return v_res;
end $$;

do $$
declare v text;
begin
  perform pg_temp.exige('7a desistiu', pg_temp.corrida(5, 'rollback'), '^ok$');
  update notas_fiscais_reservas set situacao = 'recusada' where ref = 'dois';
end $$;
do $$
begin
  perform pg_temp.exige('7b ganhou', pg_temp.corrida(5, 'commit'), 'já tem NFC-e enviada');
  if (select count(*) from notas_fiscais_reservas where ordem_servico_id = '36944444-0000-0000-0000-000000000005' and situacao = 'processando') <> 1 then
    raise exception 'FALHOU (7c): sobrou mais de uma reserva viva';
  end if;
end $$;

select 'TODAS AS CHECAGENS PASSARAM';
