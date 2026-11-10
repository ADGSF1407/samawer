# PRD — SamaWér

> **Produit** : portefeuille de santé personnel, portable et offline-first.
> **Version du document** : 0.1 (brouillon de travail)
> **Date** : 2026-11-09
> **Propriétaire** : fondateur (à compléter)
> **Statut** : à valider — hypothèses marquées `[H]`, points juridiques `[À VALIDER]`.

---

## 1. Résumé exécutif

SamaWér donne à chaque patient un **dossier de santé qu'il possède et peut présenter
partout**, même sans réseau : antécédents, allergies, traitements, mesures, ordonnances
et documents. Il est utilisable seul, puis se branche progressivement aux cliniques,
pharmacies et payeurs.

Le produit ne cherche pas à remplacer les systèmes hospitaliers. Il résout le point
de rupture le plus ancien : **l'information médicale du patient est enfermée dans des
silos et disparaît quand il change d'établissement**.

**Wedge commercial** : les payeurs (IPM, assurances, employeurs) financent un accès
par adhérent actif parce que la complétude et l'adhérence réduisent leurs coûts.
Les soignants l'utilisent gratuitement au lancement.

---

## 2. Problème

### 2.1 Constat
- Le patient n'a pas de dossier portable : chaque structure redemande les mêmes
  informations, les ordonnances se perdent, les allergies ne suivent pas.
- Les identifiants patients sont locaux, rarement uniques, souvent absents.
- Le réseau est intermittent et coûteux ; les solutions cloud-first échouent sur le
  terrain.
- Les téléphones sont parfois partagés ; la vie privée doit être protégée même en
  cas d'accès physique à l'appareil.

### 2.2 Pourquoi les tentatives précédentes échouent
- Elles exigent d'abord l'intégration de tous les hôpitaux (œuf et poule).
- Elles sont cloud-only et supposent une connectivité permanente.
- Elles monétisent ou exploitent les données, ce qui détruit la confiance.
- Elles ignorent les langues locales, la faible littératie et les feature phones.

### 2.3 Coût du problème `[H]`
- Redondance d'examens, erreurs médicamenteuses évitables, mauvaise adhérence aux
  traitements chroniques, perte de suivi entre structures.

---

## 3. Utilisateurs et personas

### P1 — Patient chronique (cible primaire)
- 30-65 ans, HTA ou diabète, suivi dans 1-3 structures.
- Smartphone Android d'entrée de gamme, data limitée, parfois téléphone partagé.
- Veut : une carte d'urgence, ne plus répéter son historique, retrouver ses ordonnances.

### P2 — Aidant familial
- Gère les rendez-vous et traitements d'un parent.
- Veut : accéder au dossier avec consentement, recevoir des rappels, partager avec un pro.

### P3 — Soignant (médecin, infirmier)
- Consultations courtes, outils numériques hétérogènes.
- Veut : voir en 30 secondes l'essentiel (allergies, traitements, antécédents), ajouter
  une ordonnance sans ressaisie.

### P4 — Pharmacien
- Veut : vérifier l'ordonnance, confirmer la délivrance, signaler une interaction.

### P5 — Payeur (IPM, assureur, employeur)
- Veut : adhérence mesurable, réduction des hospitalisations évitables, reporting.

### P6 — Administrateur SamaWér
- Support, modération, audit, gestion des partenaires.

---

## 4. Proposition de valeur

| Acteur | Bénéfice |
|--------|----------|
| Patient | Dossier portable, carte d'urgence QR, fonctionne hors-ligne, en français et wolof |
| Soignant | Contexte médical immédiat, réduction de la ressaisie |
| Pharmacien | Vérification et traçabilité de la délivrance |
| Payeur | Meilleure adhérence, économies documentées, tableaux de bord |

**Promesse de confiance** : les données appartiennent au patient, sont chiffrées côté
client, ne sont jamais revendues, et chaque accès est audité.

---

## 5. Périmètre du MVP

### 5.1 Inclus (MoSCoW)
- **Must** : profil patient, allergies, antécédents/conditions, traitements en cours,
  carte d'urgence QR, partage temporaire par lien, journal d'audit, PWA offline,
  FR + Wolof (interface et contenus clés).
- **Must** : côté pro — scan QR, consultation du résumé, ajout d'ordonnance,
  confirmation de délivrance pharmacie.
- **Must** : consentement explicite, révocation, expiration des partages.
- **Should** : mesures (tension, glycémie) avec historique simple.
- **Should** : tableau de bord payeur (adhérence, complétude).
- **Could** : rappels de prise, export FHIR, import de documents photo.
- **Won't (MVP)** : diagnostic assisté, téléconsultation, paiement, remplacement
  d'EHR hospitalier, USSD/SMS (phase 2).

### 5.2 Périmètre pilote
- 1 pathologie (HTA ou diabète), 2-3 cliniques, 1 pharmacie, 1 payeur, 1 ville.
- Objectif : prouver l'usage réel et la valeur payeur, pas la couverture nationale.

---

## 6. Parcours utilisateurs

### 6.1 Patient — création et usage
1. Installe la PWA (ou l'ouvre via lien), choisit la langue.
2. Crée son profil : nom, date de naissance, téléphone, groupe sanguin (optionnel).
3. Ajoute allergies, antécédents, traitements (saisie ou scan d'ordonnance).
4. Génère sa **carte d'urgence** (QR) — accessible hors-ligne.
5. Partage temporairement son résumé avec un soignant (lien/QR expirant).
6. Consulte l'historique et révoque un partage à tout moment.

### 6.2 Soignant — consultation
1. Scanne le QR du patient.
2. Voit un résumé structuré (allergies en premier, traitements, antécédents).
3. Ajoute une ordonnance / note, horodatée et signée.
4. Le patient voit l'ajout et peut le contester `[H]`.

### 6.3 Pharmacien — délivrance
1. Scanne l'ordonnance ou le QR patient.
2. Confirme la délivrance ; l'événement est journalisé.

### 6.4 Payeur — pilotage
1. Se connecte au tableau de bord.
2. Voit complétude des profils, partages consommés, adhérence déclarée.
3. Exporte un rapport agrégé (aucune donnée nominative sans base légale).

---

## 7. Exigences fonctionnelles

Priorités : **M** (must), **S** (should), **C** (could). Chaque exigence a un critère
d'acceptation testable.

### 7.1 Compte et identité
- **FR-01 (M)** — Créer un profil patient avec nom, date de naissance, téléphone.
  *Acceptation* : un profil valide est créé hors-ligne et synchronisé plus tard.
- **FR-02 (M)** — Authentifier par code PIN local + biométrie si disponible.
  *Acceptation* : sans PIN/biométrie, les données de santé ne s'affichent pas.
- **FR-03 (S)** — Récupération de compte sans perdre les données (phrase de récupération).
  *Acceptation* : après réinstallation, la phrase restaure le trousseau chiffré.

### 7.2 Dossier de santé
- **FR-04 (M)** — Gérer allergies avec sévérité et réaction.
- **FR-05 (M)** — Gérer antécédents/conditions avec date et statut.
- **FR-06 (M)** — Gérer traitements : médicament, dose, fréquence, début/fin.
- **FR-07 (S)** — Saisir des mesures (tension, glycémie, poids) avec horodatage.
- **FR-08 (C)** — Importer une ordonnance en photo et l'attacher.
- **FR-09 (M)** — Afficher un **résumé d'urgence** en < 3 s, hors-ligne.

### 7.3 Partage et consentement
- **FR-10 (M)** — Générer un partage à durée limitée (ex. 15 min / 24 h / 7 j).
  *Acceptation* : le lien expire et devient inutilisable après la date choisie.
- **FR-11 (M)** — Révoquer un partage immédiatement.
- **FR-12 (M)** — Journaliser chaque accès (qui, quand, quoi) et le montrer au patient.
- **FR-13 (S)** — Consentement granulaire (allergies seules, traitements, tout).
- **FR-14 (M)** — Le QR ne contient **aucune donnée de santé en clair**.
  *Acceptation* : décoder le QR ne révèle qu'un identifiant opaque + version.

### 7.4 Côté professionnel
- **FR-15 (M)** — Scanner un QR et voir le résumé autorisé.
- **FR-16 (M)** — Ajouter une ordonnance/note horodatée.
- **FR-17 (M)** — Confirmer une délivrance en pharmacie.
- **FR-18 (S)** — Rechercher un patient par identifiant de partage (pas par nom).
- **FR-19 (M)** — Accès pro limité à la durée du partage.

### 7.5 Payeur et administration
- **FR-20 (S)** — Tableau de bord agrégé (complétude, partages, adhérence).
- **FR-21 (M)** — Export agrégé sans données nominatives par défaut.
- **FR-22 (M)** — Journal d'audit administrateur immuable (append-only).
- **FR-23 (S)** — Gestion des partenaires (cliniques, pharmacies, payeurs).

---

## 8. Exigences non fonctionnelles

### 8.1 Sécurité et vie privée
- **NFR-01** — Chiffrement côté client (AES-256-GCM via WebCrypto) ; clés dérivées
  d'un secret utilisateur, jamais transmises en clair.
- **NFR-02** — Sauvegarde « zero-knowledge » : le serveur ne peut pas lire les données.
- **NFR-03** — TLS obligatoire, HSTS, en-têtes de sécurité, CSP stricte.
- **NFR-04** — Journal d'audit append-only, horodaté, consultable par le patient.
- **NFR-05** — Minimisation : ne collecter que le nécessaire au soin.
- **NFR-06** — Effacement complet sur demande (tombstones + purge des sauvegardes).
- **NFR-07** — Aucune revente ni publicité ciblée sur les données de santé.
- **NFR-08** — Tests de sécurité, revue de menaces, plan de réponse à incident.

### 8.2 Offline et performance
- **NFR-09** — Fonctionnement complet hors-ligne pour lecture et saisie ; sync différée.
- **NFR-10** — Premier chargement < 300 Ko (hors photos), utilisable en 2G/3G.
- **NFR-11** — Résumé d'urgence disponible en < 3 s sur appareil d'entrée de gamme.
- **NFR-12** — Résolution de conflits déterministe + journal (pas de perte silencieuse).
- **NFR-13** — Sync réussie ≥ 99 % sur réseau intermittent (mesurée en pilote).

### 8.3 Accessibilité et inclusion
- **NFR-14** — FR + Wolof ; libellés courts, icônes, audio pour les contenus critiques.
- **NFR-15** — Contraste WCAG AA, cibles tactiles ≥ 44 px, navigation clavier.
- **NFR-16** — Compatible Android bas de gamme ; version SMS/USSD en phase 2.

### 8.4 Conformité `[À VALIDER]`
- **NFR-17** — Sénégal : loi n°2008-12 (protection des données), déclaration/autorisation
  auprès de la **CDP** selon le traitement.
- **NFR-18** — Côte d'Ivoire : loi n°2013-450, obligations **ARTCI** si déploiement.
- **NFR-19** — Si utilisateurs UE : conformité RGPD (base légale, DPO, AIPD).
- **NFR-20** — Hébergement local ou UE ; politique de rétention et sous-traitants documentés.
- **NFR-21** — Consentement éclairé, révocable, et information claire sur les risques.

### 8.5 Qualité
- **NFR-22** — Couverture de tests ≥ 80 % ; tests E2E des parcours critiques.
- **NFR-23** — Lint/format automatisés, CI bloquante.
- **NFR-24** — Sauvegardes testées (restauration vérifiée) et plan de reprise.

---

## 9. Modèle de données (haut niveau)

Entités principales et correspondance **FHIR R4** (mapping cible, pas exhaustif) :

| SamaWér | FHIR | Notes |
|---------|------|-------|
| Patient | `Patient` | identifiant local + identifiant de partage opaque |
| Allergie | `AllergyIntolerance` | sévérité, réaction, criticité |
| Antécédent/Condition | `Condition` | code, date, statut |
| Traitement | `MedicationStatement` | dose, fréquence, période |
| Mesure | `Observation` | tension, glycémie, poids |
| Ordonnance | `MedicationRequest` + `DocumentReference` | pièce jointe chiffrée |
| Vaccination | `Immunization` | phase 2 |
| Consentement | `Consent` | portée, expiration, révocation |
| Accès | `AuditEvent` | qui/quand/quoi, append-only |
| Résumé | `Bundle` (IPS) | export/partage |

**Règles**
- Toute donnée de santé est chiffrée côté client ; le serveur stocke des blobs opaques.
- Les identifiants de partage sont opaques, non devinables, à durée de vie courte.
- Chaque entité porte `version`, `updated_at`, `deleted_at` (tombstone).

---

## 10. Architecture technique (proposée)

```
[PWA patient] --(chiffré)--> [API] --> [PostgreSQL + stockage objets chiffré]
      |                          |
      +-- IndexedDB/SQLite       +-- Audit append-only
      |                          +-- Tableau de bord payeur (agrégats)
[PWA pro] ----------------------+
```

- **Front** : PWA TypeScript (React ou Svelte), IndexedDB, service worker, WebCrypto.
- **Back** : FastAPI ou Flask, PostgreSQL, file de synchronisation, mapping FHIR R4.
- **Mobile natif** : Flutter seulement si le pilote l'exige (caméra/QR, biométrie).
- **Infra** : hébergement local/UE, sauvegardes chiffrées, observabilité, CI/CD.
- **QR** : identifiant opaque signé + version, jamais de PHI en clair.

---

## 11. Modèle économique

| Source | Description | Hypothèse `[H]` |
|--------|-------------|-----------------|
| Payeur (IPM/assurance/employeur) | Par adhérent actif/mois | 0,5-1,5 € |
| Pharmacie | Abonnement mensuel modeste | à tester |
| Clinique | Gratuit au lancement | acquisition |
| Subventions/ONG | Santé numérique, inclusion | non structurant |

**Principes** : ne jamais vendre les données ; prix aligné sur la valeur (adhérence,
évitement d'événements évitables) ; transparence contractuelle.

---

## 12. Métriques et critères de succès du pilote

### 12.1 North star
**Patients actifs hebdomadaires avec dossier complété et au moins un partage consommé.**

### 12.2 Objectifs 90 jours
| Métrique | Cible |
|----------|-------|
| Patients inscrits | 300 |
| Profils complétés (allergies + traitements) | ≥ 60 % |
| Partages consommés par un pro | ≥ 40 % des actifs |
| Cliniques partenaires actives | 3 |
| Pharmacies actives | 1 |
| Sync réussie | ≥ 99 % |
| NPS patients | ≥ 40 |
| Incident de sécurité majeur | 0 |

### 12.3 Critères d'acceptation MVP (exemples)
- **CA-01** : un patient crée allergies + traitements hors-ligne, puis les retrouve après
  reconnexion et reconnexion/déconnexion.
- **CA-02** : un QR scanné par un pro affiche le résumé autorisé en < 3 s.
- **CA-03** : un partage de 15 min devient inutilisable après expiration.
- **CA-04** : le patient voit chaque accès dans son journal et peut révoquer.
- **CA-05** : décoder le QR ne révèle aucune donnée de santé.
- **CA-06** : la perte du téléphone ne permet pas de lire les données sans PIN/phrase.

---

## 13. Plan 90 jours

| Semaines | Objectif |
|----------|----------|
| 1-2 | Découverte terrain, cadrage juridique (CDP), partenaires pilotes, mesures de base |
| 3-4 | Design, modèle de données, maquettes FR/Wolof, architecture sécurité |
| 5-8 | Build MVP : dossier, carte QR, partage, PWA offline, côté pro |
| 9-10 | Pilote fermé (2-3 cliniques, 1 pharmacie, 1 payeur), formation, support |
| 11-12 | Itération, métriques, rapport payeur, décision go/no-go |

---

## 14. Risques et hypothèses

| Risque | Impact | Mitigation |
|--------|--------|------------|
| Adoption par les soignants | Élevé | Parcours < 30 s, gratuit, formation, champions cliniques |
| Responsabilité médicale | Élevé | Le produit informe, ne diagnostique pas ; CGU claires ; assurance |
| Fuite de données | Critique | Chiffrement E2E, zero-knowledge, audits, plan d'incident |
| Perte de clé / téléphone | Élevé | Phrase de récupération, procédure support, sauvegarde chiffrée |
| Dépendance à un payeur | Élevé | Diversifier dès le pilote, valeur démontrée |
| Cadre juridique incertain | Moyen | Juriste local, déclarations CDP/ARTCI, hébergement conforme |
| Fracture numérique | Moyen | Wolof, audio, SMS/USSD phase 2, assistance communautaire |

**Hypothèses à tester** `[H]`
- Les payeurs acceptent de financer par adhérent actif.
- Les patients acceptent un PIN/phrase pour la sécurité.
- Les soignants gagnent du temps avec le résumé.
- Le QR + partage temporaire suffit sans intégration EHR au départ.

---

## 15. Hors-périmètre (MVP)

- Diagnostic, recommandation thérapeutique, téléconsultation.
- Remplacement d'un logiciel hospitalier ou d'un dossier médical national.
- Paiement, facturation, assurances en temps réel.
- Interopérabilité complète avec tous les SIH.
- Revendication d'un statut de dispositif médical `[À VALIDER]`.

---

## 16. Questions ouvertes

1. Langue et graphie wolof : quelle orthographe et quels contenus audio prioritaires ?
2. Modèle de consentement : opt-in global ou granulaire dès le MVP ?
3. Hébergement : local (Sénégal) ou UE ? Impact coût/latence/conformité.
4. Identifiant patient : téléphone, pièce d'identité, ou identifiant SamaWér seul ?
5. Statut réglementaire : simple outil d'information ou dispositif médical ?
6. Politique de rétention et de suppression des sauvegardes.
7. Accès aidant : délégation révocable, portée, vérification.

---

## 17. Annexes

### 17.1 Glossaire
- **PHI** : informations de santé protégées.
- **FHIR R4** : standard d'échange de données de santé (HL7).
- **IPS** : International Patient Summary.
- **PWA** : application web progressive (installable, offline).
- **CDP / ARTCI** : autorités de protection des données (Sénégal / Côte d'Ivoire).
- **IPM** : institution de prévoyance maladie.

### 17.2 Références
- HL7 FHIR R4 : <https://hl7.org/fhir/R4/>
- IPS : <https://hl7.org/fhir/uv/ips/>
- Sénégal, loi n°2008-12 du 25 janvier 2008 (données personnelles).
- Côte d'Ivoire, loi n°2013-450 (données à caractère personnel).
- RGPD (UE) 2016/679, si applicable.

> Les références juridiques sont indicatives et doivent être confirmées par un juriste
> avant tout traitement de données de santé réel.

---

## 18. Prochaine étape

1. Valider ce PRD avec 5 patients, 3 soignants, 1 pharmacien, 1 payeur.
2. Trancher les questions ouvertes (langue, consentement, hébergement, statut).
3. Passer à l'architecture détaillée + squelette du dépôt (PWA + API).
