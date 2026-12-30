alter table public.operations_fiscales
  add column if not exists date_remboursement_prevue date,
  add column if not exists date_remboursement_effective date;
