-- Sakura System — AutoCenter Edition
-- Migration 0118: custo, ganho e sobra só pra quem tem "Ver custo e lucro",
-- também pela API (Leva 9 · onda 0 · 0.12, #1327). Parte 2 de 2: a TRANCA.
--
-- classe: ponte
-- compativel-com: 0.9.68
-- degradacao-no-anterior: a peça avulsa aparece como "custo não informado"; o Início e o Caixa de quem não vê o custo mostram o lucro sem descontar o custo, como incompleto
-- contrato-do-anterior: custo-das-ordens-sem-erro, desconto-ao-editar, custo-digitado-nao-se-perde, comissoes-janela
--
-- PRO PROGRAMA ANTERIOR. Ele chama `custo_das_ordens` no Início, no Caixa e na
-- lista de OS pra todo mundo, e um erro ali derrubaria a tela. Quem não vê o
-- custo recebe zero e "incompleto" pra cada OS: nada quebra e nada vaza.
--
-- NUMERAÇÃO. Provisória, sempre depois da 0117 (ver o cabeçalho de lá).
--
-- COMO. O custo sai da linha do item e vai pra uma tabela à parte, sem porta
-- nenhuma pela API (só as funções leem). A coluna `custo_unitario` CONTINUA na
-- tabela, sempre vazia: serve de entrada, e um gatilho leva o que chegar nela
-- pra tabela nova. Assim todo caminho de gravação segue igual.
--
-- POR QUE NÃO TIRAR SÓ A LEITURA DA COLUNA. Privilégio de coluna vale pro papel
-- inteiro (todo mundo logado, o dono também), e as funções de item (0071, 0092,
-- 0107) leem a linha inteira com os direitos de quem chama: adicionar, editar,
-- cadastrar a peça, trocar e corrigir item passariam a falhar pra TODOS.
--
-- VAZIO NÃO APAGA. Custo vazio chegando quer dizer "não mexa": quem não vê o
-- custo manda vazio. Pra apagar de propósito: `limpar_custo_do_item`.
--
-- Idempotente: seguro rodar de novo.

create table if not exists ordens_servico_itens_custos (
  item_id        uuid primary key,
  custo_unitario numeric(12, 2) not null
);

-- A conferência da chave fica pro fim da transação: o gatilho grava o custo
-- ANTES de o item novo existir.
alter table ordens_servico_itens_custos drop constraint if exists ordens_servico_itens_custos_item_fkey;
alter table ordens_servico_itens_custos add constraint ordens_servico_itens_custos_item_fkey
  foreign key (item_id) references ordens_servico_itens (id) on delete cascade
  deferrable initially deferred;

-- O mesmo nome da trava da 0066, que é o que a tela traduz.
alter table ordens_servico_itens_custos drop constraint if exists ck_ordens_servico_itens_custo;
alter table ordens_servico_itens_custos add constraint ck_ordens_servico_itens_custo
  check (custo_unitario >= 0);

-- RLS ligada SEM policy nenhuma (como o cofre dos segredos fiscais): pela API
-- ninguém lê nem escreve, nem o dono. Só as funções (security definer).
alter table ordens_servico_itens_custos enable row level security;

comment on table ordens_servico_itens_custos is
  '#1327 (0118). O custo digitado da peça avulsa. Sem porta pela API: lê-se por '
  'custo_dos_itens()/custo_das_ordens(), que exigem "Ver custo e lucro".';

-- ---------------------------------------------------------------------------
-- A mudança dos custos que já existem (nada se perde; só troca de lugar)
-- ---------------------------------------------------------------------------

drop trigger if exists trigger_guardar_custo on ordens_servico_itens;

insert into ordens_servico_itens_custos (item_id, custo_unitario)
  select id, custo_unitario from ordens_servico_itens where custo_unitario is not null
  on conflict (item_id) do update set custo_unitario = excluded.custo_unitario;

-- Sem auditoria nesta limpeza: seria uma linha "atualizar" por item, sem que
-- ninguém tenha mudado nada.
alter table ordens_servico_itens disable trigger trigger_auditoria;
update ordens_servico_itens set custo_unitario = null where custo_unitario is not null;
alter table ordens_servico_itens enable trigger trigger_auditoria;

drop trigger if exists trigger_auditoria on ordens_servico_itens_custos;
create trigger trigger_auditoria
  after insert or update or delete on ordens_servico_itens_custos
  for each row execute function registrar_auditoria('item_id');

comment on column ordens_servico_itens.custo_unitario is
  'Só entrada (#1327, 0118): o gatilho leva o valor pra ordens_servico_itens_custos '
  'e deixa a coluna vazia.';

create or replace function ordens_servico_itens_guardar_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.custo_unitario is null then
    return new;
  end if;
  -- "insert ... on conflict do nothing" em item que já existe não pode mexer
  -- no custo dele.
  -- Custo já gravado só troca quem vê (decisão da dona de 24/12/2026 na #1328, a
  -- mesma regra aqui): zero ou outro número às cegas mudaria o ganho da OS. O
  -- banco mantém o que estava, calado, pra não dar pra descobrir por tentativa.
  if not (tg_op = 'INSERT' and exists (select 1 from ordens_servico_itens where id = new.id))
     and not (auth.uid() is not null and not operador_ve_custo()
              and exists (select 1 from ordens_servico_itens_custos where item_id = new.id and custo_unitario > 0)) then
    insert into ordens_servico_itens_custos (item_id, custo_unitario)
      values (new.id, new.custo_unitario)
      on conflict (item_id) do update set custo_unitario = excluded.custo_unitario;
  end if;
  new.custo_unitario := null;
  return new;
end;
$$;

revoke all on function ordens_servico_itens_guardar_custo() from public, anon, authenticated;

create trigger trigger_guardar_custo
  before insert or update of custo_unitario on ordens_servico_itens
  for each row execute function ordens_servico_itens_guardar_custo();

-- ---------------------------------------------------------------------------
-- Quem lê o custo passa a ler da tabela nova
-- ---------------------------------------------------------------------------

create or replace function custo_dos_itens(p_ordens uuid[])
returns table (item_id uuid, custo_unitario numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not operador_ve_custo() then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select c.item_id, c.custo_unitario
      from ordens_servico o
      join ordens_servico_itens i on i.ordem_servico_id = o.id
      join ordens_servico_itens_custos c on c.item_id = i.id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id);
end;
$$;

create or replace function limpar_custo_do_item(p_item uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('ordens_servico')) then
    raise exception 'Apagar o custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  delete from ordens_servico_itens_custos c
   using ordens_servico_itens i, ordens_servico o
   where c.item_id = p_item and i.id = c.item_id and o.id = i.ordem_servico_id
     and operador_tem_acesso_loja(o.loja_id)
     -- o custo saiu da linha do item, então a trava dos itens (#1325) não o vê:
     -- faturada, recusada e com nota ficam como estão
     and o.status not in ('faturada', 'recusado')
     and not exists (select 1 from notas_fiscais_arquivos n
                      where n.ordem_servico_id = o.id and coalesce(n.status, '') <> 'cancelado');
end;
$$;

create or replace function ordens_servico_itens_custo_no_cadastro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Quem vê o custo também: no programa até a 0.9.69 nem ele o vê mais, e a ficha
  -- nasce sem custo. O custo do item deixaria de contar, com a OS dita completa.
  if auth.uid() is not null then
    update pecas p set preco_custo = c.custo_unitario
      from ordens_servico_itens_custos c
     where c.item_id = new.id and c.custo_unitario > 0
       and p.id = new.peca_id and coalesce(p.preco_custo, 0) = 0
       and p.criado_em > now() - interval '1 day';
  end if;
  return null;
end;
$$;

-- A da 0073, com duas mudanças: o custo da peça avulsa vem da tabela nova, e quem
-- tem o módulo mas não vê o custo recebe zero e incompleto (nunca erro: o programa
-- anterior chama isto pra todo mundo).
create or replace function custo_das_ordens(p_ordens uuid[])
returns table (ordem_servico_id uuid, custo double precision, custo_completo boolean)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not (
       (select operador_tem_permissao('caixa'))
    or (select operador_tem_permissao('relatorios'))
    or (select operador_tem_permissao('ordens_servico'))
    or (select operador_tem_permissao('estoque'))
    or (select operador_tem_permissao('funcionarios'))
  ) then
    raise exception 'O custo das ordens é só de quem tem Caixa, Relações, Ordens de Serviço, Estoque ou Funcionários.'
      using errcode = '42501';
  end if;

  if not operador_ve_custo() then
    return query
      select o.id, 0::double precision, false
        from ordens_servico o
       where o.id = any (p_ordens)
         and operador_tem_acesso_loja(o.loja_id);
    return;
  end if;

  return query
    select o.id,
           -- double precision de propósito (ver a 0073).
           coalesce(sum(
             i.quantidade::double precision *
             (case
               when i.tipo = 'servico' then coalesce(s.custo, 0)
               when i.peca_id is null  then coalesce(c.custo_unitario, 0)
               else coalesce(p.preco_custo, 0)
             end)::double precision
           ), 0),
           coalesce(bool_and(not (i.tipo = 'peca' and i.peca_id is null and c.custo_unitario is null)), true)
      from ordens_servico o
      left join ordens_servico_itens i on i.ordem_servico_id = o.id
      left join ordens_servico_itens_custos c on c.item_id = i.id
      left join servicos s on i.tipo = 'servico' and s.id = i.servico_id
      left join pecas p    on i.tipo <> 'servico' and p.id = i.peca_id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
     group by o.id;
end;
$$;

-- A janela das comissões (0075; só de Funcionários, que vê custo): o custo vem
-- da tabela nova. Mesmas colunas, mesmas concessões.
create or replace view ordens_servico_comissoes
with (security_invoker = false, security_barrier = true)
as
  select o.id,
         o.loja_id,
         o.numero,
         o.tipo,
         o.status,
         o.data_abertura,
         o.data_fechamento,
         o.vendedor_id,
         (select c.nome from clientes c where c.id = o.cliente_id) as cliente_nome,
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'id',             i.id,
                     'tipo',           i.tipo,
                     'peca_id',        i.peca_id,
                     'servico_id',     i.servico_id,
                     'quantidade',     i.quantidade,
                     'preco_unitario', i.preco_unitario,
                     'desconto',       i.desconto,
                     'custo_unitario', (select c.custo_unitario from ordens_servico_itens_custos c where c.item_id = i.id),
                     'tecnico_id',     i.tecnico_id))
              from ordens_servico_itens i
             where i.ordem_servico_id = o.id),
           '[]'::jsonb
         ) as itens
    from ordens_servico o
   where o.status = 'faturada'
     and operador_tem_acesso_loja(o.loja_id)
     and (select operador_tem_permissao('funcionarios'));
insert into schema_versao (versao) values (118) on conflict do nothing;
