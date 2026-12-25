-- Migration 0109: só o dono da empresa exclui loja, e a recusa não apaga nada
-- (Leva 9, #1418)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: o administrador que não é o dono recebe a recusa no primeiro passo do "excluir loja" e nada é apagado; o dono segue igual
-- contrato-do-anterior: excluir-loja-recusa-antes-de-apagar
--
-- O PROBLEMA. Excluir loja só pedia ser administrador dela (0031), e os vínculos
-- de todos (inclusive o do dono) saíam junto em cascata. Inativar não muda.
--
-- POR QUE A POLICY SOZINHA NÃO BASTA. O programa até a 0.9.69 apaga, um pedido
-- por tabela, os depósitos e mais 12 tabelas de configuração ANTES da loja, e a
-- policy recusa a loja calada (zero linhas). Quem não é o dono ficaria sem a
-- configuração da loja. Por isso `depositos`, o PRIMEIRO pedido, recusa com erro:
-- o programa velho para ali e nada se perde.
--
-- Sem `versao-minima-do-programa`: o programa velho do dono segue igual.
--
-- Idempotente: seguro rodar de novo.

-- 1. O dono logado, ativo e com crachá válido.
create or replace function operador_e_dono()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
     where id = auth.uid()
       and dono = true
       and ativo = true
       and sessao_do_operador_vale(sessoes_validas_desde)
  );
$$;

comment on function operador_e_dono() is
  'Leva 9 (0109, #1418). Verdadeiro se quem está logado é o dono da empresa, ativo e com crachá válido.';

revoke all on function operador_e_dono() from public, anon;
grant execute on function operador_e_dono() to authenticated;

-- 2. Excluir loja: o dono, ligado a ela.
drop policy if exists "lojas_exclusao_admins" on lojas;
drop policy if exists "lojas_exclusao_dono" on lojas;
create policy "lojas_exclusao_dono" on lojas
  for delete to authenticated
  using ((select operador_e_dono()) and operador_e_admin_da_loja(id));

-- 3. Depósito: pela API só o dono apaga. O programa não tem botão de excluir
-- depósito (só inativar); o único pedido desses é o começo de "excluir loja".
-- Por COMANDO, e não por linha: vale também na loja que já não tem depósito, onde
-- nenhuma linha seria tocada e o programa velho seguiria apagando o resto.
create or replace function depositos_so_o_dono_apaga()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- SQL direto (suporte, scripts de limpeza) fica de fora.
  if current_user in ('authenticated', 'anon') and not operador_e_dono() then
    raise exception 'Só o dono da empresa exclui uma loja. Se ela não vai mais ser usada, deixe-a inativa.'
      using errcode = 'insufficient_privilege',
            hint = 'excluir_loja_so_dono';
  end if;
  return null;
end;
$$;

comment on function depositos_so_o_dono_apaga() is
  'Leva 9 (0109, #1418). Gatilho: pela API só o dono apaga depósito; barra o programa velho no '
  'primeiro passo do "excluir loja", antes de ele apagar a configuração.';

revoke all on function depositos_so_o_dono_apaga() from public, anon, authenticated;

drop trigger if exists trigger_depositos_so_o_dono_apaga on depositos;
create trigger trigger_depositos_so_o_dono_apaga
  before delete on depositos
  for each statement
  execute function depositos_so_o_dono_apaga();

-- 4. O programa novo exclui por aqui: tudo ou nada, numa transação só. Antes, a
-- loja com OS ficava sem a configuração e a exclusão era recusada no fim.
-- SECURITY INVOKER de propósito: cada delete continua passando pela RLS.
-- Tabela nova de configuração por loja entra aqui (o teste
-- src/lib/lojas.tabelasDaLoja.test.ts lê esta função).
drop function if exists excluir_loja(uuid);
create function excluir_loja(p_loja_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_apagadas int;
begin
  if not (operador_e_dono() and operador_e_admin_da_loja(p_loja_id)) then
    raise exception 'Só o dono da empresa exclui uma loja, e só uma loja em que ele está. Se ela não vai mais ser usada, deixe-a inativa.'
      using errcode = 'insufficient_privilege',
            hint = 'excluir_loja_so_dono';
  end if;

  delete from depositos where loja_id = p_loja_id;
  delete from configuracoes_garantia where loja_id = p_loja_id;
  delete from configuracoes_fiscais_loja where loja_id = p_loja_id;
  delete from configuracoes_painel_inicio where loja_id = p_loja_id;
  delete from configuracoes_juros_parcelas where loja_id = p_loja_id;
  delete from configuracoes_pix where loja_id = p_loja_id;
  delete from configuracoes_avaliacao where loja_id = p_loja_id;
  delete from configuracoes_whatsapp where loja_id = p_loja_id;
  delete from configuracoes_contabilidade where loja_id = p_loja_id;
  delete from configuracoes_taxas_maquininha where loja_id = p_loja_id;
  delete from configuracoes_atendimento where loja_id = p_loja_id;
  delete from saldos_informados where loja_id = p_loja_id;
  delete from ativacao_fiscal_passos where loja_id = p_loja_id;

  delete from lojas where id = p_loja_id;
  get diagnostics v_apagadas = row_count;
  if v_apagadas = 0 then
    raise exception 'A loja não foi excluída. Atualize a tela e confira.';
  end if;
end;
$$;

comment on function excluir_loja(uuid) is
  'Leva 9 (0109, #1418). Exclui a loja vazia e a configuração dela numa transação só. Só o dono '
  'ligado à loja; loja com movimento é recusada pela chave estrangeira (23503) sem perder nada.';

revoke all on function excluir_loja(uuid) from public, anon;
grant execute on function excluir_loja(uuid) to authenticated;

insert into schema_versao (versao) values (109) on conflict do nothing;
