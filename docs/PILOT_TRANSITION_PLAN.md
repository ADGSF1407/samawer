# Plan de Transition : MVP vers Pilote (SamaWér)

Ce document définit les étapes pour faire évoluer SamaWér du prototype actuel (SQLite/Pilot) vers une infrastructure de production (Pilote).

## 1. Passage à PostgreSQL (Section 10 du PRD)
SQLite est suffisant pour le prototype, mais limité pour le pilote national.

- **Action** : Migrer de SQLite vers PostgreSQL.
- **Pourquoi** : Support des connexions concurrentes, RLS (Row Level Security) natif, meilleures performances, outils d'administration.
- **Plan** :
    1. Créer une couche d'abstraction SQL plus robuste (type SQLAlchemy ou query builder).
    2. Créer des scripts de migration (export SQLite -> dump SQL -> import PostgreSQL).
    3. Mettre à jour `docker-compose.yml` pour ajouter un service `postgres`.

## 2. Conformité et Hébergement (Section 8.4 du PRD)
Le pilote nécessite une ancre juridique solide au Sénégal.

- **Action** : Finaliser la déclaration à la CDP (Commission de Protection des Données Personnelles).
- **Plan** :
    1. Confirmer l'hébergement : Local (Sénégal) vs UE (AWS/GCP/Azure).
    2. Documenter la politique de rétention et purge des données (tombstones).
    3. Finaliser les CGU/Consentement éclairé.

## 3. Observabilité et Sécurité (Section 10 du PRD)
Le pilote exige une supervision proactive.

- **Action** : Ajouter une stack d'observabilité.
- **Plan** :
    1. Centraliser les logs (audit immuable).
    2. Monitoring de santé : Prometheus/Grafana pour les métriques de base (CPU, RAM, DB).
    3. Audit de sécurité : scanner les dépendances (`npm audit`, `safety` pour Python) dans la CI.

---
**Voulez-vous que je commence la Phase 1 (Architecture pour PostgreSQL) dès maintenant ?**
