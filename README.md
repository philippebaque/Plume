# Plume — Correcteur & reformulation française

**Version :** `v1.1.0` · **Date de version :** `2026-12-31`  
**Auteur :** Philippe BAQUÉ - philippe@baque.fr

Application de bureau (**Rust + Tauri 2**, disponible sur **macOS** — Dock & barre des menus —, **Windows** — zone de notification — et **Linux** — **Debian, Ubuntu, Zorin OS** en `.deb` et `.AppImage` —), version **Android (`.apk`)**, **version Web en ligne sans installation** ([`https://philippebaque.github.io/Plume/`](https://philippebaque.github.io/Plume/)), **version Web Docker (BYOK)**, **extension Chrome / Vivaldi (Manifest V3)** et **extension Thunderbird (`.xpi`)** pour corriger l'orthographe, la grammaire, la conjugaison, la ponctuation et la typographie française, proposer des reformulations ciblées (y compris en **Parler djeun**) et faire redécouvrir des **mots oubliés de la langue française**.

> **Essayer ou utiliser sans rien installer :** ouvrez simplement [**`https://philippebaque.github.io/Plume/`**](https://philippebaque.github.io/Plume/) depuis n'importe quel navigateur (ordinateur, tablette ou smartphone) ! Vos clés API éventuelles restent stockées uniquement dans votre navigateur (`localStorage`).

## But de l'application

Le but de **Plume** est d'offrir un **assistant de relecture et d'amélioration du français** rapide, discret et fidèle à votre voix, utilisable depuis **n'importe quelle application** (macOS / Windows / Linux) ou **n'importe quel site web** (extension Chrome / Vivaldi), sans copier-coller laborieux ni réécriture non souhaitée.

## Intérêt

- **Respecte votre style (zéro reformulation en mode strict) :** contrairement à un chatbot classique qui réécrit vos phrases « à sa sauce », Plume verrouille le vocabulaire, les tournures et le registre (familier/courant/soutenu), liste chaque modification, montre un *diff* mot-à-mot et applique une **règle anti-instruction** (les questions ou ordres contenus dans le texte entre `<<<` et `>>>` ne sont jamais exécutés). Sur **Mistral AI** et **Groq**, les modes strict et style appliquent **`temperature: 0.0`** et **`top_p: 0.1`**, et **`reasoning_effort: "low"`** sur les modèles Groq à raisonnement (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen3.8`) ; **Gemini 3.x / 4** conserve volontairement sa température par défaut (`1.0` / omise) conformément aux recommandations Google pour éviter boucles et dégradations (pilotage via `thinkingLevel`).
- **Protège vos documents techniques :** préserve intact le balisage **Markdown**, **LaTeX** et **HTML**, ainsi que les **blocs de code, variables, URL, e-mails et noms propres**, en ne corrigeant que le texte visible (y compris avec **LanguageTool** et **Grammalecte**).
- **Outil de langue tout-en-un :** combine correction, détection de lourdeurs et **figures de style** (avec pop-up explicatif et méthode en 3 étapes), reformulation ciblée, **dictionnaire structuré** (style Larousse / Le Robert avec liens vers les sources), **conjugaison complète avec explication de l'usage des temps en français**, **synonymes**, **antonymes**, **étymologie**, **Figures de style** (guide hors-ligne des 14 procédés, risque de lourdeur et sites externes), **Mot oublié** et **Parler djeun** (ton de reformulation + guide hors-ligne des codes du parler djeun traduits en français avec nuances et repères de vulgarité).
- **Apprendre un mot oublié (anti-hallucination) :** bouton dédié juste après **Étymologie** ouvrant une fiche ludique et éducative en **6 blocs** pensée pour passer de « joli mot » à « je le place aujourd'hui » (accroche avec prononciation audio `fr-FR`, badge `✓ Wiktionnaire`, raccourci *« Au lieu de dire… / Dites… »*, nuance unique, 3 contextes prêts à copier, défi du jour avec **série** et **carnet de mots adoptés**, accordéon *« Pour les curieux »*). **Pour éliminer toute hallucination et les répétitions**, Plume tire sans remise parmi une **banque curatée de 218 vrais mots oubliés français vérifiés comme lemmes sur `fr.wiktionary.org`**, impose le mot exact et son sens réel au modèle (profil `Balanced`, `temperature: 0.2`) et revérifie l'entrée en direct sur le Wiktionnaire via **`Gemini → Groq → Mistral AI`**.
- **Gratuit d'abord, mode hors-ligne Grammalecte & moteur forcé en 1 clic (`v1.1.0`) :** Plume enchaîne par défaut **`Gemini → Groq → LanguageTool → Grammalecte (local hors-ligne) → Mistral AI`**. Vous pouvez réorganiser librement l'ordre (`↑` / `↓`, préréglage **Local d'abord** pour filtrer avec Grammalecte avant le LLM) **ou cliquer directement sur le moteur affiché en haut à droite du résultat** pour forcer un assistant précis sans repli silencieux.
- **Respectueux de la vie privée :** vos clés API (Gemini, Groq, Mistral AI) restent stockées localement (`0600` sous Unix) et aucun serveur tiers n'est interposé.

## Ordre de priorité personnalisable, Grammalecte local & moteur forcé (`v1.1.0`)

Pour obtenir le meilleur équilibre entre coût, disponibilité, fonctionnement hors connexion et qualité en français :
- **Correction & style (défaut gratuit d'abord) :** **`Gemini → Groq → LanguageTool → Grammalecte → Mistral AI`**, entièrement réorganisable avec les flèches `↑` / `↓` dans **Réglages** (et mémorisé durablement dans `config.json`).
- **Moteur forcé en un clic :** cliquez sur la pastille en haut à droite du panneau de résultat (ex. `Auto · Groq ▾`) pour verrouiller **Gemini** (avec choix du modèle), **Groq**, **LanguageTool**, **Grammalecte** ou **Mistral AI** (aucun repli silencieux en mode forcé).
- **Reformulation & lexique :** même ordre personnalisé, en sautant automatiquement **LanguageTool** et **Grammalecte** (non génératifs) ainsi que toute clé API non renseignée.
- **Mot oublié :** **`Gemini → Groq → Mistral AI`** en automatique, avec une banque de départ intégrée hors-ligne si aucune clé n'est renseignée.

```mermaid
flowchart LR
    U["Requête Plume"] --> G["1er : Google Gemini\n(gratuit, textes longs)"]
    G -- "Absent / 429 / 503 / timeout" --> Q["2e : Groq\n(openai/gpt-oss-120b, gratuit)"]
    Q -- "Absent / 429 / timeout" --> L["3e : LanguageTool\n(gratuit, sans clé — strict & style)"]
    L -- "Désactivé / hors-ligne / >20 Ko" --> GR["4e : Grammalecte\n(100 % local hors-ligne)"]
    GR -- "Non installé / reformulation" --> M["5e : Mistral AI\n(payant, meilleur en français)"]
```

- **1er — Google Gemini (gratuit) :** très performant sur les **textes longs**, la préservation du balisage (Markdown, LaTeX, HTML) et comme moteur polyvalent principal (délai maximal de 20 s par tentative lorsqu'un autre assistant suit, sans jamais basculer vers `gemini-4-neon`).
- **2e — Groq (`openai/gpt-oss-120b`, gratuit) :** relais quasi instantané si Gemini est saturé ou indisponible. *(Note décembre 2026 : `llama-3.3-70b-versatile` ayant été retiré des offres gratuites/développeur le 16 août 2026, Plume utilise par défaut le remplaçant officiel **`openai/gpt-oss-120b`** avec `reasoning_effort: "low"`, puis essaie `openai/gpt-oss-20b` et `llama-3.3-70b-versatile` pour les comptes Enterprise.)*
- **3e — LanguageTool (gratuit, sans clé API) :** moteur de règles orthographiques, grammaticales et typographiques très rigoureux pour la *Correction stricte* et le *Style* (API publique `https://api.languagetool.org/v2/check`, limite 20 req/min et ~20 Ko/texte ; compatible serveur auto-hébergé). Ignoré automatiquement pour la reformulation et le lexique.
- **4e — Grammalecte (100 % local, hors-ligne) :** correcteur français open source (GPLv3) sans clé API ni API cloud publique. Fonctionne via **`python3 grammalecte-server.py`** (`http://127.0.0.1:8080/gc_text/fr`, configurable) **ou** automatiquement via **`grammalecte-cli`** dans le `PATH` (desktop uniquement). Utilisable en filet de sécurité hors connexion (ex. dans le train) ou en **#1** via le préréglage **Local d'abord** pour filtrer typographie et fautes évidentes en quelques millisecondes avant de solliciter un LLM.
- **5e — Mistral AI (`mistral-small-latest`, payant mais très abordable) :** placé en dernier secours par défaut car l'API Mistral est devenue payante en décembre 2026 (~`0,15 $/M` jetons en entrée et ~`0,60 $/M` en sortie). **Toutefois, bien que Mistral AI soit payant, il reste la meilleure alternative pour du texte en français** car il est entraîné avec une forte priorité sur le français (nuances fines, accords complexes, typographie « » sans angliciser les tournures). Vous pouvez le remonter en **#1** en un clic dans **Réglages → Meilleur en FR**.
- **Transparence en entête (en direct) :** pendant et après chaque recherche (fenêtre principale, pop-up lexique **et** pop-up **Mot oublié**), une **pastille discrète en entête** affiche l'assistant sollicité, les éventuels *timeouts* ou erreurs (`503`, `402`, `429`), et les bascules vers les secours. Un clic déplie le détail chronologique avec durée.

## Usage au quotidien

1. **Corriger un texte ou une sélection :** sélectionnez du texte dans une application et utilisez un raccourci global (`⌘/Ctrl + Shift + E`, `Y` ou `R`), ou collez-le dans Plume.
2. **Menu clic droit (Services macOS) :** dans **Mail**, **Notes**, **Safari** ou toute app macOS, sélectionnez un mot ou une phrase puis faites **Clic droit → Services → Plume — Corriger / Style & lourdeurs / Reformuler / Dictionnaire / Conjugaison / Synonymes / Antonymes / Étymologie**. Plume s'ouvre directement sur l'action demandée sans passer par le presse-papiers. *(Sur Windows, utilisez les raccourcis globaux `Ctrl+Shift+E/Y/R` ou le clic droit de l'extension Chrome/Edge.)*
3. **Choisir le bon mode :** *Correction stricte* (nettoyage pur), *Style & lourdeurs* (alertes et alternatives entre parenthèses sans réécrire) ou *Reformuler* (*Plus clair* par défaut, plus 5 registres optionnels).
4. **Personnaliser durablement votre ordre (ou forcer un moteur) :** dans **Réglages**, utilisez les boutons **`↑` / `↓`** (ou les préréglages *Gratuit d'abord*, *Local d'abord*, *Meilleur en FR*, *Règles d'abord*). Pour un essai ponctuel, cliquez directement sur la pastille `Auto · …` en haut à droite du résultat.
5. **Consulter les outils de langue :** utilisez la barre colorée placée sous les modes (**Dictionnaire**, **Conjugaison**, **Synonymes**, **Antonymes**, **Étymologie**, **Mot oublié**) pour ouvrir un pop-up dédié (avec liens vers les dictionnaires de référence, guide **Usage des temps** hors-ligne, et fiche ludique en 6 blocs **Mot oublié**).
6. **Appliquer en un clic :** copiez le résultat, remplacez directement votre sélection dans l'application d'origine, ou passez par l'extension Chrome (`Alt + Shift + P / Y / R` ou clic droit).

## Modes de relecture intégrés

Les instructions reproduisent fidèlement trois pratiques dédiées à une relecture propre sans réécriture intempestive :

- **Correction stricte (façon correcteur)**
  > « Corrige uniquement l'orthographe, la grammaire, la conjugaison et la typographie française (espaces insécables, guillemets, majuscules) sans modifier mon style ni la structure de mes phrases. Liste ensuite les corrections effectuées. »
- **Préservation du balisage & sécurité anti-instruction** (détection automatique `Markdown`, `LaTeX`, `HTML` + protection explicite des variables, URL, e-mails, noms propres + vérification d'intégrité post-correction)
  > « Ne touche pas aux balises/commandes, corrige uniquement le texte visible. »
- **Vérification de style / lourdeurs**
  > « Signale les répétitions, les phrases trop longues ou les tournures passives sans réécrire le texte, et propose des alternatives entre parenthèses. »
- **Reformulations multiples (7 tons)** : **Plus clair** (coché par défaut pour une réponse rapide), **Plus précis**, **Plus formel**, **Professionnel**, **Familier**, **Plus technique** et **Parler djeun** (3 degrés : naturel/ado, argotique/urbain, TikTok/Gen Z — activables à la demande).
- **Outils de langue (boutons colorés sous les modes dans l'app desktop)** : pop-up dédié pour saisir un mot/verbe (ou utiliser la sélection courante) et consulter :
  - **Dictionnaire** : définition structurée (nature, genre, phonétique API, sens numérotés avec registres et exemples, expressions, remarque d'usage) — avec **pop-up grammatical cliquable sur la mention *transitif / intransitif*** (VTD, VTI, bitransitif, accord du participe passé avec *avoir* et méthode rapide) — et liens cliquables vers les **sources** (*Larousse*, *Le Robert*, *CNRTL / TLFi*, *Wiktionnaire*, *Académie française*),
  - **Conjugaison complète** dans tous les temps français, avec explication de l'usage de chaque temps (et un guide **Usage des temps** disponible hors-ligne),
  - **Synonymes** et **Antonymes** (avec registre, nuance et exemple),
  - **Étymologie** (uniquement détaillée lorsqu'elle est pertinente pour le sens ou l'orthographe, avec famille de mots cliquable),
  - **Mot oublié** : fiche quotidienne lisible en 15 secondes structurée en **6 blocs** (*L'accroche* avec audio `fr-FR` et badge d'usage, *Au lieu de dire… / Dites…*, *La nuance en une phrase*, *3 contextes prêts à copier*, *Le défi du jour* avec série/carnet, et accordéon *Pour les curieux*).
  - **Parler djeun** : guide hors-ligne pour comprendre et traduire le parler djeun vers le français, avec filtre par catégorie (**Courant / Ado**, **Urbain / Argot**, **TikTok / Gen Z**, **Vulgaire / À éviter**), bouton **Tout le lexique** (tri par catégorie ou alphabétique), recherche instantanée, nuances de contexte et liens vers des sources spécialisées (*Aidodarons*, *Dramalibre*, *Orthodidacte*, *Dictionnaire de la Zone*, *Projet Voltaire*, *France Culture*).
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
├── Cargo.toml                         # Workspace Rust v1.1.0 (default-members = plume-core)
├── crates/
│   └── plume-core/                    # Moteur Rust pur : prompts, Gemini, Groq, LanguageTool, Mistral, balisage, typo FR, lexique, mot oublié, diff, updater, pont HTTP
│       └── src/
│           ├── config.rs              # Lecture/écriture sécurisée (0600 Unix) + normalisation chaîne persistante
│           ├── diff.rs                # Diff mot-à-mot (similar)
│           ├── fallback.rs            # Client JSON compatible OpenAI pour Mistral AI & Groq (temperature/top_p/reasoning_effort)
│           ├── gemini.rs              # Orchestrateur personnalisable (Gemini → Groq → LanguageTool → Mistral) + trace en direct
│           ├── languagetool.rs        # Client API publique gratuite LanguageTool (offsets UTF-16, protection balisage)
│           ├── lexicon.rs             # Prompts & schémas JSON : dictionnaire, conjugaison, synonymes, antonymes, étymologie, mot oublié
│           ├── lib.rs                 # Exports publics + tests unitaires
│           ├── markup.rs              # Détection & vérification d'intégrité Markdown / LaTeX / HTML
│           ├── prompts.rs             # Prompts français stricts, protection entités, anti-injection & schémas JSON (6 tons)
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
│       ├── background.js              # Menu contextuel, raccourcis Alt+Shift+P/Y/R, routage pont / Mistral / Gemini / Groq
│       ├── content.js                 # Bouton flottant & fenêtre intégrée isolée en Shadow DOM
│       ├── popup.{html,css,js}        # Popup rapide depuis la barre d'outils Chrome
│       ├── options.{html,js}          # Réglages (ordre & clés Mistral/Gemini/Groq), aide, version et auteur
│       └── prompts.js                 # Prompts synchronisés (6 tons, anti-injection) + typographie locale protégée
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

- **macOS** : l'application apparaît dans le **Dock** et reste accessible depuis la **barre des menus** (icône monochrome template). Cliquer sur l'icône du Dock rouvre la fenêtre principale si elle était masquée. Pour la capture (`Cmd+C`) et le remplacement automatique (**Remplacer la sélection** / `Cmd+V` dans Mail, Notes, Safari…), autorisez Plume dans *Réglages Système → Confidentialité et sécurité → Accessibilité* et dans *Automatisation → System Events*.
- **Windows** : l'application vit dans la **zone de notification** (system tray) avec menu contextuel complet.
- **Linux (Debian 12/13, Ubuntu 22.04/24.04, Zorin OS 17/18 — x64)** :
  - **Paquet `.deb` (recommandé)** : `sudo apt install ./Plume_1.1.0_amd64.deb` (gère automatiquement `libwebkit2gtk-4.1-0`, `libgtk-3-0` et `libayatana-appindicator3-1`).
  - **Format portable `.AppImage`** : `chmod +x Plume_1.1.0_amd64.AppImage && ./Plume_1.1.0_amd64.AppImage`.
  - **Capture / collage global optionnel sous X11** : installez `xdotool` (`sudo apt install xdotool`). Sous Wayland, utilisez le presse-papiers (ou l'extension Chrome/Vivaldi).

### 3. Obtenir les clés API (Mistral AI, Gemini et Groq)

Toutes les clés sont stockées **localement** dans votre fichier de configuration (`0600` sous Unix) et peuvent aussi être fournies via variables d'environnement. Tout fournisseur sans clé est simplement ignoré (et signalé discrètement en bas de la fenêtre).

#### 1er par défaut — Mistral AI (`MISTRAL_API_KEY`)
1. Créez un compte ou connectez-vous sur https://console.mistral.ai/.
2. Allez dans **API Keys** (https://console.mistral.ai/api-keys) puis cliquez sur **Create new key**.
3. Copiez la clé (elle n'est affichée qu'une seule fois) et collez-la dans **Réglages → Clé API Mistral AI** (modèle par défaut : `mistral-small-latest`).
4. **Tarification (décembre 2026) :** l'API Mistral n'est plus incluse dans le mode gratuit, mais reste **payante à un coût très abordable** (env. `0,15 $/M` jetons en entrée et `0,60 $/M` en sortie pour `mistral-small-latest`). Activez la facturation / des crédits prépayés dans *Admin Panel → Billing*, sinon l'API renvoie une erreur `402`.

#### 2e par défaut — Google Gemini (`GEMINI_API_KEY`)
1. Rendez-vous sur https://aistudio.google.com/apikey et connectez-vous avec votre compte Google.
2. Cliquez sur **Create API key** (offre gratuite disponible).
3. Copiez la clé générée (`AIza…`) et collez-la dans **Réglages → Clé API Gemini**.

#### 3e par défaut — Groq (`GROQ_API_KEY`)
1. Rendez-vous sur https://console.groq.com/keys (**Groq** avec un **Q** — service d'inférence ultra rapide, distinct de Grok de xAI).
2. Connectez-vous (compte Google ou e-mail) puis cliquez sur **Create API Key**.
3. Copiez la clé générée (`gsk_…`) et collez-la dans **Réglages → Clé API Groq**. L'offre gratuite fonctionne **sans carte bancaire**.
4. **Modèle utilisé :** `llama-3.3-70b-versatile` ayant été déprécié pour les offres gratuites/développeur le 16 août 2026, Plume utilise par défaut **`openai/gpt-oss-120b`** (remplaçant officiel à ~500 jetons/s). Si vous utilisez un compte Enterprise ou un autre identifiant actif, vous pouvez modifier le champ *Modèle Groq* (Plume bascule automatiquement sur `openai/gpt-oss-20b` puis `llama-3.3-70b-versatile` si nécessaire).

### 4. Installer l'extension Chrome / Vivaldi (Manifest V3)

L'extension (`apps/extension/`) est compatible avec **Google Chrome**, **Vivaldi**, **Brave**, **Edge**, **Arc** et **Opera** (tous navigateurs Chromium).

- **Sur Chrome** : ouvrez `chrome://extensions/`, activez le **Mode développeur** (en haut à droite), puis **Charger l'extension non empaquetée** → dossier `apps/extension/` (ou archive `plume-chrome-extension.zip` décompressée depuis les Releases GitHub).
- **Sur Vivaldi** : ouvrez `vivaldi://extensions/`, activez le **Mode développeur** (en haut à droite), puis **Charger l'extension non empaquetée** → dossier `apps/extension/`.
- **Utilisation** : sélectionnez du texte sur n'importe quelle page (ou dans un champ texte / `textarea` / `contenteditable`) et utilisez la pastille flottante **Plume**, le clic droit ou `Alt+Shift+P / Y / R`.
- **4 modes de connexion** (dans **Options**) : *Automatique*, *Application desktop (`127.0.0.1`)*, *Serveur **Plume Web (Docker, BYOK)** (avec permission demandée uniquement pour l'origine choisie)* ou *API directes* (`Gemini → Groq → LanguageTool → Mistral AI`, ordre personnalisable).

### 4 bis. Installer l'extension Thunderbird (`.xpi`, `v1.1.0`)

L'extension dédiée **`apps/thunderbird/`** (Manifest V2, Thunderbird 115+) s'intègre directement dans la fenêtre de rédaction d'e-mails :
1. Téléchargez **`plume-thunderbird-extension.xpi`** depuis la page [GitHub Releases](https://github.com/philippebaque/Plume/releases).
2. Dans Thunderbird, ouvrez **Outils → Modules complémentaires et thèmes** → cliquez sur l'icône roue dentée `⚙` → **Installer un module depuis un fichier…** et sélectionnez le `.xpi`.
3. **Fonctionnalités dans Thunderbird :**
   - Bouton **Plume** dans la barre de rédaction (et dans la barre principale) + **menu contextuel** (clic droit sur une sélection ou dans le corps du mail).
   - **Correction stricte**, **Style & lourdeurs**, **Reformuler** (7 tons dont *Parler djeun*), **Typo locale** hors-ligne, et bouton **Remplacer dans le mail** qui met à jour votre brouillon tout en préservant les citations (`>`) et votre signature.
   - Onglet **Dico & Langue** : accès direct à **Dictionnaire** (avec liens *Larousse*, *Le Robert*, *CNRTL*, *Wiktionnaire*, *Académie*), **Conjugaison**, **Synonymes** et **Antonymes**.
   - Page **Configuration & Aide** (`⚙ Config` / `?`) pour saisir vos clés API (Gemini, Groq, Mistral AI), régler l'ordre des moteurs, relier le pont local desktop (`127.0.0.1`) et consulter le guide Thunderbird.

### 5. Utiliser la version Web sans installation (GitHub Pages) ou avec Docker (BYOK)

- **Sans aucune installation (recommandé pour tester ou utiliser depuis n'importe quel navigateur) :** rendez-vous directement sur [**`https://philippebaque.github.io/Plume/`**](https://philippebaque.github.io/Plume/). Vos clés API éventuelles (Gemini, Groq, Mistral AI) restent stockées uniquement dans le `localStorage` de votre navigateur, et **LanguageTool** (gratuit), la **Typo locale**, la **Conjugaison hors-ligne**, le guide **Figures de style** et **Parler djeun** fonctionnent immédiatement.
- **Auto-hébergement Docker (BYOK — clé par utilisateur) :** la version Web repose sur le serveur Rust stateless **`plume-web`** (aucune clé ni aucun texte n'est stocké, partagé ou journalisé côté serveur). Chaque visiteur saisit **ses propres clés API** dans **Réglages**, conservées uniquement dans le **`localStorage` de son navigateur** (avec bouton *« Effacer mes clés »*). Sans clé, la **Typo locale**, la **Conjugaison hors-ligne** et **LanguageTool** (gratuit) restent immédiatement utilisables.
BYOK: Bring Your Own Key

```bash
docker compose up -d --build
# Puis ouvrez http://localhost:8080
```

Variables d'environnement utiles (`docker-compose.yml`) :
- `PLUME_PORT` : port d'écoute interne (défaut `8080`).
- `PLUME_ALLOW_CUSTOM_LT_URL` : laissé à `0` par défaut (protection **anti-SSRF**). Passez à `1` uniquement si vous auto-hébergez aussi un conteneur LanguageTool privé (un service commenté est prêt dans `docker-compose.yml`).
- En production publique, placez **Plume Web** derrière un reverse proxy **HTTPS** (Caddy, Nginx ou Traefik) afin de chiffrer les échanges entre le navigateur de chaque usager et le serveur.

### 6. Utiliser Plume sur smartphone (Android & iPhone / iPad)

Plume fonctionne aussi sur téléphone, avec une approche adaptée à chaque système :

#### Sur Android (application complète avec mode hors-ligne)
- **Ce que permet cette version :** interface tactile complète, correction avec vos clés IA (Gemini, Groq, Mistral AI) ou LanguageTool, **et correcteur orthographique français intégré sans connexion internet** (*Orthographe locale*), plus typographie locale, carnet de fautes et guide des figures de style. *(Les raccourcis clavier globaux et Grammalecte Python restent réservés à l'ordinateur.)*
- **Comment l'installer (sans passer par le Play Store) :**
  1. Depuis votre téléphone Android, ouvrez la page [GitHub Releases](https://github.com/philippebaque/Plume/releases).
  2. Dans la dernière version, appuyez sur le fichier **`Plume_1.1.0_android.apk`** pour le télécharger.
  3. Ouvrez le fichier téléchargé (depuis vos notifications ou l'application *Fichiers*).
  4. Si Android affiche un message de sécurité, appuyez sur **Paramètres**, activez **« Autoriser à partir de cette source »** (ou *Installer des applications inconnues*), revenez en arrière et appuyez sur **Installer**.
  5. Vos clés API enregistrées sont conservées lors des mises à jour suivantes. Vous pouvez aussi les sauvegarder à tout moment via **Réglages → Exporter (copier JSON)**.
- *(Pour les développeurs souhaitant compiler l'APK localement : `cd apps/desktop/src-tauri && npx @tauri-apps/cli@2 android init && npx @tauri-apps/cli@2 android build --apk --target aarch64`.)*

#### Sur iPhone / iPad (iOS — via Safari, sans App Store)
- **Ce que permet cette version :** fonctionne comme une application plein écran sur votre écran d'accueil. Idéale pour corriger, analyser le style/figures de style, reformuler et consulter les outils de langue avec vos clés API (Gemini, Groq, Mistral AI) ou LanguageTool, plus la **Typo locale** et le guide *Figures de style* hors connexion. *(Sans serveur ni moteur Rust local, l'Orthographe locale Dicollecte et Grammalecte ne sont pas disponibles sur iOS : une connexion internet est nécessaire pour les corrections IA/LanguageTool.)*
- **Comment l'installer en 30 secondes :**
  1. Ouvrez **Safari** sur votre iPhone ou iPad (utilisez bien Safari, pas Chrome).
  2. Allez à l'adresse : **`https://philippebaque.github.io/Plume/`**.
  3. Appuyez sur le bouton **Partager** en bas de l'écran (le carré avec une flèche vers le haut).
  4. Faites défiler vers le bas et appuyez sur **Sur l'écran d'accueil**, puis sur **Ajouter** en haut à droite.
  5. L'icône **Plume** apparaît sur votre écran d'accueil. Vos clés API sont mémorisées uniquement dans votre téléphone.

## LLM vs correcteurs à règles (Grammalecte, LanguageTool, Orthographe locale)

Plume combine **deux familles de moteurs complémentaires** qui n'ont ni les mêmes capacités ni le même périmètre d'analyse :

| Capacité / Analyse | LLM (Gemini, Groq, Mistral AI) | Correcteurs à règles (LanguageTool, Grammalecte) | Orthographe locale (Rust / Dicollecte) |
| --- | --- | --- | --- |
| **Orthographe & accords simples** | Oui | Oui (déterministe, très rapide) | Orthographe lexicale uniquement |
| **Accords complexes & sens de la phrase** | Oui (compréhension du contexte et des homophones) | Partiel (selon règles codées) | Non |
| **Style & lourdeurs** | Oui (reformulations, répétitions, voix passive) | Partiel (règles fixes de lourdeur/répétition) | Non |
| **Figures de style (14 procédés)** | Oui (repérage sémantique + effet visé) | Non | Non |
| **Reformuler (7 tons dont Parler djeun)** | Oui | Non | Non |
| **Outils de langue & Mot oublié** | Oui | Non | Non |
| **Fonctionnement hors-ligne / coût** | Cloud (clé API, quota/latence) | Grammalecte 100 % local (Python), LT cloud gratuit (~20 Ko) ou auto-hébergé | **100 % intégré** (zéro réseau, zéro installation) |

- **En pratique :** utilisez **Grammalecte** ou **Orthographe locale** en pré-filtre rapide (préréglage *Local d'abord*) ou en filet de sécurité hors connexion, et les **LLM** pour la relecture contextuelle, la reformulation, les figures de style et le lexique.

## Référence Bescherelle & Fiches réflexes (pédagogie légère)

Les ouvrages **Bescherelle** (Éditions Hatier) sont une référence de la langue française, mais leurs contenus sont protégés par le droit d'auteur (et Plume est sous licence MIT, incompatible avec des bases GPL comme Verbiste). Pour offrir la même valeur pédagogique sans alourdir l'application ni enfreindre de licence :

- **Liens directs vers `bescherelle.com` :** dans l'outil *Conjugaison* et sur les cartes de correction grammaticale/conjugaison, un lien discret ouvre la fiche officielle correspondante.
- **Astuces mnémotechniques « à la Bescherelle » :** les modèles IA ajoutent une astuce courte (ex. *« Remplacer par vendre / vendu »*) dans l'onglet *Corrections*.
- **15 fiches réflexes hors-ligne :** intégrées dans l'onglet dédié du **Carnet** (sans bouton supplémentaire) pour réviser les pièges classiques (*à/a, ce/se, ces/ses, tout/tous, quelque/quel que, participe passé…*).

## Confidentialité & sécurité

- Aucune clé API n'est codée en dur ni versionnée.
- Le pont local destiné à l'extension Chrome écoute exclusivement sur `127.0.0.1` (boucle locale).
- En mode **Web Docker (BYOK)**, le conteneur tourne en **utilisateur non-root** avec système de fichiers en lecture seule (`read_only: true`), limite de requête à `512 Ko`, protection anti-SSRF sur LanguageTool et **zéro stockage serveur** des clés API.
- Les clés API sont transmises uniquement via les en-têtes HTTP (`x-goog-api-key` pour Gemini, `Authorization: Bearer` pour Mistral AI et Groq), jamais dans l'URL.

## Licence

MIT — voir [LICENSE](LICENSE).
