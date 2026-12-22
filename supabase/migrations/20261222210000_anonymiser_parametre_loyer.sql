do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='parametres_analyse' and column_name='loyer_saint_denis'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='parametres_analyse' and column_name='loyer_mensuel_reference'
  ) then
    alter table public.parametres_analyse rename column loyer_saint_denis to loyer_mensuel_reference;
  end if;
end $$;

alter table public.parametres_analyse
  alter column loyer_mensuel_reference set default 0;
