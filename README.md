# Comptes V2 — première interface

Socle React + TypeScript + Vite connecté au projet Supabase `Compte_V2`.

## Inclus
- Connexion e-mail / mot de passe avec Supabase Auth.
- Persistance et rafraîchissement de session.
- Chargement du membre actif et du foyer associé.
- Tableau de bord alimenté par `comptes`, `transactions` et `situations_mensuelles`.
- Affichage des dernières opérations et des flux du mois.
- Gestion des états vides et erreurs.
- Déconnexion.
- Mise en page responsive mobile / ordinateur.
- Déploiement GitHub Pages via GitHub Actions.

## Configuration locale
1. Installer Node.js 20.19+.
2. Copier `.env.example` vers `.env`.
3. Dans Supabase → Project Settings → API Keys, copier la **publishable key** (ou la clé `anon` legacy si le projet n'expose pas encore de publishable key) dans `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Ne jamais utiliser la clé `service_role` ou une clé `sb_secret_` dans le navigateur.
5. Exécuter :

```bash
npm install
npm run dev
```

## Build
```bash
npm run build
```

## GitHub Pages
Le workflow `.github/workflows/deploy.yml` déploie automatiquement le dossier `dist` après activation de GitHub Pages avec la source **GitHub Actions**.
Dans les paramètres GitHub du dépôt, définir les variables d'environnement Actions :
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Ajouter l'URL GitHub Pages aux URL autorisées dans Supabase → Authentication → URL Configuration. Utiliser l'URL exacte du site comme Site URL et redirect URL.

## Sécurité
- Le navigateur ne reçoit que l'URL Supabase et la clé publishable.
- Les données sont demandées sans contourner les politiques RLS.
- Le foyer est déterminé depuis `membres_foyer` pour l'utilisateur authentifié ; aucun `foyer_id` n'est codé en dur.
- Les tables ne sont pas modifiées par ce premier écran.
- Les modules non livrés sont affichés comme à venir, sans faux boutons actifs.

## Limites de cette première livraison
- Aucun compte bancaire n'est encore créé dans le nouveau schéma : la page affiche donc un état vide.
- La première situation patrimoniale doit être calculée et validée avant d'afficher un patrimoine net.
- Le parcours « mot de passe oublié » et les modules métier seront ajoutés ensuite.
