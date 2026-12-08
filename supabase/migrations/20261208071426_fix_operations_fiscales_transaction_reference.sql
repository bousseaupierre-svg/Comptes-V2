-- Keep fiscal operations linked to transactions whether they are active or archived.
-- A single PostgreSQL foreign key cannot reference both transaction tables, so
-- validate the composite household/transaction key with a trigger instead.

alter table public.operations_fiscales
  drop constraint if exists operations_fiscales_transaction_fk;

create or replace function public.valider_transaction_operation_fiscale()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.transaction_id is not null
     and not exists (
       select 1 from public.transactions t
       where t.foyer_id = new.foyer_id and t.id = new.transaction_id
     )
     and not exists (
       select 1 from public.transactions_archive_20261203 t
       where t.foyer_id = new.foyer_id and t.id = new.transaction_id
     ) then
    raise foreign_key_violation using
      message = 'La transaction liée à cette opération fiscale est introuvable dans les transactions actives ou archivées';
  end if;
  return new;
end;
$$;

drop trigger if exists operations_fiscales_validate_transaction on public.operations_fiscales;
create trigger operations_fiscales_validate_transaction
before insert or update of foyer_id, transaction_id on public.operations_fiscales
for each row execute function public.valider_transaction_operation_fiscale();

-- Preserve the protection previously provided by the foreign key when a
-- transaction is deleted, while allowing a row to move between active/archive.
create or replace function public.empecher_suppression_transaction_liee()
returns trigger
language plpgsql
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
