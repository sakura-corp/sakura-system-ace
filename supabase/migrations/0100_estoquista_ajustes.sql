-- Sakura System — AutoCenter Edition
-- Migration 0100: os ajustes do Estoquista, por loja e por peça (tarefa
-- #1111, Estoquista 6).
--
-- O PROBLEMA. A sugestão de compra, o dinheiro parado e a alta de preço usam
-- números fixos no programa (prazo de entrega de 7 dias, compra a cada 15,
-- folga por letra A/B/C, 12 semanas de histórico, 90 dias sem saída, 6 meses
-- de sobra, alta a partir de 10%). Cada loja compra de um jeito, e não dá pra
-- dizer que uma peça vem em caixa de 4, que não se repõe mais, ou que tem teto.
--
-- O QUE ESTA MIGRATION CRIA:
--   1. `estoque_config_loja`: uma linha por loja com os números da loja.
--      Coluna vazia (null) = vale o padrão do programa (src/schemas/estoque.ts,
--      REGRAS_PADRAO_DA_LOJA). Loja sem linha = tudo no padrão; nada a semear.
--      O desenho é o das outras configurações por loja (0082, 0094): o
--      `loja_id` é a chave.
--   2. `fornecedores` ganha `prazo_entrega_dias` (vazio = o programa mede pelo
--      histórico) e `pedido_minimo` (vazio = sem mínimo). O fornecedor é da
--      empresa toda, então a RLS dele continua a da 0080 (só com o módulo
--      Fornecedores); nada muda nas policies.
--   3. `pecas_reposicao_loja`: o ajuste de uma peça numa loja (peça × loja):
--      múltiplo da embalagem, "não repor", máximo e mínimo (vazio = vale o
--      `pecas.estoque_minimo`). Sem linha = peça sem ajuste nenhum.
--   4. `juntar_pecas` recriada pra levar o ajuste da parte 3 (ver abaixo).
--
-- QUEM LÊ E GRAVA. As duas tabelas novas são do módulo Estoque e da loja: os
-- quatro comandos em policies separadas, cada uma com o módulo E a loja, o
-- mesmo padrão da 0080. Separadas pelo motivo de sempre (0056): uma `for all`
-- sobrevivente reabriria o que a nova fecha, e comando sem policy filtra a
-- zero linhas sem erro (§6 item 15). A função de permissão vai dentro de
-- `(select ...)`: o Postgres a calcula uma vez por consulta, não por linha.
-- GRANT: nenhum à mão, como em toda tabela do projeto (0081, 0082, 0089,
-- 0094): o Supabase já dá acesso às tabelas novas do `public`, e quem tranca
-- é a RLS. As policies são `to authenticated`: o anônimo não lê nem grava.
-- Sem auditoria, como as outras configurações por loja (0082, 0094).
--
-- APAGAR E JUNTAR PEÇA. As duas tabelas novas caem junto (`on delete
-- cascade`) quando a loja ou a peça é apagada: o ajuste não vale nada sem
-- elas. Na JUNÇÃO de peças (`juntar_pecas`, 0067), que esta migration
-- recria no fim (parte 4), o ajuste vai junto: na loja onde só a peça que
-- sai tem ajuste, ele passa pra peça que fica; na loja onde as duas têm,
-- vale o da peça que fica e o da que sai é apagado, guardado inteiro na
-- linha da junção da auditoria. Sem isso, a rede de segurança da 0067
-- recusaria qualquer junção de peça com ajuste (docs/banco.md: tabela nova
-- com chave pra `pecas` entra na `juntar_pecas`).
--
-- ORDEM DE SUBIR. Só cria coisa nova e opcional: o programa antigo nem sabe
-- que ela existe. A `juntar_pecas` recriada tem a mesma assinatura e a mesma
-- resposta, então o programa antigo continua chamando igual. Sobe ANTES da versão do programa, como as outras, e por
-- isso NÃO declara versão mínima do programa. O botão "Atualizar o banco de
-- todas as empresas" aplica em ordem: ela entra depois da 0099 (fila da Leva 8).
--
-- Cada trava tem nome `ck_<tabela>_<regra>` porque a tela traduz cada uma numa
-- frase em português (src/lib/errors.ts). Os limites são os da tela
-- (src/schemas/estoque.ts). As tabelas novas nascem vazias e as colunas novas
-- de `fornecedores` nascem vazias, então nenhum dado que já existe fica fora
-- da regra. Trava com null passa: vazio é sempre permitido.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. estoque_config_loja: os números de cada loja
-- ===================================================================

create table if not exists estoque_config_loja (
  loja_id uuid primary key references lojas (id) on delete cascade,
  prazo_padrao_dias integer,
  dias_entre_compras integer,
  folga_a integer,
  folga_b integer,
  folga_c integer,
  semanas_historico integer,
  dias_parado integer,
  meses_sobrando integer,
  alta_preco_percentual integer,
  atualizado_em timestamptz not null default now()
);

-- Prazo de entrega padrão (fornecedor sem prazo e sem histórico): 0 a 365
-- dias. Padrão 7.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_prazo_padrao;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_prazo_padrao
  check (prazo_padrao_dias between 0 and 365);

-- De quanto em quanto tempo a loja compra (a cobertura da sugestão): 1 a 365
-- dias. Padrão 15.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_dias_entre_compras;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_dias_entre_compras
  check (dias_entre_compras between 1 and 365);

-- A folga de cada letra da curva (A, B e C), em dias: 0 a 90. Padrão 5/3/0.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_folgas;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_folgas
  check (folga_a between 0 and 90 and folga_b between 0 and 90 and folga_c between 0 and 90);

-- Quantas semanas de histórico medem o ritmo de saída: 4 a 52. Padrão 12.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_semanas_historico;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_semanas_historico
  check (semanas_historico between 4 and 52);

-- Quantos dias sem saída fazem a peça contar como parada: 7 a 3650. Padrão 90.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_dias_parado;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_dias_parado
  check (dias_parado between 7 and 3650);

-- Quantos meses de estoque contam como sobra: 1 a 60 (o programa conta
-- meses × 30 dias). Padrão 6.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_meses_sobrando;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_meses_sobrando
  check (meses_sobrando between 1 and 60);

-- A partir de quantos por cento uma compra mais cara vira aviso de alta de
-- preço: 1 a 100. Padrão 10.
alter table estoque_config_loja drop constraint if exists ck_estoque_config_loja_alta_preco;
alter table estoque_config_loja
  add constraint ck_estoque_config_loja_alta_preco
  check (alta_preco_percentual between 1 and 100);

comment on table estoque_config_loja is
  'Os números do Estoquista de cada loja (#1111): prazo padrão, dias entre compras, folga por letra, semanas de histórico, dias parado, meses de sobra e alta de preço. Uma linha por loja; coluna vazia = vale o padrão do programa.';

alter table estoque_config_loja enable row level security;

drop policy if exists "estoque_config_loja_leitura" on estoque_config_loja;
drop policy if exists "estoque_config_loja_insercao" on estoque_config_loja;
drop policy if exists "estoque_config_loja_alteracao" on estoque_config_loja;
drop policy if exists "estoque_config_loja_exclusao" on estoque_config_loja;

create policy "estoque_config_loja_leitura" on estoque_config_loja
  for select to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "estoque_config_loja_insercao" on estoque_config_loja
  for insert to authenticated
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "estoque_config_loja_alteracao" on estoque_config_loja
  for update to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id))
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "estoque_config_loja_exclusao" on estoque_config_loja
  for delete to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

-- ===================================================================
-- 2. fornecedores: prazo de entrega e pedido mínimo
-- ===================================================================

alter table fornecedores add column if not exists prazo_entrega_dias integer;
alter table fornecedores add column if not exists pedido_minimo numeric(12, 2);

-- O prazo que o fornecedor promete, em dias: 0 a 365. Vazio = o programa
-- mede pelo histórico das compras.
alter table fornecedores drop constraint if exists ck_fornecedores_prazo_entrega;
alter table fornecedores
  add constraint ck_fornecedores_prazo_entrega
  check (prazo_entrega_dias between 0 and 365);

-- O valor mínimo de um pedido, maior que zero. Vazio = sem mínimo.
alter table fornecedores drop constraint if exists ck_fornecedores_pedido_minimo;
alter table fornecedores
  add constraint ck_fornecedores_pedido_minimo
  check (pedido_minimo > 0);

comment on column fornecedores.prazo_entrega_dias is
  'Prazo de entrega prometido, em dias (#1111). Vazio = o Estoquista mede pelo histórico das compras.';
comment on column fornecedores.pedido_minimo is
  'Valor mínimo de um pedido pra este fornecedor (#1111). Vazio = sem mínimo.';

-- ===================================================================
-- 3. pecas_reposicao_loja: o ajuste de cada peça em cada loja
-- ===================================================================

create table if not exists pecas_reposicao_loja (
  peca_id uuid not null references pecas (id) on delete cascade,
  loja_id uuid not null references lojas (id) on delete cascade,
  multiplo numeric(12, 2),
  nao_repor boolean not null default false,
  maximo numeric(12, 2),
  minimo numeric(12, 2),
  atualizado_em timestamptz not null default now(),
  primary key (peca_id, loja_id)
);

-- A tela lê os ajustes da loja inteira de uma vez (por `loja_id`); a chave
-- começa pela peça, então a loja ganha um índice próprio.
create index if not exists idx_pecas_reposicao_loja_loja on pecas_reposicao_loja (loja_id);

-- A embalagem: a sugestão compra de tanto em tanto. Maior que zero.
alter table pecas_reposicao_loja drop constraint if exists ck_pecas_reposicao_loja_multiplo;
alter table pecas_reposicao_loja
  add constraint ck_pecas_reposicao_loja_multiplo
  check (multiplo > 0);

-- O teto: a sugestão não passa disso. Zero ou mais.
alter table pecas_reposicao_loja drop constraint if exists ck_pecas_reposicao_loja_maximo;
alter table pecas_reposicao_loja
  add constraint ck_pecas_reposicao_loja_maximo
  check (maximo >= 0);

-- O mínimo desta loja. Zero ou mais. Vazio = vale o `pecas.estoque_minimo`.
alter table pecas_reposicao_loja drop constraint if exists ck_pecas_reposicao_loja_minimo;
alter table pecas_reposicao_loja
  add constraint ck_pecas_reposicao_loja_minimo
  check (minimo >= 0);

comment on table pecas_reposicao_loja is
  'O ajuste de reposição de uma peça numa loja (#1111): múltiplo da embalagem, não repor, máximo e mínimo (vazio = vale pecas.estoque_minimo). Sem linha = peça sem ajuste.';

alter table pecas_reposicao_loja enable row level security;

drop policy if exists "pecas_reposicao_loja_leitura" on pecas_reposicao_loja;
drop policy if exists "pecas_reposicao_loja_insercao" on pecas_reposicao_loja;
drop policy if exists "pecas_reposicao_loja_alteracao" on pecas_reposicao_loja;
drop policy if exists "pecas_reposicao_loja_exclusao" on pecas_reposicao_loja;

create policy "pecas_reposicao_loja_leitura" on pecas_reposicao_loja
  for select to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "pecas_reposicao_loja_insercao" on pecas_reposicao_loja
  for insert to authenticated
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "pecas_reposicao_loja_alteracao" on pecas_reposicao_loja
  for update to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id))
  with check ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

create policy "pecas_reposicao_loja_exclusao" on pecas_reposicao_loja
  for delete to authenticated
  using ((select operador_tem_permissao('estoque')) and operador_tem_acesso_loja(loja_id));

-- ===================================================================
-- 4. juntar_pecas (0067) passa a levar o ajuste de reposição
-- ===================================================================
-- A mesma função da 0067 (nenhuma migration depois dela a recriou), com duas
-- mudanças, marcadas "0100" no corpo: o tratamento de `pecas_reposicao_loja`
-- antes da rede de segurança, e os ajustes da peça que sai guardados na linha
-- da junção da auditoria (`reposicao_da_que_saiu`). O resto (só admin, as
-- lojas conferidas, a prévia velha, tudo ou nada, security definer e
-- search_path) é igual. A prévia (`resumo_peca_para_juntar`) não muda.
-- Mesma assinatura: `create or replace` mantém quem pode chamar, e o
-- revoke/grant logo abaixo repete o da 0067 por garantia.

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
    v_copias := v_copias || format('%I = s.%I, ', v_campo, v_campo);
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
                 from unnest(v_permitidos) as k
                where case jsonb_typeof(v_peca_agora -> k)
                        when 'number' then (v_peca_vista ->> k)::numeric is distinct from (v_peca_agora ->> k)::numeric
                        else (v_peca_vista ->> k) is distinct from (v_peca_agora ->> k)
                      end
             );
      exception when others then
        v_mudou := true;
      end;
      if v_mudou then
        raise exception 'Os dados das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar.';
      end if;
    end loop;
  end if;

  -- O que era da peça que sai, guardado ANTES de repor (decisão 4).
  select to_jsonb(p) into v_peca_sai from pecas p where p.id = p_sai;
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
      'campos_da_que_sai', v_campos
    ) || v_ids,
    (select to_jsonb(p) from pecas p where p.id = p_fica)
  );

  delete from pecas where id = p_sai;

  return resumo_peca_para_juntar(p_fica);
end;
$$;

comment on function juntar_pecas(uuid, uuid, text[], jsonb) is
  '#656. Junta a peça p_sai na p_fica: repõe peca_id em todo o histórico, copia '
  'os campos escolhidos (lista fechada), ativo = fica ou sai, grava a junção na '
  'auditoria (com os ids do que era de p_sai) e apaga p_sai. Tudo ou nada; só '
  'admin de todas as lojas onde as duas aparecem; recusa se p_esperado (a prévia '
  'que a tela mostrou) não bate mais, ou se sobrar qualquer tabela apontando pra '
  'p_sai. Devolve resumo_peca_para_juntar(p_fica). Desde a 0100 (#1111) leva o '
  'ajuste de reposição por loja: só a p_sai tem na loja, passa pra p_fica; as '
  'duas têm, fica o da p_fica.';

revoke all on function juntar_pecas(uuid, uuid, text[], jsonb) from public, anon;
grant execute on function juntar_pecas(uuid, uuid, text[], jsonb) to authenticated;

insert into schema_versao (versao) values (100) on conflict do nothing;
