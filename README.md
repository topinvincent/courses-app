# Courses

Liste de courses du foyer qui se remplit toute seule, à installer sur l'écran d'accueil du téléphone.

- **Liste automatique** : propose les produits achetés au moins une commande sur deux, ou dont le rythme d'achat dit qu'ils seront finis d'ici la prochaine commande.
- **Import des factures Leclerc Drive (PDF)** : après chaque commande, l'appli enregistre ce qui a été acheté, apprend les fréquences et prépare la liste suivante.
- **Photos du frigo et des placards** (facultatif, clé API Anthropic) : repère ce qui manque et ce qui reste en stock.
- **Liste partagée** : les données sont dans le dépôt privé `courses-data` (`data.json`), synchronisées entre les téléphones.

## Installation sur un téléphone

1. Ouvrir l'adresse de l'appli dans Safari (iPhone) ou Chrome (Android).
2. Partager → « Sur l'écran d'accueil » (iPhone) ou menu ⋮ → « Installer l'application » (Android).
3. Au premier lancement, saisir le jeton GitHub (accès *Contents : Read and write* au dépôt `courses-data` uniquement) et, si besoin, la clé API Anthropic.

Aucun serveur : fichiers statiques, pdf.js et le SDK Anthropic chargés depuis jsDelivr.
