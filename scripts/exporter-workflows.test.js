const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { nettoyer, secretsDetectes, slug, cheminPour, exporter } = require('./exporter-workflows');

const WF = {
  id: 'abc123', name: 'Démo ITSM Jira — WF9 Essai', active: true, isArchived: false,
  versionId: 'v1', pinData: { X: [] }, staticData: { s: 1 }, meta: { a: 1 }, tags: [],
  settings: { executionOrder: 'v1', availableInMCP: true, callerPolicy: 'x' },
  nodes: [{ id: 'n1', name: 'Appel', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [0, 0],
    parameters: { url: 'https://exemple.test' }, credentials: { jiraSoftwareCloudApi: { id: 'cred1', name: 'Jira' } } }],
  connections: {},
};
const manifeste = { filtre: 'Démo ITSM', workflows: { abc123: 'jira/workflows/jira-wf9-essai.json' } };
const silencieux = () => {};
const fauxFetch = (liste) => async () => ({ ok: true, json: async () => ({ data: liste, nextCursor: null }) });
const depotTemp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'export-wf-'));

test('nettoyer retire identifiants, données épinglées et métadonnées d\'instance', () => {
  const p = nettoyer(WF);
  assert.deepEqual(Object.keys(p), ['name', 'nodes', 'connections', 'settings']);
  assert.equal(p.nodes[0].credentials, undefined);
  assert.deepEqual(p.settings, { executionOrder: 'v1' });
  assert.equal(p.nodes[0].parameters.url, 'https://exemple.test');
});

test('les secrets courants sont détectés', () => {
  assert.deepEqual(secretsDetectes('{"x":"sk-ant-api03-abcdefghijkl"}'), ['clé Anthropic']);
  assert.deepEqual(secretsDetectes('"name": "Authorization", "value": "Basic dXNlcjpwYXNzd29yZA=="'), ['en-tête Authorization en clair']);
  assert.deepEqual(secretsDetectes('"value": "={{ $json.token }}"'), []);
});

test('un workflow absent du manifeste va dans le dossier de son outil', () => {
  assert.equal(slug('Démo ITSM ServiceNow — WF8 Clôture'), 'servicenow-wf8-cloture');
  assert.equal(cheminPour({ id: 'z', name: 'Démo ITSM Jira — WF8 Test' }, manifeste), 'jira/workflows/jira-wf8-test.json');
  assert.equal(cheminPour({ id: 'z', name: 'Démo ITSM — WF8 Commun' }, manifeste), 'workflows/wf8-commun.json');
});

test('exporter écrit, puis ne réécrit pas un export identique', async () => {
  const depot = depotTemp();
  const opts = { url: 'https://n8n.test', cle: 'k', depot, manifeste, journal: silencieux, fetchImpl: fauxFetch([WF]) };
  const b1 = await exporter(opts);
  assert.deepEqual(b1.crees, ['jira/workflows/jira-wf9-essai.json']);
  const ecrit = JSON.parse(fs.readFileSync(path.join(depot, b1.crees[0]), 'utf8'));
  assert.equal(JSON.stringify(ecrit).includes('cred1'), false);
  const b2 = await exporter(opts);
  assert.deepEqual(b2.identiques, ['jira/workflows/jira-wf9-essai.json']);
});

test('--verifier signale la dérive sans écrire', async () => {
  const depot = depotTemp();
  const b = await exporter({ url: 'https://n8n.test', cle: 'k', depot, manifeste, journal: silencieux,
    fetchImpl: fauxFetch([WF]), verifier: true });
  assert.equal(b.crees.length, 1);
  assert.equal(fs.existsSync(path.join(depot, b.crees[0])), false);
});

test('archivés, hors filtre et secrets ne sont pas écrits', async () => {
  const depot = depotTemp();
  const liste = [
    { ...WF, id: 'arch', isArchived: true },
    { ...WF, id: 'autre', name: 'AIDANTS — Agenda' },
    { ...WF, id: 'sec', name: 'Démo ITSM — WF9 Secret',
      nodes: [{ ...WF.nodes[0], parameters: { jsCode: 'const k = "sk-ant-api03-xxxxxxxxxxxx";' } }] },
  ];
  const b = await exporter({ url: 'https://n8n.test', cle: 'k', depot, manifeste, journal: silencieux, fetchImpl: fauxFetch(liste) });
  assert.deepEqual(b.refuses, ['workflows/wf9-secret.json']);
  assert.equal(b.crees.length + b.modifies.length, 0);
});

test('le manifeste du dépôt ne vise jamais deux fois le même fichier', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'workflows', 'manifest.json'), 'utf8'));
  const chemins = Object.values(m.workflows);
  assert.equal(new Set(chemins).size, chemins.length);
});
