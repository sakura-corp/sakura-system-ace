-- A 0122 só com as regras da RLS: salvar "funciona" em zero linhas, sem a frase.
-- reprova: 0.9.68 so-consulta-ve-e-nao-grava
-- reprova: 0.9.69 so-consulta-ve-e-nao-grava
create or replace function so_consulta_nao_grava()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  return null;
end;
$$;
