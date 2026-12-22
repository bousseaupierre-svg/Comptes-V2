create table if not exists public.categories_tableau_bord (
  id uuid primary key default gen_random_uuid(),
  foyer_id uuid not null references public.foyers(id) on delete cascade,
  categorie_id uuid not null references public.categories(id) on delete cascade,
  groupe_code text not null default 'unassigned'
    check (groupe_code in ('revenues','children','home','transport','daily','leisure','health','taxes','telecom','savings','exceptional','property','unassigned')),
  updated_at timestamptz not null default now(),
  unique (foyer_id, categorie_id)
);
create index if not exists categories_tableau_bord_foyer_idx on public.categories_tableau_bord(foyer_id);
alter table public.categories_tableau_bord enable row level security;
grant select, insert, update, delete on public.categories_tableau_bord to authenticated;
drop policy if exists categories_tableau_bord_select_membres on public.categories_tableau_bord;
create policy categories_tableau_bord_select_membres on public.categories_tableau_bord for select to authenticated using ((select private.is_member_of(foyer_id)));
drop policy if exists categories_tableau_bord_insert_admin on public.categories_tableau_bord;
create policy categories_tableau_bord_insert_admin on public.categories_tableau_bord for insert to authenticated with check ((select private.is_admin_of(foyer_id)));
drop policy if exists categories_tableau_bord_update_admin on public.categories_tableau_bord;
create policy categories_tableau_bord_update_admin on public.categories_tableau_bord for update to authenticated using ((select private.is_admin_of(foyer_id))) with check ((select private.is_admin_of(foyer_id)));
drop policy if exists categories_tableau_bord_delete_admin on public.categories_tableau_bord;
create policy categories_tableau_bord_delete_admin on public.categories_tableau_bord for delete to authenticated using ((select private.is_admin_of(foyer_id)));
insert into public.categories_tableau_bord (foyer_id, categorie_id, groupe_code)
select c.foyer_id, c.id,
  case
    when n like '%salaire%' or n like '%revenu%' or n like '%allocation%' or n like '%loyer percu%' or n like '%dividende%' then 'revenues'
    when n like '%enfant%' or n like '%bebe%' or n like '%ecole%' or n like '%cantine%' or n like '%kinous%' or n like '%paje%' then 'children'
    when n like '%assurance habitation%' or n like '%charge copro%' or n like '%charge co pro%' or n like '%copropriete%' or n like '%syndic%' or n like '%pret immo%' or n like '%pret immobilier%' or n like '%credit immobilier%' or n like '%emprunt%' or n like '%ptz%' then 'property'
    when n like '%essence%' or n like '%carburant%' or n like '%parking%' or n like '%peage%' or n like '%voiture%' or n like '%auto%' or n like '%navigo%' or n like '%sncf%' or n like '%train%' then 'transport'
    when n like '%impot%' or n like '%taxe%' or n like '%don%' then 'taxes'
    when n like '%telephone%' or n like '%internet%' or n like '%abonnement%' or n like '%disney%' or n like '%kube%' or n like '%darty%' or n like '%apple%' then 'telecom'
    when n like '%assurance vie%' or n like '%pea%' or n like '%kraken%' or n like '%trade republic%' or n like '%achat crypto%' then 'savings'
    when n like '%exceptionnel%' then 'exceptional'
    when n like '%sante%' or n like '%mutuelle%' or n like '%medecin%' or n like '%pharmacie%' then 'health'
    when n like '%maison%' or n like '%energie%' or n like '%eau%' or n like '%electricite%' or n like '%gaz%' then 'home'
    when n like '%loisir%' or n like '%vacance%' or n like '%restaurant%' or n like '%vetement%' or n like '%sport%' then 'leisure'
    else 'unassigned'
  end
from public.categories c left join public.categories p on p.id=c.categorie_parent_id
cross join lateral (select lower(coalesce(p.nom,'') || ' ' || c.nom) as n) normalized
where c.foyer_id is null or c.foyer_id in (select mf.foyer_id from public.membres_foyer mf where mf.statut='actif')
on conflict (foyer_id,categorie_id) do nothing;

-- Normaliser les accents pour appliquer les correspondances initiales aux noms français.
with source as (
 select m.id,
 translate(lower(coalesce(p.nom,'') || ' ' || c.nom),
 'áàâäãåéèêëíìîïóòôöõúùûüçñ',
 'aaaaaaeeeeiiiiooooouuuucn') as n
 from public.categories_tableau_bord m
 join public.categories c on c.id=m.categorie_id
 left join public.categories p on p.id=c.categorie_parent_id
)
update public.categories_tableau_bord m
set groupe_code=case
 when n like '%salaire%' or n like '%revenu%' or n like '%allocation%' or n like '%loyer percu%' or n like '%dividende%' then 'revenues'
 when n like '%enfant%' or n like '%bebe%' or n like '%ecole%' or n like '%cantine%' or n like '%kinous%' or n like '%paje%' or n like '%creche%' then 'children'
 when n like '%assurance habitation%' or n like '%charge copro%' or n like '%charge co pro%' or n like '%copropriete%' or n like '%syndic%' or n like '%pret immo%' or n like '%pret immobilier%' or n like '%credit immobilier%' or n like '%emprunt%' or n like '%ptz%' then 'property'
 when n like '%essence%' or n like '%carburant%' or n like '%parking%' or n like '%peage%' or n like '%voiture%' or n like '%auto%' or n like '%navigo%' or n like '%sncf%' or n like '%train%' then 'transport'
 when n like '%impot%' or n like '%taxe%' or n like '%don%' then 'taxes'
 when n like '%telephone%' or n like '%internet%' or n like '%abonnement%' or n like '%disney%' or n like '%kube%' or n like '%darty%' or n like '%apple%' then 'telecom'
 when n like '%assurance vie%' or n like '%pea%' or n like '%kraken%' or n like '%trade republic%' or n like '%achat crypto%' then 'savings'
 when n like '%exceptionnel%' then 'exceptional'
 when n like '%sante%' or n like '%mutuelle%' or n like '%medecin%' or n like '%pharmacie%' then 'health'
 when n like '%maison%' or n like '%energie%' or n like '%eau%' or n like '%electricite%' or n like '%gaz%' or n like '%logement%' then 'home'
 when n like '%loisir%' or n like '%vacance%' or n like '%restaurant%' or n like '%vetement%' or n like '%sport%' then 'leisure'
 when n like '%alimentation%' or n like '%course%' or n like '%lidl%' or n like '%aliment%' then 'daily'
 else 'unassigned' end,
 updated_at=now()
from source s where s.id=m.id;
