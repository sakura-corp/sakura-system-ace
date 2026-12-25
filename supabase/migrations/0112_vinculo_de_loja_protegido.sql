-- Migration 0112: quem tira o vínculo de quem em `operador_lojas` (#1395, parte 2)
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: só o dono tira o vínculo de um administrador; a tela mostra o erro que já tinha
-- contrato-do-anterior: vinculo-do-balconista
--
-- Até aqui bastava ser admin da loja pra apagar QUALQUER vínculo dela: o do dono,
-- o de outro admin, ou o próprio quando era o único (a loja ficava sem ninguém e
-- qualquer admin de outra loja se ligava a ela). Agora, pela conta de API:
--   • o vínculo de um administrador (o dono é sempre um) só o dono apaga;
--   • o próprio vínculo de admin só sai se a loja ficar com outro admin ativo;
--   • o resto continua: o admin da loja tira quem não é admin, mesmo que a
--     pessoa também esteja em outra loja. Exigir `operador_administra` aqui
--     tiraria essa função.
--   • UPDATE deixa de existir: o programa só insere e apaga.
-- A cascata de excluir operador ou loja, o SQL direto e a função de serviço não
-- passam por policy. O INSERT fica como estava (só soma lojas ao alvo).
-- Programa antigo com este banco: ele confere quantas linhas apagou e dá erro.
--
-- Idempotente: seguro rodar de novo.

-- `security definer` pra olhar os outros vínculos da loja sem cair na RLS.
-- `operador_e_admin_da_loja` já recusa inativo e crachá velho.
create or replace function operador_pode_tirar_vinculo(p_operador_id uuid, p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select operador_e_admin_da_loja(p_loja_id)
     and case
       when p_operador_id = auth.uid() then exists (
         select 1
           from operador_lojas ol
           join operadores o on o.id = ol.operador_id
          where ol.loja_id = p_loja_id
            and ol.operador_id <> p_operador_id
            and o.admin = true and o.ativo = true
       )
       else exists (select 1 from operadores c where c.id = auth.uid() and c.dono)
         or exists (select 1 from operadores t where t.id = p_operador_id and not t.admin)
     end;
$$;

comment on function operador_pode_tirar_vinculo(uuid, uuid) is
  '0112 (#1395). Pode apagar este vínculo? Admin ativo da loja; vínculo de outro admin só o '
  'dono; o próprio só se a loja ficar com outro admin ativo.';

-- O revoke de `public` sozinho não basta: no Supabase o anon ganha EXECUTE direto (#1396).
revoke all on function operador_pode_tirar_vinculo(uuid, uuid) from public, anon;
grant execute on function operador_pode_tirar_vinculo(uuid, uuid) to authenticated;

drop policy if exists "operador_lojas_atualizacao" on operador_lojas;

drop policy if exists "operador_lojas_exclusao" on operador_lojas;
create policy "operador_lojas_exclusao" on operador_lojas
  for delete to authenticated
  using (operador_pode_tirar_vinculo(operador_id, loja_id));

insert into schema_versao (versao) values (112) on conflict do nothing;
