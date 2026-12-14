# demo-itsm-servicenow-Jira

[![CI](https://github.com/xavier-manclieres/demo-itsm-servicenow-Jira/actions/workflows/ci.yml/badge.svg)](https://github.com/xavier-manclieres/demo-itsm-servicenow-Jira/actions/workflows/ci.yml)

Une application ITSM complète, construite en **workflows et infrastructure as code**, sur **deux outils ITSM : ServiceNow et Jira Service Management**. Elle fait trois choses :

1. **Incidents récurrents → problèmes**. n8n regroupe les incidents qui se répètent sur un même CI, Claude rédige un titre et une hypothèse, un Incident Manager valide, et le problème est créé dans l'outil ITSM.
2. **P1 résolus → REX**. Claude rédige un brouillon de retour d'expérience à partir du journal de l'incident, données sensibles masquées. L'Incident Manager le relit et le valide : il est publié dans l'incident, avec son PDF.
3. **Visuels Power BI à la demande**. Un SDM ou un Incident Manager décrit son besoin dans un chat. Claude propose les mesures DAX et le visuel, n8n écrit le projet Power BI sur une branche GitHub et ouvre la pull request. La CI vérifie, un humain fusionne.

Le tout se pilote depuis une **console web à trois rôles** (admin, Incident Manager, SDM), avec des jeux de test reproductibles.

> **Règle de conception** : l'outil ITSM reste la source de vérité, et rien n'y est créé sans validation humaine. Il en va de même pour le rapport Power BI : rien n'entre dans `main` sans une CI verte et un clic de fusion.

**Voir la démo** : [maquette en ligne](https://vps.m0nassistant.help/itsm-demo/), sans mot de passe, sur données fictives. La version branchée sur les vrais outils se montre en direct, sur demande. Une [vidéo](2026-11-09_Demo-ITSM_ServiceNow-Jira.mp4) est aussi disponible.

## Maquette et données réelles

| | Démo publique `/itsm-demo/` | Console `/itsm/` |
|---|---|---|
| Accès | Libre | Comptes nominatifs, droits par rôle contrôlés côté serveur |
| Données | Fictives, embarquées dans la page | Réelles : ServiceNow, Jira et Airtable, via n8n |
| Actions | Simulées dans le navigateur | Exécutées : problèmes créés, REX publiés, branches et pull requests GitHub |
| Visuels | Aperçus sur données d'exemple | Aperçus recalculés sur les incidents et SLA réels, avec le même DAX que Power BI |

## Architecture

```mermaid
flowchart LR
  subgraph ITSM["Outils ITSM · source de vérité"]
    SN["ServiceNow<br/>incidents, problèmes,<br/>notes de travail, SLA"]
    JI["Jira Service Management<br/>projet IT, tickets Problem,<br/>commentaires internes"]
  end
  UI["Console web /itsm/<br/>Caddy · 3 rôles"]
  N8N["n8n<br/>20 workflows en service"]
  CL["Claude (API)<br/>titres, hypothèses, REX,<br/>DAX et visuels"]
  AT["Airtable<br/>validation humaine,<br/>catalogue DAX, suivi"]
  GT["Gotenberg<br/>PDF des REX"]
  GH["GitHub<br/>branches pbi/…, PR, CI"]
  PBI["Power BI<br/>projet .pbip"]

  UI -->|"API par rôle · WF8"| N8N
  SN <-->|"REST · OAuth2"| N8N
  JI <-->|"REST · JQL"| N8N
  N8N <-->|"données masquées"| CL
  N8N <--> AT
  N8N --> GT
  N8N <-->|"WF7 · WF10"| GH
  PBI -->|"WF3 · WF6, Basic Auth"| N8N
  GH -->|"main fusionnée"| PBI
```

### Parcours d'un incident

```mermaid
flowchart TD
  INC["Incident ServiceNow ou Jira"] --> T{"Quel cas ?"}
  T -->|"récurrent : 3 incidents ou plus,<br/>même CI et catégorie, 30 jours"| W1["WF1<br/>regroupe ; Claude rédige titre et hypothèse"]
  W1 --> CP["Airtable · candidat « À trier »"]
  CP -->|"Incident Manager : Valider"| W1B["WF1b<br/>crée le problème, rattache les incidents"]
  W1B --> PB["Problème PRB (ServiceNow)<br/>ou ticket Problem lié (Jira)"]
  T -->|"P1 résolu"| W2["WF2<br/>masque IP, secrets et noms ;<br/>Claude rédige le REX"]
  W2 --> BR["Airtable · brouillon « À relire »"]
  BR -->|"Incident Manager : Valider"| W2B["WF2b<br/>publie le REX, génère le PDF"]
  W2B --> RX["Note de travail ou commentaire interne<br/>+ PDF joint à l'incident"]
```

### Parcours d'une demande de visuel

```mermaid
flowchart TD
  CH["Chat : « visuels Power BI — … »"] --> W5["WF5 · Claude<br/>réutilise ou crée les mesures,<br/>spécifie le visuel"]
  W5 --> D["Airtable · demande « Proposée »<br/>fiche + mesures"]
  D -->|"Demander la génération"| W7["WF7<br/>TMDL + PBIR sur branche pbi/…,<br/>finitions, pull request"]
  W7 --> CI["CI GitHub<br/>tests + secrets"]
  CI -->|"verte : Fusionner"| M["main · demande « Fusionnée »"]
  M --> PD["Power BI Desktop<br/>PBIX, puis « Valider sur le PBIX »"]
```

## Workflows

24 workflows « Démo ITSM » dans n8n, dont 20 en service. Les autres sont des outils de maintenance ou d'anciennes versions. En mode « console seule », les déclencheurs planifiés sont désactivés : tout part de la console, et chaque workflow piloté a un déclencheur « Lancé par la console » qui exécute la même logique.

| Workflow | Rôle | Lancé par | Export |
|---|---|---|---|
| WF0 ServiceNow | 3 CI et 22 incidents (jeu réduit) | WF9 | [`servicenow-wf0`](servicenow/workflows/servicenow-wf0-jeu-de-donnees.json) |
| WF0d ServiceNow | 253 incidents de `powerbi/exemple-incidents.json`, mêmes numéros et dates, sans doublon | WF9 (jeu complet) | à exporter |
| WF0e Jira | 134 incidents du même fichier, projet `IT` | WF9 (jeu complet) | à exporter |
| WF0b | 2 P1 Jira et 1 P1 ServiceNow, commentés puis résolus, sans doublon sur 24 h | WF9 | [`jira-wf0b`](jira/workflows/jira-wf0b-incident-p1.json) (version antérieure) |
| Remise à zéro | Vide ServiceNow, Jira et Airtable (incidents, problèmes, tickets, candidats, REX) en moins de 3 min | WF9 | à exporter |
| WF1 ServiceNow / Jira | Détection des incidents récurrents, candidats dans Airtable | WF9 (planification nocturne désactivée) | [`servicenow-wf1`](servicenow/workflows/servicenow-wf1-incidents-recurrents.json), [`jira-wf1`](jira/workflows/jira-wf1-incidents-recurrents.json) |
| WF1b ServiceNow / Jira | Création du problème et rattachement des incidents | WF8 (bouton Valider) | [`servicenow-wf1b`](servicenow/workflows/servicenow-wf1b-creation-probleme.json), [`jira-wf1b`](jira/workflows/jira-wf1b-creation-probleme.json) |
| WF2 ServiceNow / Jira | Brouillon de REX rédigé par Claude pour chaque P1 résolu | WF9 (sondage désactivé) | [`servicenow-wf2`](servicenow/workflows/servicenow-wf2-brouillon-rex.json), [`jira-wf2`](jira/workflows/jira-wf2-brouillon-rex.json) |
| WF2b ServiceNow / Jira | Publication du REX validé, PDF (Gotenberg) joint à l'incident et à Airtable | WF8 (bouton Valider) | [`servicenow-wf2b`](servicenow/workflows/servicenow-wf2b-publication-rex.json), [`jira-wf2b`](jira/workflows/jira-wf2b-publication-rex.json) |
| WF3 | Indicateurs REX et problèmes pour Power BI (`GET /webhook/kpi`) | Power BI | [`wf3-indicateurs`](workflows/wf3-indicateurs.json) |
| WF5 | Chat « visuels Power BI » : Claude reformule, réutilise ou crée le DAX, spécifie le visuel | Chat n8n, ou console via WF8 | à exporter |
| WF6 | Incidents et SLA ServiceNow + Jira dans un JSON commun (`GET /webhook/pbi-incidents`) | Power BI, aperçus de la console | à exporter |
| WF7 | Demande → mesures TMDL et visuel PBIR sur une branche `pbi/…`, finitions, pull request | WF8 (Demander la génération) | à exporter |
| WF8 | API de la console : état, validations, chat, jeux de test, PR, fusion, données des aperçus | Caddy (comptes et rôles) | non exporté (clé partagée dans le code) |
| WF9 | Orchestrateur des jeux de test (réduit, complet, remise à zéro) | WF8 | à exporter |
| WF10 | Seul point d'appel à l'API GitHub : ouvrir, lire et fusionner une PR, lire la CI. Limité à ce dépôt | WF7, WF8 | à exporter |
| WF4 | PBIX d'une release `powerbi-v…` joint à sa version Airtable | toutes les 15 min (non publié) | à exporter |
| WF0c, WF0z, WF0 Jira | Inventaire en lecture seule, appels API de maintenance, ancien jeu Jira | manuel, jamais en service | WF0 Jira : [`jira-wf0`](jira/workflows/jira-wf0-jeu-de-donnees.json) |

« À exporter » : le workflow figure dans [`workflows/manifest.json`](workflows/manifest.json). Son export s'écrit avec `npm run export:workflows` (voir l'[exploitation](docs/EXPLOITATION.md#9-sauvegardes-et-workflows-as-code)).

## Console web

Une seule page HTML, servie par Caddy derrière des comptes bcrypt. Elle a 7 onglets :

| Onglet | Contenu |
|---|---|
| Vue d'ensemble | État de la démo |
| Jeu de test | Lancement et suivi en direct |
| Validation | Candidats, REX et visuels à valider |
| Problèmes | Problèmes créés dans les outils ITSM |
| P1 et REX | REX et leurs PDF |
| Chat Power BI | Demande de visuel |
| Visuels | Aperçus calculés sur les données réelles, état des pull requests et de la CI, boutons Demander la génération, Fusionner et Valider |

Chaque route de l'API (`/itsm/api/etat`, `chat`, `im`, `sdm`, `admin`) est réservée à ses comptes par Caddy. Caddy la transmet ensuite à WF8, qui revérifie l'action demandée. Détails dans [`console/README.md`](console/README.md).

## Ce que le DevOps apporte

- **Workflows as code** : exports JSON sans identifiants, relus par diff, un dossier par outil ITSM. Le script d'export refuse d'écrire un fichier qui contient un secret et sait détecter une dérive entre n8n et le dépôt.
- **Tests sur le vrai code** : 84 tests exécutent le code des nœuds Code directement depuis les exports, pour les deux outils. Il n'y a pas de copie à maintenir.
- **CI** à chaque push et pull request : tests, validation des exports, recherche de secrets (gitleaks).
- **Power BI as code** : projet `.pbip` (TMDL et PBIR en texte). Chaque visuel demandé arrive par pull request et n'est fusionné qu'avec une CI verte.
- **Infra as code** : n8n et PostgreSQL démarrent avec `docker compose`. Les scripts de la console sont rejouables, sauvegardent avant de modifier, valident la configuration Caddy et reviennent en arrière en cas d'échec.
- **Jeux de test reproductibles** : remise à zéro complète en moins de 3 minutes, puis jeu réduit ou complet lancé depuis la console, avec un journal par étape.

## Démarrage rapide

```bash
npm test                  # tests des nœuds Code
npm run validate:json     # exports valides et sans identifiant
cp .env.example .env      # puis renseigner les valeurs
docker compose -f infra/docker-compose.yml --env-file .env up -d
```

L'installation complète est décrite dans [`docs/INSTALLATION.md`](docs/INSTALLATION.md) : outils ITSM, Airtable, identifiants, ordre de publication, console, Power BI et recette.

## Documentation

| Document | Contenu |
|---|---|
| [`docs/INSTALLATION.md`](docs/INSTALLATION.md) | Procédure d'installation pas à pas, avec recette |
| [`docs/EXPLOITATION.md`](docs/EXPLOITATION.md) | Arrêt et relance, contrôles, jeux de test, validations, chaîne Power BI, comptes, sauvegardes, dépannage |
| [`console/README.md`](console/README.md) | Console web : fichiers, rôles, routes API, chaîne Power BI, axes d'amélioration |
| [`airtable/schema.md`](airtable/schema.md) | Les 7 tables de la base |
| [`jira/README.md`](jira/README.md) | Particularités de Jira et correspondance avec ServiceNow |
| [`powerbi/README.md`](powerbi/README.md) | Construction du rapport sur données fictives |

## Arborescence

```
servicenow/    workflows ServiceNow, Business Rule (option), génération du jeu de données
jira/          workflows Jira Service Management, guide du connecteur
workflows/     workflows communs (WF3…), manifeste des exports
console/       console web, démo publique, scripts d'installation et de comptes
code-nodes/    tests du code des nœuds, exécuté depuis les exports
prompts/       prompts du tri des candidats et du REX
airtable/      schéma de la base
powerbi/       projet .pbip, données d'exemple, guide
scripts/       export des workflows, validation, génération des exemples
infra/         docker-compose
docs/          installation et exploitation
.github/       CI
```

## Sécurité

- Aucun secret dans le dépôt : `.env` et `console/itsm-api.key` sont ignorés par Git. Les exports ne contiennent ni identifiant ni adresse réelle des outils ITSM, ce que vérifient le script d'export et la CI.
- Avant tout envoi à Claude, WF2 masque les adresses IP et les secrets passés en clair. Il remplace aussi les noms des intervenants par « Intervenant 1, 2… ». Des tests vérifient qu'aucune de ces données ne fuit.
- Console : comptes bcrypt et droits par rôle contrôlés deux fois (Caddy, puis WF8). Le webhook de WF8 n'est pas joignable directement (404), et WF8 exige une clé partagée que seul Caddy transmet.
- GitHub : WF10 est le seul point d'appel à l'API. Il est limité à ce dépôt et à quatre opérations, et la fusion exige une CI verte.
- WF3 et WF6 sont protégés par une Basic Auth que Power BI garde dans son coffre : elle n'apparaît jamais dans les fichiers du projet.
- Toutes les données de la démo sont fictives.

## Feuille de route

- [x] Dépôt, CI, base Airtable, jeux de données
- [x] WF1 et WF1b, WF2 et WF2b, WF3, sur ServiceNow puis Jira Service Management
- [x] Rapport Power BI en projet `.pbip`, modèle incidents et SLA (WF6), calendrier
- [x] Chat « visuels Power BI » avec Claude, catalogue DAX réutilisable (WF5)
- [x] Génération automatique des branches `pbi/…` et des pull requests, finitions des visuels (WF7, WF10)
- [x] PDF des REX (Gotenberg)
- [x] Console web à trois rôles branchée sur la chaîne réelle (WF8, WF9), démo publique
- [x] Remise à zéro complète et jeux de test reproductibles
- [ ] Exporter dans le dépôt tous les workflows du manifeste ; sortir la clé de WF8 dans un identifiant n8n pour pouvoir l'exporter
- [ ] PBIX joint automatiquement depuis les releases (publication de WF4)
- [ ] Webhook ServiceNow (Business Rule) à la place du sondage de WF2
- [ ] Déploiement Ansible
- [ ] Demande de visuel par la voix

## Licence

MIT
