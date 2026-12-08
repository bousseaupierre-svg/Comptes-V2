-- Pin the search_path for the transaction deletion guard.
create or replace function public.empecher_suppression_transaction_liee()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.mouvements_actifs m
    where m.foyer_id = old.foyer_id and m.transaction_id = old.id
  ) then
    raise foreign_key_violation using
      message = 'Cette transaction est liee a un mouvement d actif et ne peut pas etre supprimee';
  end if;

  if exists (
    select 1 from public.operations_fiscales f
    where f.foyer_id = old.foyer_id and f.transaction_id = old.id
  ) then
    if tg_table_name = 'transactions'
       and not exists (
         select 1 from public.transactions_archive_20261203 a
         where a.foyer_id = old.foyer_id and a.id = old.id
       ) then
      raise foreign_key_violation using
        message = 'Cette transaction est liee a une operation fiscale et ne peut pas etre supprimee';
    elsif tg_table_name = 'transactions_archive_20261203'
       and not exists (
         select 1 from public.transactions t
         where t.foyer_id = old.foyer_id and t.id = old.id
       ) then
      raise foreign_key_violation using
        message = 'Cette transaction archivee est liee a une operation fiscale et ne peut pas etre supprimee';
    end if;
  end if;
  return old;
end;
$$;
