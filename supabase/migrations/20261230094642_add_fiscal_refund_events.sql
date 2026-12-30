create table if not exists public.operations_fiscales_remboursements (
  id uuid primary key default gen_random_uuid(),
  foyer_id uuid not null,
  operation_fiscale_id uuid not null references public.operations_fiscales(id) on delete cascade,
  date_remboursement date not null,
  montant numeric(12,2) not null check (montant > 0),
  libelle text not null default 'Remboursement',
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists operations_fiscales_remboursements_operation_idx
  on public.operations_fiscales_remboursements (foyer_id, operation_fiscale_id, date_remboursement);

alter table public.operations_fiscales_remboursements enable row level security;
revoke all on table public.operations_fiscales_remboursements from anon, authenticated;
grant select, insert, update, delete on table public.operations_fiscales_remboursements to authenticated;

drop policy if exists operations_fiscales_remboursements_select_membres on public.operations_fiscales_remboursements;
create policy operations_fiscales_remboursements_select_membres
  on public.operations_fiscales_remboursements for select to authenticated
  using ((select private.is_member_of(operations_fiscales_remboursements.foyer_id)));

drop policy if exists operations_fiscales_remboursements_insert_admin on public.operations_fiscales_remboursements;
create policy operations_fiscales_remboursements_insert_admin
  on public.operations_fiscales_remboursements for insert to authenticated
  with check (
    (select private.is_admin_of(operations_fiscales_remboursements.foyer_id))
    and exists (
      select 1 from public.operations_fiscales op
      where op.id = operations_fiscales_remboursements.operation_fiscale_id
        and op.foyer_id = operations_fiscales_remboursements.foyer_id
    )
  );

drop policy if exists operations_fiscales_remboursements_update_admin on public.operations_fiscales_remboursements;
create policy operations_fiscales_remboursements_update_admin
  on public.operations_fiscales_remboursements for update to authenticated
  using ((select private.is_admin_of(operations_fiscales_remboursements.foyer_id)))
  with check (
    (select private.is_admin_of(operations_fiscales_remboursements.foyer_id))
    and exists (
      select 1 from public.operations_fiscales op
      where op.id = operations_fiscales_remboursements.operation_fiscale_id
        and op.foyer_id = operations_fiscales_remboursements.foyer_id
    )
  );

drop policy if exists operations_fiscales_remboursements_delete_admin on public.operations_fiscales_remboursements;
create policy operations_fiscales_remboursements_delete_admin
  on public.operations_fiscales_remboursements for delete to authenticated
  using ((select private.is_admin_of(operations_fiscales_remboursements.foyer_id)));

alter table public.operations_fiscales
  drop column if exists date_remboursement_prevue,
  drop column if exists date_remboursement_effective;
