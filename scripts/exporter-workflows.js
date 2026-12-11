#!/usr/bin/env node
// Sauvegarde des workflows n8n de la démo ITSM dans le dépôt (workflows as code).
//
// Lit les workflows par l'API publique de n8n, retire tout ce qui ne doit pas être versionné
// (identifiants de connexion, données épinglées, métadonnées d'instance) et écrit un fichier
// JSON par workflow, à l'emplacement donné par workflows/manifest.json.
// Le script n'écrit que les fichiers qui ont changé et ne fait AUCUNE opération Git :
// le commit reste une étape humaine (ou un job séparé de la chaîne Ansible / Kubernetes).
//
// Variables d'environnement :
//   N8N_URL        URL de l'instance, ex. https://vps.m0nassistant.help   (obligatoire)
//   N8N_API_KEY    clé de l'API publique n8n (Paramètres > n8n API)       (obligatoire)
//   DEPOT          racine du dépôt (défaut : dossier parent de scripts/)
//   MANIFEST       fichier de correspondance (défaut : <DEPOT>/workflows/manifest.json)
//   LOG_DIR        dossier des journaux (défaut : E:\LOGS sous Windows, aucun ailleurs)
//
// Options :
//   --verifier     n'écrit rien ; code de sortie 2 si un export diffère de n8n (dérive)
//   --sans-nouveaux  ignore les workflows filtrés absents du manifeste au lieu de les exporter
//
// Codes de sortie : 0 OK, 1 erreur (API, secret détecté…), 2 dérive détectée (--verifier).

const fs = require('node:fs');
const path = require('node:path');

// Clés de nœud conservées : ce qui décrit le workflow, pas l'instance qui l'exécute.
const CLES_NOEUD = ['id', 'name', 'type', 'typeVersion', 'position', 'parameters', 'webhookId',
  'disabled', 'notes', 'notesInFlow', 'executeOnce', 'alwaysOutputData', 'retryOnFail',
  'maxTries', 'waitBetweenTries', 'onError', 'continueOnFail'];
const CLES_REGLAGES = ['executionOrder', 'timezone', 'saveManualExecutions', 'saveDataErrorExecution',
  'saveDataSuccessExecution', 'executionTimeout'];

// Motifs de secrets : un export qui en contient n'est pas écrit.
const MOTIFS_SECRETS = [
  [/sk-ant-[A-Za-z0-9_-]{10,}/, 'clé Anthropic'],
  [/pat[A-Za-z0-9]{14}\.[A-Za-z0-9]{40,}/, 'jeton Airtable'],
  [/gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}/, 'jeton GitHub'],
  [/"(?:Authorization|authorization)"\s*,\s*"value"\s*:\s*"(?:Basic|Bearer)\s+[A-Za-z0-9+/=._-]{12,}"/, 'en-tête Authorization en clair'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'clé privée'],
];

function nettoyer(wf) {
  const nodes = (wf.nodes || []).map((n) => {
    const propre = {};
    for (const k of CLES_NOEUD) if (n[k] !== undefined) propre[k] = n[k];
    return propre;
  });
  const settings = {};
  for (const k of CLES_REGLAGES) if (wf.settings && wf.settings[k] !== undefined) settings[k] = wf.settings[k];
  return { name: wf.name, nodes, connections: wf.connections || {}, settings };
}

function secretsDetectes(texte) {
  return MOTIFS_SECRETS.filter(([m]) => m.test(texte)).map(([, nom]) => nom);
}

function slug(nom) {
  return nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/^demo itsm\s*/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function cheminPour(wf, manifeste) {
  if (manifeste.workflows[wf.id]) return manifeste.workflows[wf.id];
  const s = slug(wf.name);
  const dossier = s.startsWith('servicenow') ? 'servicenow/workflows'
    : s.startsWith('jira') ? 'jira/workflows' : 'workflows';
  return `${dossier}/${s}.json`;
}

const enTexte = (obj) => JSON.stringify(obj, null, 2) + '\n';

async function lireWorkflows(url, cle, fetchImpl = fetch) {
  const tous = [];
  let curseur = '';
  do {
    const u = new URL(`${url.replace(/\/+$/, '')}/api/v1/workflows`);
    u.searchParams.set('limit', '250');
    if (curseur) u.searchParams.set('cursor', curseur);
    const r = await fetchImpl(u, { headers: { 'X-N8N-API-KEY': cle, accept: 'application/json' } });
    if (!r.ok) throw new Error(`API n8n : HTTP ${r.status} sur ${u.pathname}`);
    const corps = await r.json();
    tous.push(...(corps.data || []));
    curseur = corps.nextCursor || '';
  } while (curseur);
  return tous;
}

function creerJournal(dossier) {
  const fichier = dossier
    ? path.join(dossier, `exporter-workflows_${new Date().toLocaleDateString('sv-SE')}.log`) : null;
  if (fichier) fs.mkdirSync(dossier, { recursive: true });
  return (niveau, msg) => {
    const ligne = `${new Date().toISOString()} ${niveau.padEnd(5)} ${msg}`;
    (niveau === 'ERREUR' ? console.error : console.log)(ligne);
    if (fichier) fs.appendFileSync(fichier, ligne + '\n');
  };
}

async function exporter(opts) {
  const { url, cle, depot, manifeste, verifier = false, sansNouveaux = false, journal, fetchImpl } = opts;
  const filtre = manifeste.filtre || '';
  const bilan = { crees: [], modifies: [], identiques: [], ignores: [], refuses: [] };

  const workflows = (await lireWorkflows(url, cle, fetchImpl))
    .filter((w) => !w.isArchived && (w.name || '').startsWith(filtre));
  journal('INFO', `${workflows.length} workflow(s) « ${filtre} » lus sur ${url}`);

  const cibles = new Map();
  for (const wf of workflows) {
    if (!manifeste.workflows[wf.id] && sansNouveaux) {
      bilan.ignores.push(wf.name);
      journal('AVERT', `absent du manifeste, ignoré : ${wf.name} (${wf.id})`);
      continue;
    }
    const rel = cheminPour(wf, manifeste);
    if (cibles.has(rel)) throw new Error(`deux workflows visent ${rel} : ${cibles.get(rel)} et ${wf.id}`);
    cibles.set(rel, wf.id);
    if (!manifeste.workflows[wf.id]) journal('AVERT', `absent du manifeste : ${wf.name} (${wf.id}) → ${rel}`);

    const texte = enTexte(nettoyer(wf));
    const secrets = secretsDetectes(texte);
    if (secrets.length) {
      bilan.refuses.push(rel);
      journal('ERREUR', `${rel} non écrit : ${secrets.join(', ')} dans « ${wf.name} »`);
      continue;
    }
    const absolu = path.join(depot, rel);
    const avant = fs.existsSync(absolu) ? fs.readFileSync(absolu, 'utf8') : null;
    if (avant === texte) { bilan.identiques.push(rel); continue; }
    (avant === null ? bilan.crees : bilan.modifies).push(rel);
    journal('INFO', `${avant === null ? 'nouveau' : 'modifié'} : ${rel}${verifier ? ' (non écrit, --verifier)' : ''}`);
    if (!verifier) {
      fs.mkdirSync(path.dirname(absolu), { recursive: true });
      fs.writeFileSync(absolu, texte);
    }
  }

  for (const [id, rel] of Object.entries(manifeste.workflows)) {
    if (!workflows.some((w) => w.id === id)) journal('AVERT', `dans le manifeste mais absent de n8n (archivé ?) : ${rel} (${id})`);
  }
  journal('INFO', `bilan : ${bilan.crees.length} nouveau(x), ${bilan.modifies.length} modifié(s), `
    + `${bilan.identiques.length} identique(s), ${bilan.ignores.length} ignoré(s), ${bilan.refuses.length} refusé(s)`);
  return bilan;
}

async function principal() {
  const args = new Set(process.argv.slice(2));
  const depot = path.resolve(process.env.DEPOT || path.join(__dirname, '..'));
  const logDir = process.env.LOG_DIR ?? (process.platform === 'win32' ? 'E:\\LOGS' : '');
  const journal = creerJournal(logDir || null);
  const url = process.env.N8N_URL;
  const cle = process.env.N8N_API_KEY;
  if (!url || !cle) {
    journal('ERREUR', 'N8N_URL et N8N_API_KEY sont obligatoires');
    return 1;
  }
  const fichierManifeste = process.env.MANIFEST || path.join(depot, 'workflows', 'manifest.json');
  const manifeste = JSON.parse(fs.readFileSync(fichierManifeste, 'utf8'));
  try {
    const bilan = await exporter({
      url, cle, depot, manifeste, journal,
      verifier: args.has('--verifier'), sansNouveaux: args.has('--sans-nouveaux'),
    });
    if (bilan.refuses.length) return 1;
    if (args.has('--verifier') && (bilan.crees.length || bilan.modifies.length)) return 2;
    return 0;
  } catch (e) {
    journal('ERREUR', e.message);
    return 1;
  }
}

if (require.main === module) principal().then((code) => { process.exitCode = code; });

module.exports = { nettoyer, secretsDetectes, slug, cheminPour, exporter, lireWorkflows };
