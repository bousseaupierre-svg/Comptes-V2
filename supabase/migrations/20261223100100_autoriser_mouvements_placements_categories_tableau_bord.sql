alter table public.categories_tableau_bord
  drop constraint if exists categories_tableau_bord_groupe_code_check;

alter table public.categories_tableau_bord
  add constraint categories_tableau_bord_groupe_code_check
  check (groupe_code in (
    'revenues','children','home','transport','daily','leisure','health',
    'taxes','telecom','savings','investments','exceptional','property','unassigned'
  ));
