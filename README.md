# Plume — Correcteur & reformulation française

**Version :** `v0.3.1` · **Date de version :** `2026-12-29`  
**Auteur :** Philippe BAQUE - philippe@baque.fr

Application de bureau (**Rust + Tauri 2**, présente dans le **Dock et la barre des menus macOS**, ainsi que dans la **zone de notification Windows**) accompagnée d'une **extension Chrome (Manifest V3)** pour corriger l'orthographe, la grammaire, la conjugaison, la ponctuation et la typographie française, et proposer des reformulations ciblées via **Google Gemini**, avec une **chaîne de secours automatique à 2 niveaux (Mistral AI → Groq)** pour réduire la latence et contourner les surcharges (`503`).

## But de l'application

Le but de **Plume** est d'offrir un **assistant de relecture et d'amélioration du français** rapide, discret et fidèle à votre voix, utilisable depuis **n'importe quelle application** (macOS / Windows) ou **n'importe quel site web** (extension Chrome), sans copier-coller laborieux ni réécriture non souhaitée.

## Intérêt

- **Respecte votre style :** contrairement à un chatbot classique qui réécrit vos phrases « à sa sauce », Plume applique des consignes strictes de correcteur professionnel, liste chaque modification et montre un *diff* mot-à-mot.
- **Protège vos documents techniques :** préserve intact le balisage **Markdown**, **LaTeX** et **HTML** en ne corrigeant que le texte visible.
- **Outil de langue tout-en-un :** combine correction, détection de lourdeurs, reformulation ciblée, **dictionnaire structuré** (style Larousse / Le Robert avec liens vers les sources), **conjugaison complète avec explication de l'usage des temps en français**, **synonymes**, **antonymes** et **étymologie** (uniquement quand elle éclaire le sens ou l'orthographe).
- **Rapide et résilient (v0.3.1) :** seul le ton **Plus clair** est activé par défaut pour des réponses plus rapides (les 5 autres tons s'activent en un clic), la typographie française de base fonctionne **hors-ligne**, et en cas de surcharge (`503`) ou de *timeout*, Plume **relance rapidement Gemini** puis bascule automatiquement vers **Mistral AI** (`mistral-small-latest`) puis **Groq** (`openai/gpt-oss-120b`).
- **Respectueux de la vie privée :** vos clés API (Gemini, Mistral AI, Groq) restent stockées localement (`0600` sous Unix) et aucun serveur tiers n'est interposé.

## Chaîne de secours & trace en direct (`v0.3.1`)

Pour éviter les blocages dus aux pics de charge Gemini (`503 Service Unavailable`), Plume intègre une **chaîne de bascule directe à 2 niveaux** (applicable aussi bien à la correction/reformulation qu'aux outils de langue — Dictionnaire, Conjugaison, Synonymes, Antonymes, Étymologie — et à l'extension Chrome) :

```mermaid
flowchart LR
    U["Requête Plume"] --> G["Principal : Google Gemini\n(relance rapide + 1 modèle standard de secours)"]
    G -- "Surcharge / 429 / 503" --> M["Secours 1 : Mistral AI\n(mistral-small-latest)"]
    M -- "Indisponible / 402 / 429" --> Q["Secours 2 : Groq\n(openai/gpt-oss-120b)"]
    G -- "Succès" --> R["Réponse + diff / lexique"]
    M -- "Succès" --> R2["Réponse + pastille « secours : Mistral AI »"]
    Q -- "Succès" --> R3["Réponse + pastille « secours : Groq »"]
```

- **Principal — Google Gemini :** lorsque Mistral ou Groq sont configurés, Plume réduit volontairement le temps d'attente sur Gemini (délai maximal de 20 s par tentative, 2 tentatives rapides à 1 s + 1 modèle standard de secours à 600 ms, sans jamais basculer vers `gemini-4-neon`) afin de réduire la latence globale.
- **Secours 1 — Mistral AI (`mistral-small-latest`) :** préserve une excellente qualité d'orthographe, de grammaire et de typographie française.
- **Secours 2 — Groq (`openai/gpt-oss-120b`) :** relais quasi instantané si Gemini et Mistral sont tous deux indisponibles ou limités. *(Note décembre 2026 : `llama-3.3-70b-versatile` ayant été retiré des offres gratuites/développeur le 16 août 2026, Plume utilise par défaut le remplaçant officiel **`openai/gpt-oss-120b`**, puis essaie automatiquement `openai/gpt-oss-20b` et `llama-3.3-70b-versatile` pour les comptes Enterprise.)*
- **Transparence en entête (en direct) :** pendant et après chaque recherche (fenêtre principale **et** pop-up Dictionnaire/Conjugaison/Synonymes/Antonymes/Étymologie), une **pastille discrète en entête** affiche l'assistant sollicité, les éventuels *timeouts* ou erreurs (`503`, `402`, `429`), et les bascules vers le secours 1 ou 2 (ex. `Gemini (timeout 20s) → Mistral AI · mistral-small-latest ✓ · 21,8 s`). Un clic sur cette pastille déplie le détail chronologique de chaque tentative avec niveau et durée.

## Usage au quotidien

1. **Corriger un texte ou une sélection :** sélectionnez du texte dans une application et utilisez un raccourci global (`⌘/Ctrl + Shift + E`, `Y` ou `R`), ou collez-le dans Plume.
2. **Menu clic droit (Services macOS) :** dans **Mail**, **Notes**, **Safari** ou toute app macOS, sélectionnez un mot ou une phrase puis faites **Clic droit → Services → Plume — Corriger / Style & lourdeurs / Reformuler / Dictionnaire / Conjugaison / Synonymes / Antonymes / Étymologie**. Plume s'ouvre directement sur l'action demandée sans passer par le presse-papiers. *(Sur Windows, utilisez les raccourcis globaux `Ctrl+Shift+E/Y/R` ou le clic droit de l'extension Chrome/Edge, Windows ne proposant pas d'équivalent système aux Services macOS.)*
3. **Choisir le bon mode :** *Correction stricte* (nettoyage pur), *Style & lourdeurs* (alertes et alternatives entre parenthèses sans réécrire) ou *Reformuler* (*Plus clair* par défaut, plus 5 registres optionnels).
4. **Changer de modèle ou de niveau de réflexion :** cliquez directement sur la pastille du modèle affichée en haut du volet résultat (ex. `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-helium`, `gemini-4-neon`) ou ajustez le niveau de réflexion (*Bas / Moyen / Élevé*) et les clés de secours dans **Réglages**.
5. **Consulter les outils de langue :** utilisez la barre colorée placée sous les modes (**Dictionnaire**, **Conjugaison**, **Synonymes**, **Antonymes**, **Étymologie**) pour ouvrir un pop-up dédié (avec liens vers les dictionnaires de référence pour le Dictionnaire et guide **Usage des temps** hors-ligne pour la Conjugaison).
6. **Appliquer en un clic :** copiez le résultat, remplacez directement votre sélection dans l'application d'origine, ou passez par l'extension Chrome (`Alt + Shift + P / Y / R` ou clic droit).

## Modes de relecture intégrés

Les instructions reproduisent fidèlement trois pratiques dédiées à une relecture propre sans réécriture intempestive :

- **Correction stricte (façon correcteur)**
  > « Corrige uniquement l'orthographe, la grammaire, la conjugaison et la typographie française (espaces insécables, guillemets, majuscules) sans modifier mon style ni la structure de mes phrases. Liste ensuite les corrections effectuées. »
- **Préservation du balisage** (détection automatique `Markdown`, `LaTeX`, `HTML` + vérification d'intégrité post-correction)
  > « Ne touche pas aux balises/commandes, corrige uniquement le texte visible. »
- **Vérification de style / lourdeurs**
  > « Signale les répétitions, les phrases trop longues ou les tournures passives sans réécrire le texte, et propose des alternatives entre parenthèses. »
- **Reformulations multiples (6 tons)** : **Plus clair** (coché par défaut pour une réponse rapide), **Plus précis**, **Plus formel**, **Professionnel**, **Familier** et **Plus technique** (activables à la demande).
- **Outils de langue (boutons colorés sous les modes dans l'app desktop)** : pop-up dédié pour saisir un mot/verbe (ou utiliser la sélection courante) et consulter :
  - **Dictionnaire** : définition structurée (nature, genre, phonétique API, sens numérotés avec registres et exemples, expressions, remarque d'usage) et liens cliquables vers les **sources** (*Larousse*, *Le Robert*, *CNRTL / TLFi*, *Wiktionnaire*, *Académie française*),
  - **Conjugaison complète** dans tous les temps français, avec explication de l'usage de chaque temps (et un guide **Usage des temps** disponible hors-ligne),
  - **Synonymes** et **Antonymes** (avec registre, nuance et exemple),
  - **Étymologie** (uniquement détaillée lorsqu'elle est pertinente pour le sens ou l'orthographe, avec famille de mots cliquable).
- **Typographie française locale (hors-ligne)** : passe déterministe instantanée (`crates/plume-core/src/typography.rs`) qui insère les espaces insécables (`U+202F` avant `; ! ?`, `U+00A0` avant `:`), convertit les guillemets droits en `« … »`, et corrige les espaces manquantes après virgule sans jamais toucher au code, aux balises HTML, aux commandes LaTeX ni aux URL.

## Raccourcis clavier

### Application desktop (macOS / Windows)
- `Cmd/Ctrl + Shift + E` (global, configurable) : correction stricte de la sélection
- `Cmd/Ctrl + Shift + Y` (global, configurable) : vérification de style / lourdeurs
- `Cmd/Ctrl + Shift + R` (global, configurable) : reformuler la sélection
- `Cmd/Ctrl + Entrée` : lancer l'analyse
- `Cmd/Ctrl + 1 / 2 / 3` : basculer entre Correction stricte, Style & lourdeurs, Reformuler
- `Cmd/Ctrl + ,` : ouvrir les réglages
- `F1` : ouvrir **Aide & À propos**
- `Échap` : fermer un panneau latéral

### Extension Chrome
- `Alt + Shift + P` : correction stricte de la sélection
- `Alt + Shift + Y` : vérifier le style / lourdeurs
- `Alt + Shift + R` : reformuler (6 tons)

## Lancement au démarrage & mises à jour

- **Lancement au démarrage** : activable depuis le tiroir **Réglages** (`tauri-plugin-autostart` : `LaunchAgent` sur macOS, entrée utilisateur sur Windows). Lors d'un lancement automatique (`--hidden`), Plume démarre discrètement dans la barre des menus / zone de notification.
- **Mises à jour** : Plume interroge l'API GitHub Releases (`philippebaque/Plume`) au démarrage (désactivable) et à la demande depuis **Aide & À propos** ou le menu de la barre des menus. Si une version plus récente est disponible, un bandeau propose de **télécharger la mise à jour et fermer Plume**.

## Architecture du dépôt

```text
.
├── Cargo.toml                         # Workspace Rust v0.3.1 (default-members = plume-core)
├── crates/
│   └── plume-core/                    # Moteur Rust pur : prompts, Gemini, secours Mistral/Groq, balisage, typo FR, lexique, diff, updater, pont HTTP
│       └── src/
│           ├── config.rs              # Lecture/écriture sécurisée (0600 Unix) de la configuration
│           ├── diff.rs                # Diff mot-à-mot (similar)
│           ├── fallback.rs            # Client JSON compatible OpenAI pour Mistral AI & Groq (chaîne de secours)
│           ├── gemini.rs              # Orchestrateur principal (Gemini → Mistral AI → Groq) & retry rapide
│           ├── lexicon.rs             # Prompts & schémas JSON : dictionnaire, conjugaison, synonymes, antonymes, étymologie
│           ├── lib.rs                 # Exports publics + tests unitaires
│           ├── markup.rs              # Détection & vérification d'intégrité Markdown / LaTeX / HTML
│           ├── prompts.rs             # Prompts français exacts & schémas JSON (6 tons)
│           ├── server.rs              # Pont local optionnel 127.0.0.1:47831 pour l'extension Chrome
│           ├── typography.rs          # Règles déterministes de typographie française
│           ├── types.rs               # Types partagés serde
│           └── updater.rs             # Métadonnées (version, date, auteur) & vérification GitHub Releases
├── apps/
│   ├── desktop/                       # Application Tauri 2 (macOS Dock + menu bar + Services, Windows system tray)
│   │   ├── ui/                        # Interface éditoriale isolée (index.html, styles.css, app.js)
│   │   └── src-tauri/                 # Rust/ObjC Tauri (tray.rs, selection.rs, macos_services.{m,rs}, lib.rs, Info.plist)
│   └── extension/                     # Extension Chrome Manifest V3
│       ├── manifest.json
│       ├── background.js              # Menu contextuel, raccourcis Alt+Shift+P/Y/R, routage pont / Gemini / Mistral / Groq
│       ├── content.js                 # Bouton flottant & fenêtre intégrée isolée en Shadow DOM
│       ├── popup.{html,css,js}        # Popup rapide depuis la barre d'outils Chrome
│       ├── options.{html,js}          # Réglages (clés Gemini/Mistral/Groq), aide, version et auteur
│       └── prompts.js                 # Prompts synchronisés (6 tons) + typographie locale protégée
└── .github/workflows/ci.yml           # Tests Rust, paquet extension et builds macOS (.dmg universel) / Windows (.msi/.exe)
```

## Démarrage rapide

### 1. Tester le moteur Rust (`plume-core`)

```bash
cargo test -p plume-core
```

### 2. Compiler l'application desktop (macOS / Windows)

```bash
cargo install tauri-cli --version "^2" --locked
cd apps/desktop/src-tauri
cargo tauri dev     # Développement
cargo tauri build   # Installateur natif (.dmg / .app sur macOS, .msi / .exe sur Windows)
```

- **macOS** : l'application apparaît dans le **Dock** et reste accessible depuis la **barre des menus** (icône monochrome template). Cliquer sur l'icône du Dock rouvre la fenêtre principale si elle était masquée. Pour la capture et le remplacement automatique dans les autres apps, autorisez Plume dans *Réglages Système → Confidentialité et sécurité → Accessibilité*.
- **Windows** : l'application vit dans la **zone de notification** (system tray) avec menu contextuel complet.

### 3. Obtenir les clés API (Gemini, Mistral AI et Groq)

Toutes les clés sont stockées **localement** dans votre fichier de configuration (`0600` sous Unix) et peuvent aussi être fournies via variables d'environnement.

#### Principal — Google Gemini (`GEMINI_API_KEY`)
1. Rendez-vous sur https://aistudio.google.com/apikey et connectez-vous avec votre compte Google.
2. Cliquez sur **Create API key** (offre gratuite disponible).
3. Copiez la clé générée (`AIza…`) et collez-la dans **Réglages → Clé API Gemini**.

#### Secours 1 — Mistral AI (`MISTRAL_API_KEY`, optionnel)
1. Créez un compte ou connectez-vous sur https://console.mistral.ai/.
2. Allez dans **API Keys** (https://console.mistral.ai/api-keys) puis cliquez sur **Create new key**.
3. Copiez la clé (elle n'est affichée qu'une seule fois) et collez-la dans **Réglages → Secours 1 — Clé API Mistral AI** (modèle par défaut : `mistral-small-latest`).
4. **Important (facturation) :** la création du compte et de la clé est gratuite, mais **les appels API exigent d'activer la facturation** dans *Admin Panel → Billing* (mode *pay-as-you-go* ou crédits prépayés), sinon l'API renvoie une erreur `402`.

#### Secours 2 — Groq (`GROQ_API_KEY`, optionnel)
1. Rendez-vous sur https://console.groq.com/keys (**Groq** avec un **Q** — service d'inférence ultra rapide, distinct de Grok de xAI).
2. Connectez-vous (compte Google ou e-mail) puis cliquez sur **Create API Key**.
3. Copiez la clé générée (`gsk_…`) et collez-la dans **Réglages → Secours 2 — Clé API Groq**. L'offre gratuite fonctionne **sans carte bancaire**.
4. **Modèle utilisé :** `llama-3.3-70b-versatile` ayant été déprécié pour les offres gratuites/développeur le 16 août 2026, Plume utilise par défaut **`openai/gpt-oss-120b`** (remplaçant officiel à ~500 jetons/s). Si vous utilisez un compte Enterprise ou un autre identifiant actif, vous pouvez modifier le champ *Modèle Groq* (Plume bascule automatiquement sur `openai/gpt-oss-20b` puis `llama-3.3-70b-versatile` si nécessaire).

### 4. Installer l'extension Chrome (Manifest V3)

1. Ouvrez `chrome://extensions/`.
2. Activez le **Mode développeur** (en haut à droite).
3. Cliquez sur **Charger l'extension non empaquetée** et sélectionnez le dossier `apps/extension/`.
4. Sélectionnez du texte sur n'importe quelle page (ou dans un champ texte / `textarea` / `contenteditable`) et utilisez la pastille flottante **Plume**, le clic droit ou `Alt+Shift+P / Y / R`.

## Confidentialité & sécurité

- Aucune clé API n'est codée en dur ni versionnée.
- Le pont local destiné à l'extension Chrome écoute exclusivement sur `127.0.0.1` (boucle locale).
- Les clés API sont transmises uniquement via les en-têtes HTTP (`x-goog-api-key` pour Gemini, `Authorization: Bearer` pour Mistral AI et Groq), jamais dans l'URL.

## Licence

MIT — voir [LICENSE](LICENSE).