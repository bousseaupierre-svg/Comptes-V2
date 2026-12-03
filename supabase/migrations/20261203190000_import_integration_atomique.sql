-- Import bancaire : intégration transactionnelle et idempotente.
-- Toutes les écritures métier d'un import sont exécutées dans une seule transaction.
drop function if exists public.integrer_import_atomique(uuid, jsonb, jsonb);

create or replace function public.integrer_import_atomique(
  p_import_id uuid,
  p_matches jsonb default '[]'::jsonb,
  p_assignments jsonb default '[]'::jsonb,
  p_balances jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_import public.imports%rowtype;
  v_user_id uuid := auth.uid();
  v_total integer;
  v_assignment_count integer;
  v_integrated integer;
  v_ignored integer;
  v_balance jsonb;
  v_compte_id uuid;
  v_date date;
  v_solde numeric;
  v_previous public.soldes_comptes%rowtype;
  v_current public.soldes_comptes%rowtype;
  v_new_balance_id uuid;
  v_version integer;
  v_matches integer;
begin
  if v_user_id is null then
    raise exception 'Authentification requise.';
  end if;

  select * into v_import
  from public.imports
  where id = p_import_id
  for update;

  if not found then
    raise exception 'Import introuvable.';
  end if;

  if not private.is_admin_of(v_import.foyer_id) then
    raise exception 'Droits administrateur requis pour ce foyer.';
  end if;

  -- Un appel répété après perte de réponse ne rejoue jamais les écritures.
  if v_import.statut = 'valide' then
    return jsonb_build_object(
      'statut', 'valide',
      'nombre_integrees', v_import.nombre_integrees,
      'nombre_ignorees', v_import.nombre_ignorees,
      'deja_integre', true
    );
  end if;

  if v_import.statut <> 'prepare' then
    raise exception 'Cet import n’est pas en préparation (statut actuel : %).', v_import.statut;
  end if;

  if jsonb_typeof(coalesce(p_matches, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_assignments, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_balances, '[]'::jsonb)) <> 'array' then
    raise exception 'Les rapprochements, affectations et soldes doivent être transmis sous forme de listes.';
  end if;

  select count(*) into v_total
  from public.imports_lignes
  where import_id = p_import_id and foyer_id = v_import.foyer_id;

  if v_total <> v_import.nombre_lignes then
    raise exception 'Préparation incomplète : % ligne(s) enregistrée(s) sur % attendue(s).', v_total, v_import.nombre_lignes;
  end if;

  if exists (
    select 1 from public.imports_lignes l
    where l.import_id = p_import_id
      and l.foyer_id = v_import.foyer_id
      and l.statut <> 'a_verifier'
  ) then
    raise exception 'Certaines lignes ne sont pas dans l’état « à vérifier ». Aucun changement effectué.';
  end if;

  v_assignment_count := jsonb_array_length(coalesce(p_assignments, '[]'::jsonb));
  if v_assignment_count <> v_total then
    raise exception 'Affectations incomplètes : % compte(s) renseigné(s) pour % ligne(s).', v_assignment_count, v_total;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb)) a
    group by (a->>'import_ligne_id')
    having count(*) > 1
  ) then
    raise exception 'Une ligne d’import ne peut recevoir qu’un seul compte.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb)) a
    left join public.imports_lignes l
      on l.id = (a->>'import_ligne_id')::uuid
     and l.import_id = p_import_id
     and l.foyer_id = v_import.foyer_id
    left join public.comptes c
      on c.id = (a->>'compte_id')::uuid
     and c.foyer_id = v_import.foyer_id
    where l.id is null or c.id is null
  ) then
    raise exception 'Une affectation référence une ligne ou un compte qui ne dépend pas de ce foyer.';
  end if;

  update public.imports_lignes l
  set compte_id = (a->>'compte_id')::uuid
  from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb)) a
  where l.id = (a->>'import_ligne_id')::uuid
    and l.import_id = p_import_id
    and l.foyer_id = v_import.foyer_id;

  if exists (
    select 1
    from public.imports_lignes l
    where l.import_id = p_import_id
      and l.foyer_id = v_import.foyer_id
      and (
        l.compte_id is null
        or l.date_operation is null
        or nullif(btrim(l.libelle_original), '') is null
        or l.montant is null
      )
  ) then
    raise exception 'Au moins une ligne a un compte, une date, un libellé ou un montant invalide.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
    group by (m->>'import_ligne_id')
    having count(*) > 1
  ) then
    raise exception 'Une ligne d’import ne peut être rapprochée qu’une seule fois.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
    left join public.imports_lignes l
      on l.id = (m->>'import_ligne_id')::uuid
     and l.import_id = p_import_id
     and l.foyer_id = v_import.foyer_id
    left join public.transactions t
      on t.id = (m->>'transaction_candidate_id')::uuid
     and t.foyer_id = v_import.foyer_id
     and t.compte_id = l.compte_id
     and t.date_operation = l.date_operation
     and t.montant = l.montant
     and t.archived_at is null
    where l.id is null or t.id is null
  ) then
    raise exception 'Un rapprochement ne correspond pas à une transaction existante du même compte, de la même date et du même montant.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
    group by (m->>'transaction_candidate_id')
    having count(*) > 1
  ) then
    raise exception 'Une transaction existante ne peut être rapprochée qu’une seule fois dans cet import.';
  end if;

  v_matches := jsonb_array_length(coalesce(p_matches, '[]'::jsonb));

  insert into public.rapprochements_doublons (
    foyer_id, import_ligne_id, transaction_candidate_id,
    ecart_jours, ecart_montant, score, motifs, statut
  )
  select
    v_import.foyer_id,
    (m->>'import_ligne_id')::uuid,
    (m->>'transaction_candidate_id')::uuid,
    nullif(m->>'ecart_jours', '')::integer,
    nullif(m->>'ecart_montant', '')::numeric,
    nullif(m->>'score', '')::numeric,
    coalesce(m->'motifs', '[]'::jsonb),
    'doublon_confirme'
  from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m;

  update public.imports_lignes l
  set statut = case when exists (
        select 1 from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
        where (m->>'import_ligne_id')::uuid = l.id
      ) then 'ignoree' else 'integree' end,
      anomalie = case when exists (
        select 1 from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
        where (m->>'import_ligne_id')::uuid = l.id
      ) then 'Doublon confirmé automatiquement : compte, date et montant identiques'
        else null end
  where l.import_id = p_import_id and l.foyer_id = v_import.foyer_id;

  insert into public.transactions (
    foyer_id, compte_id, date_operation, date_valeur,
    libelle, libelle_normalise, montant, devise, origine,
    reference_externe, import_ligne_id, created_by
  )
  select
    l.foyer_id, l.compte_id, l.date_operation, l.date_valeur,
    l.libelle_original, l.libelle_normalise, l.montant, l.devise,
    'import', l.reference_externe, l.id, v_user_id
  from public.imports_lignes l
  where l.import_id = p_import_id
    and l.foyer_id = v_import.foyer_id
    and not exists (
      select 1 from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
      where (m->>'import_ligne_id')::uuid = l.id
    );

  get diagnostics v_integrated = row_count;
  v_ignored := v_matches;

  -- Les soldes et les opérations sont validés ensemble : une erreur annule tout.
  for v_balance in
    select value from jsonb_array_elements(coalesce(p_balances, '[]'::jsonb))
  loop
    v_compte_id := (v_balance->>'compte_id')::uuid;
    v_date := (v_balance->>'date_solde')::date;
    v_solde := (v_balance->>'solde')::numeric;

    if v_compte_id is null or v_date is null or v_solde is null
       or not exists (
         select 1 from public.comptes c
         where c.id = v_compte_id and c.foyer_id = v_import.foyer_id
       ) then
      raise exception 'Un solde transmis contient un compte, une date ou une valeur invalide.';
    end if;

    select * into v_previous
    from public.soldes_comptes s
    where s.foyer_id = v_import.foyer_id
      and s.compte_id = v_compte_id
      and s.date_solde = v_date
      and s.est_courant
    for update;

    if not found then
      if exists (
        select 1 from public.soldes_comptes s
        where s.foyer_id = v_import.foyer_id
          and s.compte_id = v_compte_id
          and s.date_solde = v_date
      ) then
        continue;
      end if;
      v_version := 1;
    else
      v_version := coalesce(v_previous.version, 1) + 1;
    end if;

    select * into v_current
    from public.soldes_comptes s
    where s.foyer_id = v_import.foyer_id
      and s.compte_id = v_compte_id
      and s.est_courant
    order by s.date_solde desc
    limit 1
    for update;

    insert into public.soldes_comptes (
      foyer_id, compte_id, date_solde, solde, origine,
      version, est_courant, solde_precedent_id, created_by, commentaire
    ) values (
      v_import.foyer_id, v_compte_id, v_date, v_solde, 'import',
      v_version, false, v_previous.id, v_user_id,
      'Import du relevé ' || v_import.nom_fichier
    )
    returning id into v_new_balance_id;

    if found and v_current.id is not null and v_current.date_solde > v_date then
      update public.soldes_comptes
      set est_courant = false
      where foyer_id = v_import.foyer_id and id = v_new_balance_id;
    elsif v_current.id is not null and v_current.id <> v_previous.id then
      update public.soldes_comptes
      set est_courant = false
      where foyer_id = v_import.foyer_id and id = v_current.id;
    end if;
  end loop;

  update public.imports
  set statut = 'valide',
      nombre_integrees = v_integrated,
      nombre_ignorees = v_ignored,
      valide_par = v_user_id,
      valide_at = pg_catalog.now()
  where id = p_import_id and foyer_id = v_import.foyer_id;

  return jsonb_build_object(
    'statut', 'valide',
    'nombre_integrees', v_integrated,
    'nombre_ignorees', v_ignored,
    'deja_integre', false
  );
end;
$function$;

revoke all on function public.integrer_import_atomique(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.integrer_import_atomique(uuid, jsonb, jsonb, jsonb) to authenticated;
notify pgrst, 'reload schema';
