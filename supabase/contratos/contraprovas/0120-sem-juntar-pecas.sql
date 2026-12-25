-- A 0120 sem o juntar_pecas novo: vale o da 0100, que não conhece a tabela do custo.
-- reprova: 0.9.68 juntar-pecas
-- reprova: 0.9.69 juntar-pecas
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
