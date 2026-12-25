-- Sakura System — AutoCenter Edition
-- Migration 0115: apagar OS deixa de ser de qualquer um com o módulo (#1326,
-- item 0.11 da Leva 9, parte 2).
--
-- classe: apertar
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma tela apaga OS; o "desfazer" de quem acabou de criar continua
-- contrato-do-anterior: desfazer-orcamento
--
-- NUMERAÇÃO. Vem depois da 0114; confirmar o número na hora do merge. Usa
-- `operador_e_dono()`, da 0109.
--
-- O problema. A policy da 0076 deixava quem tem o módulo OS apagar qualquer
-- ordem da loja pela API. OS faturada "a receber" saía e a conta a receber
-- ficava solta (a ligação vira nula); OS com peça baixada saía e o estoque
-- ficava sem explicação. Nenhuma tela tem botão de apagar OS.
--
-- A regra:
--   • ninguém apaga, pela API, ordem faturada nem ordem com lançamento no
--     Caixa, conta a receber ou nota fiscal ligados;
--   • só o dono da empresa, ligado à loja, apaga o resto. Outro administrador
--     não apaga (decisão da dona, 24/12/2026);
--   • o "desfazer" do programa até a 0.9.69 continua: ele apaga, logo depois de
--     criar, o orçamento ou a venda de balcão que falhou no meio. Vale só pra
--     quem criou, nos 10 minutos seguintes (a hora vem da auditoria, que o
--     operador não escreve), sem nenhuma baixa de estoque da ordem e sem nenhuma
--     alteração nela depois de criada: aquele programa não altera nada antes de
--     desfazer, e trocar o número ou corrigir um item esconderia a baixa.
-- Sem a terceira linha, o programa antigo deixaria a ordem pela metade calado
-- (recusa de RLS não é erro). Por isso NÃO há versão mínima do programa.
-- Quando todas as lojas estiverem na versão que usa `criar_ordem` (0114), a
-- terceira linha pode sair.
--
-- A conferência mora numa função `security definer`: dentro da policy, quem não
-- tem o módulo Caixa não enxergaria o lançamento e a trava abriria.
--
-- SQL direto (suporte, scripts de limpeza) não passa por RLS: segue apagando.
--
-- Idempotente: seguro rodar de novo.

drop policy if exists "ordens_servico_exclusao" on ordens_servico;
drop function if exists ordem_servico_pode_apagar(uuid);

create function ordem_servico_pode_apagar(p_ordem uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from ordens_servico o
     where o.id = p_ordem
       and o.status <> 'faturada'
       and not exists (select 1 from caixa_movimentos c where c.ordem_servico_id = o.id)
       and not exists (select 1 from contas_receber r where r.ordem_servico_id = o.id)
       and not exists (select 1 from notas_fiscais_arquivos n where n.ordem_servico_id = o.id)
       and (
         (operador_e_dono() and operador_e_admin_da_loja(o.loja_id))
         -- O desfazer do programa até a 0.9.69.
         or (
           operador_tem_acesso_loja(o.loja_id)
           and (o.status = 'orcamento' or (o.tipo = 'venda_balcao' and o.status = 'concluida'))
           and exists (
             select 1 from auditoria a
              where a.tabela = 'ordens_servico'
                and a.registro_id = o.id
                and a.acao = 'criar'
                and a.operador_id = auth.uid()
                and a.criado_em > now() - interval '10 minutes'
                and not exists (
                  select 1 from estoque_movimentos m
                   where m.loja_id = o.loja_id
                     and m.criado_em >= a.criado_em
                     and m.referencia = nome_documento_ordem(o.status, o.numero, o.numero_orcamento, o.tipo)
                )
                and not exists (
                  select 1 from auditoria u
                   where u.tabela = 'ordens_servico' and u.registro_id = o.id and u.acao = 'atualizar'
                )
                and not exists (
                  select 1 from auditoria u
                    join ordens_servico_itens i on i.id = u.registro_id
                   where u.tabela = 'ordens_servico_itens' and u.acao = 'atualizar'
                     and i.ordem_servico_id = o.id
                )
           )
         )
       )
  );
$$;

comment on function ordem_servico_pode_apagar(uuid) is
  '#1326 (0115). A conferência da policy de exclusão de ordens_servico: nada de faturada nem de '
  'ordem com Caixa, conta a receber ou nota; só o dono apaga o resto; quem criou desfaz, '
  'em 10 minutos e sem baixa de estoque, orçamento ou venda de balcão que falhou no meio.';

revoke all on function ordem_servico_pode_apagar(uuid) from public, anon;
grant execute on function ordem_servico_pode_apagar(uuid) to authenticated;

create policy "ordens_servico_exclusao" on ordens_servico
  for delete to authenticated
  using (
    operador_tem_acesso_loja(loja_id)
    and (select operador_tem_permissao('ordens_servico'))
    and ordem_servico_pode_apagar(id)
  );

-- DOIS COMPUTADORES. Se outro está faturando a mesma ordem, o delete espera a
-- linha soltar, mas a policy responde com a foto de antes (ainda "concluída") e
-- deixaria a conta a receber solta. O gatilho roda com a linha já presa e
-- pergunta de novo, com o que vale agora. Recusa calada, como a da policy.
create or replace function ordens_servico_reconfere_ao_apagar()
returns trigger
language plpgsql
volatile
security invoker
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated' and not ordem_servico_pode_apagar(old.id) then
    return null;
  end if;
  return old;
end;
$$;

revoke all on function ordens_servico_reconfere_ao_apagar() from public, anon, authenticated;

drop trigger if exists trigger_reconfere_ao_apagar on ordens_servico;
create trigger trigger_reconfere_ao_apagar
  before delete on ordens_servico
  for each row
  execute function ordens_servico_reconfere_ao_apagar();

insert into schema_versao (versao) values (115) on conflict do nothing;
