# 🔔 Mettre en place les notifications push de Mogup (gratuit)

Objectif : un mini-serveur **Cloudflare Worker** qui envoie tes rappels **même quand l'app est fermée**.
Tout est **gratuit**. Compte ~15 min la première fois. Fais-le de préférence sur **un ordinateur**.

> ⚠️ Tes 2 clés VAPID (publique + privée) te sont données **dans le chat Claude**, pas ici.
> La clé **privée** est un secret : ne la mets nulle part en public.

---

## 1) Créer un compte Cloudflare
1. Va sur **https://dash.cloudflare.com/sign-up** et crée un compte gratuit.
2. Confirme ton email.

## 2) Créer le Worker
1. Dans le menu de gauche : **Workers & Pages** → **Create application** → **Create Worker**.
2. Donne-lui un nom, par ex. `mogup-push`. Clique **Deploy** (on remplacera le code juste après).
3. Clique **Edit code** (ou **Continue to project** → **Edit code**).
4. **Efface tout** le code affiché, et **colle** le contenu du fichier `worker.js` (dans ce même dossier).
5. Clique **Deploy** (en haut à droite).

## 3) Créer le stockage (KV) et le lier
1. Menu de gauche : **Storage & Databases** → **KV** → **Create a namespace**.
   - Nom : `mogup-subs`. Valide.
2. Reviens sur ton Worker `mogup-push` → onglet **Settings** → **Bindings** (ou **Variables**) → **Add binding** → **KV namespace**.
   - **Variable name** : `SUBS`  ← (exactement ce nom, en majuscules)
   - **KV namespace** : choisis `mogup-subs`.
   - Enregistre.

## 4) Ajouter tes clés (variables)
Toujours dans **Settings** → **Variables and Secrets** → **Add** (fais-le 3 fois) :

| Nom             | Type              | Valeur                                             |
|-----------------|-------------------|----------------------------------------------------|
| `VAPID_PUBLIC`  | Text (Plaintext)  | *(ta clé publique — donnée dans le chat)*          |
| `VAPID_PRIVATE` | **Secret**        | *(ta clé privée — donnée dans le chat)* 🔒          |
| `VAPID_SUBJECT` | Text (Plaintext)  | `mailto:ton-email@exemple.com`                     |

Mets bien `VAPID_PRIVATE` en **Secret** (encrypté). Enregistre, puis **Deploy** si demandé.

## 5) Activer le Cron (le réveil toutes les 5 min)
1. **Settings** → **Triggers** → **Cron Triggers** → **Add Cron Trigger**.
2. Expression : `*/5 * * * *`  (toutes les 5 minutes). Valide.

## 6) Récupérer l'adresse du serveur
En haut de la page du Worker, tu as une adresse du type :
```
https://mogup-push.TON-COMPTE.workers.dev
```
Copie-la.

## 7) Brancher Mogup
1. Ouvre **Mogup** → onglet **👤 Profil** → section **Notifications** → **⚙️ Serveur de notifications (avancé)**.
2. Colle l'adresse `https://…workers.dev` → **OK**.

## 8) Sur iPhone : installer l'app (obligatoire pour iOS)
1. Ouvre Mogup dans **Safari**.
2. Bouton **Partager** (carré avec flèche ⬆️) → **« Sur l'écran d'accueil »**.
3. Ouvre Mogup **depuis la nouvelle icône** (pas depuis Safari).
4. Profil → **🔔 Activer les notifications** → autorise.
5. Clique **📨 Envoyer une notif test** → ferme l'app → tu devrais recevoir la notif en quelques secondes.

---

## Ça ne marche pas ?
- **Notif test → erreur serveur / 401 / 403** : revois l'étape 4 (clés VAPID bien copiées, `VAPID_PRIVATE` en Secret).
- **Rien ne s'affiche sur iPhone** : l'app doit être lancée **depuis l'icône de l'écran d'accueil**, pas Safari. iOS 16.4 minimum.
- **Les rappels n'arrivent pas à l'heure** : le cron tourne toutes les 5 min, donc jusqu'à ~5 min de décalage, c'est normal.

## 👤 Comptes & sauvegarde cloud (bonus, même serveur)
Le `worker.js` gère **aussi** la création de compte par email et la sauvegarde de tes données.
**Rien de plus à installer** : ça utilise le même Worker et le même KV `SUBS`.
Une fois le serveur branché dans l'app (étape 7), va dans **Profil → Mon compte ☁️** pour créer ton compte.
- Les mots de passe sont stockés **hachés** (PBKDF2 + sel), jamais en clair.
- Tes données (profil, analyses, repas, **photos**) sont sauvegardées sur **ton** serveur privé → tu les retrouves en te connectant depuis un autre téléphone.

## C'est quoi ce serveur, en vrai ?
- Il stocke seulement : ton abonnement push (une adresse technique) + tes **horaires** de rappel. Aucune donnée perso, aucune photo.
- Le cron vérifie toutes les 5 min s'il est l'heure d'un rappel, et envoie un « ping » à ton téléphone.
- Le texte de la notif est générique (iOS n'autorise pas de contenu perso sans chiffrement lourd) — ça reste un rappel efficace.
