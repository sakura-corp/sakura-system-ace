-- Migration 0102: operador inativo perde o acesso na hora, ninguém deixa uma loja
-- sem admin, quem administra quem fica estrito, e os catálogos abertos se fecham
-- (Leva 9 · onda 0 · 0.2, #1317; dobra os achados #1370 e #1366 da auditoria)
--
-- ⚠️ NÚMERO PROVISÓRIO: renumerar na hora do merge, decisão da dona (a fila da
-- Leva 8 vai primeiro).
--
-- Quatro coisas, todas sobre "quem é operador e o que a conta dele alcança":
--
-- 1. INATIVO. `operador_tem_permissao()` já exige `ativo = true` desde a 0054, e
--    as funções de admin também (0031). `operador_tem_acesso_loja()` não: só
--    olhava `operador_lojas`. Toda policy "da loja" que não passa por módulo
--    deixava um operador INATIVO ler e gravar até o login dele vencer. Aqui
--    `ativo = true` entra nessa função.
--
-- 2. NENHUMA LOJA SEM ADMIN ATIVO (decisão da dona, 17/12). Gatilho em
--    `operadores`: um admin ativo não pode se inativar nem deixar de ser admin se
--    isso deixar alguma loja DELE sem outro admin ativo (loja A com 1 admin não
--    inativa o admin, mesmo com admin ativo na loja B). A tela só mostra a frase.
--    Só UPDATE: o programa não apaga operador e os scripts de limpeza apagam
--    tudo. Fora do alcance (anotado no PR): tirar o vínculo `operador_lojas` do
--    único admin de uma loja.
--
-- 3. QUEM ADMINISTRA QUEM (#1370, achado 8), com o DONO EXPLÍCITO (decisão da
--    dona no #1377, 19/12). Nova coluna `operadores.dono`: no máximo um por
--    empresa, e ele é admin. `operador_administra(alvo)`: o chamador é admin
--    ATIVO, o alvo tem loja, não é o próprio chamador nem o dono. O dono alcança
--    todos os outros; os outros admins só alcançam quem NÃO é admin e tem TODAS
--    as lojas entre as do chamador. Antes era "admin alvo só por quem tem lojas a
--    mais": travava a empresa de 1 loja com 2 admins, fazia o dono perder o
--    controle de quem recebia todas as lojas dele, e um admin criava uma loja de
--    fachada pra mandar no colega (#1395). O campo `dono` não muda pela API
--    (gatilho): só por SQL direto, pelo suporte. A Edge Function
--    `redefinir-senha-operador` ainda usa a regra antiga: fica com a #1395.
--    E ninguém altera o PRÓPRIO `admin`, `ativo` ou `permissoes` (gatilho):
--    quem edita a si mesmo pode mudar nome e usuário, não os próprios poderes.
--
-- 4. CATÁLOGOS (#1366, achado 7). `categorias`, `categorias_servicos`,
--    `categorias_caixa` e `servicos` tinham UMA policy `for all using
--    (auth.uid() is not null)`: qualquer logado, inclusive inativo e sem loja,
--    lia e gravava. Agora a leitura exige `operador_ativo_com_loja()` (0068) e a
--    escrita, além disso, o módulo dono: Estoque (categorias), Serviços
--    (categorias_servicos e servicos), Caixa (categorias_caixa); o administrador
--    passa em todos. `lojas`, `operadores` e `operador_lojas` só mudam a
--    LEITURA: operador ativo com loja lê, e cada um continua lendo a PRÓPRIA
--    linha mesmo sem loja ou inativo (o programa lê a própria linha logo depois
--    do login pra explicar o bloqueio: src/lib/auth.ts, `buscarOperadorAtual`).
--    `schema_versao` continua aberta (o aviso de banco desatualizado).
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. Inativo perde o acesso
-- ===================================================================
create or replace function operador_tem_acesso_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from operador_lojas ol
      join operadores o on o.id = ol.operador_id
     where ol.operador_id = auth.uid()
       and ol.loja_id = p_loja_id
       and o.ativo = true
  );
$$;

comment on function operador_tem_acesso_loja(uuid) is
  'Leva 9 / 0.2 (0102). Verdadeiro se quem está logado é operador ATIVO e tem '
  'vínculo com a loja. Inativo = falso na hora, em toda policy que usa esta função.';

-- ===================================================================
-- 2. Nenhuma loja fica sem admin ativo
-- ===================================================================
create or replace function operadores_guardar_ultimo_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loja text;
begin
  -- Só importa quando um admin ATIVO deixa de ser admin ou de estar ativo.
  if not (old.admin = true and old.ativo = true) then
    return new;
  end if;
  if new.admin = true and new.ativo = true then
    return new;
  end if;

  -- Serializa: duas pessoas se inativando ao mesmo tempo não passam juntas.
  perform pg_advisory_xact_lock(hashtextextended('operadores.ultimo_admin', 0));

  select l.nome into v_loja
    from operador_lojas ol
    join lojas l on l.id = ol.loja_id
   where ol.operador_id = old.id
     and not exists (
       select 1
         from operador_lojas o2
         join operadores a on a.id = o2.operador_id
        where o2.loja_id = ol.loja_id
          and o2.operador_id <> old.id
          and a.admin = true and a.ativo = true
     )
   order by l.nome
   limit 1;

  if found then
    raise exception 'A loja "%" ficaria sem administrador ativo. Torne outra pessoa administradora dela antes de desativar ou rebaixar este operador.', v_loja
      using errcode = 'check_violation',
            hint = 'ultimo_admin_da_loja';
  end if;
  return new;
end;
$$;

comment on function operadores_guardar_ultimo_admin() is
  'Leva 9 / 0.2 (0102). Gatilho: um admin ativo não se inativa nem é rebaixado se alguma loja dele ficar sem outro admin ativo.';

-- O nome começa com 2_ de propósito: os gatilhos disparam em ordem alfabética, e
-- "ninguém muda os próprios poderes" (1_) tem que falar antes de "nenhuma loja
-- sem admin" (2_).
drop trigger if exists trigger_operadores_guardar_ultimo_admin on operadores;
drop trigger if exists trigger_operadores_2_guardar_ultimo_admin on operadores;
create trigger trigger_operadores_2_guardar_ultimo_admin
  before update of ativo, admin on operadores
  for each row
  execute function operadores_guardar_ultimo_admin();

revoke all on function operadores_guardar_ultimo_admin() from public, anon, authenticated;

-- ===================================================================
-- 3. O dono explícito e quem administra quem
-- ===================================================================
alter table operadores add column if not exists dono boolean not null default false;

comment on column operadores.dono is
  'Leva 9 / 0.2 (0102). O dono da empresa: alcança todos os outros operadores. '
  'No máximo um, e é admin. Não muda pela API, só por SQL direto (suporte).';

-- Um dono só por empresa (um projeto do Supabase = uma empresa).
create unique index if not exists operadores_um_dono on operadores (dono) where dono;

alter table operadores drop constraint if exists operadores_dono_e_admin;

-- Quem já instalou: o dono passa a ser o admin ativo ligado a MAIS lojas (o mais
-- antigo, se empatar). Só se ainda não houver dono. A dona confere antes de
-- aplicar: select usuario, nome from operadores where dono;
do $$
declare
  v_id uuid;
begin
  if not exists (select 1 from operadores where dono) then
    select o.id into v_id
      from operadores o
      left join operador_lojas ol on ol.operador_id = o.id
     where o.admin = true and o.ativo = true
     group by o.id, o.criado_em
     order by count(ol.loja_id) desc, o.criado_em asc
     limit 1;
    if v_id is not null then
      update operadores set dono = true where id = v_id;
    end if;
  end if;
end;
$$;

alter table operadores add constraint operadores_dono_e_admin check (not dono or admin);

create or replace function operador_administra(p_operador_alvo_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  with chamador as (
    select o.id, o.dono
      from operadores o
     where o.id = auth.uid() and o.admin = true and o.ativo = true
  ),
  alvo as (
    select t.id, t.admin, t.dono from operadores t where t.id = p_operador_alvo_id
  )
  select exists (select 1 from chamador)
     and exists (select 1 from alvo)
     -- ninguém administra a si mesmo (a própria linha tem policy à parte), nem o dono
     and p_operador_alvo_id <> auth.uid()
     and not (select a.dono from alvo a)
     -- o alvo tem loja (o órfão não é editado nem apagado por ninguém)
     and exists (select 1 from operador_lojas ol where ol.operador_id = p_operador_alvo_id)
     and (
       -- o dono alcança todos os outros
       (select c.dono from chamador c)
       -- os outros admins: só quem não é admin e tem TODAS as lojas entre as dele
       or (
         not (select a.admin from alvo a)
         and not exists (
           select 1 from operador_lojas la
            where la.operador_id = p_operador_alvo_id
              and la.loja_id not in (select ol.loja_id from operador_lojas ol where ol.operador_id = auth.uid())
         )
       )
     );
$$;

comment on function operador_administra(uuid) is
  'Leva 9 / 0.2 (0102, #1370, dono explícito). O chamador é admin ativo; o alvo tem loja, '
  'não é o chamador nem o dono. O dono alcança todos; os outros admins só quem não é admin '
  'e tem todas as lojas entre as do chamador. A Edge Function redefinir-senha-operador '
  'ainda usa a regra antiga ("lojas a mais"): #1395.';

-- O campo `dono` não muda pela API: nem o próprio dono se desmarca, nem um admin
-- marca alguém, nem quem cria operador já o cria marcado. SQL direto (suporte) e
-- a função de serviço ficam de fora.
create or replace function operadores_proteger_o_dono()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated'
     and ((tg_op = 'INSERT' and new.dono)
          or (tg_op = 'UPDATE' and new.dono is distinct from old.dono)) then
    raise exception 'Quem é o dono da empresa só muda pelo suporte.'
      using errcode = 'insufficient_privilege',
            hint = 'dono_da_empresa';
  end if;
  return new;
end;
$$;

comment on function operadores_proteger_o_dono() is
  'Leva 9 / 0.2 (0102). Gatilho: o campo dono não muda pela conta de API.';

drop trigger if exists trigger_operadores_0_proteger_o_dono on operadores;
create trigger trigger_operadores_0_proteger_o_dono
  before insert or update of dono on operadores
  for each row
  execute function operadores_proteger_o_dono();

revoke all on function operadores_proteger_o_dono() from public, anon, authenticated;

-- As policies de `operadores`: o administrador ainda edita a PRÓPRIA linha (nome e
-- usuário; os poderes o gatilho abaixo protege), e os outros casos seguem a regra
-- acima. Operador que não é admin continua sem editar nem a própria linha.
drop policy if exists "operadores_atualizacao_admins" on operadores;
create policy "operadores_atualizacao_admins" on operadores
  for update
  using ((id = auth.uid() and operador_atual_e_admin()) or operador_administra(id))
  with check ((id = auth.uid() and operador_atual_e_admin()) or operador_administra(id));

-- Ninguém altera o próprio admin/ativo/permissoes (nem o dono): SQL Editor e
-- função de serviço (auth.uid() nulo) ficam de fora.
create or replace function operadores_proteger_os_proprios_poderes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Só a conta de API (`authenticated`): SQL direto (SQL Editor, scripts) e a função
  -- de serviço ficam de fora, mesmo que a sessão ainda traga o id de um login.
  if current_setting('role', true) = 'authenticated'
     and auth.uid() is not null and old.id = auth.uid()
     and (new.admin is distinct from old.admin
          or new.ativo is distinct from old.ativo
          or new.permissoes is distinct from old.permissoes) then
    raise exception 'Ninguém altera as próprias permissões. Peça a outro administrador.'
      using errcode = 'insufficient_privilege',
            hint = 'proprios_poderes';
  end if;
  return new;
end;
$$;

comment on function operadores_proteger_os_proprios_poderes() is
  'Leva 9 / 0.2 (0102, #1370). Gatilho: o operador logado não muda o próprio admin, ativo nem permissoes.';

drop trigger if exists trigger_operadores_proteger_os_proprios_poderes on operadores;
drop trigger if exists trigger_operadores_1_proteger_os_proprios_poderes on operadores;
create trigger trigger_operadores_1_proteger_os_proprios_poderes
  before update of admin, ativo, permissoes on operadores
  for each row
  execute function operadores_proteger_os_proprios_poderes();

revoke all on function operadores_proteger_os_proprios_poderes() from public, anon, authenticated;

-- ===================================================================
-- 4. Catálogos: leitura só de operador ativo com loja, escrita pelo módulo dono
-- ===================================================================
-- categorias (peças): módulo Estoque
drop policy if exists "categorias_acesso_autenticados" on categorias;
drop policy if exists "categorias_leitura" on categorias;
drop policy if exists "categorias_insercao" on categorias;
drop policy if exists "categorias_alteracao" on categorias;
drop policy if exists "categorias_exclusao" on categorias;
create policy "categorias_leitura" on categorias
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "categorias_insercao" on categorias
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')));
create policy "categorias_alteracao" on categorias
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')));
create policy "categorias_exclusao" on categorias
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('estoque')));

-- categorias_servicos: módulo Serviços
drop policy if exists "categorias_servicos_acesso_autenticados" on categorias_servicos;
drop policy if exists "categorias_servicos_leitura" on categorias_servicos;
drop policy if exists "categorias_servicos_insercao" on categorias_servicos;
drop policy if exists "categorias_servicos_alteracao" on categorias_servicos;
drop policy if exists "categorias_servicos_exclusao" on categorias_servicos;
create policy "categorias_servicos_leitura" on categorias_servicos
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "categorias_servicos_insercao" on categorias_servicos
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "categorias_servicos_alteracao" on categorias_servicos
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "categorias_servicos_exclusao" on categorias_servicos
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));

-- categorias_caixa: módulo Caixa
drop policy if exists "categorias_caixa_acesso_autenticados" on categorias_caixa;
drop policy if exists "categorias_caixa_leitura" on categorias_caixa;
drop policy if exists "categorias_caixa_insercao" on categorias_caixa;
drop policy if exists "categorias_caixa_alteracao" on categorias_caixa;
drop policy if exists "categorias_caixa_exclusao" on categorias_caixa;
create policy "categorias_caixa_leitura" on categorias_caixa
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "categorias_caixa_insercao" on categorias_caixa
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')));
create policy "categorias_caixa_alteracao" on categorias_caixa
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')));
create policy "categorias_caixa_exclusao" on categorias_caixa
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('caixa')));

-- servicos: módulo Serviços (o custo do serviço sai da leitura comum na 0.13)
drop policy if exists "servicos_acesso_autenticados" on servicos;
drop policy if exists "servicos_leitura" on servicos;
drop policy if exists "servicos_insercao" on servicos;
drop policy if exists "servicos_alteracao" on servicos;
drop policy if exists "servicos_exclusao" on servicos;
create policy "servicos_leitura" on servicos
  for select to authenticated using ((select operador_ativo_com_loja()));
create policy "servicos_insercao" on servicos
  for insert to authenticated
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "servicos_alteracao" on servicos
  for update to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')))
  with check ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));
create policy "servicos_exclusao" on servicos
  for delete to authenticated
  using ((select operador_ativo_com_loja()) and (select operador_tem_permissao('servicos')));

-- lojas, operadores, operador_lojas: só a LEITURA muda
drop policy if exists "lojas_leitura_autenticados" on lojas;
create policy "lojas_leitura_autenticados" on lojas
  for select to authenticated using ((select operador_ativo_com_loja()));

drop policy if exists "operador_lojas_leitura_autenticados" on operador_lojas;
create policy "operador_lojas_leitura_autenticados" on operador_lojas
  for select to authenticated
  -- Sem o `(select …)` em volta: a policy de INSERT desta tabela (0034) consulta a
  -- própria `operador_lojas`, e um `select` dentro da policy de leitura dá
  -- "infinite recursion detected in policy".
  using (operador_ativo_com_loja() or operador_id = auth.uid());

do $$
declare
  p record;
begin
  -- A policy de leitura de `operadores` tem nome diferente conforme a história do
  -- banco (0007/0031); troca todas as de SELECT de uma vez, deixando uma só.
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'operadores' and cmd = 'SELECT' loop
    execute format('drop policy if exists %I on operadores', p.policyname);
  end loop;
end;
$$;
create policy "operadores_leitura_autenticados" on operadores
  for select to authenticated
  using (operador_ativo_com_loja() or id = auth.uid());

insert into schema_versao (versao) values (102) on conflict do nothing;
