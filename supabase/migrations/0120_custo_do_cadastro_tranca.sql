-- Sakura System — AutoCenter Edition
-- Migration 0120: o custo de peças e de serviços sai da leitura comum (Leva 9 ·
-- onda 0 · 0.13, #1328). Parte 2 de 2: a TRANCA.
--
-- classe: ponte
-- compativel-com: 0.9.68
-- degradacao-no-anterior: o custo do cadastro aparece vazio pra todo mundo, até pro administrador, e a Lucratividade, o DRE e a comissão na tela saem sem descontar esse custo; registrar pagamento de comissão é recusado pelo banco, pra não gravar valor errado
-- contrato-do-anterior: estoque-le-e-grava, servicos-le-e-grava, peca-da-nota, juntar-pecas, custo-das-ordens-sem-erro, comissao-nao-grava-errada, custo-da-avulsa-vai-pro-cadastro
--
-- NUMERAÇÃO. Vem depois da 0119 (as funções de leitura).
--
-- COMO. Igual à 0118: o custo vai pra uma tabela à parte (`pecas_custos` e
-- `servicos_custos`), sem porta nenhuma pela API. A coluna antiga CONTINUA no
-- lugar, sempre vazia: serve de entrada, e um gatilho leva o que chegar nela pra
-- tabela nova. Quem vê o custo lê pelas funções da 0119.
--
-- POR QUE NÃO PRIVILÉGIO DE COLUNA (o desenho anterior desta migration). O
-- programa até a 0.9.69 pede a linha inteira (`select *`), e tirar a leitura de
-- uma coluna faria o Estoque, os Serviços e a OS darem erro pra TODO MUNDO.
--
-- VAZIO NÃO APAGA. O programa anterior abre a ficha com o custo vazio e, ao
-- salvar, manda vazio de volta: isso quer dizer "não mexa". Pra apagar de
-- propósito: `limpar_custo_da_peca` e `limpar_custo_do_servico`.
--
-- CUSTO JÁ GRAVADO SÓ TROCA QUEM VÊ (decisão da dona, 24/12/2026). Quem não vê o
-- custo continua gravando o de cadastro novo, da nota de compra e do XML, e o de
-- um cadastro que ainda não tem custo (ou tem zero). Num que já tem, o banco
-- mantém o que estava, calado: um erro só quando o número difere deixaria
-- descobrir o custo por tentativa.
--
-- A COMISSÃO. No programa até a 0.9.69 a conta da comissão usa o custo da linha da
-- peça: com ele vazio, a venda da peça inteira vira lucro (pagaria a mais), e o
-- serviço sai da conta (pagaria a menos). A tela é só tela, mas o "Registrar
-- pagamento" gravaria o valor errado. O programa novo diz, em `custo_conferido`, que
-- leu o custo pelas funções; sem isso, o registro é recusado quando alguma OS do
-- funcionário no período tem peça ou serviço com custo no cadastro.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. As duas tabelas, sem policy nenhuma: pela API ninguém lê nem escreve
-- ---------------------------------------------------------------------------
-- A chave confere no fim da transação: o gatilho grava o custo ANTES de a peça
-- nova existir. As travas têm o nome das da 0060, que é o que a tela traduz.

create table if not exists pecas_custos (
  peca_id uuid primary key,
  preco_custo numeric(12, 2) not null
);

alter table pecas_custos drop constraint if exists pecas_custos_peca_id_fkey;
alter table pecas_custos add constraint pecas_custos_peca_id_fkey
  foreign key (peca_id) references pecas (id) on delete cascade
  deferrable initially deferred;

alter table pecas_custos drop constraint if exists ck_pecas_preco_custo;
alter table pecas_custos add constraint ck_pecas_preco_custo check (preco_custo >= 0);

alter table pecas_custos enable row level security;

create table if not exists servicos_custos (
  servico_id uuid primary key,
  custo numeric(12, 2) not null
);

alter table servicos_custos drop constraint if exists servicos_custos_servico_id_fkey;
alter table servicos_custos add constraint servicos_custos_servico_id_fkey
  foreign key (servico_id) references servicos (id) on delete cascade
  deferrable initially deferred;

alter table servicos_custos drop constraint if exists ck_servicos_custo;
alter table servicos_custos add constraint ck_servicos_custo check (custo >= 0);

alter table servicos_custos enable row level security;

comment on table pecas_custos is
  '#1328 (0120). O custo da peça. Sem porta pela API: lê-se por custo_das_pecas() e '
  'custo_das_ordens(), que exigem "Ver custo e lucro".';
comment on table servicos_custos is
  '#1328 (0120). O custo do serviço. Sem porta pela API: lê-se por custo_dos_servicos() e '
  'custo_das_ordens(), que exigem "Ver custo e lucro".';

-- ---------------------------------------------------------------------------
-- 2. O gatilho de entrada
-- ---------------------------------------------------------------------------
-- Sem `of <coluna>`: gatilho preso à coluna impede a 0048 de rodar de novo (ela
-- acerta o tipo do custo) e quebraria a reaplicação da instalação.

create or replace function pecas_guardar_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.preco_custo is null then
    return new;
  end if;
  if not (tg_op = 'INSERT' and exists (select 1 from pecas where id = new.id))
     and not (auth.uid() is not null and not operador_ve_custo()
              and exists (select 1 from pecas_custos where peca_id = new.id and preco_custo > 0)) then
    insert into pecas_custos (peca_id, preco_custo) values (new.id, new.preco_custo)
      on conflict (peca_id) do update set preco_custo = excluded.preco_custo
      where pecas_custos.preco_custo is distinct from excluded.preco_custo;
  end if;
  new.preco_custo := null;
  return new;
end;
$$;

revoke all on function pecas_guardar_custo() from public, anon, authenticated;

create or replace function servicos_guardar_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.custo is null then
    return new;
  end if;
  if not (tg_op = 'INSERT' and exists (select 1 from servicos where id = new.id))
     and not (auth.uid() is not null and not operador_ve_custo()
              and exists (select 1 from servicos_custos where servico_id = new.id and custo > 0)) then
    insert into servicos_custos (servico_id, custo) values (new.id, new.custo)
      on conflict (servico_id) do update set custo = excluded.custo
      where servicos_custos.custo is distinct from excluded.custo;
  end if;
  new.custo := null;
  return new;
end;
$$;

revoke all on function servicos_guardar_custo() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. A mudança dos custos que já existem (nada se perde; só troca de lugar)
-- ---------------------------------------------------------------------------
-- Sem auditoria na limpeza da coluna: seria uma linha por peça sem ninguém ter
-- mudado nada.

drop trigger if exists trigger_guardar_custo on pecas;
insert into pecas_custos (peca_id, preco_custo)
  select id, preco_custo from pecas where preco_custo is not null
  on conflict (peca_id) do update set preco_custo = excluded.preco_custo;
alter table pecas disable trigger trigger_auditoria;
update pecas set preco_custo = null where preco_custo is not null;
alter table pecas enable trigger trigger_auditoria;
create trigger trigger_guardar_custo
  before insert or update on pecas
  for each row execute function pecas_guardar_custo();

drop trigger if exists trigger_auditoria on pecas_custos;
create trigger trigger_auditoria
  after insert or update or delete on pecas_custos
  for each row execute function registrar_auditoria('peca_id');

comment on column pecas.preco_custo is
  'Só entrada (#1328, 0120): o gatilho leva o valor pra pecas_custos e deixa a coluna vazia.';

drop trigger if exists trigger_guardar_custo on servicos;
insert into servicos_custos (servico_id, custo)
  select id, custo from servicos where custo is not null
  on conflict (servico_id) do update set custo = excluded.custo;
alter table servicos disable trigger trigger_auditoria;
update servicos set custo = null where custo is not null;
alter table servicos enable trigger trigger_auditoria;
create trigger trigger_guardar_custo
  before insert or update on servicos
  for each row execute function servicos_guardar_custo();

drop trigger if exists trigger_auditoria on servicos_custos;
create trigger trigger_auditoria
  after insert or update or delete on servicos_custos
  for each row execute function registrar_auditoria('servico_id');

comment on column servicos.custo is
  'Só entrada (#1328, 0120): o gatilho leva o valor pra servicos_custos e deixa a coluna vazia.';

-- ---------------------------------------------------------------------------
-- 4. Apagar de propósito
-- ---------------------------------------------------------------------------

create or replace function limpar_custo_da_peca(p_peca uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('estoque') and operador_ativo_com_loja()) then
    raise exception 'Apagar o custo é só de quem tem Estoque e "Ver custo e lucro".' using errcode = '42501';
  end if;
  delete from pecas_custos where peca_id = p_peca;
end;
$$;

revoke all on function limpar_custo_da_peca(uuid) from public, anon;
grant execute on function limpar_custo_da_peca(uuid) to authenticated;

create or replace function limpar_custo_do_servico(p_servico uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('servicos') and operador_ativo_com_loja()) then
    raise exception 'Apagar o custo é só de quem tem Serviços e "Ver custo e lucro".' using errcode = '42501';
  end if;
  delete from servicos_custos where servico_id = p_servico;
end;
$$;

revoke all on function limpar_custo_do_servico(uuid) from public, anon;
grant execute on function limpar_custo_do_servico(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Quem lia o custo da linha passa a ler da tabela nova
-- ---------------------------------------------------------------------------

create or replace function custo_das_pecas(p_pecas uuid[] default null)
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and (
         operador_tem_permissao('estoque')
      or operador_tem_permissao('relatorios')
      or operador_tem_permissao('funcionarios'))) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select c.peca_id, c.preco_custo
      from pecas_custos c
     where p_pecas is null or c.peca_id = any (p_pecas);
end;
$$;

create or replace function custo_dos_servicos()
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and operador_ativo_com_loja()) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query select c.servico_id, c.custo from servicos_custos c;
end;
$$;

-- A janela das peças (0073): SE falta o custo, nunca quanto é.
create or replace view pecas_janela
with (security_invoker = false, security_barrier = true)
as
  select p.id,
         p.codigo_interno,
         p.codigo_barras,
         p.descricao,
         p.unidade,
         p.preco_venda,
         p.prazo_garantia_dias,
         p.ativo,
         p.marca,
         p.modelo,
         p.medida,
         not exists (select 1 from pecas_custos c where c.peca_id = p.id and c.preco_custo > 0) as sem_custo
    from pecas p
   where (select operador_ativo_com_loja());

-- A da 0118, com o custo do cadastro vindo das tabelas novas.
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
      left join servicos_custos s on i.tipo = 'servico' and s.servico_id = i.servico_id
      left join pecas_custos p    on i.tipo <> 'servico' and p.peca_id = i.peca_id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
     group by o.id;
end;
$$;

-- A da 0118: a peça avulsa que ganhou cadastro leva o custo, se o cadastro não tem.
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
       and p.id = new.peca_id
       and not exists (select 1 from pecas_custos k where k.peca_id = p.id and k.preco_custo > 0)
       and p.criado_em > now() - interval '1 day';
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Juntar peças repetidas (a da 0100, com o que mudou marcado "0120")
-- ---------------------------------------------------------------------------

create or replace function juntar_pecas(
  p_fica uuid,
  p_sai uuid,
  p_campos_da_que_sai text[] default '{}',
  p_esperado jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Os campos que a peça que fica pode herdar da que sai. Fica de fora o que
  -- não é "dado da peça": id, criado_em e ativo (ativo tem regra própria:
  -- se qualquer uma das duas estava ativa, a que fica fica ativa).
  v_permitidos constant text[] := array[
    'codigo_interno', 'codigo_barras', 'descricao', 'marca', 'modelo',
    'aplicacao', 'unidade', 'preco_custo', 'preco_venda', 'ncm', 'cest',
    'cfop_padrao', 'origem', 'cst_ou_csosn', 'aliquota_icms', 'categoria_id',
    'prazo_garantia_dias', 'estoque_minimo', 'medida',
    'indice_carga_velocidade', 'dot'
  ];
  v_campo text;
  v_copias text := '';
  v_achadas int;
  v_resumo_sai jsonb;
  v_resumo_fica jsonb;
  v_ref record;
  v_resta boolean;
  v_lado text;
  v_atual jsonb;
  v_previa jsonb;
  v_mudou boolean;
  v_peca_vista jsonb;
  v_peca_agora jsonb;
  v_campos jsonb;
  v_ids jsonb;
  v_peca_sai jsonb;
  -- 0120: o custo mora em `pecas_custos`, não na linha da peça
  v_custo_fica numeric;
  v_custo_sai numeric;
  v_custo_agora numeric;
begin
  if not operador_atual_e_admin() then
    raise exception 'Só um administrador pode juntar peças.';
  end if;

  if p_fica is null or p_sai is null then
    raise exception 'Escolha as duas peças: a que fica e a que vai sumir.';
  end if;

  if p_fica = p_sai then
    raise exception 'Escolha duas peças diferentes: não dá pra juntar uma peça com ela mesma.';
  end if;

  -- Lista fechada: o nome do campo vira pedaço de SQL logo abaixo, então
  -- nada fora desta lista passa. `distinct` porque o mesmo campo duas vezes
  -- daria erro no update.
  for v_campo in
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c
  loop
    if v_campo is null or not (v_campo = any (v_permitidos)) then
      raise exception 'O campo "%" não pode ser trazido da peça que vai sumir.', coalesce(v_campo, '(vazio)');
    end if;
    -- 0120: o custo não se copia por aqui (a coluna está sempre vazia)
    if v_campo <> 'preco_custo' then
      v_copias := v_copias || format('%I = s.%I, ', v_campo, v_campo);
    end if;
  end loop;
  v_campos := to_jsonb(array(
    select distinct c from unnest(coalesce(p_campos_da_que_sai, '{}'::text[])) as c order by 1
  ));

  -- Trava as duas peças até o fim (ninguém edita nem junta elas ao mesmo
  -- tempo). Em ordem de id, pra duas junções cruzadas não se travarem.
  perform 1 from pecas where id in (p_fica, p_sai) order by id for update;

  select count(*) into v_achadas from pecas where id in (p_fica, p_sai);
  if v_achadas <> 2 then
    raise exception 'Uma das peças não existe mais (pode ter sido apagada ou já juntada). Recarregue a tela e tente de novo.';
  end if;

  -- 0120
  select c.preco_custo into v_custo_fica from pecas_custos c where c.peca_id = p_fica;
  select c.preco_custo into v_custo_sai  from pecas_custos c where c.peca_id = p_sai;

  -- A peça que sai leva o histórico de cada loja onde aparece: quem não
  -- administra alguma delas não junta. (A mesma conta da prévia.)
  v_resumo_sai := resumo_peca_para_juntar(p_sai);
  if (v_resumo_sai ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que vai sumir tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_sai ->> 'lojas_sem_acesso')::int;
  end if;

  -- E a que fica também: o cadastro dela muda (campos escolhidos), e ela é a
  -- mesma peça que as outras lojas dela usam.
  v_resumo_fica := resumo_peca_para_juntar(p_fica);
  if (v_resumo_fica ->> 'lojas_sem_acesso')::int > 0 then
    raise exception 'A peça que fica tem histórico em % loja(s) que você não administra. Só quem administra todas essas lojas pode juntar estas peças.',
      (v_resumo_fica ->> 'lojas_sem_acesso')::int;
  end if;

  -- A prévia que a tela mostrou ainda vale? (decisão 5 do cabeçalho)
  if p_esperado is not null then
    foreach v_lado in array array['fica', 'sai'] loop
      v_atual := case v_lado when 'fica' then v_resumo_fica else v_resumo_sai end;
      v_previa := p_esperado -> v_lado;
      begin
        select exists (
                 select 1
                   from unnest(array['movimentos', 'itens_os', 'contagens', 'itens_compra', 'cotacoes']) as k
                  where (v_previa ->> k)::numeric is distinct from (v_atual ->> k)::numeric
               )
            or exists (
                 select 1
                   from (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(coalesce(v_previa -> 'estoque', '[]'::jsonb)) e) p
                   full join
                        (select e ->> 'loja_id' as loja, (e ->> 'saldo')::numeric as saldo
                           from jsonb_array_elements(v_atual -> 'estoque') e) a
                     on a.loja = p.loja
                  where p.saldo is distinct from a.saldo
               )
          into v_mudou;
      exception when others then
        -- prévia num formato que não dá pra ler (número torto, estoque que
        -- não é lista): não dá pra garantir que é a mesma, então não junta.
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os números das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;

      -- E os campos que a tela mostrou pra escolher (`peca`): o update logo
      -- abaixo copia o valor de AGORA da peça que sai, então, se alguém mudou
      -- o preço de 250 pra 280 com a tela aberta, a pessoa escolheria
      -- "R$ 250,00" e ficaria gravado 280. Campo que hoje é número compara
      -- como número (250 e "250.00" são iguais); o resto, como texto ("0012"
      -- não é "12"). Sem `peca` na prévia, não dá pra garantir: recusa.
      v_peca_vista := v_previa -> 'peca';
      select to_jsonb(p) into v_peca_agora from pecas p
       where p.id = case v_lado when 'fica' then p_fica else p_sai end;
      begin
        v_mudou := v_peca_vista is null
          or jsonb_typeof(v_peca_vista) <> 'object'
          or exists (
               select 1
                 from unnest(array_remove(v_permitidos, 'preco_custo')) as k  -- 0120
                where case jsonb_typeof(v_peca_agora -> k)
                        when 'number' then (v_peca_vista ->> k)::numeric is distinct from (v_peca_agora ->> k)::numeric
                        else (v_peca_vista ->> k) is distinct from (v_peca_agora ->> k)
                      end
             );
        -- 0120: o custo que a tela mostrou confere com a tabela dele. Vazio é o
        -- programa que não enxerga o custo: não há o que conferir, e a regra
        -- logo abaixo não deixa o custo se perder.
        if not v_mudou and v_peca_vista ->> 'preco_custo' is not null then
          v_custo_agora := case v_lado when 'fica' then v_custo_fica else v_custo_sai end;
          v_mudou := (v_peca_vista ->> 'preco_custo')::numeric is distinct from v_custo_agora;
        end if;
      exception when others then
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os dados das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;
    end loop;
  end if;

  -- O que era da peça que sai, guardado ANTES de repor (decisão 4).
  -- 0120: com o custo dela, que não está mais na linha.
  select to_jsonb(p) || jsonb_build_object('preco_custo', v_custo_sai) into v_peca_sai from pecas p where p.id = p_sai;
  v_ids := jsonb_build_object(
    'ids_movimentos',   (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from estoque_movimentos   where peca_id = p_sai),
    'ids_itens_os',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from ordens_servico_itens where peca_id = p_sai),
    'ids_itens_compra', (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from pedidos_compra_itens where peca_id = p_sai),
    'ids_cotacoes',     (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from cotacoes_pecas       where peca_id = p_sai),
    'ids_contagens',    (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from contagens_estoque    where peca_id = p_sai),
    -- 0100: o ajuste de reposição não tem id (a chave é peça × loja), então
    -- vai a linha inteira; o que for apagado logo abaixo só fica aqui.
    'reposicao_da_que_saiu', (select coalesce(jsonb_agg(to_jsonb(r) order by r.loja_id), '[]'::jsonb) from pecas_reposicao_loja r where r.peca_id = p_sai)
  );

  -- A peça que fica: os campos escolhidos vêm da que sai, e ativo é "ou".
  -- Atualizada sempre, mesmo sem campo escolhido, pra trilha de auditoria
  -- guardar como ela estava antes e depois da junção.
  execute format(
    'update pecas f set %s ativo = (f.ativo or s.ativo) from pecas s where f.id = $1 and s.id = $2',
    v_copias
  ) using p_fica, p_sai;

  -- 0120: o custo nunca se perde. Vale o da que sai se a pessoa escolheu ele, ou se
  -- a que fica não tem custo (vazio ou zero); custo vazio nunca apaga o outro. O
  -- que não ficou está na linha da junção da auditoria.
  if v_custo_sai is not null
     and ('preco_custo' = any (coalesce(p_campos_da_que_sai, '{}'::text[])) or coalesce(v_custo_fica, 0) = 0) then
    insert into pecas_custos (peca_id, preco_custo) values (p_fica, v_custo_sai)
      on conflict (peca_id) do update set preco_custo = excluded.preco_custo;
  end if;
  delete from pecas_custos where peca_id = p_sai;

  -- Tudo que apontava pra peça que sai passa a apontar pra que fica.
  update estoque_movimentos   set peca_id = p_fica where peca_id = p_sai;
  update contagens_estoque    set peca_id = p_fica where peca_id = p_sai;
  update ordens_servico_itens set peca_id = p_fica where peca_id = p_sai;
  update pedidos_compra_itens set peca_id = p_fica where peca_id = p_sai;
  update cotacoes_pecas       set peca_id = p_fica where peca_id = p_sai;

  -- 0100: o ajuste de reposição por loja (chave peça × loja). Na loja onde as
  -- duas têm ajuste, vale o da peça que fica e o da que sai é apagado (fica
  -- guardado na linha da junção da auditoria, acima). Na loja onde só a que
  -- sai tem, o ajuste passa pra que fica, igual.
  delete from pecas_reposicao_loja s
   where s.peca_id = p_sai
     and exists (select 1 from pecas_reposicao_loja f where f.peca_id = p_fica and f.loja_id = s.loja_id);
  update pecas_reposicao_loja set peca_id = p_fica where peca_id = p_sai;

  -- A rede de segurança (decisão 3 do cabeçalho): pergunta ao banco TODAS as
  -- tabelas que apontam pra `pecas`, não só as seis acima.
  for v_ref in
    select c.conrelid::regclass as tabela, a.attname as coluna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'pecas'::regclass
       and array_length(c.conkey, 1) = 1
  loop
    execute format('select exists (select 1 from %s where %I = $1)', v_ref.tabela, v_ref.coluna)
      into v_resta using p_sai;
    if v_resta then
      raise exception 'A tabela "%" ainda tem registro da peça que vai sumir, e esta função não sabe mexer nela. Nada foi alterado. (Avise o suporte: a tabela precisa entrar em juntar_pecas.)',
        v_ref.tabela;
    end if;
  end loop;

  -- A linha da junção na trilha de auditoria (decisão 4 do cabeçalho).
  insert into auditoria
    (tabela, registro_id, acao, operador_id, operador_nome, dados_antes, dados_depois)
  values (
    'pecas',
    p_fica,
    'atualizar',
    auth.uid(),
    (select nome from operadores where id = auth.uid()),
    jsonb_build_object(
      'juntada', true,
      'peca_que_saiu', v_peca_sai,
      'resumo_fica', v_resumo_fica,
      'resumo_sai', v_resumo_sai,
      'campos_da_que_sai', v_campos,
      'custo_da_que_ficou', v_custo_fica  -- 0120
    ) || v_ids,
    (select to_jsonb(p) || jsonb_build_object('preco_custo',
              (select c.preco_custo from pecas_custos c where c.peca_id = p_fica))  -- 0120
       from pecas p where p.id = p_fica)
  );

  delete from pecas where id = p_sai;

  return resumo_peca_para_juntar(p_fica);
end;
$$;

revoke all on function juntar_pecas(uuid, uuid, text[], jsonb) from public, anon;
grant execute on function juntar_pecas(uuid, uuid, text[], jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Pagamento de comissão calculado sem o custo não é gravado
-- ---------------------------------------------------------------------------

alter table comissoes_fechamentos add column if not exists custo_conferido boolean;
comment on column comissoes_fechamentos.custo_conferido is
  '#1328 (0120). O programa leu o custo do cadastro pelas funções ao calcular este pagamento. '
  'Vazio nos pagamentos de antes da 0120.';

create or replace function comissoes_fechamentos_exigir_custo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and new.custo_conferido is not true and exists (
    select 1
      from ordens_servico o
      join ordens_servico_itens i on i.ordem_servico_id = o.id
     where (
         exists (
           select 1 from jsonb_array_elements(case jsonb_typeof(new.snapshot) when 'array' then new.snapshot else '[]'::jsonb end) r
            where r ->> 'ordemId' = o.id::text)
         -- As do período que ficaram FORA do retrato: sem o custo do serviço o
         -- programa tira o serviço da conta, e a OS some do pagamento. Um dia de
         -- folga de cada lado: o banco não sabe o fuso da loja.
         or (o.loja_id = new.loja_id and o.status = 'faturada'
             and coalesce(o.data_fechamento, o.data_abertura)::date
                 between new.periodo_inicio - 1 and new.periodo_fim + 1
             and new.funcionario_id in (o.vendedor_id, i.tecnico_id))
       )
       and ((i.tipo <> 'servico' and exists (select 1 from pecas_custos c where c.peca_id = i.peca_id and c.preco_custo > 0))
         or (i.tipo = 'servico' and exists (select 1 from servicos_custos c where c.servico_id = i.servico_id and c.custo > 0)))
  ) then
    raise exception 'Este programa está numa versão que não enxerga mais o custo das peças e dos serviços, e a comissão sairia errada. Nada foi gravado: atualize o programa (feche e abra) e registre de novo.'
      using errcode = 'check_violation', hint = 'comissao_sem_custo';
  end if;
  return new;
end;
$$;

revoke all on function comissoes_fechamentos_exigir_custo() from public, anon, authenticated;

drop trigger if exists trigger_exigir_custo on comissoes_fechamentos;
create trigger trigger_exigir_custo
  before insert on comissoes_fechamentos
  for each row execute function comissoes_fechamentos_exigir_custo();

insert into schema_versao (versao) values (120) on conflict do nothing;
