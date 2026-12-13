# Politique de sécurité

Ventil garde des données sensibles (chiffres d'une société, clés API bancaires). Merci de signaler toute faille de façon privée.

## Signaler une faille

**N'ouvrez pas de ticket public.** Utilisez le signalement privé de GitHub : onglet **Security**, puis **Report a vulnerability**, ou directement https://github.com/indiecritical-lab/ventil/security/advisories/new. Décrivez la faille, la version ou le commit concerné, et comment la reproduire.

Vous recevrez une première réponse sous 7 jours, et une correction sera visée sous 90 jours, publiée avec un avis de sécurité. Une fois la correction publiée, vous serez cité dans l'avis de sécurité si vous le souhaitez.

> *English: please report vulnerabilities privately through GitHub's "Report a vulnerability" button in the Security tab, never in a public issue.*

## Versions suivies

Seule la dernière version publiée (et `main`) reçoit des correctifs.

## Périmètre

Sont concernés notamment : contournement du mot de passe ou de la session, accès aux données d'une autre société, fuite des clés API ou de la clé de chiffrement, injection, et tout ce qui affaiblit le chiffrement de la base ou des sauvegardes.

Hors périmètre : une instance exposée sans `APP_PASSWORD`, sans HTTPS ou avec les valeurs d'exemple de `.env.example`, et les attaques qui demandent déjà un accès au serveur ou au dossier `data/`.
