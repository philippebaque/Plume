# Plume — Correcteur & reformulation française

**Version :** `v0.2.4` · **Date de version :** `2026-12-29`  
**Auteur :** Philippe BAQUE - philippe@baque.fr

Application de bureau (**Rust + Tauri 2**, barre des menus **macOS** et zone de notification **Windows**) accompagnée d'une **extension Chrome (Manifest V3)** pour corriger l'orthographe, la grammaire, la conjugaison, la ponctuation et la typographie française, et proposer des reformulations ciblées via **Google Gemini**.

## Modes de relecture intégrés

Les instructions Gemini reproduisent fidèlement trois pratiques dédiées à une relecture propre sans réécriture intempestive :

- **Correction stricte (façon correcteur)**
  > « Corrige uniquement l'orthographe, la grammaire, la conjugaison et la typographie française (espaces insécables, guillemets, majuscules) sans modifier mon style ni la structure de mes phrases. Liste ensuite les corrections effectuées. »
- **Préservation du balisage** (détection automatique `Markdown`, `LaTeX`, `HTML` + vérification d'intégrité post-correction)
  > « Ne touche pas aux balises/commandes, corrige uniquement le texte visible. »
- **Vérification de style / lourdeurs**
  > « Signale les répétitions, les phrases trop longues ou les tournures passives sans réécrire le texte, et propose des alternatives entre parenthèses. »
- **Reformulations multiples (6 tons)** : **Plus clair**, **Plus précis**, **Plus formel**, **Professionnel**, **Familier** et **Plus technique**.
- **Outils de langue (onglets verticaux à droite dans l'app desktop)** : pop-up dédié pour saisir un mot/verbe (ou utiliser la sélection courante) et consulter :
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
├── Cargo.toml                         # Workspace Rust v0.2.4 (default-members = plume-core)
├── crates/
│   └── plume-core/                    # Moteur Rust pur : prompts, Gemini, balisage, typo FR, lexique, diff, updater, pont HTTP
│       └── src/
│           ├── config.rs              # Lecture/écriture sécurisée (0600 Unix) de la configuration
│           ├── diff.rs                # Diff mot-à-mot (similar)
│           ├── gemini.rs              # Client REST Gemini (JSON structuré + header x-goog-api-key + thinkingLevel)
│           ├── lexicon.rs             # Prompts & schémas JSON : conjugaison, synonymes, antonymes, étymologie
│           ├── lib.rs                 # Exports publics + tests unitaires
│           ├── markup.rs              # Détection & vérification d'intégrité Markdown / LaTeX / HTML
│           ├── prompts.rs             # Prompts français exacts & schémas JSON Gemini (6 tons)
│           ├── server.rs              # Pont local optionnel 127.0.0.1:47831 pour l'extension Chrome
│           ├── typography.rs          # Règles déterministes de typographie française
│           ├── types.rs               # Types partagés serde
│           └── updater.rs             # Métadonnées (version, date, auteur) & vérification GitHub Releases
├── apps/
│   ├── desktop/                       # Application Tauri 2 (macOS menu bar + Windows system tray)
│   │   ├── ui/                        # Interface éditoriale isolée (index.html, styles.css, app.js)
│   │   └── src-tauri/                 # Rust Tauri (tray.rs, selection.rs, lib.rs, Info.plist, icons/)
│   └── extension/                     # Extension Chrome Manifest V3
│       ├── manifest.json
│       ├── background.js              # Menu contextuel, raccourcis Alt+Shift+P/Y/R, routage pont/Gemini
│       ├── content.js                 # Bouton flottant & fenêtre intégrée isolée en Shadow DOM
│       ├── popup.{html,css,js}        # Popup rapide depuis la barre d'outils Chrome
│       ├── options.{html,js}          # Réglages, aide, version et auteur
│       └── prompts.js                 # Prompts synchronisés (6 tons) + typographie locale protégée
└── .github/workflows/ci.yml           # Tests Rust, paquet extension et builds macOS (.dmg) / Windows (.msi/.exe)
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

- **macOS** : l'application vit dans la **barre des menus** (`LSUIElement = true`, icône monochrome template). Pour la capture et le remplacement automatique dans les autres apps, autorisez Plume dans *Réglages Système → Confidentialité et sécurité → Accessibilité*.
- **Windows** : l'application vit dans la **zone de notification** (system tray) avec menu contextuel complet.
- **Clé API Gemini** :
  1. Rendez-vous sur https://aistudio.google.com/apikey et connectez-vous avec votre compte Google.
  2. Cliquez sur **Create API key** (une offre gratuite est disponible).
  3. Copiez la clé générée (`AIza…`).
  4. Renseignez-la dans le tiroir **Réglages** de Plume (stockée localement avec permissions `0600` sous Unix) ou via la variable d'environnement `GEMINI_API_KEY`.

### 3. Installer l'extension Chrome (Manifest V3)

1. Ouvrez `chrome://extensions/`.
2. Activez le **Mode développeur** (en haut à droite).
3. Cliquez sur **Charger l'extension non empaquetée** et sélectionnez le dossier `apps/extension/`.
4. Sélectionnez du texte sur n'importe quelle page (ou dans un champ texte / `textarea` / `contenteditable`) et utilisez la pastille flottante **Plume**, le clic droit ou `Alt+Shift+P / Y / R`.

## Confidentialité & sécurité

- Aucune clé API n'est codée en dur ni versionnée.
- Le pont local destiné à l'extension Chrome écoute exclusivement sur `127.0.0.1` (boucle locale).
- La clé API Gemini est transmise via l'en-tête HTTP `x-goog-api-key` plutôt que dans l'URL.

## Licence

MIT — voir [LICENSE](LICENSE).