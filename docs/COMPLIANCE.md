# Conformité et Hébergement (Phase 2 du plan de transition)

Ce document prépare le passage du prototype au pilote sur le volet juridique
(section 8.4 du PRD). Les points marqués `[À VALIDER]` exigent une décision
humaine ou l'avis d'un juriste habilité au Sénégal.

## 1. Cadre juridique applicable

| Juridiction | Texte | Autorité | Obligations pilote |
|---|---|---|---|
| Sénégal | Loi n°2008-12 | CDP (Commission de Protection des Données Personnelles) | Déclaration préalable ou autorisation selon le traitement ; registre des traitements |
| Côte d'Ivoire | Loi n°2013-450 | ARTCI (si déploiement hors pilote) | Mêmes principes : licéité, finalité, proportionnalité, sécurité |
| UE (si utilisateurs UE) | RGPD | CNIL et homologues | Base légale, DPO, AIPD si traitement à grande échelle |

**Argument structurant** : l'architecture zero-knowledge fait que le serveur ne
stocke que des blobs chiffrés opaques. Le dossier de santé lui-même n'est pas
« traité » par l'opérateur au sens plein du terme — seuls les métadonnées
minimales (numéro de téléphone, empreintes de sel/hachage, horodatages, journal
d'audit) le sont. Cela réduit le périmètre de la déclaration, sans l'éliminer.

## 2. Décision d'hébergement `[À VALIDER]`

| Critère | Local (Sénégal) | UE (AWS/GCP/Azure) |
|---|---|---|
| Conformité NFR-20 (« hébergement local ou UE ») | Direct | Direct |
| Latence utilisateurs pilote | Excellente si bon datacenter | 90-160 ms via Paris/Francfort |
| Disponibilité / fiabilité | Dépend du fournisseur local | SLA forts (99,95 %+), multi-AZ |
| Coût de démarrage | Plus élevé (matériel/colo) | Pay-as-you-go, faible à l'entrée |
| Souveraineté perçue | Forte (argument utilisateur/partenaire) | Faible |
| Juridiction des données | 100 % sénégalaise | UE, mais CLOUD Act américain critiquable |
| Compétences ops disponibles | À recruter / former | Abondantes (managées) |

**Recommandation** : pour le pilote, héberger dans l'**UE (Paris/Francfort)**
sur un fournisseur majeur — la conformité NFR-20 est satisfaite, la charge
d'administration système est minimale, et la fenêtre de la loi CLOUD Act est
couverte par le chiffrement client (le serveur ne peut de toute façon pas lire
les dossiers). Reconsidérer un hébergement local au moment de l'échelle
nationale, si un partenaire datacenter sénégalais conforme émerge.

Décision à entériner avec : statut juridique de l'opérateur, responsable du
traitement, sous-traitants (hébergeur, SMTP, CDN) documentés dans le registre.

## 3. Politique de rétention et de purge

### 3.1 Catégories de données et durées

| Donnée | Localisation serveur | Durée de rétention | Purge |
|---|---|---|---|
| Blobs de dossiers (chiffrés) | PostgreSQL + stockage objets | Tant que le compte existe | Effacement à la demande (3.2) + purge des sauvegardes ≤ 35 jours |
| Métadonnées de compte (téléphone, sels, DEK wrappé) | PostgreSQL | Tant que le compte existe | Effacement à la demande |
| Liens de partage | PostgreSQL | TTL ≤ 30 jours (config `MAX_SHARE_TTL`) | Expiration automatique + purge tombstone 90 jours |
| Journal d'audit (append-only) | PostgreSQL | 12 mois glissants `[À VALIDER]` | Suppression au-delà, export PDF mis à disposition du patient avant purge |
| Rate limits | PostgreSQL | Durée de vie du bucket (< 1 h) | Nettoyage automatique |
| Sauvegardes chiffrées | Stockage froid | 35 jours `[À VALIDER]` | Rotation ; purge hors délai des blobs effacés |

### 3.2 Effacement sur demande (NFR-06)

Procédure cible (à implémenter et tester au pilote) :

1. Le patient déclenche la suppression depuis l'app (ou demande par canal
   support vérifié).
2. Le serveur supprime les blobs et métadonnées du compte actif ;
   le device initiating purge son cache offline (déjà implémenté à la rotation
   de clé, cf. ARCHITECTURE.md §rotation).
3. Les backups contenant encore les données sont purgés au plus tard à
   l'expiration de la fenêtre de rétention (35 jours), ou purge ciblée
   immédiate pour la sauvegarde courante.
4. Le journal d'audit conserve uniquement l'entrée « account_deleted »,
   sans lien vers des données.
5. Le patient reçoit une confirmation horodatée.

`[À VALIDER]` : satisfaire la CDP sur la durée exacte de la fenêtre de
sauvegardes et l'entrée minimale d'audit post-suppression.

## 4. Consentement éclairé (NFR-21)

Texte d'inscription (français ; traduction Wolof via `frontend/src/lib/i18n.tsx`
et revue dans `WOLOF_REVIEW.md`) :

> SamaWér garde votre dossier de santé **chiffré sur votre téléphone**. Le
> serveur ne peut pas lire vos données : seul votre code personnel peut les
> déverrouiller. Si vous perdez votre code et votre phrase de récupération,
> **vos données sont irrécupérables** — c'est le prix de la confidentialité.
> Vous pouvez exporter, partager pour une durée limitée, ou supprimer
> définitivement votre dossier à tout moment. Nous ne vendons aucune donnée et
> n'affichons aucune publicité. En continuant, vous acceptez ces conditions.

Points de conception :
- Consentement explicite à l'inscription, révocable (désinscription = compte
  effacé selon §3.2).
- Résumé d'urgence : consentement séparé `[À VALIDER]` (cas d'usage
  professionnel sans compte : lien de partage à TTL court, révocable).
- Aucun consentement implicite à un traitement secondaire (recherche,
  statistiques payeur) : agrégats payeur uniquement hors données personnelles.

## 5. Conditions Générales d'Utilisation (brouillon pilote)

1. **Objet** — SamaWér est un dossier de santé portable chiffré, fourni en
   l'état pendant le pilote, sans garantie de continuité de service.
2. **Responsabilité du patient** — Le patient est seul détenteur des clés de
   déchiffrement. La perte du code et de la phrase de récupération entraîne la
   perte définitive des données ; SamaWér ne peut ni les restaurer ni les lire.
3. **Usage licite** — N'introduire que des données de santé vraies et vous
   concernant (ou celles dont vous avez la garde, dans la limite du pilote).
4. **Partage** — Les liens de partage exposent le contenu choisi pendant la
   durée affichée ; révocables à tout moment.
5. **Données** — Pas de revente, pas de publicité ciblée (NFR-07). Voir la
   politique de rétention (§3) et la déclaration CDP en cours.
6. **Modification** — Toute modification substantielle des CGU sera notifiée
   in-app avant l'entrée en vigueur `[À VALIDER] : délai`.
7. **Droit applicable** — Sénégal ; litiges soumis aux tribunaux de Dakar
   `[À VALIDER]`.

## 6. Registre des traitements (extrait pour la déclaration CDP)

| Champ | Valeur |
|---|---|
| Responsable du traitement | `[À VALIDER]` (entité pilote) |
| Finalité | Dossier de santé portable, partage contrôlé au soin |
| Catégories de données | Téléphone, sels/hachages d'authentification, blobs chiffrés opaques, journal d'audit |
| Destinataires | Le patient ; professionnels via lien de partage temporaire |
| Sous-traitants | Hébergeur UE `[À VALIDER]`, éventuel SMTP/CDN |
| Transferts hors Sénégal | Hébergement UE (ch. 2) `[À VALIDER]` |
| Durées de conservation | Ch. 3 |
| Sécurité | Chiffrement client (AES + PBKDF2), TLS, HSTS, audit append-only |
| Délégué à la protection des données | `[À VALIDER]` |

## 7. Prochaines étapes juridiques

- [ ] Statut de l'entité opératrice + responsable du traitement
- [ ] Consultation d'un juriste sénégalais : forme exacte de la déclaration CDP
      (déclaration simple vs autorisation — le traitement de santé peut
      relever de l'autorisation préalable)
- [ ] Validation hébergement (ch. 2) et contractualisation hébergeur
- [ ] Relecture des CGU (ch. 5) et du consentement (ch. 4)
- [ ] Traduction Wolof des CGU + consentement après revue native
