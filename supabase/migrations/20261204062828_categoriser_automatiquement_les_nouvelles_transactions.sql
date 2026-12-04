-- Applique les règles actives de catégorisation aux nouvelles transactions.
-- Une catégorie déjà fournie n'est jamais remplacée. En cas d'égalité entre catégories,
-- la transaction reste non catégorisée pour éviter une attribution arbitraire.
create or replace function public.appliquer_regles_categorisation_a_nouvelle_transaction()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_categorie_id uuid;
  v_nb_categories integer;
begin
  if new.categorie_id is not null then
    return new;
  end if;

  with matched_rules as (
    select
      r.categorie_id,
      r.priorite,
      pg_catalog.length(r.valeur_recherche) as specificity
    from public.regles_categorisation r
    join public.categories c
      on c.id = r.categorie_id
     and c.foyer_id = r.foyer_id
     and c.actif = true
     and c.archived_at is null
    where r.foyer_id = new.foyer_id
      and r.actif = true
      and r.archived_at is null
      and r.critere = 'libelle'
      and (r.compte_id is null or r.compte_id = new.compte_id)
      and case r.mode_correspondance
        when 'contient' then
          coalesce(nullif(new.libelle_normalise, ''), new.libelle, '') ilike '%' || r.valeur_recherche || '%'
        when 'commence' then
          coalesce(nullif(new.libelle_normalise, ''), new.libelle, '') ilike r.valeur_recherche || '%'
        when 'egal' then
          pg_catalog.lower(coalesce(nullif(new.libelle_normalise, ''), new.libelle, '')) = pg_catalog.lower(r.valeur_recherche)
        else false
      end
  ),
  ranked_rules as (
    select
      categorie_id,
      pg_catalog.dense_rank() over (order by priorite desc, specificity desc) as rule_rank
    from matched_rules
  )
  select
    pg_catalog.min(categorie_id::text)::uuid,
    pg_catalog.count(distinct categorie_id)::integer
  into v_categorie_id, v_nb_categories
  from ranked_rules
  where rule_rank = 1;

  if v_nb_categories = 1 then
    new.categorie_id := v_categorie_id;
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_appliquer_regles_categorisation on public.transactions;

create trigger trg_appliquer_regles_categorisation
before insert on public.transactions
for each row
execute function public.appliquer_regles_categorisation_a_nouvelle_transaction();

revoke all on function public.appliquer_regles_categorisation_a_nouvelle_transaction() from public, anon;
grant execute on function public.appliquer_regles_categorisation_a_nouvelle_transaction() to authenticated;
