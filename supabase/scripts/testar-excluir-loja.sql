-- Sakura System — AutoCenter Edition
-- TESTE da migration 0109 (#1418): só o dono da empresa exclui loja, e a recusa
-- não apaga nada, nem no programa novo (função excluir_loja) nem na sequência de
-- passos soltos do programa até a 0.9.69. NÃO é migration, e NUNCA deve ser
-- rodado no Supabase de verdade.
--
-- Como rodar: `npm run test:sql -- testar-excluir-loja`.

-- Quantas linhas de configuração a loja tem (depósitos inclusive).
create function public.t1418_config(p_loja uuid) returns int
language plpgsql security definer as $$
declare
  t text;
  n int;
  total int := 0;
begin
  foreach t in array array['depositos', 'configuracoes_garantia', 'configuracoes_fiscais_loja',
    'configuracoes_painel_inicio', 'configuracoes_juros_parcelas', 'configuracoes_pix',
    'configuracoes_avaliacao', 'configuracoes_whatsapp', 'configuracoes_contabilidade',
    'configuracoes_taxas_maquininha', 'configuracoes_atendimento', 'saldos_informados',
    'ativacao_fiscal_passos'] loop
    execute format('select count(*) from %I where loja_id = $1', t) into n using p_loja;
    total := total + n;
  end loop;
  return total;
end;
$$;

-- O `excluirLoja` do programa até a 0.9.69: um pedido por tabela (cada um se
-- confirma sozinho), para no primeiro erro, e no fim apaga a loja. Devolve o que
-- a tela fica sabendo: o erro, ou "sem erro".
create function public.t1418_programa_velho(p_loja uuid) returns text
language plpgsql as $$
declare
  t text;
begin
  foreach t in array array['depositos', 'configuracoes_garantia', 'configuracoes_fiscais_loja',
    'configuracoes_painel_inicio', 'configuracoes_juros_parcelas', 'configuracoes_pix',
    'configuracoes_avaliacao', 'configuracoes_whatsapp', 'configuracoes_contabilidade',
    'configuracoes_taxas_maquininha', 'configuracoes_atendimento', 'saldos_informados',
    'ativacao_fiscal_passos', 'lojas'] loop
    begin
      execute format('delete from %I where %I = $1', t, case when t = 'lojas' then 'id' else 'loja_id' end)
        using p_loja;
    exception when others then
      return 'erro em ' || t || ': ' || sqlerrm;
    end;
  end loop;
  return 'sem erro';
end;
$$;

-- Loja com uma linha em cada tabela de configuração, os vínculos dados e,
-- se pedido, uma OS (dado de negócio, sem movimento de estoque).
create function public.t1418_loja(p_loja uuid, p_vinculos uuid[], p_com_os boolean default false,
  p_com_deposito boolean default true) returns void
language plpgsql as $$
declare
  v_cliente uuid;
begin
  insert into lojas (id, nome, cidade, uf) values (p_loja, 'Loja ' || right(p_loja::text, 2), 'Araraquara', 'SP');
  insert into operador_lojas (operador_id, loja_id) select unnest(p_vinculos), p_loja;
  if p_com_deposito then
    insert into depositos (loja_id, nome, ativo) values (p_loja, 'Depósito Principal', true), (p_loja, 'Fundo', true);
  end if;
  insert into configuracoes_garantia (loja_id, texto) values (p_loja, 'garantia');
  insert into configuracoes_fiscais_loja (loja_id) values (p_loja);
  insert into configuracoes_painel_inicio (loja_id) values (p_loja);
  insert into configuracoes_juros_parcelas (loja_id, numero_parcelas) values (p_loja, 2);
  insert into configuracoes_pix (loja_id, chave, nome_recebedor, cidade_recebedor) values (p_loja, 'chave', 'Nome', 'Cidade');
  insert into configuracoes_avaliacao (loja_id, link_google) values (p_loja, 'https://exemplo.invalid/a');
  insert into configuracoes_whatsapp (loja_id, chave, texto) values (p_loja, 'resumo_dono', 'texto');
  insert into configuracoes_contabilidade (loja_id, nome, email) values (p_loja, 'Contabilidade', 'a@exemplo.invalid');
  insert into configuracoes_taxas_maquininha (loja_id, forma, parcelas, taxa_percentual, prazo_dias)
    values (p_loja, 'cartao_debito', 1, 1, 1);
  insert into configuracoes_atendimento (loja_id, garantia_servico_dias) values (p_loja, 90);
  insert into saldos_informados (loja_id, valor, informado_em) values (p_loja, 10, current_date);
  insert into ativacao_fiscal_passos (loja_id, passo, situacao) values (p_loja, 'passo_um', 'feito');
  if p_com_os then
    insert into clientes (nome) values ('Cliente Exemplo') returning id into v_cliente;
    insert into ordens_servico (cliente_id, loja_id) values (v_cliente, p_loja);
  end if;
end;
$$;

do $$
declare
  v_dono uuid := '14181111-0000-0000-0000-000000000001';  -- dono, admin
  adm    uuid := '14181111-0000-0000-0000-000000000002';  -- admin que não é dono
  bal    uuid := '14181111-0000-0000-0000-000000000003';  -- balconista
  inat   uuid := '14181111-0000-0000-0000-000000000004';  -- admin inativo
  loja_1 uuid := '14180000-0000-0000-0000-000000000001';  -- vazia: dono, adm, bal, inat
  loja_2 uuid := '14180000-0000-0000-0000-000000000002';  -- vazia sem depósito
  loja_3 uuid := '14180000-0000-0000-0000-000000000003';  -- com OS
  loja_4 uuid := '14180000-0000-0000-0000-000000000004';  -- o dono não está nela
  loja_5 uuid := '14180000-0000-0000-0000-000000000005';  -- vazia, pro dono no programa velho
  t0 bigint := extract(epoch from now())::bigint;
  antes int;
  qtd int;
  r text;
  quem record;
begin
  insert into auth.users (id) values (v_dono), (adm), (bal), (inat);
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (v_dono, 't1418_dono', 'Dono', true, array['painel'], true),
    (adm,    't1418_adm',  'Administrador Exemplo', true, array['painel'], true),
    (bal,    't1418_bal',  'Balcão', false, array['painel'], true),
    (inat,   't1418_inat', 'Inativo', true, array['painel'], false);
  update operadores set dono = true where id = v_dono;

  perform t1418_loja(loja_1, array[v_dono, adm, bal, inat]);
  perform t1418_loja(loja_2, array[v_dono, adm], false, false);
  perform t1418_loja(loja_3, array[v_dono, adm], true);
  perform t1418_loja(loja_4, array[adm]);
  perform t1418_loja(loja_5, array[v_dono]);

  -- ---- 1. quem não é o dono: nada some ----------------------------------
  for quem in select * from (values (adm, 'admin não dono'), (bal, 'balconista'), (inat, 'inativo')) as q(id, nota) loop
    for r in select unnest(array[loja_1::text, loja_2::text]) loop
      antes := t1418_config(r::uuid);
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', quem.id::text, true);
      declare
        resposta text := t1418_programa_velho(r::uuid);
      begin
        reset role;
        if resposta not like 'erro em depositos: Só o dono da empresa exclui uma loja%' then
          raise exception 'FALHOU (V1) % no programa velho: a tela recebeu "%"', quem.nota, resposta;
        end if;
      end;
      if t1418_config(r::uuid) <> antes or not exists (select 1 from lojas where id = r::uuid) then
        raise exception 'FALHOU (V2) % no programa velho: de % linhas de configuração sobraram %',
          quem.nota, antes, t1418_config(r::uuid);
      end if;
    end loop;

    antes := t1418_config(loja_1);
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', quem.id::text, true);
    begin
      perform excluir_loja(loja_1);
      raise exception 'FALHOU (N1) %: a função excluiu a loja', quem.nota;
    exception when insufficient_privilege then
      if sqlerrm not like 'Só o dono da empresa exclui uma loja%' then raise; end if;
    end;
    delete from lojas where id = loja_1;
    get diagnostics qtd = row_count;
    reset role;
    if qtd <> 0 then
      raise exception 'FALHOU (N2) %: apagou a loja direto', quem.nota;
    end if;
    if t1418_config(loja_1) <> antes or (select count(*) from operador_lojas where loja_id = loja_1) <> 4 then
      raise exception 'FALHOU (N3) %: a recusa não deixou a configuração e os vínculos inteiros', quem.nota;
    end if;
  end loop;

  -- ---- 2. dono com crachá anterior a "sair de todos" ---------------------
  update operadores set sessoes_validas_desde = to_timestamp(t0) where id = v_dono;
  antes := t1418_config(loja_1);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_dono, 'iat', t0 - 60)::text, true);
  r := t1418_programa_velho(loja_1);
  begin
    perform excluir_loja(loja_1);
    raise exception 'FALHOU (C1) crachá velho: a função excluiu a loja';
  exception when insufficient_privilege then null;
  end;
  reset role;
  if r not like 'erro em depositos:%' or t1418_config(loja_1) <> antes then
    raise exception 'FALHOU (C2) crachá velho: "%", configuração % de %', r, t1418_config(loja_1), antes;
  end if;
  update operadores set sessoes_validas_desde = null where id = v_dono;
  perform set_config('request.jwt.claims', '', true);

  -- ---- 3. inativar continua como era -------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  update lojas set ativo = false where id = loja_1;
  get diagnostics qtd = row_count;
  reset role;
  if qtd <> 1 then raise exception 'FALHOU (I1) o admin não dono deixou de inativar a loja'; end if;

  -- ---- 4. o dono ----------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  -- 4a. loja em que ele não está: recusado, nada some.
  antes := t1418_config(loja_4);
  begin
    perform excluir_loja(loja_4);
    raise exception 'FALHOU (D1) o dono excluiu loja em que não está';
  exception when insufficient_privilege then null;
  end;
  r := t1418_programa_velho(loja_4);
  if t1418_config(loja_4) <> antes then
    raise exception 'FALHOU (D2) o dono sem vínculo perdeu configuração no programa velho (%)', r;
  end if;
  -- 4b. loja com OS: a função recusa e desfaz tudo.
  antes := t1418_config(loja_3);
  begin
    perform excluir_loja(loja_3);
    raise exception 'FALHOU (D3) o dono excluiu loja com OS';
  exception when foreign_key_violation then null;
  end;
  if t1418_config(loja_3) <> antes or not exists (select 1 from lojas where id = loja_3) then
    raise exception 'FALHOU (D4) a loja com OS perdeu configuração: % de %', t1418_config(loja_3), antes;
  end if;
  -- 4c. vazia: exclui, pela função e pelo programa velho.
  perform excluir_loja(loja_1);
  r := t1418_programa_velho(loja_5);
  reset role;
  if exists (select 1 from lojas where id in (loja_1, loja_5)) then
    raise exception 'FALHOU (D5) o dono não excluiu a loja vazia (programa velho: %)', r;
  end if;
  if t1418_config(loja_1) + t1418_config(loja_5) <> 0 then
    raise exception 'FALHOU (D6) sobrou configuração de loja excluída';
  end if;

  -- ---- 5. empresa sem dono marcado: ninguém exclui, inativar resolve -----
  update operadores set dono = false where id = v_dono;
  antes := t1418_config(loja_2);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dono::text, true);
  r := t1418_programa_velho(loja_2);
  begin
    perform excluir_loja(loja_2);
    raise exception 'FALHOU (S1) sem dono marcado, a loja foi excluída';
  exception when insufficient_privilege then null;
  end;
  update lojas set ativo = false where id = loja_2;
  get diagnostics qtd = row_count;
  reset role;
  if r not like 'erro em depositos:%' or t1418_config(loja_2) <> antes or qtd <> 1 then
    raise exception 'FALHOU (S2) sem dono: "%", configuração % de %, inativadas %', r, t1418_config(loja_2), antes, qtd;
  end if;

  -- ---- 6. SQL direto (suporte, scripts de limpeza) não é barrado ----------
  perform set_config('request.jwt.claim.sub', adm::text, true);
  delete from depositos where loja_id = loja_3;

  if has_function_privilege('anon', 'excluir_loja(uuid)', 'execute')
     or has_function_privilege('anon', 'operador_e_dono()', 'execute') then
    raise exception 'FALHOU (P1) quem não fez login executa a função';
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
