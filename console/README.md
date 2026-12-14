# Console de la démo ITSM

Page web de présentation et de pilotage de la démo : jeu de test, validations, problèmes, P1 et leurs REX en PDF, chat Power BI, visuels.
Servie par Caddy sur le VPS, sous `/itsm/`, derrière des comptes `basic_auth` (bcrypt), sur le modèle des pages aidants, Clara et lArtGallery.

| Fichier | Rôle |
|---|---|
| `index.html` | La console (une seule page, aucune dépendance locale) |
| `itsm-installer.sh` | Installe la page, les comptes et le bloc Caddy ; `--dry` pour voir sans rien modifier ; `--page` pour ne mettre à jour que la page |
| `itsm-ajouter.sh` | Comptes et rôles : ajout, mot de passe, `--changer-role`, `--retirer`, `--liste` |
| `itsm-demo-installer.sh` | Publie la démo publique `/itsm-demo/` (sans mot de passe, aucune route vers n8n) et met à jour la console privée |
| `itsm-live-installer.sh` | Branche la console sur la chaîne réelle : routes API par rôle vers WF8, blocage du webhook direct, tests 401/404 |
| `itsm-api.key` | Clé partagée Caddy ↔ WF8 — **jamais dans Git** (exclue par `.gitignore`) |
| `itsm-demo.html`, `og.png` | Page de la démo publique, avec balises d'aperçu (LinkedIn) et son image |

La vidéo est celle de la racine du dépôt, copiée sur le serveur sous le nom `demo.mp4`.

## Rôles

| Rôle | Écrans et droits |
|---|---|
| `admin` | Tout : jeu de test et remise à zéro, toutes les validations, tous les visuels |
| `im` (Incident Manager) | Valide les candidats problèmes et les REX des P1 ; demande et valide les visuels IM |
| `sdm` | Indicateurs et visuels SDM ; lecture seule sur les problèmes et les REX |

Le rôle d'un compte est lu dans `roles.json`, généré par `itsm-ajouter.sh`. Les routes d'écriture vers n8n sont protégées par Caddy, rôle par rôle.

## Sur le serveur

| Chemin | Contenu |
|---|---|
| `/opt/n8n/itsm-site/` | `index.html`, `demo.mp4`, `roles.json` (monté dans Caddy sous `/srv/itsm`) |
| `/opt/n8n/itsm-site/demo/` | Démo publique : `index.html`, `og.png`, `demo.mp4` |
| `/opt/n8n/caddy-conf/itsm.caddy` | Bloc Caddy importé par le Caddyfile |
| `/opt/n8n/caddy-conf/itsm.users` | Empreintes bcrypt (600) |
| `/opt/n8n/caddy-conf/itsm.roles` | Compte → rôle (600) |

## Mode réel (console /itsm/)

La console privée lit et écrit les vraies données par l'API **WF8** (n8n), appelée uniquement par Caddy :

| Route | Comptes | Actions |
|---|---|---|
| `/itsm/api/etat` | tous | candidats, REX, fiches, demandes, dernier jeu de test |
| `/itsm/api/chat` | tous | demande de visuel transmise à WF5 (Claude) |
| `/itsm/api/im` | admin + IM | valider / rejeter un candidat (lance WF1b), valider un REX (lance WF2b), fiches IM |
| `/itsm/api/sdm` | admin + SDM | fiches SDM |
| `/itsm/api/admin` | admin | jeu de test réduit, complet ou remise à zéro (WF9) |

WF9 enchaîne les workflows existants par leur déclencheur « Lancé par la console » et écrit la progression dans la table Airtable « Exécutions console ». Les déclencheurs planifiés de WF1, WF2, WF1b et WF2b sont désactivés : tout part de la console.

Routes ajoutées pour la partie Power BI (même contrôle par rôle) :

| Action (corps JSON) | Route | Effet |
|---|---|---|
| `demande_generer` | `/itsm/api/im` ou `/itsm/api/sdm` (rôle de la fiche) | passe la demande « À générer » et lance **WF7** aussitôt |
| `pr_etat` | `/itsm/api/etat` | état des pull requests suivies (ouverte / fusionnée, CI verte / en cours / rouge) |
| `fusionner_pr` | `/itsm/api/im` ou `/itsm/api/sdm` | fusionne la PR dans `main` si la CI est verte, puis passe la demande « Fusionnée » |
| `donnees` | `/itsm/api/etat` | incidents et SLA de WF6 + catalogue des mesures, pour les aperçus calculés sur les vraies données |

## Chaîne Power BI automatisée

1. **Chat** (WF5) : Claude reformule la demande, réutilise ou crée les mesures DAX, enregistre demande, fiche et mesures dans Airtable.
2. **Demander la génération** (console) : WF8 lance WF7, qui écrit les mesures (TMDL) et le visuel (PBIR) sur une branche `pbi/…`,
   applique les finitions reconnues dans la demande (période relative en mois civils complets, filtres vrai/faux, cible en pointillé rouge
   sans étiquettes, marqueurs, colonnes rouges sous la cible, bornes de l'axe Y) et **ouvre la pull request**.
3. **CI GitHub** (tests + recherche de secrets) : son état s'affiche sur la fiche.
4. **Fusionner** (console, rôle de la fiche) : actif seulement si la CI est verte ; la validation reste humaine.
5. **PBIX** : dans Power BI Desktop (voie officielle), depuis `main` à jour, puis release `powerbi-v…` ; WF4 joint le PBIX à la version Airtable.
6. **Valider sur le PBIX** (console).

Tous les appels à l'API GitHub passent par **WF10 « Appel GitHub (console) »**, limité à ce dépôt et à quatre opérations
(ouvrir, lire et fusionner une PR, lire l'état de la CI d'un commit).

L'onglet Visuels calcule chaque aperçu sur les données réelles (même source que Power BI : WF6) avec un petit moteur DAX
limité aux formes du catalogue ; une mesure hors de ce périmètre affiche « aperçu indisponible » plutôt qu'un chiffre deviné.

## Axes d'amélioration

| Date | Écran | Constat | Amélioration voulue | État |
|---|---|---|---|---|
| 12/12/2026 | Barre d'onglets | Quand la fenêtre est trop étroite, les derniers onglets (« Visuels ») sont coupés à droite, sans flèche ni barre de défilement : introuvables si on ne connaît pas la console | Passer les onglets sur deux lignes, ou afficher un bandeau déroulant / des flèches visibles quand tout ne tient pas sur une ligne | Fait le 13/12 : les onglets passent à la ligne |
| 12/12/2026 | Visuels | Le bouton « Demander la génération » n'était que dans l'onglet Validation | Actions de la fiche aussi sous l'aperçu | Fait le 13/12 |
| 12/12/2026 | Visuels | Aperçus calculés sur des données d'exemple, différents de Power BI | Aperçus sur les données réelles (WF6) | Fait le 13/12 |
