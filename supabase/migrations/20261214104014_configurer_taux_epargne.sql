create table if not exists public.parametres_analyse (
  foyer_id uuid primary key references public.foyers(id) on delete cascade,
  salaire_category_ids uuid[] not null default '{}'::uuid[],
  loyer_mensuel_reference numeric(12,2) not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.parametres_analyse enable row level security;
grant select, insert, update on public.parametres_analyse to authenticated;

drop policy if exists parametres_analyse_select_membres on public.parametres_analyse;
create policy parametres_analyse_select_membres
  on public.parametres_analyse for select to authenticated
  using ((select private.is_member_of(foyer_id)));

drop policy if exists parametres_analyse_insert_admin on public.parametres_analyse;
create policy parametres_analyse_insert_admin
  on public.parametres_analyse for insert to authenticated
  with check ((select private.is_admin_of(foyer_id)));

drop policy if exists parametres_analyse_update_admin on public.parametres_analyse;
create policy parametres_analyse_update_admin
  on public.parametres_analyse for update to authenticated
  using ((select private.is_admin_of(foyer_id)))
  with check ((select private.is_admin_of(foyer_id)));
