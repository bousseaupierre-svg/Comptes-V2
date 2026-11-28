# Comptes V2

Interface React + TypeScript + Vite connectée au projet Supabase `Compte_V2`.

## Modules livrés dans cette version
- Authentification Supabase (e-mail / mot de passe) et session persistante.
- Tableau de bord familial et accès au module Comptes.
- Liste des comptes avec recherche, filtres par type et propriétaire, affichage des comptes archivés.
- Création et modification des comptes à partir des types configurés dans `types_comptes`.
- Hiérarchie de sous-comptes, propriétaires multiples et quotes-parts (total plafonné à 100 %).
- Saisie de soldes datés, historique versionné et conservation des corrections.
- Archivage et restauration sans suppression de l'historique.
- Calcul des plateformes de type `somme_sous_comptes` à partir de leurs enfants, sans double comptage du parent dans le total.

## Configuration
Copier `.env.example` vers `.env` puis renseigner l'URL Supabase et la clé publishable. Ne jamais utiliser une clé `service_role` ou `sb_secret_` dans le navigateur.

```bash
npm install
npm run dev
```

## Build
```bash
npm run build
```

## Déploiement
Le projet est relié à Vercel et se déploie automatiquement depuis la branche GitHub `main`. Les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY` doivent être configurées dans les environnements Vercel Preview et Production.

## Sécurité et limites
- Les requêtes utilisent la session de l'utilisateur et les politiques RLS existantes.
- Les écritures Comptes / Soldes sont réservées aux administrateurs du foyer par les politiques Supabase.
- Le navigateur ne reçoit que la clé publishable.
- Aucun compte ni historique fictif n'est créé automatiquement.
- Les modules Opérations, Placements, Immobilier et Fiscalité restent à développer.
