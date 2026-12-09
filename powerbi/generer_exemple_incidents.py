"""Génère powerbi/exemple-incidents.json : données FICTIVES au format exact de WF6
(GET /webhook/pbi-incidents), pour construire les visuels SDM / Incident Manager
sans dépendre d'une instance ServiceNow ou Jira remplie.

12 mois d'historique jusqu'à la date de référence, ServiceNow + Jira, SLA de résolution
par priorité (P1 4 h, P2 8 h, P3 3 j, P4 5 j), groupes, assignés, réouvertures,
grappes d'incidents récurrents sans problème rattaché sur les 30 derniers jours.
Graine fixe : le fichier est reproductible.
"""
import json, random, uuid
from datetime import datetime, timedelta, timezone

random.seed(20261209)
REF = datetime(2026, 12, 9, 17, 0, tzinfo=timezone.utc)   # « maintenant » du jeu de données
DEBUT = REF - timedelta(days=365)

CIS = {  # CI : (catégorie dominante, poids)
    'ERP-PROD': ('software', 14), 'NAS-FICHIERS': ('hardware', 10), 'MAIL-EXCH-01': ('network', 10),
    'VPN-GW-01': ('network', 8), 'SQL-PROD-02': ('database', 8), 'AD-DC-01': ('software', 6),
    'WEB-PORTAIL': ('software', 7), 'PRINT-SRV-03': ('hardware', 5), 'CRM-SAAS': ('software', 6),
    'WIFI-SITE-NORD': ('network', 4),
}
GROUPES = {
    'Service Desk': ['Julie Martin', 'Karim Benali', 'Sophie Laurent'],
    'Réseau': ['Thomas Petit', 'Nadia Haddad'],
    'Systèmes': ['Marc Leroy', 'Inès Moreau', 'Paul Garnier'],
    'Applications ERP': ['Claire Dubois', 'Hugo Lambert'],
    'Messagerie': ['Lucas Fontaine'],
}
GROUPE_DU_CI = {'ERP-PROD': 'Applications ERP', 'CRM-SAAS': 'Applications ERP', 'MAIL-EXCH-01': 'Messagerie',
                'VPN-GW-01': 'Réseau', 'WIFI-SITE-NORD': 'Réseau', 'NAS-FICHIERS': 'Systèmes',
                'SQL-PROD-02': 'Systèmes', 'AD-DC-01': 'Systèmes', 'WEB-PORTAIL': 'Applications ERP',
                'PRINT-SRV-03': 'Service Desk'}
TITRES = {
    'ERP-PROD': ['Lenteurs ERP en fin de mois', 'ERP indisponible', 'Erreur de saisie des commandes ERP'],
    'NAS-FICHIERS': ['Partage réseau inaccessible', 'Accès refusé au partage', 'Disque NAS plein'],
    'MAIL-EXCH-01': ["Mails bloqués en file d'attente", 'Mails non distribués', 'Outlook déconnecté'],
    'VPN-GW-01': ['VPN impossible à établir', 'Coupures VPN répétées'],
    'SQL-PROD-02': ['Base SQL saturée', 'Requêtes SQL en timeout'],
    'AD-DC-01': ['Comptes verrouillés en masse', 'Réplication AD en échec'],
    'WEB-PORTAIL': ['Portail web en erreur 500', 'Portail lent'],
    'PRINT-SRV-03': ['Imprimantes indisponibles', "File d'impression bloquée"],
    'CRM-SAAS': ['CRM inaccessible', 'Synchronisation CRM en échec'],
    'WIFI-SITE-NORD': ['Wi-Fi instable site Nord', 'Pas de Wi-Fi en salle de réunion'],
}
SLA_H = {1: 4, 2: 8, 3: 72, 4: 120}
SLA_NOM_SN = {1: 'Priority 1 resolution (4 hour)', 2: 'Priority 2 resolution (8 hour)',
              3: 'Priority 3 resolution (3 day)', 4: 'Priority 4 resolution (5 day)'}
ETATS_OUVERTS_SN = ['Nouveau', 'En cours', 'En attente']
ETATS_OUVERTS_JIRA = ['Open', 'In Progress', 'Waiting for support']

iso = lambda d: d.strftime('%Y-%m-%dT%H:%M:%SZ') if d else None
choix_pondere = lambda d: random.choices(list(d), weights=[d[k][1] for k in d])[0]

def priorite():
    return random.choices([1, 2, 3, 4], weights=[4, 14, 47, 35])[0]

def duree_resolution_h(p, mois_index):
    # Objectif ~85-93 % de respect, avec une dégradation volontaire en sept.-oct. 2026.
    cible = SLA_H[p]
    degrade = mois_index in (9, 10)         # 0 = déc. 2025 … 9 = sept., 10 = oct. 2026
    taux_ok = 0.86 if degrade else 0.985
    if random.random() < taux_ok:
        return cible * random.uniform(0.15, 0.95)
    return cible * random.uniform(1.05, 2.6)

incidents, sla = [], []
compteurs = {'ServiceNow': 10000, 'Jira': 100}

def creer(ouvert_le, ci=None, cat=None, p=None, sans_probleme=False, forcer_ouvert=False):
    outil = 'ServiceNow' if random.random() < 0.7 else 'Jira'
    ci = ci or choix_pondere(CIS)
    cat = cat or (CIS[ci][0] if random.random() < 0.75 else random.choice(['software', 'hardware', 'network', 'inquiry']))
    p = p or priorite()
    groupe = GROUPE_DU_CI[ci] if random.random() < 0.8 else 'Service Desk'
    assigne = random.choice(GROUPES[groupe]) if random.random() < 0.92 else None
    compteurs[outil] += 1
    numero = f'INC{compteurs[outil]:07d}' if outil == 'ServiceNow' else f'IT-{compteurs[outil]}'
    ident = uuid.UUID(int=random.getrandbits(128)).hex if outil == 'ServiceNow' else numero
    age_j = (REF - ouvert_le).total_seconds() / 86400
    mois_index = (ouvert_le.year - 2025) * 12 + ouvert_le.month - 12
    d_h = duree_resolution_h(p, mois_index)
    resolu = ouvert_le + timedelta(hours=d_h)
    encore_ouvert = forcer_ouvert or resolu > REF or (age_j < 25 and random.random() < 0.35 * (1 - age_j / 25))
    if encore_ouvert:
        resolu = None
    reouv = 0 if encore_ouvert else random.choices([0, 1, 2], weights=[90 if mois_index < 9 else 84, 8, 2])[0]
    etat = (random.choice(ETATS_OUVERTS_SN if outil == 'ServiceNow' else ETATS_OUVERTS_JIRA) if encore_ouvert
            else (random.choice(['Résolu', 'Clos']) if outil == 'ServiceNow' else 'Done'))
    probleme = None
    if not sans_probleme and ci in ('ERP-PROD', 'NAS-FICHIERS') and random.random() < 0.35:
        probleme = 'PRB0040011' if ci == 'ERP-PROD' else 'PRB0040012'
    incidents.append({
        'outil': outil, 'id': ident, 'numero': numero,
        'titre': random.choice(TITRES[ci]), 'priorite': p, 'etat': etat, 'ouvert': encore_ouvert,
        'categorie': cat, 'ci': ci, 'groupe': groupe if outil == 'ServiceNow' else None,
        'assigne': assigne, 'ouvert_le': iso(ouvert_le), 'resolu_le': iso(resolu),
        'reouvertures': reouv if outil == 'ServiceNow' else None,
        'probleme': (probleme if outil == 'ServiceNow' else ('lié' if probleme else None)),
    })
    cible = SLA_H[p]
    echeance = ouvert_le + timedelta(hours=cible)
    fin = resolu
    ecoule_h = ((fin or REF) - ouvert_le).total_seconds() / 3600
    sla.append({
        'outil': outil, 'incident_id': ident, 'numero': numero,
        'sla': SLA_NOM_SN[p] if outil == 'ServiceNow' else 'Time to resolution',
        'depasse': ecoule_h > cible, 'pourcentage': round(ecoule_h / cible * 100, 1),
        'echeance': iso(echeance), 'debut': iso(ouvert_le), 'fin': iso(fin), 'en_cours': fin is None,
    })

# Flux régulier : ~1,1 incident par jour ouvré, un peu plus à la rentrée (sept.-nov.).
jour = DEBUT
while jour < REF:
    base = 1.0 if jour.weekday() < 5 else 0.25
    if jour.month in (9, 10, 11):
        base *= 1.35
    for _ in range(random.choices([0, 1, 2, 3], weights=[1 - min(base, 1) * 0.6, 0.45, 0.25 * base, 0.08 * base])[0]):
        h = jour + timedelta(hours=random.uniform(7, 19))
        if h < REF:
            creer(h)
    jour += timedelta(days=1)

# Grappes récurrentes sur les 30 derniers jours, sans problème rattaché (demande IM 5).
for ci, cat, n in [('MAIL-EXCH-01', 'network', 5), ('VPN-GW-01', 'network', 4), ('SQL-PROD-02', 'database', 3)]:
    for _ in range(n):
        creer(REF - timedelta(days=random.uniform(1, 29), hours=random.uniform(0, 10)), ci=ci, cat=cat,
              p=random.choice([2, 3]), sans_probleme=True)

# Backlog qui traîne (demande IM 4) : incidents encore ouverts de 3 à 20 jours.
for _ in range(10):
    creer(REF - timedelta(days=random.uniform(3, 20)), p=random.choice([3, 3, 4, 4]), forcer_ouvert=True)
# SLA qui vont tomber dans les 2 h (demande IM 2) : ouverts juste avant l'échéance.
for p, n in [(1, 2), (2, 3), (3, 2)]:
    for _ in range(n):
        creer(REF - timedelta(hours=SLA_H[p] - random.uniform(0.3, 1.9)), p=p, forcer_ouvert=True)
# Pic du jour (demande IM 3).
for _ in range(7):
    creer(REF - timedelta(hours=random.uniform(1, 9)), p=random.choice([1, 2, 2, 3]))

incidents.sort(key=lambda i: i['ouvert_le'])
sortie = {'genere_le': iso(REF), 'sources_en_erreur': [], 'donnees': 'fictives', 'incidents': incidents, 'sla': sla}
json.dump(sortie, open('exemple-incidents.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

ouverts = sum(i['ouvert'] for i in incidents)
print(len(incidents), 'incidents dont', ouverts, 'ouverts ;', len(sla), 'SLA ;',
      sum(s['depasse'] for s in sla), 'dépassés ;',
      sum(1 for s in sla if s['en_cours'] and not s['depasse'] and s['echeance'] and
          datetime.fromisoformat(s['echeance'].replace('Z', '+00:00')) - REF <= timedelta(hours=2)), 'SLA à moins de 2 h')
