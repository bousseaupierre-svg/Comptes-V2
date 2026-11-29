# Comptes-V2 — Architecture modulaire cible

## Principes non négociables

- La V1 reste intacte.
- Aucune donnée Supabase existante ne doit être supprimée, tronquée ou réinitialisée.
- Les évolutions de schéma sont additives et vérifiées avant mise en production.
- L’archivage est le comportement normal ; la suppression définitive exige une confirmation explicite.
- L’interface est mobile-first.
- Les modules sont pilotés par un registre central.
- Les calculs patrimoniaux évitent le double comptage entre comptes parents et sous-comptes.

## Navigation

Les rubriques transverses Tableau de bord et Comptes restent accessibles. Ordre des modules demandé :

1. Opérations
2. Prêts
3. Impôts
4. Immobilier
5. Patrimoine

Le module Placements est également prévu dans le registre fonctionnel. Un module ne doit être affiché comme actif que lorsque son écran fonctionne réellement.

## Architecture applicative proposée

```text
src/
  app/
    App.tsx
    navigation.ts
    module-registry.ts
  components/
    layout/
    forms/
    charts/
    feedback/
  modules/
    dashboard/
    accounts/
    operations/
    investments/
    loans/
    taxes/
    real-estate/
    wealth/
  services/
    supabase/
    accounts/
    balances/
    transactions/
    investments/
    loans/
    taxes/
    real-estate/
    wealth/
  domain/
    owners.ts
    money.ts
    dates.ts
    types.ts
  styles/
    tokens.css
    layout.css
    mobile.css
  tests/
```

Les modules dépendent des services et du domaine partagé. Les services ne dépendent jamais des composants React.

## Registre central des modules

Le registre central décrit chaque module : identifiant stable, libellé, état activé, ordre et permission. La navigation est générée depuis ce registre, jamais maintenue dans plusieurs listes indépendantes.

Exemple de structure cible :

```ts
export type ModuleId =
  | 'dashboard'
  | 'accounts'
  | 'operations'
  | 'investments'
  | 'loans'
  | 'taxes'
  | 'real-estate'
  | 'wealth'

export type ModuleDefinition = {
  id: ModuleId
  label: string
  enabled: boolean
  order: number
  permission?: 'member' | 'admin'
}
```

Ne pas activer un module dans la navigation avant que son écran soit réellement implémenté.

## Propriétaires et comptes

Propriétaires prédéfinis : Pierre, Marion, Enfants et Joint. Ils sont chargés depuis les données du foyer et partagés par tous les modules.

Règles métier :
- Pony appartient à Marion.
- Kraken, Trade Republic, Boursorama et les autres placements hors Pony appartiennent à Pierre.
- Trade Republic distingue portefeuille investi et espèces.
- Les sous-comptes sont permis pour tous les types compatibles.
- Un compte parent valorisé par somme de ses sous-comptes ne doit pas être additionné une deuxième fois.
- Les quotes-parts sont appliquées aux consolidations patrimoniales.

## Services métier partagés

- `accountService` : comptes, sous-comptes, propriétaires et archivage.
- `balanceService` : soldes datés, historique, versions et réconciliation.
- `transactionService` : opérations, imports, catégories et transferts.
- `investmentService` : actifs, valorisations, quantités et cours.
- `loanService` : prêts, échéanciers et capital restant dû.
- `taxService` : Girardin, dons, crédits fiscaux et montants déjà traités.
- `realEstateService` : biens, détention, loyers et prêts associés.
- `wealthService` : consolidation et historique patrimonial.

Les calculs purs sont testables sans connexion réseau. Chaque service contrôle les erreurs Supabase et respecte les règles d'accès du foyer.

## Consolidation patrimoniale

Par période :

`actifs financiers + placements + crypto + valeur nette immobilière - dettes`

La consolidation doit :
- retenir une seule valorisation par ressource et période ;
- éviter le double comptage des comptes parents/sous-comptes ;
- appliquer les quotes-parts Pierre, Marion, Enfants et Joint ;
- conserver les clôtures mensuelles : une mise à jour de cours ne réécrit jamais le passé ;
- distinguer valeur connue, manquante et estimée.

## Sécurité et migrations

Avant toute migration :
1. vérifier le schéma réel, les contraintes et les clés étrangères ;
2. vérifier les politiques RLS ;
3. identifier les vues et fonctions dépendantes ;
4. écrire une migration additive ;
5. vérifier le résultat après migration ;
6. ne jamais lancer de suppression destructive sans demande explicite.

Les secrets Supabase restent dans les secrets GitHub Actions et ne sont jamais écrits dans le dépôt.

## Ordre de réalisation

1. Vérifier le schéma Supabase et les politiques RLS.
2. Extraire les types, services et composants communs sans changer le comportement.
3. Mettre en place le registre central et la navigation responsive.
4. Finaliser Comptes et la consolidation sans double comptage.
5. Implémenter Opérations et les contrôles d'import.
6. Implémenter Prêts et Immobilier.
7. Implémenter Impôts (Girardin et dons).
8. Implémenter Placements et crypto.
9. Implémenter Patrimoine, historique et analyses.
10. Ajouter tests de calcul, tests mobiles et contrôle de build à chaque lot.

## Critères d'acceptation

- `npm run build` passe.
- Aucun écran « À venir » ne subsiste pour un module déclaré activé.
- Navigation utilisable sur mobile.
- Les données historiques restent présentes.
- Les soldes consolidés correspondent aux comptes et sous-comptes sans doublon.
- Les propriétaires et quotes-parts sont appliqués de façon homogène.
- Les clôtures mensuelles ne changent pas lors d'une actualisation des cours.
- L'archivage conserve l'historique.
