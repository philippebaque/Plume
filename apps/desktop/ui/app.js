(() => {
  const isTauri = Boolean(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
  const invoke = isTauri ? window.__TAURI__.core.invoke : null;
  const listen = window.__TAURI__ && window.__TAURI__.event ? window.__TAURI__.event.listen : null;

  const APP_FALLBACK_INFO = {
    name: "Plume",
    version: "1.0.0",
    release_date: "2026-12-31",
    author: "Philippe BAQUÉ - philippe@baque.fr",
    repository_url: "https://github.com/philippebaque/Plume",
  };

  // Mode Web BYOK (détecté automatiquement via GET /health sur plume-web / Docker)
  const WEB_STORAGE_KEY = "plume-web-settings";
  let isWebMode = false;
  let webModeProbed = false;
  let webAllowCustomLtUrl = false;

  function loadWebSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(WEB_STORAGE_KEY) || "{}");
      return {
        geminiApiKey: String(raw.geminiApiKey || ""),
        model: String(raw.model || "gemini-3.5-flash-lite"),
        thinkingLevel: String(raw.thinkingLevel || "low"),
        groqApiKey: String(raw.groqApiKey || ""),
        groqModel: String(raw.groqModel || "openai/gpt-oss-120b"),
        mistralApiKey: String(raw.mistralApiKey || ""),
        mistralModel: String(raw.mistralModel || "mistral-small-latest"),
        languagetoolEnabled: raw.languagetoolEnabled !== false,
        languagetoolUrl: String(raw.languagetoolUrl || ""),
        grammalecteEnabled: Boolean(raw.grammalecteEnabled),
        grammalecteUrl: String(raw.grammalecteUrl || ""),
        providerChain: Array.isArray(raw.providerChain) ? raw.providerChain : null,
      };
    } catch {
      return {
        geminiApiKey: "",
        model: "gemini-3.5-flash-lite",
        thinkingLevel: "low",
        groqApiKey: "",
        groqModel: "openai/gpt-oss-120b",
        mistralApiKey: "",
        mistralModel: "mistral-small-latest",
        languagetoolEnabled: true,
        languagetoolUrl: "",
        grammalecteEnabled: false,
        grammalecteUrl: "",
        providerChain: null,
      };
    }
  }

  function saveWebSettings(next) {
    try {
      localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  function maskApiKey(key) {
    const k = String(key || "").trim();
    if (!k) return "";
    if (k.length <= 8) return "••••";
    return `${k.slice(0, 4)}…${k.slice(-4)}`;
  }

  function buildWebCredentials() {
    const ws = loadWebSettings();
    return {
      gemini_api_key: ws.geminiApiKey.trim(),
      model: activeModel || ws.model || "gemini-3.5-flash-lite",
      thinking_level: ws.thinkingLevel || "low",
      groq_api_key: ws.groqApiKey.trim(),
      groq_model: ws.groqModel || "openai/gpt-oss-120b",
      mistral_api_key: ws.mistralApiKey.trim(),
      mistral_model: ws.mistralModel || "mistral-small-latest",
      provider_chain: normalizeProviderChain(ws.providerChain || activeProviderChain),
      languagetool_enabled: ws.languagetoolEnabled !== false,
      languagetool_url: webAllowCustomLtUrl ? ws.languagetoolUrl.trim() : "",
      grammalecte_enabled: webAllowCustomLtUrl && Boolean(ws.grammalecteEnabled),
      grammalecte_url: webAllowCustomLtUrl ? ws.grammalecteUrl.trim() : "",
    };
  }

  function buildWebConfigSummary(ws) {
    return {
      has_api_key: Boolean(ws.geminiApiKey.trim()),
      api_key_masked: maskApiKey(ws.geminiApiKey),
      has_groq_key: Boolean(ws.groqApiKey.trim()),
      groq_key_masked: maskApiKey(ws.groqApiKey),
      has_mistral_key: Boolean(ws.mistralApiKey.trim()),
      mistral_key_masked: maskApiKey(ws.mistralApiKey),
      languagetool_enabled: ws.languagetoolEnabled !== false,
      grammalecte_enabled: webAllowCustomLtUrl && Boolean(ws.grammalecteEnabled),
      provider_chain: normalizeProviderChain(ws.providerChain || activeProviderChain),
    };
  }

  const DEFAULT_PROVIDER_CHAIN = ["gemini", "groq", "languagetool", "grammalecte", "local_spell", "mistral"];

  const GEMINI_MODEL_OPTIONS = [
    { id: "gemini-3.5-flash-lite", short: "3.5-flash-lite" },
    { id: "gemini-3.6-flash", short: "3.6-flash" },
    { id: "gemini-3.8-flash", short: "3.8-flash" },
    { id: "gemini-helium", short: "helium" },
    { id: "gemini-4-neon", short: "4-neon" },
  ];

  const PROVIDER_META = {
    gemini: {
      name: "Google Gemini",
      short: "Gemini",
      desc: "Gratuit · textes longs & balisage",
    },
    groq: {
      name: "Groq",
      short: "Groq",
      desc: "Gratuit · ultra rapide",
    },
    languagetool: {
      name: "LanguageTool",
      short: "LanguageTool",
      desc: "Gratuit, sans clé · strict & style",
    },
    grammalecte: {
      name: "Grammalecte",
      short: "Grammalecte",
      desc: "Local hors-ligne · strict & style",
    },
    local_spell: {
      name: "Orthographe locale",
      short: "Ortho locale",
      desc: "Rust natif hors-ligne · zéro dépendance",
    },
    mistral: {
      name: "Mistral AI",
      short: "Mistral",
      desc: "Payant (peu cher) · meilleur en français",
    },
  };

  const MODE_META = {
    strict: {
      label: "Corriger",
      caption:
        "Corrige uniquement l’orthographe, la grammaire, la conjugaison et la typographie française sans modifier votre style.",
    },
    style_check: {
      label: "Analyser le style",
      caption:
        "Signale les répétitions, phrases trop longues et tournures passives sans réécrire le texte, avec suggestions entre parenthèses.",
    },
    reformulate: {
      label: "Reformuler",
      caption:
        "Propose des versions plus claires, précises, formelles, professionnelles, familières ou techniques en préservant le balisage.",
    },
  };

  const CATEGORY_LABELS = {
    orthographe: "Orthographe",
    grammaire: "Grammaire",
    conjugaison: "Conjugaison",
    ponctuation: "Ponctuation",
    typographie: "Typographie",
    repetition: "Répétition",
    phrase_longue: "Phrase longue",
    voix_passive: "Voix passive",
    lourdeur: "Lourdeur",
    autre: "Autre",
  };

  const SAMPLE_TEXT = `Bonjour tout le monde ! Voici un rapide "point d'avancement" sur la mise en place de notre nouvelle architecture: les tests ont été lancés par l'équipe hier soir, et les résultat sont tres encourageant,mais il reste encore quelque détails a régler.

Dans le fichier \`README.md\`, la commande \`cargo test -p plume-core\` doit être exécutée avant de pousser les modifications. Pour les rapports **LaTeX**, la formule $\\frac{a}{b}$ reste intacte.`;

  let currentMode = "strict";
  let activeProviderChain = [...DEFAULT_PROVIDER_CHAIN];
  let forcedProvider = (() => {
    try {
      const saved = localStorage.getItem("plume-forced-provider") || "";
      return DEFAULT_PROVIDER_CHAIN.includes(saved) ? saved : "";
    } catch {
      return "";
    }
  })();
  let lastConfigSummary = null;
  let lastResponse = null;
  let lastUsedProvider = "";
  let toastTimer = null;
  let pendingUpdateUrl = null;
  let appInfo = { ...APP_FALLBACK_INFO };

  // DOM refs
  const el = {
    input: document.getElementById("input-text"),
    btnHistory: document.getElementById("btn-history"),
    historyMenu: document.getElementById("history-menu"),
    inputStats: document.getElementById("input-stats"),
    resultStats: document.getElementById("result-stats"),
    outputEmpty: document.getElementById("output-empty"),
    styleFiguresBar: document.getElementById("style-figures-bar"),
    vocabSuggestionsBar: document.getElementById("vocab-suggestions-bar"),
    outputText: document.getElementById("output-text"),
    diffView: document.getElementById("diff-view"),
    chkVocabSuggestions: document.getElementById("chk-vocab-suggestions"),
    btnNotebook: document.getElementById("btn-notebook"),
    notebookBackdrop: document.getElementById("notebook-backdrop"),
    notebookBody: document.getElementById("notebook-body"),
    btnCloseNotebook: document.getElementById("btn-close-notebook"),
    btnResetNotebook: document.getElementById("btn-reset-notebook"),
    nbTabErrors: document.getElementById("nb-tab-errors"),
    nbTabReflex: document.getElementById("nb-tab-reflex"),
    wotdBadge: document.getElementById("wotd-badge"),
    changesList: document.getElementById("changes-list"),
    reformsList: document.getElementById("reforms-list"),
    changesCount: document.getElementById("changes-count"),
    reformsCount: document.getElementById("reforms-count"),
    detectedBadge: document.getElementById("detected-badge"),
    enginePickerWrap: document.getElementById("engine-picker-wrap"),
    btnEnginePicker: document.getElementById("btn-engine-picker"),
    enginePickerLabel: document.getElementById("engine-picker-label"),
    enginePickerMenu: document.getElementById("engine-picker-menu"),
    warningBanner: document.getElementById("warning-banner"),
    errorBanner: document.getElementById("error-banner"),
    modeCaption: document.getElementById("mode-description"),
    tonesGroup: document.getElementById("tones-group"),
    preserveMarkup: document.getElementById("chk-preserve-markup"),
    selectMarkup: document.getElementById("select-markup"),
    btnRun: document.getElementById("btn-run"),
    btnRunLabel: document.getElementById("btn-run-label"),
    spinner: document.querySelector(".btn-spinner"),
    btnLocalTypo: document.getElementById("btn-local-typo"),
    btnPaste: document.getElementById("btn-paste"),
    btnSample: document.getElementById("btn-sample"),
    btnClear: document.getElementById("btn-clear"),
    btnCopy: document.getElementById("btn-copy"),
    btnReplace: document.getElementById("btn-replace"),
    btnTheme: document.getElementById("btn-theme"),
    btnHelp: document.getElementById("btn-help"),
    btnCloseHelp: document.getElementById("btn-close-help"),
    helpBackdrop: document.getElementById("help-backdrop"),
    btnSettings: document.getElementById("btn-settings"),
    btnSaveSettings: document.getElementById("btn-save-settings"),
    btnCloseSettings: document.getElementById("btn-close-settings"),
    settingsBackdrop: document.getElementById("settings-backdrop"),
    settingsUnsavedAlert: document.getElementById("settings-unsaved-alert"),
    btnUnsavedSave: document.getElementById("btn-unsaved-save"),
    btnUnsavedDiscard: document.getElementById("btn-unsaved-discard"),
    btnUnsavedCancel: document.getElementById("btn-unsaved-cancel"),
    settingsForm: document.getElementById("settings-form"),
    cfgProviderChainList: document.getElementById("cfg-provider-chain-list"),
    cfgApiKey: document.getElementById("cfg-api-key"),
    cfgKeyStatus: document.getElementById("cfg-key-status"),
    cfgModel: document.getElementById("cfg-model"),
    cfgThinkingLevel: document.getElementById("cfg-thinking-level"),
    cfgMistralKey: document.getElementById("cfg-mistral-key"),
    cfgMistralStatus: document.getElementById("cfg-mistral-status"),
    cfgMistralModel: document.getElementById("cfg-mistral-model"),
    cfgGroqKey: document.getElementById("cfg-groq-key"),
    cfgGroqStatus: document.getElementById("cfg-groq-status"),
    cfgGroqModel: document.getElementById("cfg-groq-model"),
    cfgLtEnabled: document.getElementById("cfg-lt-enabled"),
    cfgLtUrl: document.getElementById("cfg-lt-url"),
    cfgGrammalecteEnabled: document.getElementById("cfg-grammalecte-enabled"),
    cfgGrammalecteUrl: document.getElementById("cfg-grammalecte-url"),
    btnTestGrammalecte: document.getElementById("btn-test-grammalecte"),
    grammalecteTestStatus: document.getElementById("grammalecte-test-status"),
    cfgLocalSpellEnabled: document.getElementById("cfg-local-spell-enabled"),
    cfgShortcut: document.getElementById("cfg-shortcut"),
    cfgShortcutStyle: document.getElementById("cfg-shortcut-style"),
    cfgShortcutReformulate: document.getElementById("cfg-shortcut-reformulate"),
    cfgLaunchStartup: document.getElementById("cfg-launch-startup"),
    cfgAutoUpdates: document.getElementById("cfg-auto-updates"),
    cfgBridgeEnabled: document.getElementById("cfg-bridge-enabled"),
    cfgBridgePort: document.getElementById("cfg-bridge-port"),
    settingsSavedMsg: document.getElementById("settings-saved-msg"),
    settingsUpdateStatus: document.getElementById("settings-update-status"),
    btnSettingsCheckUpdate: document.getElementById("btn-settings-check-update"),
    btnExportConfig: document.getElementById("btn-export-config"),
    btnToggleImportConfig: document.getElementById("btn-toggle-import-config"),
    importConfigBox: document.getElementById("import-config-box"),
    importConfigText: document.getElementById("import-config-text"),
    btnApplyImportConfig: document.getElementById("btn-apply-import-config"),
    backupConfigStatus: document.getElementById("backup-config-status"),
    shortcutHint: document.getElementById("shortcut-hint"),
    statusSubtitle: document.getElementById("status-subtitle"),
    footerVersion: document.getElementById("footer-version"),
    footerAuthor: document.getElementById("footer-author"),
    footerMissingKeys: document.getElementById("footer-missing-keys"),
    btnFooterUpdates: document.getElementById("btn-footer-updates"),
    aboutVersion: document.getElementById("about-version"),
    aboutDate: document.getElementById("about-date"),
    aboutAuthor: document.getElementById("about-author"),
    helpScStrict: document.getElementById("help-sc-strict"),
    helpScStyle: document.getElementById("help-sc-style"),
    helpScReform: document.getElementById("help-sc-reform"),
    btnHelpCheckUpdate: document.getElementById("btn-help-check-update"),
    btnHelpDownloadUpdate: document.getElementById("btn-help-download-update"),
    helpUpdateStatus: document.getElementById("help-update-status"),
    updateBanner: document.getElementById("update-banner"),
    updateBannerText: document.getElementById("update-banner-text"),
    btnDownloadUpdate: document.getElementById("btn-download-update"),
    btnDismissUpdate: document.getElementById("btn-dismiss-update"),
    toast: document.getElementById("toast"),
  };

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add("hidden"), 2400);
  }

  let activeModel = localStorage.getItem("plume-model") || "gemini-3.5-flash-lite";

  function shortGeminiModel(model) {
    const clean = String(model || "").replace(/^gemini-/, "");
    return clean || "3.5-flash-lite";
  }

  function formatProviderDisplay(providerRaw) {
    const p = String(providerRaw || "").trim();
    if (!p) return "";
    if (p.startsWith("gemini:")) {
      return `Gemini · ${shortGeminiModel(p.slice("gemini:".length))}`;
    }
    if (p.startsWith("groq:")) {
      return "Groq";
    }
    if (p.startsWith("mistral:")) {
      return "Mistral";
    }
    if (p.startsWith("languagetool:")) {
      return "LanguageTool";
    }
    if (p.startsWith("grammalecte:")) {
      return "Grammalecte";
    }
    if (p.startsWith("local_spell:")) {
      return "Ortho locale";
    }
    if (p === "local:typographie") {
      return "Typo locale";
    }
    return p;
  }

  function renderEnginePickerButton(providerRaw = lastUsedProvider) {
    if (!el.btnEnginePicker || !el.enginePickerLabel) return;
    el.btnEnginePicker.classList.remove("is-forced", "is-ok", "is-fallback");
    if (forcedProvider) {
      const meta = PROVIDER_META[forcedProvider] || { short: forcedProvider };
      const label =
        forcedProvider === "gemini"
          ? `Forcé : Gemini · ${shortGeminiModel(activeModel)}`
          : `Forcé : ${meta.short}`;
      el.enginePickerLabel.textContent = label;
      el.btnEnginePicker.classList.add("is-forced");
      el.btnEnginePicker.title = `Moteur verrouillé sur ${meta.name} (aucun repli silencieux). Cliquer pour changer ou revenir en mode Auto.`;
      return;
    }

    const usedLabel = formatProviderDisplay(providerRaw);
    if (usedLabel) {
      const usedKey = String(providerRaw || "").split(":")[0];
      const firstInChain = activeProviderChain[0] || "gemini";
      const isFallback =
        usedKey && usedKey !== "local" && usedKey !== firstInChain;
      el.enginePickerLabel.textContent = `Auto · ${usedLabel}`;
      el.btnEnginePicker.classList.add(isFallback ? "is-fallback" : "is-ok");
      el.btnEnginePicker.title = `Réponse produite par ${providerRaw}${isFallback ? " (secours)" : ""}. Cliquer pour forcer un moteur précis.`;
    } else {
      el.enginePickerLabel.textContent = "Auto";
      el.btnEnginePicker.title =
        "Mode automatique selon votre ordre personnalisé. Cliquer pour choisir ou forcer un moteur.";
    }
  }

  function setForcedProvider(nextProvider, silent = false) {
    const clean = DEFAULT_PROVIDER_CHAIN.includes(nextProvider) ? nextProvider : "";
    forcedProvider = clean;
    try {
      if (clean) localStorage.setItem("plume-forced-provider", clean);
      else localStorage.removeItem("plume-forced-provider");
    } catch {
      /* ignore */
    }
    renderEnginePickerButton(lastUsedProvider);
    if (!silent) {
      if (!clean) {
        showToast("Mode moteur : Auto (chaîne personnalisée)");
      } else {
        const meta = PROVIDER_META[clean] || { name: clean };
        showToast(
          clean === "gemini"
            ? `Moteur forcé : Gemini (${shortGeminiModel(activeModel)})`
            : `Moteur forcé : ${meta.name}`
        );
      }
    }
  }

  function closeEnginePicker() {
    if (!el.enginePickerMenu || !el.btnEnginePicker) return;
    el.enginePickerMenu.classList.add("hidden");
    el.btnEnginePicker.setAttribute("aria-expanded", "false");
  }

  function renderEnginePickerMenu() {
    if (!el.enginePickerMenu) return;
    const chainPreview = activeProviderChain
      .map((id) => (PROVIDER_META[id] ? PROVIDER_META[id].short : id))
      .join(" → ");
    const rows = [];
    rows.push('<div class="engine-picker-head">Choix du moteur d’analyse</div>');
    rows.push(`
      <button type="button" role="menuitemradio" aria-checked="${forcedProvider === ""}" class="engine-menu-item ${forcedProvider === "" ? "is-active" : ""}" data-force-provider="">
        <div class="engine-menu-item-top">
          <span>Auto (chaîne personnalisée)</span>
          <span class="engine-menu-badge ${forcedProvider === "" ? "active" : ""}">${forcedProvider === "" ? "Actif" : "Repli auto"}</span>
        </div>
        <span class="engine-menu-sub">${escapeHtml(chainPreview)}</span>
      </button>
      <div class="engine-menu-sep" role="separator"></div>
    `);

    for (const id of DEFAULT_PROVIDER_CHAIN) {
      const meta = PROVIDER_META[id];
      const st = providerStatusInfo(id, lastConfigSummary);
      const isActive = forcedProvider === id;
      const badgeClass = isActive ? "active" : st.ok ? "ok" : "";
      const badgeText = isActive
        ? "Forcé"
        : id === "grammalecte"
        ? st.ok
          ? "Local"
          : "Inactif"
        : id === "local_spell"
        ? st.ok
          ? "Natif"
          : "Inactif"
        : id === "languagetool"
        ? st.ok
          ? "Sans clé"
          : "Inactif"
        : st.ok
        ? "Prêt"
        : "Sans clé";
      rows.push(`
        <button type="button" role="menuitemradio" aria-checked="${isActive}" class="engine-menu-item ${isActive ? "is-active" : ""}" data-force-provider="${id}">
          <div class="engine-menu-item-top">
            <span>${escapeHtml(meta.name)}</span>
            <span class="engine-menu-badge ${badgeClass}">${badgeText}</span>
          </div>
          <span class="engine-menu-sub">${escapeHtml(st.text || meta.desc)}</span>
        </button>
      `);
      if (id === "gemini") {
        rows.push(
          `<div class="engine-gemini-models" role="group" aria-label="Modèles Gemini">${GEMINI_MODEL_OPTIONS.map(
            (m) =>
              `<button type="button" class="engine-model-chip ${activeModel === m.id ? "is-active" : ""}" data-force-gemini-model="${m.id}" title="Forcer Gemini avec ${m.id}">${escapeHtml(m.short)}</button>`
          ).join("")}</div>`
        );
      }
    }
    rows.push(
      '<div class="engine-menu-hint">En mode forcé, Plume n’effectue aucun repli silencieux vers un autre moteur.</div>'
    );

    el.enginePickerMenu.innerHTML = rows.join("");
    el.enginePickerMenu.querySelectorAll("[data-force-provider]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setForcedProvider(btn.dataset.forceProvider || "");
        closeEnginePicker();
      });
    });
    el.enginePickerMenu.querySelectorAll("[data-force-gemini-model]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const model = btn.dataset.forceGeminiModel;
        await applyModelChange(model);
        setForcedProvider("gemini", true);
        showToast(`Moteur forcé : Gemini (${shortGeminiModel(activeModel)})`);
        closeEnginePicker();
      });
    });
  }

  function toggleEnginePicker() {
    if (!el.enginePickerMenu || !el.btnEnginePicker) return;
    const isHidden = el.enginePickerMenu.classList.contains("hidden");
    if (isHidden) {
      renderEnginePickerMenu();
      el.enginePickerMenu.classList.remove("hidden");
      const rect = el.btnEnginePicker.getBoundingClientRect();
      const pane = el.btnEnginePicker.closest(".pane");
      const paneLeft = pane ? pane.getBoundingClientRect().left : 0;
      if (rect.right - 320 < paneLeft) {
        el.enginePickerMenu.style.left = "0";
        el.enginePickerMenu.style.right = "auto";
      } else {
        el.enginePickerMenu.style.left = "auto";
        el.enginePickerMenu.style.right = "0";
      }
      el.btnEnginePicker.setAttribute("aria-expanded", "true");
    } else {
      closeEnginePicker();
    }
  }

  function syncModelSelectors(model) {
    const candidate = String(model || "").trim() || "gemini-3.5-flash-lite";
    const known = GEMINI_MODEL_OPTIONS.some((m) => m.id === candidate);
    activeModel = known ? candidate : "gemini-3.5-flash-lite";
    if (el.cfgModel) {
      el.cfgModel.value = activeModel;
      if (!el.cfgModel.value) {
        activeModel = "gemini-3.5-flash-lite";
        el.cfgModel.value = activeModel;
      }
    }
    localStorage.setItem("plume-model", activeModel);
    renderEnginePickerButton(lastUsedProvider);
  }

  async function applyModelChange(nextModel) {
    const prevModel = activeModel;
    syncModelSelectors(nextModel);
    if (!isTauri) {
      showToast(`Modèle actif : ${activeModel}`);
      return;
    }
    try {
      const saved = await invoke("set_model", { model: activeModel });
      syncModelSelectors(saved || activeModel);
      showToast(`Modèle actif : ${activeModel}`);
    } catch (err) {
      syncModelSelectors(prevModel);
      showError(`Impossible de changer de modèle : ${err}`);
      showToast("Changement de modèle échoué");
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const HTML_ENTITY_MAP = {
    eacute: "é", Eacute: "É", egrave: "è", Egrave: "È", ecirc: "ê", Ecirc: "Ê", euml: "ë", Euml: "Ë",
    agrave: "à", Agrave: "À", acirc: "â", Acirc: "Â", auml: "ä", Auml: "Ä", aacute: "á", Aacute: "Á",
    ccedil: "ç", Ccedil: "Ç", icirc: "î", Icirc: "Î", iuml: "ï", Iuml: "Ï", iacute: "í", Iacute: "Í",
    ocirc: "ô", Ocirc: "Ô", ouml: "ö", Ouml: "Ö", oacute: "ó", Oacute: "Ó", ograve: "ò", Ograve: "Ò",
    ugrave: "ù", Ugrave: "Ù", ucirc: "û", Ucirc: "Û", uuml: "ü", Uuml: "Ü", uacute: "ú", Uacute: "Ú",
    yuml: "ÿ", Yuml: "Ÿ", oelig: "œ", OElig: "Œ", aelig: "æ", AElig: "Æ", ntilde: "ñ", Ntilde: "Ñ",
    rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»",
    nbsp: "\u00A0", thinsp: "\u202F", hellip: "…", ndash: "–", mdash: "—",
    apos: "'", quot: '"', amp: "&", deg: "°", euro: "€",
  };

  function decodeHtmlEntities(str) {
    const s = String(str ?? "");
    if (!s.includes("&")) return s;
    return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, entity) => {
      if (entity[0] === "#") {
        const code =
          entity[1] === "x" || entity[1] === "X"
            ? parseInt(entity.slice(2), 16)
            : parseInt(entity.slice(1), 10);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return m;
      }
      return Object.prototype.hasOwnProperty.call(HTML_ENTITY_MAP, entity)
        ? HTML_ENTITY_MAP[entity]
        : m;
    });
  }

  function escLex(str) {
    return escapeHtml(decodeHtmlEntities(str));
  }

  function formatShortcutDisplay(raw) {
    const isMac = /Mac|iPhone|iPad/i.test(navigator.platform);
    return (raw || "")
      .replace("CommandOrControl", isMac ? "⌘" : "Ctrl")
      .replace("Shift", isMac ? "⇧" : "Shift")
      .replace(/\+/g, isMac ? "" : "+");
  }

  function applyAppInfo(info) {
    appInfo = info;
    const year = String(info.release_date || "2026").slice(0, 4);
    el.footerVersion.textContent = `${info.name} v${info.version} · ${info.release_date}`;
    el.footerAuthor.textContent = `${info.author} · © ${year}`;
    el.aboutVersion.textContent = `v${info.version}`;
    el.aboutDate.textContent = info.release_date;
    el.aboutAuthor.textContent = info.author;
    el.settingsUpdateStatus.textContent = `Version actuelle : v${info.version} (${info.release_date})`;
  }

  function detectMarkupClient(text) {
    if (/\\(documentclass|usepackage|begin|end|section|subsection|textbf|textit|emph|cite|ref|frac)\b|\$\$[\s\S]+?\$\$/.test(text)) {
      return "latex";
    }
    if (/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/.test(text)) {
      return "html";
    }
    if (/(^```|^#{1,6}\s+|\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*)/m.test(text)) {
      return "markdown";
    }
    return "plain";
  }

  function updateInputStats() {
    const text = el.input.value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const chars = text.length;
    el.inputStats.textContent = `${words} mot${words > 1 ? "s" : ""} · ${chars} caractère${chars > 1 ? "s" : ""}`;

    const detected = el.selectMarkup.value === "auto" ? detectMarkupClient(text) : el.selectMarkup.value;
    if (text.trim() && detected !== "plain") {
      el.detectedBadge.textContent = `Balisage : ${detected.toUpperCase()}`;
      el.detectedBadge.classList.remove("hidden");
    } else {
      el.detectedBadge.classList.add("hidden");
    }
  }

  function setMode(mode) {
    currentMode = mode;
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    const meta = MODE_META[mode];
    el.btnRunLabel.textContent = meta.label;
    el.modeCaption.textContent = meta.caption;
    el.tonesGroup.classList.toggle("hidden", mode !== "reformulate");
  }

  function setResultTab(tabId) {
    document.querySelectorAll(".res-tab").forEach((btn) => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tabId}`);
    });
  }

  function setLoading(loading) {
    el.btnRun.disabled = loading;
    el.btnLocalTypo.disabled = loading;
    el.spinner.classList.toggle("hidden", !loading);
  }

  function clearBanners() {
    el.warningBanner.classList.add("hidden");
    el.errorBanner.classList.add("hidden");
    el.warningBanner.textContent = "";
    el.errorBanner.textContent = "";
  }

  function renderStyleTextWithHighlights(text, styleFigures = []) {
    const raw = String(text || "");
    const figures = Array.isArray(styleFigures) ? styleFigures : [];
    const spans = [];

    if (figures.length > 0) {
      const lower = raw.toLowerCase();
      for (let idx = 0; idx < figures.length; idx += 1) {
        const fig = figures[idx];
        const excerpt = String(fig?.excerpt || "").trim();
        if (excerpt.length < 2) continue;
        let pos = raw.indexOf(excerpt);
        if (pos === -1) {
          pos = lower.indexOf(excerpt.toLowerCase());
        }
        if (pos === -1) continue;
        const end = pos + excerpt.length;
        const overlaps = spans.some((s) => pos < s.end && end > s.start);
        if (!overlaps) {
          spans.push({ start: pos, end, idx, fig });
        }
      }
      spans.sort((a, b) => a.start - b.start);
    }

    const highlightNotes = (segment) =>
      escapeHtml(segment).replace(
        /\(([^()\n]{3,160})\)/g,
        '<span class="style-note-inline">($1)</span>'
      );

    if (spans.length === 0) {
      return highlightNotes(raw);
    }

    let out = "";
    let cursor = 0;
    for (const sp of spans) {
      if (sp.start > cursor) {
        out += highlightNotes(raw.slice(cursor, sp.start));
      }
      const familyCls = figureFamilyCssClass(sp.fig.family || sp.fig.id);
      const figName = escapeHtml(sp.fig.name || "Figure de style");
      const figFamily = escapeHtml(sp.fig.family || "Figure de style");
      out +=
        `<span class="fig-inline-mark ${escapeHtml(familyCls)}">${escapeHtml(raw.slice(sp.start, sp.end))}</span>` +
        `<button type="button" class="fig-inline-badge ${escapeHtml(familyCls)}" data-open-inline-figure="${sp.idx}" title="${figName} (${figFamily}) — cliquer pour voir la fiche">${figName}</button>`;
      cursor = sp.end;
    }
    if (cursor < raw.length) {
      out += highlightNotes(raw.slice(cursor));
    }
    return out;
  }

  const traceUI = {
    main: {
      wrap: document.getElementById("main-trace-wrap"),
      btn: document.getElementById("main-trace-btn"),
      text: document.getElementById("main-trace-text"),
      details: document.getElementById("main-trace-details"),
    },
    lexicon: {
      wrap: document.getElementById("lexicon-trace-wrap"),
      btn: document.getElementById("lexicon-trace-btn"),
      text: document.getElementById("lexicon-trace-text"),
      details: document.getElementById("lexicon-trace-details"),
    },
    forgotten: {
      wrap: document.getElementById("forgotten-trace-wrap"),
      btn: document.getElementById("forgotten-trace-btn"),
      text: document.getElementById("forgotten-trace-text"),
      details: document.getElementById("forgotten-trace-details"),
    },
  };

  function formatDurationMs(ms) {
    const n = Number(ms) || 0;
    if (n <= 0) return "";
    if (n < 1000) return `${n} ms`;
    return `${(n / 1000).toFixed(1).replace(".", ",")} s`;
  }

  function renderProviderTrace(scope, attempts, fallbackLabel = "") {
    const ui = traceUI[scope];
    if (!ui || !ui.wrap) return;
    const list = Array.isArray(attempts) ? attempts : [];
    if (!list.length && !fallbackLabel) {
      hideProviderTrace(scope);
      return;
    }

    const isRunning = list.some((a) => a.status === "trying");
    const last = list[list.length - 1];
    const hasOk = list.some((a) => a.status === "ok");
    const okEntry = list.find((a) => a.status === "ok");
    const usedFallback =
      (okEntry &&
        (okEntry.tier === "secours 1" ||
          okEntry.tier === "secours 2" ||
          okEntry.tier === "secours Gemini")) ||
      list.some((a) => a.status === "timeout" || a.status === "error");

    ui.wrap.classList.remove("hidden", "is-running", "is-ok", "is-fallback", "is-error");
    if (isRunning) ui.wrap.classList.add("is-running");
    else if (hasOk && usedFallback) ui.wrap.classList.add("is-fallback");
    else if (hasOk) ui.wrap.classList.add("is-ok");
    else if (list.length) ui.wrap.classList.add("is-error");
    else ui.wrap.classList.add("is-ok");

    if (!list.length) {
      ui.text.textContent = fallbackLabel;
      ui.details.innerHTML = "";
      ui.details.classList.add("hidden");
      ui.btn.setAttribute("aria-expanded", "false");
      return;
    }

    const totalMs = list.reduce((acc, a) => acc + (Number(a.elapsed_ms) || 0), 0);
    const segments = list.map((a) => {
      const name = a.provider || "IA";
      const model = a.model ? ` · ${a.model}` : "";
      if (a.status === "trying") return `${name}${model}…`;
      if (a.status === "ok") return `${name}${model} ✓`;
      if (a.status === "timeout") {
        const why = a.detail || "timeout";
        return `${name} (${why})`;
      }
      const why = a.detail || (a.code ? `HTTP ${a.code}` : "échec");
      return `${name} (${why})`;
    });
    const suffix = !isRunning && totalMs > 0 ? ` · ${formatDurationMs(totalMs)}` : "";
    const statusHint =
      okEntry && okEntry.tier === "secours 1"
        ? " [secours 1]"
        : okEntry && okEntry.tier === "secours 2"
        ? " [secours 2]"
        : okEntry && okEntry.tier === "secours Gemini"
        ? " [secours Gemini]"
        : "";
    ui.text.textContent = `${segments.join(" → ")}${statusHint}${suffix}`;
    ui.btn.title = last && last.status === "trying"
      ? `Interrogation de ${last.provider} (${last.model}) en cours…`
      : "Cliquer pour afficher ou masquer le détail des tentatives et durées";

    ui.details.innerHTML = list
      .map((a, idx) => {
        const stClass =
          a.status === "ok"
            ? "st-ok"
            : a.status === "trying"
            ? "st-trying"
            : a.status === "timeout"
            ? "st-timeout"
            : "st-error";
        const stLabel =
          a.status === "ok"
            ? "OK"
            : a.status === "trying"
            ? "en cours…"
            : a.detail || (a.status === "timeout" ? "timeout" : "erreur");
        const dur = a.elapsed_ms > 0 ? formatDurationMs(a.elapsed_ms) : "—";
        const tierHtml = a.tier ? `<span class="trace-tier">${escapeHtml(a.tier)}</span>` : "";
        return `
          <div class="trace-row">
            <span class="trace-row-idx">#${idx + 1}</span>
            <span class="trace-row-prov">${escapeHtml(a.provider || "IA")} ${tierHtml}</span>
            <span class="trace-row-model">${escapeHtml(a.model || "")}</span>
            <span class="trace-row-status ${stClass}">${escapeHtml(stLabel)}</span>
            <span class="trace-row-dur">${escapeHtml(dur)}</span>
          </div>`;
      })
      .join("");
  }

  function hideProviderTrace(scope) {
    const ui = traceUI[scope];
    if (!ui || !ui.wrap) return;
    ui.wrap.classList.add("hidden");
    ui.wrap.classList.remove("is-running", "is-ok", "is-fallback", "is-error");
    ui.text.textContent = "";
    ui.details.innerHTML = "";
    ui.details.classList.add("hidden");
    ui.btn.setAttribute("aria-expanded", "false");
  }

  Object.values(traceUI).forEach((ui) => {
    if (!ui.btn || !ui.details) return;
    ui.btn.addEventListener("click", () => {
      if (!ui.details.innerHTML.trim()) return;
      const opening = ui.details.classList.contains("hidden");
      ui.details.classList.toggle("hidden", !opening);
      ui.btn.setAttribute("aria-expanded", String(opening));
    });
  });

  function renderResponse(resp) {
    lastResponse = resp;
    clearBanners();

    if (resp.warnings && resp.warnings.length > 0) {
      el.warningBanner.textContent = resp.warnings.join(" ");
      el.warningBanner.classList.remove("hidden");
    }

    const provider = resp.provider || "";
    lastUsedProvider = provider;
    renderProviderTrace("main", resp.attempts, provider);
    renderEnginePickerButton(provider);

    el.outputEmpty.classList.add("hidden");
    el.outputText.classList.remove("hidden");

    const styleFigures = Array.isArray(resp.style_figures) ? resp.style_figures : [];

    if (resp.mode === "style_check") {
      el.outputText.innerHTML = renderStyleTextWithHighlights(resp.result_text, styleFigures);
      el.outputText.querySelectorAll("[data-open-inline-figure]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = styleFigures[Number(btn.dataset.openInlineFigure)];
          if (item) openFigures(item.id, item);
        });
      });
    } else {
      el.outputText.textContent = resp.result_text;
    }

    // Diff avec infobulles (« Pourquoi cette correction ? »)
    const changes = resp.changes || [];
    const findDiffReason = (seg) => {
      const token = String(seg.text || "").trim().toLowerCase();
      if (!token) return null;
      return changes.find((c) => {
        const orig = String(c.original || "").trim().toLowerCase();
        const corr = String(c.corrected || "").trim().toLowerCase();
        if (seg.kind === "delete") {
          return orig && (orig === token || orig.includes(token) || token.includes(orig));
        }
        return corr && (corr === token || corr.includes(token) || token.includes(corr));
      });
    };

    el.diffView.innerHTML = (resp.diff || [])
      .map((seg) => {
        const txt = escapeHtml(seg.text);
        if (seg.kind === "delete" || seg.kind === "insert") {
          const match = findDiffReason(seg);
          const cls = seg.kind === "delete" ? "diff-del" : "diff-ins";
          if (match && match.reason) {
            const catLabel = CATEGORY_LABELS[match.category] || match.category || "Correction";
            const tip = `${catLabel} : ${match.reason}`;
            return `<span class="${cls}" data-reason="1" title="${escapeHtml(tip)}">${txt}</span>`;
          }
          return `<span class="${cls}">${txt}</span>`;
        }
        return txt;
      })
      .join("");

    // Suggestions subtiles de vocabulaire (en marge, opt-in)
    const vocabList = Array.isArray(resp.vocab_suggestions) ? resp.vocab_suggestions : [];
    if (el.vocabSuggestionsBar) {
      if (vocabList.length > 0 && resp.mode !== "reformulate") {
        el.vocabSuggestionsBar.innerHTML =
          `<span class="vocab-suggestions-label">Suggestions de vocabulaire :</span>` +
          vocabList
            .map(
              (v) =>
                `<div class="vocab-suggestion-row">` +
                `<span>Et si vous utilisiez</span> ` +
                `<span class="vocab-suggestion-word">${escapeHtml(v.suggestion)}</span> ` +
                `<span>à la place de « ${escapeHtml(v.original)} » ?</span>` +
                (v.reason ? ` <span class="vocab-suggestion-reason">— ${escapeHtml(v.reason)}</span>` : "") +
                `</div>`
            )
            .join("");
        el.vocabSuggestionsBar.classList.remove("hidden");
      } else {
        el.vocabSuggestionsBar.classList.add("hidden");
        el.vocabSuggestionsBar.innerHTML = "";
      }
    }

    // Carnet local de fautes récurrentes
    if (resp.mode !== "reformulate" && changes.length > 0) {
      recordMistakeNotebook(changes);
    }

    // Detected figures of style (Style & lourdeurs)
    if (el.styleFiguresBar) {
      if (resp.mode === "style_check" && styleFigures.length > 0) {
        el.styleFiguresBar.innerHTML =
          `<span class="style-figures-label">Figures de style détectées (${styleFigures.length}) :</span>` +
          styleFigures
            .map(
              (fig, idx) =>
                `<button type="button" class="fig-detected-pill" data-open-figure="${idx}" title="Cliquer pour ouvrir la fiche « ${escapeHtml(fig.name)} »">${escapeHtml(fig.name)}</button>`
            )
            .join("");
        el.styleFiguresBar.classList.remove("hidden");
        el.styleFiguresBar.querySelectorAll("[data-open-figure]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const item = styleFigures[Number(btn.dataset.openFigure)];
            if (item) openFigures(item.id, item);
          });
        });
      } else {
        el.styleFiguresBar.classList.add("hidden");
        el.styleFiguresBar.innerHTML = "";
      }
    }

    // Changes & detected figures
    el.changesCount.textContent = String(changes.length + styleFigures.length);
    if (changes.length === 0 && styleFigures.length === 0) {
      el.changesList.innerHTML =
        '<div class="empty-state"><p class="empty-title">Aucune anomalie détectée</p><p class="empty-desc">Le texte semble propre pour ce mode.</p></div>';
    } else {
      const changeCards = changes
        .map((c) => {
          const label = CATEGORY_LABELS[c.category] || c.category;
          const badgeClass =
            c.category === "typographie" || c.category === "ponctuation"
              ? "cat-badge ok"
              : ["repetition", "phrase_longue", "voix_passive", "lourdeur"].includes(c.category)
              ? "cat-badge warn"
              : "cat-badge";
          const reflex = matchReflexCard(c);
          const showBescherelle = c.category === "conjugaison" || c.category === "grammaire";
          const bescherelleUrl =
            c.category === "conjugaison"
              ? `https://bescherelle.com/conjugueur/`
              : `https://bescherelle.com/`;
          return `
            <article class="item-card">
              <div class="item-head">
                <span class="${badgeClass}">${escapeHtml(label)}</span>
              </div>
              <div class="item-diff">
                <span class="diff-del">${escapeHtml(c.original)}</span>
                <span aria-hidden="true">→</span>
                <span class="diff-ins">${escapeHtml(c.corrected)}</span>
              </div>
              <p class="item-reason">${escapeHtml(c.reason)}</p>
              ${c.tip ? `<p class="item-tip"><strong>Astuce :</strong> ${escapeHtml(c.tip)}</p>` : ""}
              ${
                reflex || showBescherelle
                  ? `<div class="item-links">
                      ${reflex ? `<button type="button" class="ghost-btn" data-open-reflex="${escapeHtml(reflex.id)}" style="padding:2px 7px;font-size:11px;">Fiche réflexe : ${escapeHtml(reflex.title)}</button>` : ""}
                      ${showBescherelle ? `<a href="${bescherelleUrl}" class="bescherelle-link" data-external-url="${bescherelleUrl}">Bescherelle ↗</a>` : ""}
                    </div>`
                  : ""
              }
            </article>
          `;
        })
        .join("");

      const figureCards = styleFigures
        .map(
          (fig, idx) => `
            <article class="item-card fig-section-card" data-open-figure-card="${idx}" role="button" tabindex="0" title="Cliquer pour ouvrir la fiche complète">
              <div class="item-head">
                <span class="fig-family-badge ${escapeHtml(figureFamilyCssClass(fig.family || fig.id))}">${escapeHtml(fig.family || "Figure de style")}</span>
                <span class="stats-text">Voir la fiche →</span>
              </div>
              <div class="item-diff">
                <strong>${escapeHtml(fig.name)}</strong>
                <span class="item-reason">— « ${escapeHtml(fig.excerpt)} »</span>
              </div>
              <p class="item-reason"><strong>Effet visé :</strong> ${escapeHtml(fig.effect || "")}</p>
            </article>
          `
        )
        .join("");

      el.changesList.innerHTML = figureCards + changeCards;
      el.changesList.querySelectorAll("[data-open-reflex]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          openNotebook("reflex", btn.dataset.openReflex || "");
        });
      });
      el.changesList.querySelectorAll("[data-open-figure-card]").forEach((card) => {
        const trigger = () => {
          const item = styleFigures[Number(card.dataset.openFigureCard)];
          if (item) openFigures(item.id, item);
        };
        card.addEventListener("click", trigger);
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            trigger();
          }
        });
      });
    }

    // Reformulations
    const reforms = resp.reformulations || [];
    el.reformsCount.textContent = String(reforms.length);
    if (reforms.length === 0) {
      el.reformsList.innerHTML =
        '<div class="empty-state"><p class="empty-title">Aucune reformulation</p><p class="empty-desc">Passez en mode « Reformuler » pour comparer les 6 tons.</p></div>';
    } else {
      el.reformsList.innerHTML = reforms
        .map(
          (r, idx) => `
          <article class="item-card">
            <div class="item-head">
              <span class="cat-badge ok">${escapeHtml(r.label)}</span>
              <span class="stats-text">${escapeHtml(r.summary || "")}</span>
            </div>
            <p class="reform-text">${escapeHtml(r.text)}</p>
            <div class="reform-actions">
              <button class="ghost-btn" data-copy-reform="${idx}">Copier</button>
              <button class="ghost-btn" data-use-reform="${idx}">Utiliser comme résultat</button>
            </div>
          </article>
        `
        )
        .join("");

      el.reformsList.querySelectorAll("[data-copy-reform]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = reforms[Number(btn.dataset.copyReform)];
          copyText(item.text);
        });
      });
      el.reformsList.querySelectorAll("[data-use-reform]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = reforms[Number(btn.dataset.useReform)];
          lastResponse.result_text = item.text;
          el.outputText.textContent = item.text;
          setResultTab("output");
          showToast(`Version « ${item.label} » sélectionnée`);
        });
      });
    }

    el.btnCopy.disabled = false;
    el.btnReplace.disabled = false;
    el.resultStats.textContent = `${changes.length} modification${changes.length > 1 ? "s" : ""}${
      reforms.length ? ` · ${reforms.length} reformulation${reforms.length > 1 ? "s" : ""}` : ""
    }`;

    if (resp.mode === "reformulate" && reforms.length > 0) {
      setResultTab("reformulations");
    } else if (resp.mode === "strict" && changes.length > 0) {
      setResultTab("diff");
    } else {
      setResultTab("output");
    }
  }

  function showError(msg) {
    el.errorBanner.textContent = msg;
    el.errorBanner.classList.remove("hidden");
  }

  function selectedTones() {
    return Array.from(el.tonesGroup.querySelectorAll('input[type="checkbox"]:checked')).map(
      (i) => i.value
    );
  }

  // Fallback local typography in browser preview mode (mirrors crates/plume-core/src/typography.rs)
  function localTypographyFallback(text) {
    const changes = [];
    const NBSP = "\u00A0";
    const NNBSP = "\u202F";
    const protectedRe = /(```[\s\S]*?```|`[^`\n]+`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>|https?:\/\/\S+)/g;

    const fixChunk = (chunk) => {
      let out = chunk;
      out = out.replace(/"([^"\n]{1,200})"/g, (m, inner) => {
        const repl = `«${NBSP}${inner.trim()}${NBSP}»`;
        changes.push({ original: m, corrected: repl, category: "typographie", reason: "Guillemets français avec espaces insécables" });
        return repl;
      });
      out = out.replace(/([^\s\u00A0\u202F;!?]) ?([;!?])/g, (m, a, b) => {
        const repl = `${a}${NNBSP}${b}`;
        changes.push({ original: m, corrected: repl, category: "typographie", reason: "Espace fine insécable avant ponctuation haute" });
        return repl;
      });
      out = out.replace(/([^\s\d\u00A0\u202F:]) ?(:)(?=\s|$)/g, (m, a, b) => {
        const repl = `${a}${NBSP}${b}`;
        changes.push({ original: m, corrected: repl, category: "typographie", reason: "Espace insécable avant les deux-points" });
        return repl;
      });
      out = out.replace(/,([A-Za-zÀ-ÿ])/g, (m, a) => {
        const repl = `, ${a}`;
        changes.push({ original: m, corrected: repl, category: "ponctuation", reason: "Espace manquante après une virgule" });
        return repl;
      });
      return out;
    };

    let out = "";
    let lastIdx = 0;
    for (const match of text.matchAll(protectedRe)) {
      out += fixChunk(text.slice(lastIdx, match.index));
      out += match[0];
      lastIdx = match.index + match[0].length;
    }
    out += fixChunk(text.slice(lastIdx));

    return {
      mode: "strict",
      detected_markup: detectMarkupClient(text),
      original_text: text,
      result_text: out,
      changes,
      reformulations: [],
      diff: simpleDiff(text, out),
      warnings: [],
      provider: "local:typographie",
      attempts: [
        {
          provider: "Local",
          model: "typographie",
          tier: "local",
          attempt: 1,
          status: "ok",
          code: null,
          elapsed_ms: 0,
          detail: "OK (hors-ligne)",
        },
      ],
    };
  }

  function simpleDiff(a, b) {
    if (a === b) return [{ kind: "equal", text: a }];
    const aw = a.split(/(\s+)/);
    const bw = b.split(/(\s+)/);
    const n = aw.length;
    const m = bw.length;
    const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] =
          aw[i] === bw[j]
            ? dp[i + 1][j + 1] + 1
            : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const res = [];
    const push = (kind, text) => {
      if (!text) return;
      if (res.length && res[res.length - 1].kind === kind) {
        res[res.length - 1].text += text;
      } else {
        res.push({ kind, text });
      }
    };
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (aw[i] === bw[j]) {
        push("equal", aw[i]);
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        push("delete", aw[i]);
        i++;
      } else {
        push("insert", bw[j]);
        j++;
      }
    }
    while (i < n) push("delete", aw[i++]);
    while (j < m) push("insert", bw[j++]);
    return res;
  }

  async function runLocalTypography() {
    const text = el.input.value;
    if (!text.trim()) {
      showError("Saisissez ou collez d’abord un texte à vérifier.");
      return;
    }
    saveInputHistory(text, "typo");
    clearBanners();
    setLoading(true);
    try {
      let resp;
      if (isTauri) {
        resp = await invoke("check_local_typography", {
          text,
          markup: el.selectMarkup.value,
        });
      } else if (isWebMode) {
        const webResp = await fetch("/api/web/typography", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            mode: "strict",
            markup: el.selectMarkup.value,
            preserve_markup: el.preserveMarkup.checked,
          }),
        });
        if (!webResp.ok) {
          throw new Error("Erreur typographie locale.");
        }
        resp = await webResp.json();
      } else {
        resp = localTypographyFallback(text);
      }
      renderResponse(resp);
    } catch (err) {
      showError(String(err));
    } finally {
      setLoading(false);
    }
  }

  function initialTryingEntry() {
    const first = forcedProvider || activeProviderChain[0] || "gemini";
    const tier = forcedProvider ? "forcé" : "principal";
    if (first === "groq") {
      return {
        provider: "Groq",
        model: (el.cfgGroqModel && el.cfgGroqModel.value.trim()) || "openai/gpt-oss-120b",
        tier,
        attempt: 1,
        status: "trying",
        code: null,
        elapsed_ms: 0,
        detail: "",
      };
    }
    if (first === "languagetool") {
      return {
        provider: "LanguageTool",
        model: "v2/check",
        tier,
        attempt: 1,
        status: "trying",
        code: null,
        elapsed_ms: 0,
        detail: "",
      };
    }
    if (first === "grammalecte") {
      return {
        provider: "Grammalecte",
        model: "local",
        tier,
        attempt: 1,
        status: "trying",
        code: null,
        elapsed_ms: 0,
        detail: "",
      };
    }
    if (first === "mistral") {
      return {
        provider: "Mistral AI",
        model: (el.cfgMistralModel && el.cfgMistralModel.value.trim()) || "mistral-small-latest",
        tier,
        attempt: 1,
        status: "trying",
        code: null,
        elapsed_ms: 0,
        detail: "",
      };
    }
    return {
      provider: "Gemini",
      model: activeModel,
      tier,
      attempt: 1,
      status: "trying",
      code: null,
      elapsed_ms: 0,
      detail: "",
    };
  }

  async function runGemini() {
    const text = el.input.value;
    if (!text.trim()) {
      showError("Saisissez ou collez d’abord un texte à corriger.");
      return;
    }
    saveInputHistory(text, currentMode);
    clearBanners();
    setLoading(true);
    renderProviderTrace("main", [initialTryingEntry()]);
    try {
      const request = {
        text,
        mode: currentMode,
        markup: el.selectMarkup.value,
        preserve_markup: el.preserveMarkup.checked,
        tones: selectedTones(),
        model: activeModel,
        forced_provider: forcedProvider || null,
        vocab_suggestions: Boolean(el.chkVocabSuggestions && el.chkVocabSuggestions.checked),
      };
      if (isTauri) {
        const resp = await invoke("process_text", { request });
        renderResponse(resp);
      } else if (isWebMode) {
        const webResp = await fetch("/api/web/process", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            credentials: buildWebCredentials(),
            request,
          }),
        });
        if (!webResp.ok) {
          const data = await webResp.json().catch(() => ({}));
          throw new Error(
            data.error ||
              "Aucun moteur disponible : ajoutez votre clé Gemini, Groq ou Mistral AI dans Réglages."
          );
        }
        renderResponse(await webResp.json());
      } else {
        const resp = await runDirectPwaProcess(request);
        renderResponse(resp);
      }
    } catch (err) {
      showError(err && err.message ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function runDirectPwaProcess(request) {
    const ws = loadWebSettings();
    const chain = request.forced_provider
      ? [request.forced_provider]
      : normalizeProviderChain(ws.providerChain || activeProviderChain);
    const errors = [];
    const attempts = [];

    const modeInstr =
      request.mode === "style_check"
        ? "Tu es un relecteur français exigeant. Signale les répétitions, phrases longues, voix passive et lourdeurs sans réécrire le texte, et repère les figures de style. Réponds en JSON : {result_text, changes:[{original,corrected,category,reason}], style_figures:[{id,name,family,excerpt,procedure,effect,heaviness_note}]}."
        : request.mode === "reformulate"
        ? `Tu es un rédacteur français. Propose des reformulations pour les tons demandés (${(request.tones || ["clear"]).join(", ")}). Réponds en JSON : {result_text, changes:[], reformulations:[{tone,label,text,summary}]}.`
        : "Corrige uniquement l'orthographe, la grammaire, la conjugaison et la typographie française (espaces insécables, guillemets « ») sans reformuler ni changer le registre. Réponds en JSON : {result_text, changes:[{original,corrected,category,reason}]}.";

    const markupRule = request.preserve_markup
      ? " Préserve strictement tout balisage Markdown, LaTeX, HTML, blocs de code, URL et e-mails."
      : "";
    const vocabRule = request.vocab_suggestions
      ? " Ajoute au plus 2 suggestions lexicales subtiles dans vocab_suggestions:[{original,suggestion,reason}] sans modifier result_text."
      : "";
    const systemPrompt = `${modeInstr}${markupRule}${vocabRule} Réponds exclusivement en JSON valide.`;
    const userPrompt = `Texte à traiter :\n<<<\n${request.text}\n>>>`;

    const buildDiff = (orig, res) => {
      if (orig === res) return [{ kind: "equal", text: res }];
      return [
        { kind: "delete", text: orig },
        { kind: "insert", text: res },
      ];
    };

    for (const id of chain) {
      if (id === "grammalecte" || id === "local_spell") continue;
      if (id === "languagetool") {
        if (ws.languagetoolEnabled === false || request.mode === "reformulate") continue;
        const started = performance.now();
        try {
          const ltUrl = (ws.languagetoolUrl || "").trim() || "https://api.languagetool.org/v2/check";
          const body = new URLSearchParams({ text: request.text, language: "fr" });
          const r = await fetch(ltUrl, { method: "POST", body });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = await r.json();
          const matches = (data.matches || []).slice().sort((a, b) => b.offset - a.offset);
          let out = request.text;
          const changes = [];
          for (const m of matches) {
            const repl = m.replacements && m.replacements[0] ? m.replacements[0].value : "";
            const orig = out.slice(m.offset, m.offset + m.length);
            if (request.mode === "strict" && repl && repl !== orig) {
              out = out.slice(0, m.offset) + repl + out.slice(m.offset + m.length);
              changes.unshift({ original: orig, corrected: repl, category: "grammaire", reason: m.message || "LanguageTool" });
            } else if (request.mode === "style_check" && (repl || m.message)) {
              const note = ` (suggestion : ${repl || m.message})`;
              out = out.slice(0, m.offset + m.length) + note + out.slice(m.offset + m.length);
              changes.unshift({ original: orig, corrected: repl || m.message, category: "lourdeur", reason: m.message || "LanguageTool" });
            }
          }
          attempts.push({ provider: "LanguageTool", model: "v2/check", tier: "web", attempt: 1, status: "ok", elapsed_ms: Math.round(performance.now() - started), detail: "OK" });
          return {
            mode: request.mode,
            detected_markup: request.markup || "plain",
            original_text: request.text,
            result_text: out,
            changes,
            reformulations: [],
            style_figures: [],
            vocab_suggestions: [],
            diff: buildDiff(request.text, out),
            warnings: [],
            provider: "languagetool:v2",
            attempts,
          };
        } catch (err) {
          errors.push(`LanguageTool: ${err.message || err}`);
          continue;
        }
      }

      if (id === "gemini" && ws.geminiApiKey) {
        const started = performance.now();
        const model = request.model || ws.model || "gemini-3.5-flash-lite";
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": ws.geminiApiKey },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.0 },
            }),
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data?.error?.message || `HTTP ${r.status}`);
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
          const payload = JSON.parse(rawText);
          const resultText = payload.result_text || request.text;
          attempts.push({ provider: "Gemini", model, tier: "web", attempt: 1, status: "ok", elapsed_ms: Math.round(performance.now() - started), detail: "OK" });
          return {
            mode: request.mode,
            detected_markup: request.markup || "plain",
            original_text: request.text,
            result_text: resultText,
            changes: payload.changes || [],
            reformulations: payload.reformulations || [],
            style_figures: payload.style_figures || [],
            vocab_suggestions: payload.vocab_suggestions || [],
            diff: buildDiff(request.text, resultText),
            warnings: [],
            provider: `gemini:${model}`,
            attempts,
          };
        } catch (err) {
          errors.push(`Gemini: ${err.message || err}`);
          continue;
        }
      }

      if ((id === "groq" && ws.groqApiKey) || (id === "mistral" && ws.mistralApiKey)) {
        const isGroq = id === "groq";
        const key = isGroq ? ws.groqApiKey : ws.mistralApiKey;
        const model = isGroq ? ws.groqModel || "openai/gpt-oss-120b" : ws.mistralModel || "mistral-small-latest";
        const endpoint = isGroq ? "https://api.groq.com/openai/v1/chat/completions" : "https://api.mistral.ai/v1/chat/completions";
        const started = performance.now();
        try {
          const r = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
            body: JSON.stringify({
              model,
              temperature: 0.0,
              response_format: { type: "json_object" },
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
            }),
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data?.error?.message || `HTTP ${r.status}`);
          const rawText = data?.choices?.[0]?.message?.content || "{}";
          const payload = JSON.parse(rawText);
          const resultText = payload.result_text || request.text;
          attempts.push({ provider: isGroq ? "Groq" : "Mistral AI", model, tier: "web", attempt: 1, status: "ok", elapsed_ms: Math.round(performance.now() - started), detail: "OK" });
          return {
            mode: request.mode,
            detected_markup: request.markup || "plain",
            original_text: request.text,
            result_text: resultText,
            changes: payload.changes || [],
            reformulations: payload.reformulations || [],
            style_figures: payload.style_figures || [],
            vocab_suggestions: payload.vocab_suggestions || [],
            diff: buildDiff(request.text, resultText),
            warnings: [],
            provider: `${id}:${model}`,
            attempts,
          };
        } catch (err) {
          errors.push(`${id}: ${err.message || err}`);
          continue;
        }
      }
    }

    throw new Error(
      errors.length > 0
        ? errors.join(" | ")
        : "Ajoutez une clé API (Gemini, Groq ou Mistral) dans Réglages, ou activez LanguageTool."
    );
  }

  async function copyText(text) {
    try {
      if (isTauri) {
        await invoke("write_clipboard_text", { text });
      } else {
        await navigator.clipboard.writeText(text);
      }
      showToast("Copié dans le presse-papiers");
    } catch {
      showToast("Copie impossible");
    }
  }

  async function replaceSelection() {
    if (!lastResponse) return;
    if (isTauri) {
      try {
        await invoke("replace_selection_with_text", { text: lastResponse.result_text });
        showToast("Sélection remplacée");
      } catch (err) {
        showError(String(err));
      }
    } else {
      await copyText(lastResponse.result_text);
    }
  }

  function showUpdateAvailable(info) {
    pendingUpdateUrl = info.download_url || info.release_url;
    el.updateBannerText.textContent = info.message || `Nouvelle version disponible : v${info.latest_version}`;
    el.updateBanner.classList.remove("hidden");
    el.settingsUpdateStatus.textContent = info.message;
    el.helpUpdateStatus.textContent = info.message;
    el.btnHelpDownloadUpdate.classList.remove("hidden");
  }

  async function performUpdateCheck(manual = true) {
    el.helpUpdateStatus.textContent = "Vérification en cours…";
    el.settingsUpdateStatus.textContent = "Vérification en cours…";
    try {
      let info;
      if (isTauri) {
        info = await invoke("check_update");
      } else {
        const resp = await fetch("https://api.github.com/repos/philippebaque/Plume/releases/latest");
        if (resp.status === 404) {
          info = {
            current_version: appInfo.version,
            update_available: false,
            release_url: "https://github.com/philippebaque/Plume/releases",
            message: `Vous utilisez v${appInfo.version} (aucune publication plus récente détectée sur GitHub).`,
          };
        } else if (!resp.ok) {
          throw new Error(`Réponse GitHub (${resp.status}).`);
        } else {
          const rel = await resp.json();
          const latest = String(rel.tag_name || "").replace(/^v/i, "");
          const newer = compareSemver(appInfo.version, latest) > 0;
          info = {
            current_version: appInfo.version,
            latest_version: latest,
            download_url: rel.html_url,
            release_url: rel.html_url,
            update_available: newer,
            message: newer
              ? `Nouvelle version disponible : v${latest} (vous utilisez v${appInfo.version}).`
              : `Plume est à jour (v${appInfo.version}).`,
          };
        }
      }

      if (info.update_available) {
        showUpdateAvailable(info);
      } else {
        el.settingsUpdateStatus.textContent = info.message;
        el.helpUpdateStatus.textContent = info.message;
        el.btnHelpDownloadUpdate.classList.add("hidden");
        if (manual) showToast(info.message);
      }
    } catch (err) {
      const msg = `Vérification impossible : ${err?.message || err}`;
      el.settingsUpdateStatus.textContent = msg;
      el.helpUpdateStatus.textContent = msg;
      if (manual) showToast("Impossible de contacter GitHub");
    }
  }

  function compareSemver(cur, cand) {
    const parse = (s) => s.replace(/^v/i, "").split(/[-+]/)[0].split(".").map((x) => parseInt(x, 10) || 0);
    const a = parse(cur);
    const b = parse(cand);
    for (let i = 0; i < 3; i++) {
      if ((b[i] || 0) !== (a[i] || 0)) return (b[i] || 0) - (a[i] || 0);
    }
    return 0;
  }

  async function triggerDownloadAndQuit() {
    const url = pendingUpdateUrl || "https://github.com/philippebaque/Plume/releases";
    if (isTauri) {
      if (el.btnDownloadUpdate) el.btnDownloadUpdate.disabled = true;
      if (el.btnHelpDownloadUpdate) el.btnHelpDownloadUpdate.disabled = true;
      showToast("Téléchargement de la mise à jour en cours…");
      try {
        await invoke("download_update_and_quit", { url });
      } catch (err) {
        if (el.btnDownloadUpdate) el.btnDownloadUpdate.disabled = false;
        if (el.btnHelpDownloadUpdate) el.btnHelpDownloadUpdate.disabled = false;
        showError(String(err));
      }
    } else {
      window.open(url, "_blank", "noopener");
      showToast("Page de téléchargement ouverte");
    }
  }

  function normalizeProviderChain(raw) {
    const out = [];
    if (Array.isArray(raw)) {
      for (const id of raw) {
        if (DEFAULT_PROVIDER_CHAIN.includes(id) && !out.includes(id)) {
          out.push(id);
        }
      }
    }
    for (const id of DEFAULT_PROVIDER_CHAIN) {
      if (!out.includes(id)) out.push(id);
    }
    return out;
  }

  function providerStatusInfo(id, cfg) {
    if (id === "languagetool") {
      const enabled = cfg ? cfg.languagetool_enabled !== false : el.cfgLtEnabled ? el.cfgLtEnabled.checked : true;
      return enabled
        ? { text: "Actif (gratuit, sans clé)", ok: true }
        : { text: "Désactivé", ok: false };
    }
    if (id === "grammalecte") {
      const enabled = cfg
        ? cfg.grammalecte_enabled !== false
        : el.cfgGrammalecteEnabled
        ? el.cfgGrammalecteEnabled.checked
        : !isWebMode;
      return enabled
        ? { text: "Local / hors-ligne (sans clé)", ok: true }
        : { text: isWebMode ? "Désactivé (desktop / serveur local)" : "Désactivé", ok: false };
    }
    if (id === "local_spell") {
      const enabled = cfg
        ? cfg.local_spell_enabled !== false
        : el.cfgLocalSpellEnabled
        ? el.cfgLocalSpellEnabled.checked
        : true;
      return enabled
        ? { text: "Dictionnaire français Rust intégré", ok: true }
        : { text: "Désactivé", ok: false };
    }
    if (!cfg) return { text: PROVIDER_META[id]?.desc || "", ok: false };
    if (id === "gemini") {
      return cfg.has_api_key
        ? { text: "Clé active · gratuit", ok: true }
        : { text: "Clé manquante · textes longs", ok: false };
    }
    if (id === "groq") {
      return cfg.has_groq_key
        ? { text: "Clé active · gratuit, rapide", ok: true }
        : { text: "Clé manquante · gratuit, rapide", ok: false };
    }
    return cfg.has_mistral_key
      ? { text: "Clé active · meilleur en français", ok: true }
      : { text: "Clé absente · payant, meilleur en FR", ok: false };
  }

  function renderProviderChainEditor() {
    if (!el.cfgProviderChainList) return;
    el.cfgProviderChainList.innerHTML = activeProviderChain
      .map((id, idx) => {
        const meta = PROVIDER_META[id] || { name: id, desc: "" };
        const st = providerStatusInfo(id, lastConfigSummary);
        return `
          <div class="chain-item" role="listitem" data-provider-id="${escapeHtml(id)}">
            <span class="chain-rank">${idx + 1}</span>
            <div class="chain-info">
              <span class="chain-name">${escapeHtml(meta.name)}</span>
              <span class="chain-sub ${st.ok ? "is-ok" : ""}">${escapeHtml(st.text)}</span>
            </div>
            <div class="chain-controls">
              <button type="button" class="chain-move-btn" data-move="up" data-idx="${idx}" aria-label="Monter ${escapeHtml(meta.name)}" title="Monter" ${idx === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="chain-move-btn" data-move="down" data-idx="${idx}" aria-label="Descendre ${escapeHtml(meta.name)}" title="Descendre" ${idx === activeProviderChain.length - 1 ? "disabled" : ""}>↓</button>
            </div>
          </div>`;
      })
      .join("");

    el.cfgProviderChainList.querySelectorAll("[data-move]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        const dir = btn.dataset.move === "up" ? -1 : 1;
        const target = idx + dir;
        if (target < 0 || target >= activeProviderChain.length) return;
        const next = [...activeProviderChain];
        [next[idx], next[target]] = [next[target], next[idx]];
        activeProviderChain = next;
        renderProviderChainEditor();
        refreshSettingsDirty();
      });
    });
  }

  document.querySelectorAll("[data-chain-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ids = String(btn.dataset.chainPreset || "").split(",").map((s) => s.trim()).filter(Boolean);
      activeProviderChain = normalizeProviderChain(ids);
      renderProviderChainEditor();
      refreshSettingsDirty();
      showToast("Ordre modifié — cliquez sur Enregistrer");
    });
  });

  function renderFooterMissingKeys(cfg) {
    if (!el.footerMissingKeys || !cfg) return;
    const missing = [];
    if (!cfg.has_api_key) {
      missing.push({
        label: "Gemini",
        hint: "gratuit, textes longs",
        title:
          "Clé Gemini absente — gratuit et très performant sur les textes longs et la préservation du balisage (Markdown, LaTeX, HTML). Cliquer pour l’ajouter.",
        fieldId: "cfg-api-key",
      });
    }
    if (!cfg.has_groq_key) {
      missing.push({
        label: "Groq",
        hint: "gratuit, rapide",
        title:
          "Clé Groq absente — filet de sécurité quasi instantané et gratuit si Gemini est indisponible. Cliquer pour l’ajouter.",
        fieldId: "cfg-groq-key",
      });
    }
    if (!cfg.has_mistral_key) {
      missing.push({
        label: "Mistral AI",
        hint: "payant, meilleur en FR",
        title:
          "Clé Mistral AI absente — bien que payante (peu chère depuis déc. 2026 : ~0,15 $/M entrée), elle reste la meilleure alternative pour le français. Cliquer pour l’ajouter.",
        fieldId: "cfg-mistral-key",
      });
    }

    el.footerMissingKeys.classList.remove("hidden");
    if (missing.length === 0) {
      const localCount =
        (cfg.languagetool_enabled !== false ? 1 : 0) +
        (cfg.grammalecte_enabled !== false ? 1 : 0) +
        (cfg.local_spell_enabled !== false ? 1 : 0);
      const activeTotal = 3 + localCount;
      el.footerMissingKeys.innerHTML =
        '<span class="footer-sep" aria-hidden="true">·</span>' +
        `<span class="footer-keys-ok" title="Gemini, Groq, LanguageTool, Grammalecte, Orthographe locale et Mistral AI">✓ ${activeTotal}/6 moteurs actifs</span>`;
      return;
    }

    const labelText = missing.length === 1 ? "Clé manquante :" : "Clés manquantes :";
    el.footerMissingKeys.innerHTML =
      `<span class="footer-sep" aria-hidden="true">·</span>` +
      `<span class="footer-keys-label">${labelText}</span>` +
      missing
        .map(
          (item) =>
            `<button type="button" class="footer-key-pill" data-open-key="${item.fieldId}" title="${escapeHtml(item.title)}">+ ${escapeHtml(item.label)} <span style="font-weight:400;opacity:0.85;">(${escapeHtml(item.hint)})</span></button>`
        )
        .join("");

    el.footerMissingKeys.querySelectorAll("[data-open-key]").forEach((btn) => {
      btn.addEventListener("click", () => openSettings(btn.dataset.openKey));
    });
  }

  function applyWebSettingsToUi(ws) {
    const summary = buildWebConfigSummary(ws);
    lastConfigSummary = summary;
    activeProviderChain = summary.provider_chain;
    syncModelSelectors(ws.model || "gemini-3.5-flash-lite");
    if (el.cfgThinkingLevel) el.cfgThinkingLevel.value = ws.thinkingLevel || "low";
    if (el.cfgGroqModel) el.cfgGroqModel.value = ws.groqModel || "openai/gpt-oss-120b";
    if (el.cfgMistralModel) el.cfgMistralModel.value = ws.mistralModel || "mistral-small-latest";
    if (el.cfgLtEnabled) el.cfgLtEnabled.checked = ws.languagetoolEnabled !== false;
    if (el.cfgLtUrl) {
      el.cfgLtUrl.value = ws.languagetoolUrl || "";
      el.cfgLtUrl.disabled = !webAllowCustomLtUrl;
      if (!webAllowCustomLtUrl) {
        el.cfgLtUrl.title = "Désactivé sur ce serveur Web (sécurité anti-SSRF) : API publique utilisée.";
      }
    }
    if (el.cfgGrammalecteEnabled) {
      el.cfgGrammalecteEnabled.checked = webAllowCustomLtUrl && Boolean(ws.grammalecteEnabled);
      el.cfgGrammalecteEnabled.disabled = !webAllowCustomLtUrl;
    }
    if (el.cfgGrammalecteUrl) {
      el.cfgGrammalecteUrl.value = ws.grammalecteUrl || "";
      el.cfgGrammalecteUrl.disabled = !webAllowCustomLtUrl;
      if (!webAllowCustomLtUrl) {
        el.cfgGrammalecteUrl.title = "Désactivé sur ce serveur Web (sécurité anti-SSRF). Utilisez l’application desktop pour Grammalecte local.";
      }
    }
    if (el.cfgKeyStatus) {
      el.cfgKeyStatus.classList.toggle("key-ok", summary.has_api_key);
      el.cfgKeyStatus.textContent = summary.has_api_key
        ? `✓ Clé enregistrée dans votre navigateur (${summary.api_key_masked}). Laissez vide pour la conserver.`
        : "Aucune clé Gemini dans ce navigateur (ignoré automatiquement si vide).";
    }
    if (el.cfgGroqStatus) {
      el.cfgGroqStatus.classList.toggle("key-ok", summary.has_groq_key);
      el.cfgGroqStatus.textContent = summary.has_groq_key
        ? `✓ Clé Groq enregistrée dans votre navigateur (${summary.groq_key_masked}). Laissez vide pour la conserver.`
        : "Filet de sécurité ultra rapide et gratuit (ignoré si vide).";
    }
    if (el.cfgMistralStatus) {
      el.cfgMistralStatus.classList.toggle("key-ok", summary.has_mistral_key);
      el.cfgMistralStatus.textContent = summary.has_mistral_key
        ? `✓ Clé Mistral enregistrée dans votre navigateur (${summary.mistral_key_masked}). Laissez vide pour la conserver.`
        : "Meilleure alternative pour le français (payant mais peu cher ; ignoré si vide).";
    }
    renderProviderChainEditor();
    renderFooterMissingKeys(summary);
  }

  async function loadSettings() {
    if (!isTauri) {
      if (!webModeProbed) {
        webModeProbed = true;
        try {
          const r = await fetch("/health");
          const h = r.ok ? await r.json() : null;
          if (h && h.mode === "web" && h.byok) {
            isWebMode = true;
            webAllowCustomLtUrl = Boolean(h.allow_custom_lt_url);
            document.body.classList.add("is-web-mode");
            const banner = document.getElementById("web-byok-banner");
            if (banner) banner.classList.remove("hidden");
            applyAppInfo({
              ...APP_FALLBACK_INFO,
              version: h.version || APP_FALLBACK_INFO.version,
              release_date: h.release_date || APP_FALLBACK_INFO.release_date,
              author: h.author || APP_FALLBACK_INFO.author,
            });
          }
        } catch {
          /* pas de serveur plume-web : aperçu navigateur simple */
        }
      }

      if (isWebMode || !isTauri) {
        el.statusSubtitle.textContent = "Version Web (BYOK — vos clés restent dans ce navigateur)";
        applyWebSettingsToUi(loadWebSettings());
        return;
      }

      el.statusSubtitle.textContent = "Version Web PWA (clés locales dans ce navigateur)";
      applyAppInfo(APP_FALLBACK_INFO);
      applyWebSettingsToUi(loadWebSettings());
      return;
      renderProviderChainEditor();
      fetch("http://127.0.0.1:47831/health")
        .then((r) => (r.ok ? r.json() : null))
        .then((health) => {
          if (health) {
            lastConfigSummary = health;
            if (Array.isArray(health.provider_chain)) {
              activeProviderChain = normalizeProviderChain(health.provider_chain);
            }
            renderProviderChainEditor();
            renderFooterMissingKeys(health);
          }
        })
        .catch(() => {});
      return;
    }
    try {
      const [info, cfg] = await Promise.all([invoke("get_app_info"), invoke("get_config")]);
      lastConfigSummary = cfg;
      applyAppInfo(info);
      syncModelSelectors(cfg.model || "gemini-3.5-flash-lite");
      activeProviderChain = normalizeProviderChain(cfg.provider_chain);
      try {
        localStorage.setItem("plume-provider-chain", JSON.stringify(activeProviderChain));
      } catch {
        /* ignore */
      }
      el.cfgThinkingLevel.value = cfg.thinking_level || "low";
      if (!el.cfgThinkingLevel.value) el.cfgThinkingLevel.value = "low";
      el.cfgShortcut.value = cfg.shortcut || "CommandOrControl+Shift+E";
      el.cfgShortcutStyle.value = cfg.shortcut_style || "CommandOrControl+Shift+Y";
      el.cfgShortcutReformulate.value = cfg.shortcut_reformulate || "CommandOrControl+Shift+R";
      el.cfgLaunchStartup.checked = Boolean(cfg.launch_at_startup);
      el.cfgAutoUpdates.checked = cfg.auto_check_updates !== false;
      el.cfgBridgeEnabled.checked = Boolean(cfg.bridge_enabled);
      el.cfgBridgePort.value = cfg.bridge_port || 47831;
      el.preserveMarkup.checked = cfg.preserve_markup !== false;
      el.selectMarkup.value = cfg.default_markup || "auto";
      if (el.cfgLtEnabled) {
        el.cfgLtEnabled.checked = cfg.languagetool_enabled !== false;
      }
      if (el.cfgLtUrl) {
        el.cfgLtUrl.value = cfg.languagetool_url || "";
      }
      if (el.cfgGrammalecteEnabled) {
        el.cfgGrammalecteEnabled.checked = cfg.grammalecte_enabled !== false;
      }
      if (el.cfgGrammalecteUrl) {
        el.cfgGrammalecteUrl.value = cfg.grammalecte_url || "";
      }
      if (el.cfgLocalSpellEnabled) {
        el.cfgLocalSpellEnabled.checked = cfg.local_spell_enabled !== false;
      }
      el.cfgKeyStatus.classList.toggle("key-ok", Boolean(cfg.has_api_key));
      el.cfgKeyStatus.textContent = cfg.has_api_key
        ? `✓ Clé enregistrée (${cfg.api_key_masked}). Laissez ce champ vide pour la conserver.`
        : "Aucune clé API Gemini configurée (ignoré automatiquement si vide).";

      if (el.cfgMistralModel) {
        el.cfgMistralModel.value = cfg.mistral_model || "mistral-small-latest";
      }
      if (el.cfgMistralStatus) {
        el.cfgMistralStatus.classList.toggle("key-ok", Boolean(cfg.has_mistral_key));
        el.cfgMistralStatus.textContent = cfg.has_mistral_key
          ? `✓ Clé Mistral enregistrée (${cfg.mistral_key_masked}). Laissez vide pour la conserver.`
          : "Meilleure alternative pour le français (payant mais peu cher depuis déc. 2026 ; ignoré si vide).";
      }
      if (el.cfgGroqModel) {
        el.cfgGroqModel.value = cfg.groq_model || "openai/gpt-oss-120b";
      }
      if (el.cfgGroqStatus) {
        el.cfgGroqStatus.classList.toggle("key-ok", Boolean(cfg.has_groq_key));
        el.cfgGroqStatus.textContent = cfg.has_groq_key
          ? `✓ Clé Groq enregistrée (${cfg.groq_key_masked}). Laissez vide pour la conserver.`
          : "Filet de sécurité ultra rapide et gratuit (ignoré automatiquement si la clé est vide).";
      }

      renderProviderChainEditor();
      renderFooterMissingKeys(cfg);

      const scStrict = formatShortcutDisplay(el.cfgShortcut.value);
      el.shortcutHint.textContent = scStrict;
      el.helpScStrict.textContent = scStrict;
      el.helpScStyle.textContent = formatShortcutDisplay(el.cfgShortcutStyle.value);
      el.helpScReform.textContent = formatShortcutDisplay(el.cfgShortcutReformulate.value);
    } catch (err) {
      console.error(err);
      el.cfgKeyStatus.textContent = `Erreur de lecture des réglages : ${err}`;
    }
  }

  let savedSettingsSnapshot = "";
  let settingsDirty = false;
  let pendingCloseAction = null;

  function getSettingsSnapshot() {
    return JSON.stringify({
      providerChain: activeProviderChain,
      apiKey: el.cfgApiKey ? el.cfgApiKey.value : "",
      model: el.cfgModel ? el.cfgModel.value : "",
      thinkingLevel: el.cfgThinkingLevel ? el.cfgThinkingLevel.value : "",
      groqKey: el.cfgGroqKey ? el.cfgGroqKey.value : "",
      groqModel: el.cfgGroqModel ? el.cfgGroqModel.value : "",
      ltEnabled: el.cfgLtEnabled ? el.cfgLtEnabled.checked : true,
      ltUrl: el.cfgLtUrl ? el.cfgLtUrl.value : "",
      grammalecteEnabled: el.cfgGrammalecteEnabled ? el.cfgGrammalecteEnabled.checked : true,
      grammalecteUrl: el.cfgGrammalecteUrl ? el.cfgGrammalecteUrl.value : "",
      localSpellEnabled: el.cfgLocalSpellEnabled ? el.cfgLocalSpellEnabled.checked : true,
      mistralKey: el.cfgMistralKey ? el.cfgMistralKey.value : "",
      mistralModel: el.cfgMistralModel ? el.cfgMistralModel.value : "",
      shortcut: el.cfgShortcut ? el.cfgShortcut.value : "",
      shortcutStyle: el.cfgShortcutStyle ? el.cfgShortcutStyle.value : "",
      shortcutReformulate: el.cfgShortcutReformulate ? el.cfgShortcutReformulate.value : "",
      launchStartup: el.cfgLaunchStartup ? el.cfgLaunchStartup.checked : false,
      autoUpdates: el.cfgAutoUpdates ? el.cfgAutoUpdates.checked : true,
      bridgeEnabled: el.cfgBridgeEnabled ? el.cfgBridgeEnabled.checked : true,
      bridgePort: el.cfgBridgePort ? el.cfgBridgePort.value : "47831",
    });
  }

  function setSettingsDirty(dirty) {
    settingsDirty = Boolean(dirty);
    if (!el.btnSaveSettings) return;
    el.btnSaveSettings.classList.toggle("is-dirty", settingsDirty);
    el.btnSaveSettings.classList.toggle("is-saved", !settingsDirty);
    el.btnSaveSettings.textContent = settingsDirty ? "Enregistrer" : "✓ Enregistré";
    el.btnSaveSettings.title = settingsDirty
      ? "Modifications non enregistrées — cliquez pour enregistrer"
      : "Tous les réglages sont enregistrés";
  }

  function hideUnsavedAlert() {
    pendingCloseAction = null;
    if (el.settingsUnsavedAlert) {
      el.settingsUnsavedAlert.classList.add("hidden");
    }
  }

  function markSettingsSaved() {
    savedSettingsSnapshot = getSettingsSnapshot();
    setSettingsDirty(false);
    if (el.settingsUnsavedAlert) {
      el.settingsUnsavedAlert.classList.add("hidden");
    }
  }

  function refreshSettingsDirty() {
    if (!savedSettingsSnapshot) return;
    const isDirty = getSettingsSnapshot() !== savedSettingsSnapshot;
    setSettingsDirty(isDirty);
    if (!isDirty) {
      hideUnsavedAlert();
    } else if (el.settingsSavedMsg) {
      el.settingsSavedMsg.classList.add("hidden");
    }
  }

  function isSettingsOpen() {
    return el.settingsBackdrop && !el.settingsBackdrop.classList.contains("hidden");
  }

  function forceCloseSettings() {
    if (settingsDirty && savedSettingsSnapshot) {
      try {
        const saved = JSON.parse(savedSettingsSnapshot);
        if (saved.model) syncModelSelectors(saved.model);
        if (Array.isArray(saved.providerChain)) {
          activeProviderChain = normalizeProviderChain(saved.providerChain);
        }
      } catch {
        /* ignore */
      }
    }
    const nextAction = pendingCloseAction;
    hideUnsavedAlert();
    setSettingsDirty(false);
    el.settingsBackdrop.classList.add("hidden");
    el.settingsBackdrop.setAttribute("aria-hidden", "true");
    if (typeof nextAction === "function") {
      nextAction();
    }
  }

  function requestCloseSettings(onProceed) {
    if (!isSettingsOpen()) {
      if (typeof onProceed === "function") onProceed();
      return true;
    }
    if (!settingsDirty) {
      pendingCloseAction = typeof onProceed === "function" ? onProceed : null;
      forceCloseSettings();
      return true;
    }
    pendingCloseAction = typeof onProceed === "function" ? onProceed : null;
    if (el.settingsUnsavedAlert) {
      el.settingsUnsavedAlert.classList.remove("hidden");
      if (el.btnUnsavedSave) el.btnUnsavedSave.focus();
    }
    return false;
  }

  async function openSettings(focusFieldId) {
    closeHelp();
    closeFigures();
    closeForgotten();
    hideUnsavedAlert();
    el.settingsSavedMsg.classList.add("hidden");
    el.settingsSavedMsg.classList.remove("is-error");
    el.cfgApiKey.value = "";
    if (el.cfgMistralKey) el.cfgMistralKey.value = "";
    if (el.cfgGroqKey) el.cfgGroqKey.value = "";
    await loadSettings();
    markSettingsSaved();
    el.settingsBackdrop.classList.remove("hidden");
    el.settingsBackdrop.setAttribute("aria-hidden", "false");
    if (typeof focusFieldId === "string" && focusFieldId) {
      setTimeout(() => {
        const target = document.getElementById(focusFieldId);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
          target.focus();
        }
      }, 60);
    }
  }

  function closeSettings() {
    return requestCloseSettings();
  }

  function openHelp() {
    if (isSettingsOpen() && settingsDirty) {
      requestCloseSettings(() => {
        closeFigures();
    closeForgotten();
        el.helpBackdrop.classList.remove("hidden");
        el.helpBackdrop.setAttribute("aria-hidden", "false");
      });
      return;
    }
    forceCloseSettings();
    closeFigures();
    closeForgotten();
    el.helpBackdrop.classList.remove("hidden");
    el.helpBackdrop.setAttribute("aria-hidden", "false");
  }

  function closeHelp() {
    el.helpBackdrop.classList.add("hidden");
    el.helpBackdrop.setAttribute("aria-hidden", "true");
  }

  // Event bindings
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });
  document.querySelectorAll(".res-tab").forEach((btn) => {
    btn.addEventListener("click", () => setResultTab(btn.dataset.tab));
  });

  el.input.addEventListener("input", updateInputStats);
  el.selectMarkup.addEventListener("change", updateInputStats);
  if (el.btnEnginePicker) {
    el.btnEnginePicker.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleEnginePicker();
    });
  }
  document.addEventListener("click", (e) => {
    if (el.enginePickerWrap && !el.enginePickerWrap.contains(e.target)) {
      closeEnginePicker();
    }
  });
  if (el.cfgModel) {
    el.cfgModel.addEventListener("change", () => applyModelChange(el.cfgModel.value));
  }
  el.btnRun.addEventListener("click", runGemini);
  el.btnLocalTypo.addEventListener("click", runLocalTypography);

  el.btnPaste.addEventListener("click", async () => {
    try {
      const txt = isTauri
        ? await invoke("read_clipboard_text")
        : await navigator.clipboard.readText();
      el.input.value = txt;
      updateInputStats();
    } catch {
      showToast("Presse-papiers inaccessible");
    }
  });

  el.btnSample.addEventListener("click", () => {
    el.input.value = SAMPLE_TEXT;
    updateInputStats();
    showToast("Exemple chargé");
  });

  el.btnClear.addEventListener("click", () => {
    el.input.value = "";
    updateInputStats();
    clearBanners();
    el.outputEmpty.classList.remove("hidden");
    el.outputText.classList.add("hidden");
    if (el.styleFiguresBar) {
      el.styleFiguresBar.classList.add("hidden");
      el.styleFiguresBar.innerHTML = "";
    }
    el.diffView.innerHTML = "";
    el.changesList.innerHTML = "";
    el.reformsList.innerHTML = "";
    el.changesCount.textContent = "0";
    el.reformsCount.textContent = "0";
    lastUsedProvider = "";
    renderEnginePickerButton("");
    hideProviderTrace("main");
    el.btnCopy.disabled = true;
    el.btnReplace.disabled = true;
    el.resultStats.textContent = "En attente";
    lastResponse = null;
  });

  el.btnCopy.addEventListener("click", () => {
    if (lastResponse) copyText(lastResponse.result_text);
  });
  el.btnReplace.addEventListener("click", replaceSelection);

  el.btnTheme.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("plume-theme", next);
  });

  el.btnSettings.addEventListener("click", openSettings);
  el.btnCloseSettings.addEventListener("click", closeSettings);
  el.settingsBackdrop.addEventListener("click", (e) => {
    if (e.target === el.settingsBackdrop) closeSettings();
  });

  if (el.btnUnsavedSave) {
    el.btnUnsavedSave.addEventListener("click", () => {
      if (typeof el.settingsForm.requestSubmit === "function") {
        el.settingsForm.requestSubmit();
      } else {
        el.settingsForm.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      }
    });
  }
  if (el.btnUnsavedDiscard) {
    el.btnUnsavedDiscard.addEventListener("click", () => forceCloseSettings());
  }
  if (el.btnUnsavedCancel) {
    el.btnUnsavedCancel.addEventListener("click", () => hideUnsavedAlert());
  }

  el.settingsForm.addEventListener("input", () => refreshSettingsDirty());
  el.settingsForm.addEventListener("change", () => refreshSettingsDirty());

  el.btnHelp.addEventListener("click", openHelp);
  el.btnCloseHelp.addEventListener("click", closeHelp);
  el.helpBackdrop.addEventListener("click", (e) => {
    if (e.target === el.helpBackdrop) closeHelp();
  });

  el.btnFooterUpdates.addEventListener("click", () => {
    performUpdateCheck(true);
  });
  if (el.btnExportConfig) {
    el.btnExportConfig.addEventListener("click", async () => {
      try {
        let jsonStr = "";
        if (isWebMode || !isTauri) {
          jsonStr = JSON.stringify(loadWebSettings(), null, 2);
        } else if (isTauri) {
          jsonStr = await invoke("export_config_json");
        } else {
          jsonStr = getSettingsSnapshot();
        }
        if (isTauri) {
          await invoke("write_clipboard_text", { text: jsonStr });
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(jsonStr);
        }
        if (el.backupConfigStatus) {
          el.backupConfigStatus.classList.add("key-ok");
          el.backupConfigStatus.textContent = "✓ Sauvegarde JSON copiée dans le presse-papiers (conservez-la en lieu sûr).";
        }
        showToast("Réglages exportés dans le presse-papiers");
      } catch (err) {
        if (el.backupConfigStatus) {
          el.backupConfigStatus.classList.remove("key-ok");
          el.backupConfigStatus.textContent = `Erreur d’export : ${err}`;
        }
      }
    });
  }

  if (el.btnToggleImportConfig && el.importConfigBox) {
    el.btnToggleImportConfig.addEventListener("click", () => {
      el.importConfigBox.classList.toggle("hidden");
    });
  }

  if (el.btnApplyImportConfig) {
    el.btnApplyImportConfig.addEventListener("click", async () => {
      const raw = el.importConfigText ? el.importConfigText.value.trim() : "";
      if (!raw) return;
      try {
        if (isWebMode || !isTauri) {
          const parsed = JSON.parse(raw);
          saveWebSettings(parsed);
          applyWebSettingsToUi(loadWebSettings());
        } else if (isTauri) {
          await invoke("import_config_json", { jsonText: raw });
          await loadSettings();
        }
        markSettingsSaved();
        if (el.importConfigText) el.importConfigText.value = "";
        if (el.importConfigBox) el.importConfigBox.classList.add("hidden");
        if (el.backupConfigStatus) {
          el.backupConfigStatus.classList.add("key-ok");
          el.backupConfigStatus.textContent = "✓ Sauvegarde restaurée avec succès.";
        }
        showToast("Réglages restaurés");
      } catch (err) {
        if (el.backupConfigStatus) {
          el.backupConfigStatus.classList.remove("key-ok");
          el.backupConfigStatus.textContent = `Erreur d’import : ${err}`;
        }
      }
    });
  }

  el.btnSettingsCheckUpdate.addEventListener("click", () => performUpdateCheck(true));
  el.btnHelpCheckUpdate.addEventListener("click", () => performUpdateCheck(true));
  el.btnHelpDownloadUpdate.addEventListener("click", triggerDownloadAndQuit);
  el.btnDownloadUpdate.addEventListener("click", triggerDownloadAndQuit);
  el.btnDismissUpdate.addEventListener("click", () => el.updateBanner.classList.add("hidden"));

  if (el.cfgLtEnabled) {
    el.cfgLtEnabled.addEventListener("change", () => {
      if (lastConfigSummary) {
        lastConfigSummary.languagetool_enabled = el.cfgLtEnabled.checked;
      }
      renderProviderChainEditor();
      refreshSettingsDirty();
    });
  }

  if (el.cfgGrammalecteEnabled) {
    el.cfgGrammalecteEnabled.addEventListener("change", () => {
      if (lastConfigSummary) {
        lastConfigSummary.grammalecte_enabled = el.cfgGrammalecteEnabled.checked;
      }
      renderProviderChainEditor();
      refreshSettingsDirty();
    });
  }

  if (el.cfgLocalSpellEnabled) {
    el.cfgLocalSpellEnabled.addEventListener("change", () => {
      if (lastConfigSummary) {
        lastConfigSummary.local_spell_enabled = el.cfgLocalSpellEnabled.checked;
      }
      renderProviderChainEditor();
      refreshSettingsDirty();
    });
  }

  if (el.btnTestGrammalecte) {
    el.btnTestGrammalecte.addEventListener("click", async () => {
      if (!isTauri) {
        if (el.grammalecteTestStatus) {
          el.grammalecteTestStatus.textContent = "Test disponible uniquement dans l’application desktop.";
        }
        return;
      }
      el.btnTestGrammalecte.disabled = true;
      if (el.grammalecteTestStatus) {
        el.grammalecteTestStatus.classList.remove("key-ok");
        el.grammalecteTestStatus.textContent = "Test de Grammalecte en cours…";
      }
      try {
        const res = await invoke("test_grammalecte", {
          url: el.cfgGrammalecteUrl ? el.cfgGrammalecteUrl.value.trim() : "",
        });
        if (el.grammalecteTestStatus) {
          el.grammalecteTestStatus.classList.toggle("key-ok", Boolean(res && res.ok));
          el.grammalecteTestStatus.textContent = (res && res.ok ? "✓ " : "⚠ ") + (res?.detail || "");
        }
      } catch (err) {
        if (el.grammalecteTestStatus) {
          el.grammalecteTestStatus.classList.remove("key-ok");
          el.grammalecteTestStatus.textContent = `Erreur de test : ${err}`;
        }
      } finally {
        el.btnTestGrammalecte.disabled = false;
      }
    });
  }

  const btnWebClearKeys = document.getElementById("btn-web-clear-keys");
  if (btnWebClearKeys) {
    btnWebClearKeys.addEventListener("click", () => {
      const ws = loadWebSettings();
      ws.geminiApiKey = "";
      ws.groqApiKey = "";
      ws.mistralApiKey = "";
      saveWebSettings(ws);
      el.cfgApiKey.value = "";
      if (el.cfgGroqKey) el.cfgGroqKey.value = "";
      if (el.cfgMistralKey) el.cfgMistralKey.value = "";
      applyWebSettingsToUi(ws);
      markSettingsSaved();
      el.settingsSavedMsg.textContent = "✓ Vos clés ont été effacées de ce navigateur";
      el.settingsSavedMsg.classList.remove("is-error", "hidden");
      showToast("Clés API effacées du navigateur");
    });
  }

  el.settingsForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const closeAfterSave = Boolean(
      el.settingsUnsavedAlert && !el.settingsUnsavedAlert.classList.contains("hidden")
    );
    el.settingsSavedMsg.classList.remove("is-error");
    try {
      localStorage.setItem("plume-provider-chain", JSON.stringify(activeProviderChain));
    } catch {
      /* ignore */
    }
    if (isWebMode || !isTauri) {
      const prev = loadWebSettings();
      const next = {
        geminiApiKey: el.cfgApiKey.value.trim() || prev.geminiApiKey,
        model: el.cfgModel.value || "gemini-3.5-flash-lite",
        thinkingLevel: el.cfgThinkingLevel ? el.cfgThinkingLevel.value : "low",
        groqApiKey:
          el.cfgGroqKey && el.cfgGroqKey.value.trim()
            ? el.cfgGroqKey.value.trim()
            : prev.groqApiKey,
        groqModel: el.cfgGroqModel
          ? el.cfgGroqModel.value.trim() || "openai/gpt-oss-120b"
          : "openai/gpt-oss-120b",
        mistralApiKey:
          el.cfgMistralKey && el.cfgMistralKey.value.trim()
            ? el.cfgMistralKey.value.trim()
            : prev.mistralApiKey,
        mistralModel: el.cfgMistralModel
          ? el.cfgMistralModel.value.trim() || "mistral-small-latest"
          : "mistral-small-latest",
        languagetoolEnabled: el.cfgLtEnabled ? el.cfgLtEnabled.checked : true,
        languagetoolUrl: el.cfgLtUrl ? el.cfgLtUrl.value.trim() : "",
        grammalecteEnabled: el.cfgGrammalecteEnabled ? el.cfgGrammalecteEnabled.checked : false,
        grammalecteUrl: el.cfgGrammalecteUrl ? el.cfgGrammalecteUrl.value.trim() : "",
        providerChain: normalizeProviderChain(activeProviderChain),
      };
      saveWebSettings(next);
      el.cfgApiKey.value = "";
      if (el.cfgGroqKey) el.cfgGroqKey.value = "";
      if (el.cfgMistralKey) el.cfgMistralKey.value = "";
      applyWebSettingsToUi(next);
      markSettingsSaved();
      el.settingsSavedMsg.textContent = "✓ Réglages enregistrés dans ce navigateur (jamais sur le serveur)";
      el.settingsSavedMsg.classList.remove("hidden");
      showToast("Réglages enregistrés dans votre navigateur");
      if (closeAfterSave) forceCloseSettings();
      return;
    }
    if (!isTauri) {
      markSettingsSaved();
      el.settingsSavedMsg.textContent = "✓ Réglages enregistrés en local (pont Tauri inactif)";
      el.settingsSavedMsg.classList.remove("hidden");
      showToast("Réglages mémorisés en aperçu navigateur");
      if (closeAfterSave) forceCloseSettings();
      return;
    }
    try {
      await invoke("update_config", {
        providerChain: activeProviderChain,
        newApiKey: el.cfgApiKey.value.trim() || null,
        model: el.cfgModel.value,
        thinkingLevel: el.cfgThinkingLevel.value,
        newMistralKey: el.cfgMistralKey ? el.cfgMistralKey.value.trim() || null : null,
        mistralModel: el.cfgMistralModel
          ? el.cfgMistralModel.value.trim() || "mistral-small-latest"
          : null,
        newGroqKey: el.cfgGroqKey ? el.cfgGroqKey.value.trim() || null : null,
        groqModel: el.cfgGroqModel
          ? el.cfgGroqModel.value.trim() || "openai/gpt-oss-120b"
          : null,
        languagetoolEnabled: el.cfgLtEnabled ? el.cfgLtEnabled.checked : true,
        languagetoolUrl: el.cfgLtUrl ? el.cfgLtUrl.value.trim() : "",
        grammalecteEnabled: el.cfgGrammalecteEnabled ? el.cfgGrammalecteEnabled.checked : true,
        grammalecteUrl: el.cfgGrammalecteUrl ? el.cfgGrammalecteUrl.value.trim() : "",
        localSpellEnabled: el.cfgLocalSpellEnabled ? el.cfgLocalSpellEnabled.checked : true,
        shortcut: el.cfgShortcut.value.trim(),
        shortcutStyle: el.cfgShortcutStyle.value.trim(),
        shortcutReformulate: el.cfgShortcutReformulate.value.trim(),
        launchAtStartup: el.cfgLaunchStartup.checked,
        autoCheckUpdates: el.cfgAutoUpdates.checked,
        bridgeEnabled: el.cfgBridgeEnabled.checked,
        bridgePort: Number(el.cfgBridgePort.value) || 47831,
        preserveMarkup: el.preserveMarkup.checked,
        defaultMarkup: el.selectMarkup.value,
      });
      el.cfgApiKey.value = "";
      if (el.cfgMistralKey) el.cfgMistralKey.value = "";
      if (el.cfgGroqKey) el.cfgGroqKey.value = "";
      await loadSettings();
      markSettingsSaved();
      el.settingsSavedMsg.textContent = "✓ Réglages enregistrés";
      el.settingsSavedMsg.classList.remove("hidden");
      showToast("Réglages enregistrés");
      if (closeAfterSave) forceCloseSettings();
    } catch (err) {
      el.settingsSavedMsg.textContent = `Erreur : ${err}`;
      el.settingsSavedMsg.classList.add("is-error");
      el.settingsSavedMsg.classList.remove("hidden");
      showToast(`Erreur : ${err}`);
    }
  });

  // Raccourcis internes de l'application
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeEnginePicker();
      closeHistoryMenu();
      closeDjeun();
      if (isSettingsOpen()) {
        if (el.settingsUnsavedAlert && !el.settingsUnsavedAlert.classList.contains("hidden")) {
          hideUnsavedAlert();
        } else {
          requestCloseSettings();
        }
        return;
      }
      closeHelp();
      closeLexicon();
      closeFigures();
      closeForgotten();
      closeNotebook();
      return;
    }
    if (e.key === "F1") {
      e.preventDefault();
      openHelp();
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      if (e.key === "Enter") {
        e.preventDefault();
        runGemini();
      } else if (e.key === ",") {
        e.preventDefault();
        openSettings();
      } else if (e.key === "1") {
        e.preventDefault();
        setMode("strict");
      } else if (e.key === "2") {
        e.preventDefault();
        setMode("style_check");
      } else if (e.key === "3") {
        e.preventDefault();
        setMode("reformulate");
      }
    }
  });

  // Événements natifs Tauri (barre des menus, raccourcis globaux, mises à jour)
  if (listen) {
    listen("plume://captured-selection", (event) => {
      const payload = event.payload;
      if (typeof payload === "string" && payload.trim()) {
        el.input.value = payload;
        updateInputStats();
        runGemini();
      } else if (payload && typeof payload === "object") {
        if (payload.mode && MODE_META[payload.mode]) setMode(payload.mode);
        if (payload.text && payload.text.trim()) {
          el.input.value = payload.text;
          updateInputStats();
          runGemini();
        }
      }
    });
    listen("plume://quick-action", async (event) => {
      const mode = event.payload;
      if (MODE_META[mode]) setMode(mode);
      try {
        const clip = await invoke("read_clipboard_text");
        if (clip && clip.trim()) {
          el.input.value = clip;
          updateInputStats();
          runGemini();
        }
      } catch {
        /* ignore */
      }
    });
    listen("plume://lexicon-action", (event) => {
      const payload = event.payload;
      if (payload && typeof payload === "object" && payload.kind && LEXICON_META[payload.kind]) {
        openLexicon(payload.kind, payload.word || "");
      }
    });
    listen("plume://provider-trace", (event) => {
      const payload = event.payload;
      if (payload && typeof payload === "object" && Array.isArray(payload.attempts)) {
        const scope =
          payload.scope === "lexicon"
            ? "lexicon"
            : payload.scope === "forgotten"
            ? "forgotten"
            : "main";
        renderProviderTrace(scope, payload.attempts);
      }
    });
    listen("plume://open-settings", () => openSettings());
    listen("plume://open-help", () => openHelp());
    listen("plume://check-updates", () => {
      openHelp();
      performUpdateCheck(true);
    });
    listen("plume://update-available", (event) => {
      if (event.payload) showUpdateAvailable(event.payload);
    });
  }

  async function consumePendingServiceAction() {
    if (!isTauri) return;
    try {
      const pending = await invoke("take_pending_service");
      if (!pending || !pending.action || !pending.text) return;
      if (MODE_META[pending.action]) {
        setMode(pending.action);
        el.input.value = pending.text;
        updateInputStats();
        runGemini();
      } else if (LEXICON_META[pending.action]) {
        openLexicon(pending.action, pending.text);
      }
    } catch {
      /* ignore */
    }
  }

  // Liens externes (Google AI Studio, etc.) ouverts dans le navigateur par défaut
  document.querySelectorAll("[data-external-url]").forEach((link) => {
    link.addEventListener("click", async (e) => {
      e.preventDefault();
      const url = link.dataset.externalUrl;
      if (!url) return;
      if (isTauri) {
        try {
          await invoke("open_external_url", { url });
        } catch (err) {
          showError(String(err));
        }
      } else {
        window.open(url, "_blank", "noopener");
      }
    });
  });

  // =========================================================================
  // Outils lexicaux : Dictionnaire, Conjugaison, Synonymes, Antonymes, Étymologie
  // =========================================================================
  const LEXICON_META = {
    dictionary: {
      title: "Dictionnaire français",
      placeholder: "Saisissez un mot (ex. plume, nuance, sérendipité)…",
      emptyTitle: "Dictionnaire",
      emptyDesc:
        "Saisissez un mot ci-dessus pour consulter sa définition structurée (nature, phonétique, sens numérotés, exemples, expressions) et les sources de référence.",
    },
    conjugation: {
      title: "Conjugaison complète",
      placeholder: "Saisissez un verbe (ex. parler, écrire, savoir, aller)…",
      emptyTitle: "Conjugaison complète",
      emptyDesc:
        "Saisissez un verbe ci-dessus pour afficher tous ses temps avec l’explication de leur usage en français, ou consultez « Usage des temps » hors-ligne.",
    },
    synonyms: {
      title: "Synonymes & nuances",
      placeholder: "Saisissez un mot ou une expression (ex. rapide, clair, important)…",
      emptyTitle: "Synonymes & nuances",
      emptyDesc:
        "Saisissez un mot ci-dessus (ou sélectionnez-le dans votre texte) pour obtenir des synonymes classés par registre et nuance.",
    },
    antonyms: {
      title: "Antonymes (contraires)",
      placeholder: "Saisissez un mot (ex. précis, facile, calme)…",
      emptyTitle: "Antonymes (contraires)",
      emptyDesc:
        "Saisissez un mot ci-dessus pour afficher ses contraires adaptés au contexte et à son registre.",
    },
    etymology: {
      title: "Étymologie & orthographe",
      placeholder: "Saisissez un mot (ex. orthographe, téléphone, travail)…",
      emptyTitle: "Étymologie & orthographe",
      emptyDesc:
        "Saisissez un mot ci-dessus : son origine, sa racine et ses mots apparentés sont détaillés lorsqu’ils éclairent le sens ou l’orthographe.",
    },
  };

  // Guide hors-ligne sur l'usage et la signification des temps en français
  const FRENCH_TENSE_GUIDE = [
    {
      name: "Indicatif — Présent",
      usage: "Exprime une action qui se déroule au moment où l’on parle, une vérité générale ou une habitude.",
      example: "Ex. « J’écris une note. La Terre tourne autour du Soleil. »",
    },
    {
      name: "Indicatif — Imparfait",
      usage: "Décrit une situation passée, un décor, une habitude ou une action en cours interrompue par une autre.",
      example: "Ex. « Il pleuvait quand elle est arrivée. »",
    },
    {
      name: "Indicatif — Passé composé",
      usage: "Temps du passé courant à l’oral et dans les écrits modernes : exprime un fait achevé lié au présent.",
      example: "Ex. « J’ai corrigé le texte ce matin. »",
    },
    {
      name: "Indicatif — Passé simple",
      usage: "Temps littéraire et historique : relate un événement ponctuel, bref et totalement révolu dans un récit.",
      example: "Ex. « Soudain, la porte s’ouvrit. »",
    },
    {
      name: "Indicatif — Plus-que-parfait",
      usage: "Indique une action passée antérieure à une autre action déjà au passé.",
      example: "Ex. « Elle partit après qu’il avait terminé. / Il avait déjà lu le livre. »",
    },
    {
      name: "Indicatif — Passé antérieur",
      usage: "Rare et soutenu : exprime une action immédiatement antérieure au passé simple (après dès que, lorsque, quand).",
      example: "Ex. « Dès qu’il eut fini, il sortit. »",
    },
    {
      name: "Indicatif — Futur simple",
      usage: "Annonce une action à venir, une promesse, une prévision ou une atténuation polie.",
      example: "Ex. « Nous validerons cette version demain. »",
    },
    {
      name: "Indicatif — Futur antérieur",
      usage: "Action future qui sera achevée avant une autre action future ; peut aussi exprimer une supposition.",
      example: "Ex. « Quand tu auras relu ce mail, envoie-le. »",
    },
    {
      name: "Subjonctif — Présent",
      usage: "Mode du doute, du souhait, de la nécessité, de l’émotion ou du jugement (après il faut que, bien que, pour que…).",
      example: "Ex. « Il faut que vous vérifiiez les accords. »",
    },
    {
      name: "Subjonctif — Passé",
      usage: "Exprime une action antérieure au verbe principal dans une proposition qui exige le subjonctif.",
      example: "Ex. « Je regrette qu’il soit parti si tôt. »",
    },
    {
      name: "Subjonctif — Imparfait & Plus-que-parfait",
      usage: "Temps très soutenus/littéraires marquant l’antériorité ou la simultanéité dans la concordance au passé.",
      example: "Ex. « Je craignais qu’il ne vînt trop tard. »",
    },
    {
      name: "Conditionnel — Présent",
      usage: "Exprime une hypothèse (si + imparfait), un souhait poli, un conseil ou une information non confirmée.",
      example: "Ex. « Pourriez-vous relire ce paragraphe ? Si j’avais le temps, j’écrirais davantage. »",
    },
    {
      name: "Conditionnel — Passé",
      usage: "Exprime un regret, un reproche ou un fait imaginaire non réalisé dans le passé (si + plus-que-parfait).",
      example: "Ex. « Nous aurions dû vérifier ce détail. »",
    },
    {
      name: "Impératif — Présent / Passé",
      usage: "Donne un ordre, un conseil ou une consigne. Le passé exige que l’action soit accomplie avant un moment futur.",
      example: "Ex. « Relis attentivement. » / « Ayez terminé avant midi. »",
    },
    {
      name: "Participe présent & passé",
      usage: "Le présent est invariable (cause ou simultanéité) ; le passé exprime l’accompli et s’accorde selon les règles d’auxiliaire.",
      example: "Ex. « En relisant ce texte… » / « Les fautes corrigées sont listées. »",
    },
    {
      name: "Infinitif passé",
      usage: "Exprime une action antérieure au verbe principal (souvent après après ou pour).",
      example: "Ex. « Merci d’avoir relu ce document. »",
    },
  ];

  const lexEl = {
    backdrop: document.getElementById("lexicon-backdrop"),
    title: document.getElementById("lexicon-title"),
    provider: document.getElementById("lexicon-provider"),
    close: document.getElementById("btn-close-lexicon"),
    form: document.getElementById("lexicon-form"),
    input: document.getElementById("lexicon-input"),
    searchBtn: document.getElementById("btn-lexicon-search"),
    spinner: document.getElementById("lexicon-spinner"),
    guideBtn: document.getElementById("btn-tense-guide"),
    guidePanel: document.getElementById("tense-guide-panel"),
    error: document.getElementById("lexicon-error"),
    result: document.getElementById("lexicon-result"),
  };

  let currentLexKind = "dictionary";
  let guideRendered = false;
  let hasLexResult = false;

  function renderTenseGuide() {
    if (guideRendered) return;
    lexEl.guidePanel.innerHTML = `
      <h3>Guide rapide : quand utiliser chaque temps en français</h3>
      <div class="tense-guide-grid">
        ${FRENCH_TENSE_GUIDE.map(
          (t) => `
          <div class="tense-guide-item">
            <strong>${escapeHtml(t.name)}</strong>
            <span>${escapeHtml(t.usage)}</span>
            <em>${escapeHtml(t.example)}</em>
          </div>`
        ).join("")}
      </div>
    `;
    guideRendered = true;
  }

  function syncLexEmptyState() {
    const emptyEl = document.getElementById("lexicon-empty");
    if (!emptyEl) return;
    const guideOpen = !lexEl.guidePanel.classList.contains("hidden");
    const hideEmpty = hasLexResult || guideOpen;
    emptyEl.classList.toggle("hidden", hideEmpty);
    lexEl.result.classList.toggle("hidden", !hasLexResult && guideOpen);
    lexEl.guideBtn.classList.toggle("is-active", guideOpen);
    lexEl.guideBtn.setAttribute("aria-pressed", guideOpen ? "true" : "false");
  }

  function updateLexiconTabsUI() {
    const meta = LEXICON_META[currentLexKind];
    lexEl.title.textContent = meta.title;
    lexEl.input.placeholder = meta.placeholder;
    const emptyTitle = document.getElementById("lexicon-empty-title");
    const emptyDesc = document.getElementById("lexicon-empty-desc");
    if (emptyTitle) emptyTitle.textContent = meta.emptyTitle;
    if (emptyDesc) emptyDesc.textContent = meta.emptyDesc;
    lexEl.guideBtn.classList.toggle("hidden", currentLexKind !== "conjugation");
    if (currentLexKind !== "conjugation") {
      lexEl.guidePanel.classList.add("hidden");
    }
    document.querySelectorAll(".lex-tab").forEach((t) => {
      const isActive = t.dataset.lexTab === currentLexKind;
      t.classList.toggle("active", isActive);
      t.setAttribute("aria-selected", isActive ? "true" : "false");
    });
    document.querySelectorAll(".lex-rail-btn").forEach((b) => {
      b.classList.toggle(
        "active",
        !lexEl.backdrop.classList.contains("hidden") && b.dataset.lexicon === currentLexKind
      );
    });
    syncLexEmptyState();
  }

  function selectedWordFromEditor() {
    const start = el.input.selectionStart ?? 0;
    const end = el.input.selectionEnd ?? 0;
    if (end > start) {
      const sel = el.input.value.slice(start, end).trim();
      if (sel && sel.length <= 40 && !sel.includes("\n")) return sel;
    }
    return "";
  }

  function openLexicon(kind, forcedWord = "") {
    if (isSettingsOpen() && settingsDirty) {
      requestCloseSettings(() => openLexicon(kind, forcedWord));
      return;
    }
    forceCloseSettings();
    closeHelp();
    closeFigures();
    closeForgotten();
    currentLexKind = kind;
    lexEl.backdrop.classList.remove("hidden");
    lexEl.backdrop.setAttribute("aria-hidden", "false");
    updateLexiconTabsUI();

    const prefill = String(forcedWord || "").trim() || selectedWordFromEditor();
    if (prefill) {
      lexEl.input.value = prefill;
      runLexiconLookup();
    } else {
      lexEl.input.focus();
    }
  }

  function closeLexicon() {
    lexEl.backdrop.classList.add("hidden");
    lexEl.backdrop.setAttribute("aria-hidden", "true");
    document.querySelectorAll(".lex-rail-btn").forEach((b) => b.classList.remove("active"));
  }

  function renderLexiconResponse(resp) {
    hasLexResult = true;
    lexEl.result.classList.remove("hidden");
    const lexProv = resp.provider || "";
    renderProviderTrace("lexicon", resp.attempts, lexProv);
    lexEl.provider.textContent = lexProv.startsWith("mistral:")
      ? `secours : Mistral AI (${lexProv.slice("mistral:".length)})`
      : lexProv.startsWith("groq:")
      ? `secours : Groq (${lexProv.slice("groq:".length)})`
      : lexProv;
    lexEl.provider.classList.toggle("hidden", !lexProv);
    lexEl.error.classList.add("hidden");

    const didYouMeanList = Array.isArray(resp.did_you_mean) ? resp.did_you_mean : [];
    const renderDidYouMeanHtml = () => {
      if (didYouMeanList.length === 0) return "";
      return `
        <div class="lex-did-you-mean">
          <span class="lex-dym-label">Vouliez-vous dire :</span>
          ${didYouMeanList
            .map(
              (w) =>
                `<button type="button" class="lex-dym-chip" data-dym-word="${escLex(w)}">${escLex(w)}</button>`
            )
            .join("")}
        </div>
      `;
    };
    const bindDidYouMean = () => {
      lexEl.result.querySelectorAll("[data-dym-word]").forEach((btn) => {
        btn.addEventListener("click", () => {
          lexEl.input.value = btn.dataset.dymWord || "";
          runLexiconLookup();
        });
      });
    };

    const renderDictSourcesFooter = (term, providerLabel) => {
      const enc = encodeURIComponent(String(term || "").trim().toLowerCase());
      const list = [
        { name: "Larousse", note: "Dictionnaire de français", url: `https://www.larousse.fr/dictionnaires/francais/${enc}` },
        { name: "Le Robert", note: "Dico en ligne", url: `https://dictionnaire.lerobert.com/definition/${enc}` },
        { name: "CNRTL / TLFi", note: "Trésor de la langue française", url: `https://www.cnrtl.fr/definition/${enc}` },
        { name: "Wiktionnaire", note: "Collaboratif francophone", url: `https://fr.wiktionary.org/wiki/${enc}` },
        { name: "Académie française", note: "9e édition", url: `https://www.dictionnaire-academie.fr/search?term=${enc}` },
      ];
      return `
        <footer class="dict-sources-box">
          <div class="dict-sources-head">Sources &amp; vérification</div>
          <div class="dict-sources-links">
            ${list
              .map(
                (s) =>
                  `<a class="dict-source-link" href="${escLex(s.url)}" data-dict-url="${escLex(s.url)}" title="Vérifier « ${escLex(term)} » sur ${escLex(s.name)}">
                    <span>${escLex(s.name)}</span>
                    ${s.note ? `<span class="dict-source-note">· ${escLex(s.note)}</span>` : ""}
                    <span aria-hidden="true">↗</span>
                  </a>`
              )
              .join("")}
          </div>
          ${
            providerLabel
              ? `<p class="dict-sources-note">Vérification / synthèse par ${escLex(providerLabel)}. Consultez les liens ci-dessus pour vérifier l’entrée dans les dictionnaires français de référence.</p>`
              : ""
          }
        </footer>
      `;
    };
    const bindDictUrls = () => {
      lexEl.result.querySelectorAll("[data-dict-url]").forEach((link) => {
        link.addEventListener("click", async (e) => {
          e.preventDefault();
          const url = link.dataset.dictUrl;
          if (!url || !url.startsWith("https://")) return;
          if (isTauri) {
            try {
              await invoke("open_external_url", { url });
            } catch (err) {
              showError(String(err));
            }
          } else {
            window.open(url, "_blank", "noopener");
          }
        });
      });
    };

    if (resp.kind === "dictionary") {
      const d = resp.dictionary;
      if (!d || !d.senses || d.senses.length === 0) {
        lexEl.result.innerHTML = `<div class="lex-summary-bar">${escLex(resp.summary || "Aucune définition disponible pour ce terme.")}${renderDidYouMeanHtml()}</div>${renderDictSourcesFooter(resp.word, resp.provider || "")}`;
        bindDidYouMean();
        bindDictUrls();
        syncLexEmptyState();
        return;
      }
      const headword = d.headword || resp.word;
      const posLabel = [d.part_of_speech, d.gender].filter(Boolean).join(" · ");
      const hasTransitivity = /\b(?:in)?transitif|bitransitif/i.test(posLabel);
      const posBadgeHtml = posLabel
        ? hasTransitivity
          ? `<button type="button" class="dict-pos-badge dict-pos-badge-interactive" data-open-transitivity="1" title="Cliquer pour comprendre les verbes transitifs (VTD / VTI) et l’accord du participe passé avec avoir">${escLex(posLabel)} <span class="dict-pos-info" aria-hidden="true">ⓘ</span></button>`
          : `<span class="dict-pos-badge">${escLex(posLabel)}</span>`
        : "";
      const enc = encodeURIComponent(String(headword).trim().toLowerCase());
      const fallbackSources = [
        { name: "Larousse", note: "Dictionnaire de français", url: `https://www.larousse.fr/dictionnaires/francais/${enc}` },
        { name: "Le Robert", note: "Dico en ligne", url: `https://dictionnaire.lerobert.com/definition/${enc}` },
        { name: "CNRTL / TLFi", note: "Trésor de la langue française", url: `https://www.cnrtl.fr/definition/${enc}` },
        { name: "Wiktionnaire", note: "Collaboratif francophone", url: `https://fr.wiktionary.org/wiki/${enc}` },
        { name: "Académie française", note: "9e édition", url: `https://www.dictionnaire-academie.fr/search?term=${enc}` },
      ];
      const sources = Array.isArray(d.sources) && d.sources.length ? d.sources : fallbackSources;

      lexEl.result.innerHTML = `
        <article class="dict-card">
          <header class="dict-head">
            <h3 class="dict-headword">${escLex(headword)}</h3>
            ${d.pronunciation ? `<span class="dict-phonetic">${escLex(d.pronunciation)}</span>` : ""}
            ${posBadgeHtml}
          </header>
          ${resp.summary ? `<p class="item-reason" style="margin:0;font-size:12.5px;">${escLex(resp.summary)}</p>` : ""}
          <ol class="dict-senses">
            ${d.senses
              .map(
                (s, idx) => `
                <li class="dict-sense">
                  <span class="dict-sense-num">${escLex(s.number || idx + 1)}</span>
                  <div class="dict-sense-body">
                    ${
                      s.register || s.domain
                        ? `<div class="dict-sense-meta">
                            ${s.register ? `<span class="cat-badge ok">${escLex(s.register)}</span>` : ""}
                            ${s.domain ? `<span class="meta-pill">${escLex(s.domain)}</span>` : ""}
                          </div>`
                        : ""
                    }
                    <p class="dict-sense-def">${escLex(s.definition)}</p>
                    ${s.example ? `<p class="dict-sense-ex">«\u00A0${escLex(s.example)}\u00A0»</p>` : ""}
                  </div>
                </li>`
              )
              .join("")}
          </ol>
          ${
            d.expressions && d.expressions.length
              ? `<div>
                  <div class="pane-label" style="margin-bottom:4px;">Locutions &amp; expressions</div>
                  <ul class="dict-expressions-list">
                    ${d.expressions.map((ex) => `<li>${escLex(ex)}</li>`).join("")}
                  </ul>
                </div>`
              : ""
          }
          ${
            d.usage_note
              ? `<div class="info-note"><strong>Remarque d’usage :</strong> ${escLex(d.usage_note)}</div>`
              : ""
          }
          <footer class="dict-sources-box" aria-label="Sources lexicographiques">
            <h4 class="dict-sources-title">Sources &amp; vérification</h4>
            <div class="dict-sources-links">
              ${sources
                .map(
                  (src) => `
                  <a href="${escapeHtml(src.url)}" class="dict-source-link" data-dict-url="${escapeHtml(src.url)}" title="${escLex(src.note || src.name)}">
                    <span>${escLex(src.name)}</span>
                    <span aria-hidden="true">↗</span>
                  </a>`
                )
                .join("")}
            </div>
            <p class="dict-sources-note">
              Définition de synthèse rédigée par ${escLex(resp.provider || "Gemini")} (non copiée depuis un dictionnaire protégé).
              Consultez les liens ci-dessus pour vérifier l’entrée dans les dictionnaires français de référence.
            </p>
          </footer>
        </article>
      `;

      bindDictUrls();
      lexEl.result.querySelectorAll("[data-open-transitivity]").forEach((btn) => {
        btn.addEventListener("click", openTransitivity);
      });
      syncLexEmptyState();
      return;
    }

    if (resp.kind === "conjugation") {
      const c = resp.conjugation;
      if (!c || !c.moods || c.moods.length === 0) {
        lexEl.result.innerHTML = `<div class="lex-summary-bar">${escLex(resp.summary || "Aucune conjugaison disponible pour ce terme.")}${renderDidYouMeanHtml()}</div>`;
        bindDidYouMean();
        syncLexEmptyState();
        return;
      }
      const pills = [
        c.infinitive && `Infinitif : ${c.infinitive}`,
        c.group && c.group,
        c.auxiliary && `Auxiliaire : ${c.auxiliary}`,
      ].filter(Boolean);
      const typedNorm = String(resp.word || "").trim().toLowerCase();
      const infNorm = String(c.infinitive || "").trim().toLowerCase();
      const redirectNotice =
        infNorm && typedNorm && typedNorm !== infNorm
          ? `<div style="margin-bottom:6px;"><strong>«\u00A0${escLex(resp.word)}\u00A0» n’est pas un infinitif</strong> : voici la conjugaison du verbe <strong>${escLex(c.infinitive)}</strong>.</div>`
          : "";

      lexEl.result.innerHTML = `
        <div class="lex-summary-bar">
          ${redirectNotice}
          <div>${escLex(resp.summary || "")}</div>
          <div class="lex-meta-pills">
            ${pills.map((p) => `<span class="meta-pill">${escLex(p)}</span>`).join("")}
          </div>
          ${c.notes ? `<p class="item-reason" style="margin-top:6px;">${escLex(c.notes)}</p>` : ""}
        </div>
        ${c.moods
          .map(
            (m) => `
            <section class="mood-section">
              <h3 class="mood-title">${escLex(m.mood)}</h3>
              <div class="tense-grid">
                ${(m.tenses || [])
                  .map((t) => {
                    const joined = (t.forms || []).join("\n");
                    return `
                      <article class="tense-card">
                        <div class="tense-card-head">
                          <span class="tense-name">${escLex(t.name)}</span>
                          <button type="button" class="ghost-btn" data-copy-tense="${escLex(joined)}" style="padding:2px 6px;font-size:11px;">Copier</button>
                        </div>
                        <ul class="tense-forms">
                          ${(t.forms || []).map((f) => `<li>${escLex(f)}</li>`).join("")}
                        </ul>
                        ${t.usage ? `<div class="tense-usage"><strong>Usage :</strong> ${escLex(t.usage)}</div>` : ""}
                      </article>
                    `;
                  })
                  .join("")}
              </div>
            </section>
          `
          )
          .join("")}
      `;
      lexEl.result.querySelectorAll("[data-copy-tense]").forEach((btn) => {
        btn.addEventListener("click", () => copyText(btn.dataset.copyTense));
      });
      const conjUrl = `https://bescherelle.com/conjugueur/${encodeURIComponent((c.infinitive || resp.word || "").toLowerCase())}`;
      const footerLink = document.createElement("div");
      footerLink.className = "lex-summary-bar";
      footerLink.style.marginTop = "12px";
      footerLink.innerHTML = `<a href="${conjUrl}" class="bescherelle-link" data-external-url="${conjUrl}">Vérifier sur Bescherelle Conjugueur ↗</a>`;
      lexEl.result.appendChild(footerLink);
      syncLexEmptyState();
      return;
    }

    if (resp.kind === "synonyms" || resp.kind === "antonyms") {
      const entries = resp.entries || [];
      lexEl.result.innerHTML = `
        <div class="lex-summary-bar">${escLex(resp.summary || "")}${renderDidYouMeanHtml()}</div>
        ${
          entries.length === 0
            ? `<div class="empty-state"><p class="empty-title">Aucun résultat</p></div>`
            : `<div class="lex-entries-grid">
                ${entries
                  .map(
                    (e) => `
                    <article class="lex-entry-card">
                      <div class="item-head">
                        <span class="lex-entry-word" data-copy-word="${escLex(e.word)}" title="Cliquer pour copier">${escLex(e.word)}</span>
                        ${e.register ? `<span class="cat-badge ok">${escLex(e.register)}</span>` : ""}
                      </div>
                      ${e.nuance ? `<p class="item-reason">${escLex(e.nuance)}</p>` : ""}
                      ${e.example ? `<p class="lex-entry-example">«\u00A0${escLex(e.example)}\u00A0»</p>` : ""}
                    </article>
                  `
                  )
                  .join("")}
              </div>`
        }
      `;
      bindDidYouMean();
      lexEl.result.querySelectorAll("[data-copy-word]").forEach((elWord) => {
        elWord.addEventListener("click", () => copyText(elWord.dataset.copyWord));
      });
      syncLexEmptyState();
      return;
    }

    // Étymologie
    const et = resp.etymology;
    if (!et) {
      lexEl.result.innerHTML = `<div class="lex-summary-bar">${escLex(resp.summary || "Aucune donnée étymologique.")}${renderDidYouMeanHtml()}</div>`;
      bindDidYouMean();
      syncLexEmptyState();
      return;
    }
    lexEl.result.innerHTML = `
      <div class="lex-summary-bar">
        <span class="cat-badge ${et.is_relevant ? "ok" : "warn"}" style="margin-bottom:6px;display:inline-block;">
          ${et.is_relevant ? "Étymologie éclairante" : "Étymologie peu pertinente"}
        </span>
        <div>${escLex(et.summary || resp.summary || "")}</div>
      </div>
      <article class="etym-card">
        ${
          et.origin_language || et.root
            ? `<div class="lex-meta-pills">
                ${et.origin_language ? `<span class="meta-pill">Origine : ${escLex(et.origin_language)}</span>` : ""}
                ${et.root ? `<span class="meta-pill">Étymon : ${escLex(et.root)}</span>` : ""}
              </div>`
            : ""
        }
        ${et.evolution ? `<p style="margin:0;font-size:13.5px;line-height:1.55;color:var(--ink);">${escLex(et.evolution)}</p>` : ""}
        ${
          et.family && et.family.length
            ? `<div>
                <div class="pane-label" style="margin-bottom:6px;">Mots de la même famille</div>
                <div class="family-chips">
                  ${et.family.map((w) => `<button type="button" class="family-chip" data-family-word="${escLex(w)}">${escLex(w)}</button>`).join("")}
                </div>
              </div>`
            : ""
        }
        ${
          et.spelling_tip
            ? `<div class="info-note"><strong>Astuce d’orthographe :</strong> ${escLex(et.spelling_tip)}</div>`
            : ""
        }
      </article>
    `;
    lexEl.result.querySelectorAll("[data-family-word]").forEach((btn) => {
      btn.addEventListener("click", () => {
        lexEl.input.value = btn.dataset.familyWord;
        runLexiconLookup();
      });
    });
    syncLexEmptyState();
  }

  async function runLexiconLookup() {
    const word = lexEl.input.value.trim();
    if (!word) {
      lexEl.error.textContent = "Saisissez d’abord un mot ou un verbe à analyser.";
      lexEl.error.classList.remove("hidden");
      lexEl.input.focus();
      return;
    }
    lexEl.error.classList.add("hidden");
    lexEl.searchBtn.disabled = true;
    lexEl.spinner.classList.remove("hidden");
    renderProviderTrace("lexicon", [initialTryingEntry()]);
    try {
      const request = { word, kind: currentLexKind, model: activeModel };
      let resp;
      if (isTauri) {
        resp = await invoke("lookup_lexicon", { request });
      } else if (isWebMode) {
        const webResp = await fetch("/api/web/lexicon", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            credentials: buildWebCredentials(),
            request,
          }),
        });
        if (!webResp.ok) {
          const data = await webResp.json().catch(() => ({}));
          throw new Error(
            data.error ||
              "Ajoutez votre clé Gemini, Groq ou Mistral AI dans Réglages pour interroger les outils de langue."
          );
        }
        resp = await webResp.json();
      } else {
        const bridgeResp = await fetch("http://127.0.0.1:47831/api/lexicon", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
        });
        if (!bridgeResp.ok) {
          const data = await bridgeResp.json().catch(() => ({}));
          throw new Error(
            data.error ||
              "Mode aperçu navigateur : lancez l’app desktop Plume (ou utilisez « Usage des temps » hors-ligne)."
          );
        }
        resp = await bridgeResp.json();
      }
      renderLexiconResponse(resp);
    } catch (err) {
      lexEl.error.textContent = err && err.message ? err.message : String(err);
      lexEl.error.classList.remove("hidden");
    } finally {
      lexEl.searchBtn.disabled = false;
      lexEl.spinner.classList.add("hidden");
    }
  }

  document.querySelectorAll(".lex-rail-btn").forEach((btn) => {
    btn.addEventListener("click", () => openLexicon(btn.dataset.lexicon));
  });
  document.querySelectorAll(".lex-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      currentLexKind = tab.dataset.lexTab;
      updateLexiconTabsUI();
      if (lexEl.input.value.trim()) runLexiconLookup();
    });
  });
  lexEl.close.addEventListener("click", closeLexicon);
  lexEl.backdrop.addEventListener("click", (e) => {
    if (e.target === lexEl.backdrop) closeLexicon();
  });
  lexEl.form.addEventListener("submit", (e) => {
    e.preventDefault();
    runLexiconLookup();
  });
  lexEl.guideBtn.addEventListener("click", () => {
    renderTenseGuide();
    lexEl.guidePanel.classList.toggle("hidden");
    syncLexEmptyState();
  });

  // =========================================================================
  // « Mot oublié » : fiche éducative et ludique en 6 blocs (Gemini en priorité)
  // =========================================================================
  const FW_STORAGE_KEY = "plume-fw-progress";

  // Banque de départ hors-ligne (utilisée en aperçu navigateur ou sans aucune clé API)
  const FORGOTTEN_SEED_WORDS = [
    {
      word: "morigéner",
      pronunciation: "[mɔ.ʁi.ʒe.ne]",
      stress_tip: "mo-ri-gé-ner",
      part_of_speech: "verbe transitif",
      usage_badge: "Plutôt piquant",
      instead_of: "Il m’a fait la leçon",
      say_instead: "Il m’a morigéné",
      short_definition: "Réprimander quelqu’un d’un ton sec, souvent moralisateur ou paternaliste.",
      unique_nuance: "Plus agaçant que conseiller, moins violent que gronder : il souligne le ton donneur de leçons.",
      contexts: {
        work: "Pas besoin de morigéner toute l’équipe pour un retard de cinq minutes, cherchons plutôt la cause.",
        friends: "Arrête de me morigéner comme un prof, je sais très bien que je me suis couché trop tard !",
        oral: "Il a suffi que j’oublie un détail pour qu’elle se mette à me morigéner pendant dix minutes.",
      },
      etymology: "Emprunté au latin chrétien morigerari (« se montrer complaisant, discipliner ses mœurs »), formé sur mos, moris (« mœurs, coutume ») et gerere (« conduire »). En français, le sens a glissé vers l’action de reprendre quelqu’un sur sa conduite.",
      golden_age: "XVIIe–XIXe siècle",
      literary_quote: "Longtemps employé dans la littérature morale et les romans réalistes pour décrire les sermons domestiques ou les remontrances d’un supérieur pointilleux.",
      quote_author: "",
    },
    {
      word: "atermoiement",
      pronunciation: "[a.tɛʁ.mwa.mɑ̃]",
      stress_tip: "a-ter-moi-e-ment",
      part_of_speech: "nom masculin",
      usage_badge: "Nuancé & pro",
      instead_of: "Il repousse sans arrêt la décision",
      say_instead: "Il multiplie les atermoiements",
      short_definition: "Hésitation prolongée qui fait remettre à plus tard une décision ou une action.",
      unique_nuance: "Plus élégant et précis que procrastination : s’emploie surtout quand on négocie ou qu’on gagne du temps.",
      contexts: {
        work: "Après trois semaines d’atermoiements, il faut trancher l’architecture avant vendredi.",
        friends: "Fini les atermoiements, on réserve les billets pour le week-end ce soir !",
        oral: "Sentant ses atermoiements, j’ai compris qu’il ne voulait pas vraiment dire non franchement.",
      },
      etymology: "Dérivé du verbe atermoyer, issu de l’ancien français terme (« échéance, délai ») : littéralement « accorder un délai, repousser le terme ».",
      golden_age: "XVIIe–XXe siècle",
      literary_quote: "Souvent employé au pluriel (« sans plus d’atermoiements ») dans les comptes rendus diplomatiques, juridiques ou politiques.",
      quote_author: "",
    },
    {
      word: "persifler",
      pronunciation: "[pɛʁ.si.fle]",
      stress_tip: "per-si-fler",
      part_of_speech: "verbe transitif / intransitif",
      usage_badge: "Ironique",
      instead_of: "Il s’est moqué gentiment mais méchamment",
      say_instead: "Il a persiflé",
      short_definition: "Railler quelqu’un avec une ironie fine, polie en apparence mais mordante sur le fond.",
      unique_nuance: "Moins bruyant que ricaner, plus cruel que taquiner : la pique passe sous un ton sérieux.",
      contexts: {
        work: "Il a persiflé sur notre calendrier en réunion au lieu de proposer une alternative concrète.",
        friends: "Tu vas arrêter de persifler dès que j’essaie de cuisiner un plat nouveau ?",
        oral: "Sous ses compliments très polis, j’ai bien senti qu’il était en train de me persifler.",
      },
      etymology: "Verbe apparu au XVIIIe siècle (lié à siffler, avec un préfixe intensif per- : « siffler jusqu’au bout, railler de façon soutenue »), très prisé dans les salons des Lumières.",
      golden_age: "XVIIIe siècle",
      literary_quote: "Mot emblématique des salons parisiens du XVIIIe siècle, où l’art de la moquerie feutrée faisait partie de la conversation.",
      quote_author: "",
    },
    {
      word: "flagorneur",
      pronunciation: "[fla.ɡɔʁ.nœʁ]",
      stress_tip: "fla-gor-neur",
      part_of_speech: "nom et adjectif",
      usage_badge: "Plutôt piquant",
      instead_of: "C’est un lèche-bottes",
      say_instead: "C’est un flagorneur",
      short_definition: "Personne qui flatte bassement et avec excès pour obtenir une faveur ou un avantage.",
      unique_nuance: "Plus littéraire que fayot, plus accusateur que flatteur : pointe la servilité intéressée.",
      contexts: {
        work: "Les éloges excessifs de ce flagorneur ne remplacent pas un vrai bilan chiffré.",
        friends: "Ne fais pas le flagorneur juste parce que tu veux que je te prête la voiture !",
        oral: "Dès que le directeur entre dans la pièce, il prend sa petite voix de flagorneur.",
      },
      etymology: "Issu de flagorner (XVIIe siècle), d’origine probablement expressive ou dialectale (rapproché de l’ancien français flajoler, « jouer de la flûte, enjôler »).",
      golden_age: "XVIIe–XIXe siècle",
      literary_quote: "Surnom fréquent des courtisans zélés chez les moralistes classiques qui moquaient la flatterie intéressée.",
      quote_author: "",
    },
    {
      word: "billevesée",
      pronunciation: "[bil.və.ze]",
      stress_tip: "bille-ve-sée",
      part_of_speech: "nom féminin",
      usage_badge: "Malicieux",
      instead_of: "Il raconte n’importe quoi",
      say_instead: "Ce sont des billevesées",
      short_definition: "Idée creuse, propos frivole ou absurde qui ne tient pas debout.",
      unique_nuance: "Plus joueur et souriant que bêtise, plus raffiné que baliverne : désarme sans être vulgaire.",
      contexts: {
        work: "Les rumeurs de réorganisation totale sont des billevesées : concentrons-nous sur la livraison.",
        friends: "Promis, je vais courir un marathon le mois prochain… — Oui, des billevesées !",
        oral: "J’ai lu trois articles pleins de billevesées sur le sujet ce matin.",
      },
      etymology: "Composé en moyen français de bille (balle ronde) et veser (enfler, souffler) : littéralement une « outre gonflée d’air », donc des paroles vides.",
      golden_age: "XVIe–XVIIe siècle",
      literary_quote: "Popularisé au XVIe siècle dans la prose truculente de la Renaissance pour balayer les vains discours d’un revers de main.",
      quote_author: "",
    },
    {
      word: "velléitaire",
      pronunciation: "[vɛ.le.i.tɛʁ]",
      stress_tip: "vel-lé-i-taire",
      part_of_speech: "adjectif et nom",
      usage_badge: "Soutenu",
      instead_of: "Il a plein d’envies mais n’agit jamais",
      say_instead: "Il est velléitaire",
      short_definition: "Qui reste au stade des bonnes intentions, sans volonté ferme pour passer à l’acte.",
      unique_nuance: "Plus précis que paresseux : la personne souhaite sincèrement agir, mais renonce à l’effort.",
      contexts: {
        work: "Ce plan est trop velléitaire : sans jalons datés ni responsable nommé, rien ne bougera.",
        friends: "J’avoue, je suis un peu velléitaire avec mon abonnement à la salle de sport.",
        oral: "Entre nous, cette réforme ressemble surtout à un engagement velléitaire.",
      },
      etymology: "Dérivé de velléité, emprunté au latin tardif velleitas (formé sur velle, « vouloir ») : une volonté faible, restée à l’état d’ébauche.",
      golden_age: "XIXe–XXe siècle",
      literary_quote: "Très utilisé dans la critique psychologique et politique pour décrire les élans vite éteints.",
      quote_author: "",
    },
  ];

  const fwEl = {
    railBtn: document.getElementById("rail-forgotten"),
    backdrop: document.getElementById("forgotten-backdrop"),
    closeBtn: document.getElementById("btn-close-forgotten"),
    newBtn: document.getElementById("btn-fw-new"),
    streakPill: document.getElementById("fw-streak-pill"),
    adoptedPill: document.getElementById("fw-adopted-pill"),
    body: document.getElementById("forgotten-body"),
  };

  let fwActiveCtx = "work";
  let fwSelectedWhere = "Dans un message";
  let fwCurrentData = null;
  let fwOfflineNotice = "";

  function todayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function yesterdayIsoDate() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function loadFwProgress() {
    try {
      const raw = localStorage.getItem(FW_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          streak: Number(parsed.streak) || 0,
          lastAdoptedDate: parsed.lastAdoptedDate || null,
          adopted: Array.isArray(parsed.adopted) ? parsed.adopted : [],
          seen: Array.isArray(parsed.seen) ? parsed.seen : [],
          todayKey: parsed.todayKey || "",
          todayWord: parsed.todayWord || null,
          todayProvider: parsed.todayProvider || "",
          todayAttempts: Array.isArray(parsed.todayAttempts) ? parsed.todayAttempts : [],
        };
      }
    } catch {
      /* ignore */
    }
    return {
      streak: 0,
      lastAdoptedDate: null,
      adopted: [],
      seen: [],
      todayKey: "",
      todayWord: null,
      todayProvider: "",
      todayAttempts: [],
    };
  }

  function saveFwProgress(state) {
    try {
      localStorage.setItem(FW_STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }

  function currentDisplayStreak(state) {
    if (!state.lastAdoptedDate || state.streak <= 0) return 0;
    const today = todayIsoDate();
    const yest = yesterdayIsoDate();
    if (state.lastAdoptedDate === today || state.lastAdoptedDate === yest) {
      return state.streak;
    }
    return 0;
  }

  function updateFwHeaderStats(state) {
    if (fwEl.streakPill) {
      const s = currentDisplayStreak(state);
      fwEl.streakPill.textContent = `🔥 ${s} j`;
      fwEl.streakPill.title =
        s > 0 ? `Série active : ${s} jour${s > 1 ? "s" : ""} consécutif${s > 1 ? "s" : ""}` : "Adoptez le mot du jour pour démarrer votre série";
    }
    if (fwEl.adoptedPill) {
      const total = state.adopted.length;
      fwEl.adoptedPill.textContent = `★ ${total}`;
      fwEl.adoptedPill.title = `${total} mot${total > 1 ? "s" : ""} adopté${total > 1 ? "s" : ""} dans votre carnet`;
    }
  }

  function buildDictionarySourcesForWord(word) {
    const enc = encodeURIComponent(String(word || "").trim().toLowerCase());
    return [
      { name: "Larousse", note: "Dictionnaire de français", url: `https://www.larousse.fr/dictionnaires/francais/${enc}` },
      { name: "Le Robert", note: "Dico en ligne", url: `https://dictionnaire.lerobert.com/definition/${enc}` },
      { name: "CNRTL / TLFi", note: "Trésor de la langue française", url: `https://www.cnrtl.fr/definition/${enc}` },
      { name: "Wiktionnaire", note: "Collaboratif francophone", url: `https://fr.wiktionary.org/wiki/${enc}` },
      { name: "Académie française", note: "9e édition", url: `https://www.dictionnaire-academie.fr/article/${enc}` },
    ];
  }

  function speakFrenchWord(word, btn) {
    if (!word) return;
    if (!("speechSynthesis" in window)) {
      showToast("Prononciation audio non prise en charge sur ce système");
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(word);
      utter.lang = "fr-FR";
      utter.rate = 0.92;
      const voices = window.speechSynthesis.getVoices() || [];
      const frVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("fr"));
      if (frVoice) utter.voice = frVoice;
      if (btn) btn.classList.add("is-speaking");
      const stopPulse = () => {
        if (btn) btn.classList.remove("is-speaking");
      };
      utter.onend = stopPulse;
      utter.onerror = stopPulse;
      window.speechSynthesis.speak(utter);
    } catch {
      if (btn) btn.classList.remove("is-speaking");
      showToast("Lecture audio impossible");
    }
  }

  function pickOfflineSeedWord(state, forceNew) {
    const seenLower = new Set((state.seen || []).map((w) => String(w).toLowerCase()));
    if (!forceNew && state.todayKey === todayIsoDate() && state.todayWord) {
      return state.todayWord;
    }
    const candidates = FORGOTTEN_SEED_WORDS.filter((w) => !seenLower.has(w.word.toLowerCase()));
    const pool = candidates.length > 0 ? candidates : FORGOTTEN_SEED_WORDS;
    const currentLower = fwCurrentData ? String(fwCurrentData.word || "").toLowerCase() : "";
    const filtered = pool.length > 1 ? pool.filter((w) => w.word.toLowerCase() !== currentLower) : pool;
    const picked = filtered[Math.floor(Math.random() * filtered.length)];
    return {
      ...picked,
      verified: true,
      verification_source: "Banque vérifiée",
      sources: buildDictionarySourcesForWord(picked.word),
    };
  }

  function renderForgottenWord(data, providerLabel = "", attempts = []) {
    fwCurrentData = data;
    const state = loadFwProgress();
    updateFwHeaderStats(state);
    renderProviderTrace("forgotten", attempts, providerLabel);

    const wordKey = String(data.word || "").trim().toLowerCase();
    const adoptedEntry = state.adopted.find((a) => String(a.word || "").toLowerCase() === wordKey);
    if (adoptedEntry && adoptedEntry.where) {
      fwSelectedWhere = adoptedEntry.where;
    }

    const ctx = data.contexts || { work: "", friends: "", oral: "" };
    const activeSentence = ctx[fwActiveCtx] || ctx.work || ctx.friends || ctx.oral || "";
    const sources = Array.isArray(data.sources) && data.sources.length
      ? data.sources
      : buildDictionarySourcesForWord(data.word);

    const metaParts = [];
    if (data.part_of_speech) metaParts.push(`<span class="fw-pos">${escLex(data.part_of_speech)}</span>`);
    if (data.stress_tip) metaParts.push(`<span class="fw-phonetic">${escLex(data.stress_tip)}</span>`);
    if (data.pronunciation) metaParts.push(`<span class="fw-phonetic">${escLex(data.pronunciation)}</span>`);

    const recentAdopted = state.adopted.slice(-6).reverse();
    const isDone = Boolean(adoptedEntry);
    const savedSentence = adoptedEntry ? adoptedEntry.sentence || "" : "";

    fwEl.body.innerHTML = `
      ${fwOfflineNotice ? `<div class="fw-offline-note">${escapeHtml(fwOfflineNotice)}</div>` : ""}

      <!-- 1. L'accroche -->
      <section class="fw-hero" aria-label="Le mot">
        <div class="fw-hero-top">
          <h3 class="fw-word">${escLex(data.word)}</h3>
          <button id="fw-audio-btn" type="button" class="fw-audio-btn" title="Écouter la prononciation française" aria-label="Écouter la prononciation de ${escLex(data.word)}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
            </svg>
          </button>
        </div>
        <div class="fw-meta-row">
          ${metaParts.join('<span aria-hidden="true">·</span>')}
          ${data.usage_badge ? `<span class="fw-usage-badge">${escLex(data.usage_badge)}</span>` : ""}
          ${data.verified ? `<span class="fw-verified-badge" title="Existence attestée en français (Wiktionnaire / banque curatée)">✓ ${escLex(data.verification_source || "Wiktionnaire")}</span>` : ""}
        </div>
      </section>

      <!-- 2. Le raccourci « Au lieu de dire… » -->
      <section class="fw-swap-card" aria-label="Raccourci d’usage">
        <div class="fw-swap-row is-avoid">
          <span class="fw-swap-label">❌ Au lieu de dire :</span>
          <span class="fw-swap-phrase">«\u00A0${escLex(data.instead_of)}\u00A0»</span>
        </div>
        <div class="fw-swap-row is-say">
          <span class="fw-swap-label">✅ Dites :</span>
          <span class="fw-swap-phrase">${escLex(data.say_instead)}</span>
        </div>
      </section>

      <!-- 3. La nuance en une phrase -->
      <section class="fw-nuance-card" aria-label="Nuance">
        <p class="fw-def">${escLex(data.short_definition)}</p>
        ${
          data.unique_nuance
            ? `<div class="fw-unique-box">
                <strong>Ce qui le rend unique</strong>
                <span>${escLex(data.unique_nuance)}</span>
              </div>`
            : ""
        }
      </section>

      <!-- 4. Trois contextes prêts à l'emploi -->
      <section class="fw-contexts" aria-label="Exemples prêts à l’emploi">
        <span class="fw-section-label">Trois contextes prêts à l’emploi</span>
        <div class="fw-ctx-tabs" role="tablist">
          <button type="button" class="fw-ctx-tab ${fwActiveCtx === "work" ? "active" : ""}" data-fw-ctx="work" role="tab" aria-selected="${fwActiveCtx === "work"}">Au travail</button>
          <button type="button" class="fw-ctx-tab ${fwActiveCtx === "friends" ? "active" : ""}" data-fw-ctx="friends" role="tab" aria-selected="${fwActiveCtx === "friends"}">Entre amis / Famille</button>
          <button type="button" class="fw-ctx-tab ${fwActiveCtx === "oral" ? "active" : ""}" data-fw-ctx="oral" role="tab" aria-selected="${fwActiveCtx === "oral"}">À l’oral / En pensée</button>
        </div>
        <div class="fw-ctx-card">
          <p id="fw-ctx-text" class="fw-ctx-text">«\u00A0${escLex(activeSentence)}\u00A0»</p>
          <button id="fw-copy-ctx" type="button" class="fw-copy-btn" title="Copier cette phrase">
            <span>Copier</span>
          </button>
        </div>
      </section>

      <!-- 5. Le défi du jour -->
      <section id="fw-challenge-box" class="fw-challenge ${isDone ? "is-done" : ""}" aria-label="Défi du jour">
        <div class="fw-challenge-head">
          <p class="fw-challenge-prompt">🎯 Défi du jour : où allez-vous le placer ?</p>
        </div>
        <div class="fw-where-chips">
          ${["Dans un message", "À l’oral", "Dans ma tête"]
            .map(
              (choice) =>
                `<button type="button" class="fw-where-chip ${fwSelectedWhere === choice ? "active" : ""}" data-fw-where="${escapeHtml(choice)}">${escapeHtml(choice)}</button>`
            )
            .join("")}
        </div>
        <div class="fw-challenge-action-row">
          <input
            id="fw-my-sentence"
            type="text"
            class="fw-my-sentence"
            placeholder="Ma phrase du jour (facultatif)…"
            value="${escapeHtml(savedSentence)}"
          />
          <button id="btn-fw-done" type="button" class="fw-done-btn">${isDone ? "✓ Adopté !" : "C’est fait !"}</button>
        </div>
        <p id="fw-feedback" class="fw-feedback ${isDone ? "" : "hidden"}">
          ${isDone ? `Bravo ! «\u00A0${escLex(data.word)}\u00A0» est dans votre carnet (${escapeHtml(adoptedEntry.where)}).` : ""}
        </p>
        ${
          recentAdopted.length > 0
            ? `<div class="fw-notebook">
                <span>Mon carnet (${state.adopted.length}) :</span>
                ${recentAdopted.map((a) => `<span class="fw-notebook-chip">${escLex(a.word)}</span>`).join("")}
              </div>`
            : ""
        }
      </section>

      <!-- 6. Volet dépliable « Pour les curieux » -->
      <details class="fw-curious">
        <summary>Pour les curieux — Étymologie, époque &amp; sources</summary>
        <div class="fw-curious-body">
          ${
            data.golden_age
              ? `<div><span class="meta-pill">Âge d’or : ${escLex(data.golden_age)}</span></div>`
              : ""
          }
          ${data.etymology ? `<p><strong>Origine :</strong> ${escLex(data.etymology)}</p>` : ""}
          ${
            data.literary_quote
              ? `<blockquote class="fw-quote">
                  ${escLex(data.literary_quote)}
                  ${data.quote_author ? `<cite>— ${escLex(data.quote_author)}</cite>` : ""}
                </blockquote>`
              : ""
          }
          <div class="dict-sources-links">
            ${sources
              .map(
                (src) =>
                  `<a href="${escapeHtml(src.url)}" class="dict-source-link" data-fw-url="${escapeHtml(src.url)}" title="${escLex(src.note || src.name)}">
                    <span>${escLex(src.name)}</span>
                    <span aria-hidden="true">↗</span>
                  </a>`
              )
              .join("")}
          </div>
        </div>
      </details>
    `;

    // Audio
    const audioBtn = document.getElementById("fw-audio-btn");
    if (audioBtn) {
      audioBtn.addEventListener("click", () => speakFrenchWord(data.word, audioBtn));
    }

    // Context tabs
    fwEl.body.querySelectorAll("[data-fw-ctx]").forEach((tab) => {
      tab.addEventListener("click", () => {
        fwActiveCtx = tab.dataset.fwCtx;
        fwEl.body.querySelectorAll("[data-fw-ctx]").forEach((t) => {
          const active = t.dataset.fwCtx === fwActiveCtx;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        const textEl = document.getElementById("fw-ctx-text");
        const nextText = ctx[fwActiveCtx] || "";
        if (textEl) textEl.textContent = `«\u00A0${decodeHtmlEntities(nextText)}\u00A0»`;
      });
    });

    // Copy context sentence
    const copyBtn = document.getElementById("fw-copy-ctx");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const rawSentence = decodeHtmlEntities(ctx[fwActiveCtx] || "");
        await copyText(rawSentence);
        copyBtn.classList.add("is-copied");
        copyBtn.querySelector("span").textContent = "✓ Copié";
        setTimeout(() => {
          copyBtn.classList.remove("is-copied");
          const s = copyBtn.querySelector("span");
          if (s) s.textContent = "Copier";
        }, 1600);
      });
    }

    // Challenge where chips
    fwEl.body.querySelectorAll("[data-fw-where]").forEach((chip) => {
      chip.addEventListener("click", () => {
        fwSelectedWhere = chip.dataset.fwWhere;
        fwEl.body.querySelectorAll("[data-fw-where]").forEach((c) => {
          c.classList.toggle("active", c.dataset.fwWhere === fwSelectedWhere);
        });
      });
    });

    // Challenge done button
    const doneBtn = document.getElementById("btn-fw-done");
    if (doneBtn) {
      doneBtn.addEventListener("click", () => {
        const sentenceInput = document.getElementById("fw-my-sentence");
        const mySentence = sentenceInput ? sentenceInput.value.trim() : "";
        const st = loadFwProgress();
        const today = todayIsoDate();
        const yest = yesterdayIsoDate();
        const existingIdx = st.adopted.findIndex(
          (a) => String(a.word || "").toLowerCase() === wordKey
        );
        if (existingIdx >= 0) {
          st.adopted[existingIdx].where = fwSelectedWhere;
          st.adopted[existingIdx].sentence = mySentence;
        } else {
          st.adopted.push({
            word: data.word,
            date: today,
            where: fwSelectedWhere,
            sentence: mySentence,
          });
          if (st.lastAdoptedDate === today) {
            // Série déjà validée aujourd'hui
          } else if (st.lastAdoptedDate === yest) {
            st.streak = (st.streak || 0) + 1;
          } else {
            st.streak = 1;
          }
          st.lastAdoptedDate = today;
        }
        saveFwProgress(st);
        updateFwHeaderStats(st);
        showToast(`Bravo ! « ${data.word} » rejoint votre carnet · Série : ${currentDisplayStreak(st)} j`);
        renderForgottenWord(data, providerLabel, attempts);
      });
    }

    // External dictionary links
    fwEl.body.querySelectorAll("[data-fw-url]").forEach((link) => {
      link.addEventListener("click", async (e) => {
        e.preventDefault();
        const url = link.dataset.fwUrl;
        if (!url || !url.startsWith("https://")) return;
        if (isTauri) {
          try {
            await invoke("open_external_url", { url });
          } catch (err) {
            showError(String(err));
          }
        } else {
          window.open(url, "_blank", "noopener");
        }
      });
    });
  }

  function initialForgottenTryingEntry() {
    return {
      provider: "Gemini",
      model: activeModel || "gemini-3.5-flash-lite",
      tier: "principal",
      attempt: 1,
      status: "trying",
      code: null,
      elapsed_ms: 0,
      detail: "",
    };
  }

  async function loadForgottenWord(forceNew = false) {
    const state = loadFwProgress();
    const today = todayIsoDate();
    fwOfflineNotice = "";

    // Réutilise le mot du jour déjà chargé sauf si l'utilisateur demande « Autre mot »
    if (!forceNew && state.todayKey === today && state.todayWord && state.todayWord.word) {
      renderForgottenWord(state.todayWord, state.todayProvider || "", state.todayAttempts || []);
      return;
    }

    if (fwEl.newBtn) fwEl.newBtn.disabled = true;
    fwEl.body.innerHTML = `
      <div class="fw-loading">
        <div class="fw-loading-spinner" aria-hidden="true"></div>
        <span>À la recherche d’une pépite oubliée…</span>
      </div>
    `;
    renderProviderTrace("forgotten", [initialForgottenTryingEntry()]);

    const excludeWords = Array.from(
      new Set([
        ...(state.seen || []),
        ...state.adopted.map((a) => a.word),
      ])
    ).slice(-250);

    try {
      let resp;
      const request = { exclude_words: excludeWords, model: activeModel };
      if (isTauri) {
        resp = await invoke("generate_forgotten_word", { request });
      } else if (isWebMode) {
        const webResp = await fetch("/api/web/forgotten-word", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            credentials: buildWebCredentials(),
            request,
          }),
        });
        if (!webResp.ok) {
          const data = await webResp.json().catch(() => ({}));
          throw new Error(data.error || "Aucune clé API configurée");
        }
        resp = await webResp.json();
      } else {
        const bridgeResp = await fetch("http://127.0.0.1:47831/api/forgotten-word", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
        });
        if (!bridgeResp.ok) {
          throw new Error("bridge_unavailable");
        }
        resp = await bridgeResp.json();
      }
      if (!resp || !resp.data || !resp.data.word) {
        throw new Error("Réponse vide");
      }
      const nextState = loadFwProgress();
      nextState.todayKey = today;
      nextState.todayWord = resp.data;
      nextState.todayProvider = resp.provider || "";
      nextState.todayAttempts = Array.isArray(resp.attempts) ? resp.attempts : [];
      if (!nextState.seen.some((w) => w.toLowerCase() === resp.data.word.toLowerCase())) {
        nextState.seen.push(resp.data.word);
        if (nextState.seen.length > 260) {
          nextState.seen = nextState.seen.slice(-260);
        }
      }
      saveFwProgress(nextState);
      fwActiveCtx = "work";
      renderForgottenWord(resp.data, resp.provider || "", resp.attempts || []);
    } catch (err) {
      const picked = pickOfflineSeedWord(state, forceNew);
      const nextState = loadFwProgress();
      nextState.todayKey = today;
      nextState.todayWord = picked;
      nextState.todayProvider = "local:banque-depart";
      nextState.todayAttempts = [
        {
          provider: "Local",
          model: "sélection intégrée",
          tier: "local",
          attempt: 1,
          status: "ok",
          code: null,
          elapsed_ms: 0,
          detail: "OK (hors-ligne)",
        },
      ];
      if (!nextState.seen.some((w) => w.toLowerCase() === picked.word.toLowerCase())) {
        nextState.seen.push(picked.word);
      }
      saveFwProgress(nextState);
      fwActiveCtx = "work";
      const errMsg = err && err.message ? err.message : String(err);
      fwOfflineNotice =
        !isTauri || errMsg.includes("Aucune clé API")
          ? "Mode découverte intégré : ajoutez une clé Gemini dans Réglages pour générer des mots oubliés à l’infini (sans consommer vos jetons Mistral)."
          : `Génération IA indisponible (${errMsg}) — fiche issue de la sélection intégrée.`;
      renderForgottenWord(picked, "local:sélection intégrée", nextState.todayAttempts);
    } finally {
      if (fwEl.newBtn) fwEl.newBtn.disabled = false;
    }
  }

  function openForgotten() {
    if (isSettingsOpen() && settingsDirty) {
      requestCloseSettings(() => openForgotten());
      return;
    }
    forceCloseSettings();
    closeHelp();
    closeLexicon();
    closeFigures();
    closeNotebook();
    markWordOfTheDaySeen();
    fwEl.backdrop.classList.remove("hidden");
    fwEl.backdrop.setAttribute("aria-hidden", "false");
    if (fwEl.railBtn) fwEl.railBtn.classList.add("active");
    loadForgottenWord(false);
  }

  function closeForgotten() {
    if (!fwEl.backdrop) return;
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    fwEl.backdrop.classList.add("hidden");
    fwEl.backdrop.setAttribute("aria-hidden", "true");
    if (fwEl.railBtn) fwEl.railBtn.classList.remove("active");
  }

  if (fwEl.railBtn) fwEl.railBtn.addEventListener("click", openForgotten);
  if (fwEl.closeBtn) fwEl.closeBtn.addEventListener("click", closeForgotten);
  if (fwEl.newBtn) fwEl.newBtn.addEventListener("click", () => loadForgottenWord(true));
  if (fwEl.backdrop) {
    fwEl.backdrop.addEventListener("click", (e) => {
      if (e.target === fwEl.backdrop) closeForgotten();
    });
  }

  // =========================================================================
  // Pédagogie : Carnet de fautes récurrentes + 15 Fiches réflexes + Mot du jour
  // =========================================================================
  const NOTEBOOK_KEY = "plume-mistake-notebook";
  const WOTD_DATE_KEY = "plume-wotd-date";
  let notebookTab = "errors";
  let highlightedReflexId = "";

  const REFLEX_CARDS = [
    { id: "a_à", title: "à / a", rule: "« a » est le verbe avoir ; « à » est une préposition.", tip: "Remplacer par « avait » : si ça marche, c’est « a » sans accent.", match: /\b[aà]\b/i },
    { id: "ce_se", title: "ce / se", rule: "« ce » précède un nom ou un verbe être ; « se » précède un verbe pronominal.", tip: "« se » peut se remplacer par « me / te » (je me souviens).", match: /\b(ce|se)\b/i },
    { id: "ces_ses", title: "ces / ses", rule: "« ces » montre (démonstratif) ; « ses » marque la possession.", tip: "Passer au singulier : « ce/cet/cette » → ces ; « son/sa » → ses.", match: /\b(ces|ses)\b/i },
    { id: "cest_sest", title: "c’est / s’est", rule: "« c’est » = cela est ; « s’est » appartient à un verbe pronominal.", tip: "Remplacer par « cela est » (c’est) ou « je me suis » (s’est).", match: /\b(c['’]est|s['’]est)\b/i },
    { id: "on_ont", title: "on / ont", rule: "« on » est pronom sujet ; « ont » est le verbe avoir au pluriel.", tip: "Remplacer par « avaient » (ont) ou « il » (on).", match: /\b(on|ont)\b/i },
    { id: "son_sont", title: "son / sont", rule: "« son » est déterminant possessif ; « sont » est le verbe être.", tip: "Remplacer par « étaient » (sont) ou « mon » (son).", match: /\b(son|sont)\b/i },
    { id: "ou_où", title: "ou / où", rule: "« ou » indique le choix ; « où » indique le lieu ou le temps.", tip: "Remplacer par « ou bien » : si oui, pas d’accent.", match: /\b(ou|où)\b/i },
    { id: "et_est", title: "et / est", rule: "« et » relie deux mots ; « est » est le verbe être.", tip: "Remplacer par « était » (est) ou « et puis » (et).", match: /\b(et|est)\b/i },
    { id: "er_e", title: "Infinitif -er / participe -é", rule: "« -er » marque l’infinitif ; « -é » marque le participe passé.", tip: "Remplacer par « vendre » (-er) ou « vendu » (-é).", match: /(er|é|ée|és|ées)$/i },
    { id: "pp_avoir", title: "Participe passé avec avoir", rule: "Il s’accorde uniquement avec le COD si celui-ci est placé avant le verbe.", tip: "Poser la question « quoi ? » après le verbe : si la réponse est avant, accorder.", match: /participe|avoir/i },
    { id: "pp_etre", title: "Participe passé avec être", rule: "Il s’accorde toujours en genre et en nombre avec le sujet.", tip: "Repérer qui fait/subit l’action : « Elles sont parties ».", match: /participe|être/i },
    { id: "tout_tous", title: "tout / tous / toute(s)", rule: "Devant un nom : accord en genre/nombre ; devant un adjectif : « tout » est souvent invariable (sauf féminin + consonne).", tip: "« Tous les jours », « toute la journée », « tout contents ».", match: /\b(tout|tous|toute|toutes)\b/i },
    { id: "quelque", title: "quelque / quel que", rule: "« quelque » (en un mot) devant un nom ou adverbe (= environ) ; « quel que » (en deux mots) devant un verbe au subjonctif.", tip: "Devant « soit / soient / puisse », écrire « quel(le)(s) que » en 2 mots.", match: /quel\s?que/i },
    { id: "leur_leurs", title: "leur / leurs", rule: "Devant un verbe, « leur » est toujours invariable ; devant un nom, il prend un « s » au pluriel.", tip: "« Je leur parle » (invariable) vs « leurs livres » (pluriel).", match: /\bleurs?\b/i },
    { id: "rappeler", title: "se rappeler / se souvenir de", rule: "On dit « se rappeler quelque chose » (sans « de ») et « se souvenir de quelque chose ».", tip: "Ne jamais dire « je me rappelle de ».", match: /rappell?e/i },
  ];

  function matchReflexCard(c) {
    const hay = `${c.original || ""} ${c.corrected || ""} ${c.reason || ""}`;
    return REFLEX_CARDS.find((card) => card.match.test(hay)) || null;
  }

  function todayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function initWordOfTheDay() {
    if (!el.wotdBadge) return;
    try {
      const seen = localStorage.getItem(WOTD_DATE_KEY);
      if (seen !== todayIsoDate()) {
        el.wotdBadge.classList.remove("hidden");
      }
    } catch {
      /* ignore */
    }
  }

  function markWordOfTheDaySeen() {
    if (el.wotdBadge) {
      el.wotdBadge.classList.add("hidden");
    }
    try {
      localStorage.setItem(WOTD_DATE_KEY, todayIsoDate());
    } catch {
      /* ignore */
    }
  }

  function loadMistakeNotebook() {
    try {
      const raw = localStorage.getItem(NOTEBOOK_KEY);
      if (!raw) return { items: {} };
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.items === "object" ? parsed : { items: {} };
    } catch {
      return { items: {} };
    }
  }

  function saveMistakeNotebook(data) {
    try {
      localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  }

  function recordMistakeNotebook(changes) {
    if (!Array.isArray(changes) || changes.length === 0) return;
    const data = loadMistakeNotebook();
    for (const c of changes) {
      const orig = String(c.original || "").trim();
      const corr = String(c.corrected || "").trim();
      if (!orig || !corr || orig === corr) continue;
      const cat = String(c.category || "autre");
      const key = `${cat}::${orig.toLowerCase()}->${corr.toLowerCase()}`;
      const existing = data.items[key];
      if (existing) {
        existing.count += 1;
        existing.lastSeen = todayIsoDate();
        if (c.reason) existing.reason = c.reason;
      } else {
        data.items[key] = {
          category: cat,
          original: orig,
          corrected: corr,
          reason: c.reason || "",
          count: 1,
          lastSeen: todayIsoDate(),
        };
      }
    }
    // Conserve les 60 entrées les plus fréquentes pour éviter toute croissance infinie
    const sorted = Object.entries(data.items)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 60);
    data.items = Object.fromEntries(sorted);
    saveMistakeNotebook(data);
  }

  function renderNotebook() {
    if (!el.notebookBody) return;
    if (el.nbTabErrors) {
      el.nbTabErrors.classList.toggle("active", notebookTab === "errors");
      el.nbTabErrors.setAttribute("aria-selected", String(notebookTab === "errors"));
    }
    if (el.nbTabReflex) {
      el.nbTabReflex.classList.toggle("active", notebookTab === "reflex");
      el.nbTabReflex.setAttribute("aria-selected", String(notebookTab === "reflex"));
    }
    if (el.btnResetNotebook) {
      el.btnResetNotebook.classList.toggle("hidden", notebookTab !== "errors");
    }

    if (notebookTab === "reflex") {
      el.notebookBody.innerHTML = `
        <div class="notebook-list">
          ${REFLEX_CARDS.map(
            (card) => `
            <article class="reflex-card ${highlightedReflexId === card.id ? "is-highlighted" : ""}" id="reflex-${escapeHtml(card.id)}">
              <div class="reflex-title">${escapeHtml(card.title)}</div>
              <div class="reflex-rule">${escapeHtml(card.rule)}</div>
              <div class="reflex-tip"><strong>Astuce :</strong> ${escapeHtml(card.tip)}</div>
            </article>`
          ).join("")}
        </div>
      `;
      if (highlightedReflexId) {
        const target = document.getElementById(`reflex-${highlightedReflexId}`);
        if (target) target.scrollIntoView({ block: "nearest" });
      }
      return;
    }

    const data = loadMistakeNotebook();
    const entries = Object.values(data.items || {}).sort((a, b) => b.count - a.count);
    if (entries.length === 0) {
      el.notebookBody.innerHTML =
        '<div class="empty-state"><p class="empty-title">Aucune faute enregistrée pour l’instant</p><p class="empty-desc">Vos corrections récurrentes (ces/ses, accords, ponctuation…) apparaîtront ici automatiquement.</p></div>';
      return;
    }

    const catTotals = {};
    for (const it of entries) {
      catTotals[it.category] = (catTotals[it.category] || 0) + it.count;
    }
    const topCats = Object.entries(catTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);

    const topItems = entries.slice(0, 8);
    el.notebookBody.innerHTML = `
      <div class="notebook-section-title">Catégories les plus fréquentes</div>
      <div class="notebook-list">
        ${topCats
          .map(
            ([cat, count]) => `
            <div class="notebook-item">
              <div class="notebook-item-main">
                <span class="notebook-item-diff">${escapeHtml(CATEGORY_LABELS[cat] || cat)}</span>
              </div>
              <span class="notebook-count">${count}×</span>
            </div>`
          )
          .join("")}
      </div>
      <div class="notebook-section-title">Erreurs récurrentes mémorisées</div>
      <div class="notebook-list">
        ${topItems
          .map(
            (it) => `
            <div class="notebook-item">
              <div class="notebook-item-main">
                <span class="notebook-item-diff">${escapeHtml(it.original)} → ${escapeHtml(it.corrected)}</span>
                ${it.reason ? `<span class="notebook-item-reason">${escapeHtml(it.reason)}</span>` : ""}
              </div>
              <span class="notebook-count">${it.count}×</span>
            </div>`
          )
          .join("")}
      </div>
    `;
  }

  function openNotebook(tab = "errors", reflexId = "") {
    if (isSettingsOpen() && settingsDirty) {
      requestCloseSettings(() => openNotebook(tab, reflexId));
      return;
    }
    notebookTab = tab;
    highlightedReflexId = reflexId;
    forceCloseSettings();
    closeHelp();
    closeLexicon();
    closeFigures();
    closeForgotten();
    renderNotebook();
    if (el.notebookBackdrop) {
      el.notebookBackdrop.classList.remove("hidden");
      el.notebookBackdrop.setAttribute("aria-hidden", "false");
    }
  }

  function closeNotebook() {
    if (!el.notebookBackdrop) return;
    el.notebookBackdrop.classList.add("hidden");
    el.notebookBackdrop.setAttribute("aria-hidden", "true");
  }

  if (el.btnNotebook) el.btnNotebook.addEventListener("click", () => openNotebook("errors", ""));
  if (el.nbTabErrors) {
    el.nbTabErrors.addEventListener("click", () => {
      notebookTab = "errors";
      highlightedReflexId = "";
      renderNotebook();
    });
  }
  if (el.nbTabReflex) {
    el.nbTabReflex.addEventListener("click", () => {
      notebookTab = "reflex";
      renderNotebook();
    });
  }
  if (el.btnCloseNotebook) el.btnCloseNotebook.addEventListener("click", closeNotebook);
  if (el.btnResetNotebook) {
    el.btnResetNotebook.addEventListener("click", () => {
      saveMistakeNotebook({ items: {} });
      renderNotebook();
      showToast("Carnet réinitialisé");
    });
  }
  if (el.notebookBackdrop) {
    el.notebookBackdrop.addEventListener("click", (e) => {
      if (e.target === el.notebookBackdrop) closeNotebook();
    });
  }

  initWordOfTheDay();

  // =========================================================================
  // Historique des 10 derniers textes originaux
  // =========================================================================
  const INPUT_HISTORY_KEY = "plume-input-history";

  function loadInputHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(INPUT_HISTORY_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  function saveInputHistory(text, mode) {
    const clean = String(text || "");
    if (!clean.trim()) return;
    const prev = loadInputHistory().filter((item) => item && item.text !== clean);
    const next = [{ text: clean, mode: mode || "strict", ts: Date.now() }, ...prev].slice(0, 10);
    try {
      localStorage.setItem(INPUT_HISTORY_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  function closeHistoryMenu() {
    if (!el.historyMenu || !el.btnHistory) return;
    el.historyMenu.classList.add("hidden");
    el.btnHistory.setAttribute("aria-expanded", "false");
  }

  function renderHistoryMenu() {
    if (!el.historyMenu) return;
    const list = loadInputHistory();
    if (list.length === 0) {
      el.historyMenu.innerHTML =
        '<div class="history-head"><span>10 derniers textes</span></div><div style="padding:10px;font-size:12px;color:var(--ink-soft);">Aucun texte mémorisé pour l’instant.</div>';
      return;
    }
    el.historyMenu.innerHTML = `
      <div class="history-head">
        <span>10 derniers textes (${list.length})</span>
        <button type="button" id="btn-clear-history" class="ghost-btn" style="padding:1px 6px;font-size:11px;">Vider</button>
      </div>
      ${list
        .map((item, idx) => {
          const singleLine = String(item.text || "").replace(/\s+/g, " ").trim();
          const words = singleLine ? singleLine.split(" ").length : 0;
          const modeLabel =
            item.mode === "style_check"
              ? "Style"
              : item.mode === "reformulate"
              ? "Reformuler"
              : item.mode === "typo"
              ? "Typo locale"
              : "Correction";
          return `
            <button type="button" class="history-item" role="menuitem" data-history-idx="${idx}">
              <span class="history-item-preview">${escapeHtml(singleLine)}</span>
              <span class="history-item-meta">${modeLabel} · ${words} mot${words > 1 ? "s" : ""}</span>
            </button>
          `;
        })
        .join("")}
    `;
    const clearBtn = document.getElementById("btn-clear-history");
    if (clearBtn) {
      clearBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        try {
          localStorage.removeItem(INPUT_HISTORY_KEY);
        } catch {
          /* ignore */
        }
        renderHistoryMenu();
        showToast("Historique vidé");
      });
    }
    el.historyMenu.querySelectorAll("[data-history-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const entry = list[Number(btn.dataset.historyIdx)];
        if (entry && typeof entry.text === "string") {
          el.input.value = entry.text;
          updateInputStats();
          closeHistoryMenu();
          el.input.focus();
        }
      });
    });
  }

  if (el.btnHistory) {
    el.btnHistory.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!el.historyMenu) return;
      const isHidden = el.historyMenu.classList.contains("hidden");
      if (isHidden) {
        renderHistoryMenu();
        el.historyMenu.classList.remove("hidden");
        const rect = el.btnHistory.getBoundingClientRect();
        if (rect.right < 330) {
          el.historyMenu.style.left = "0";
          el.historyMenu.style.right = "auto";
        } else {
          el.historyMenu.style.left = "auto";
          el.historyMenu.style.right = "0";
        }
        el.btnHistory.setAttribute("aria-expanded", "true");
      } else {
        closeHistoryMenu();
      }
    });
  }
  document.addEventListener("click", (e) => {
    if (el.historyMenu && !el.historyMenu.classList.contains("hidden")) {
      if (!el.historyMenu.contains(e.target) && e.target !== el.btnHistory) {
        closeHistoryMenu();
      }
    }
  });

  // =========================================================================
  // Guide hors-ligne « Parler djeun » (traduction djeun -> français & nuances)
  // =========================================================================
  const DJEUN_LEXICON = [
    // Courant / Ado
    { expr: "Avoir la flemme / Être en mode…", cat: "courant", regLabel: "Courant / Ado", fr: "Manquer de motivation ou adopter une attitude précise", nuance: "Très courant à l’oral (ex. « en mode DND » pour Do Not Disturb, ne pas déranger).", exDjeun: "Aujourd’hui je suis en mode flemme.", exFr: "Aujourd’hui, je manque de motivation." },
    { expr: "Chiller", cat: "courant", regLabel: "Courant / Ado", fr: "Se détendre, ne rien faire, passer un moment tranquille", nuance: "De l’anglais to chill. Courant chez les ados et jeunes adultes.", exDjeun: "On va chiller au parc.", exFr: "Nous allons nous détendre au parc." },
    { expr: "Du coup", cat: "courant", regLabel: "Courant / Ado", fr: "Par conséquent, donc, alors", nuance: "Tic de langage très fréquent : à remplacer par « donc » ou « par conséquent » à l’écrit.", exDjeun: "Tu me prenais la tête, du coup j’arrête.", exFr: "Tu m’importunais, alors j’ai décidé d’arrêter." },
    { expr: "En vrai", cat: "courant", regLabel: "Courant / Ado", fr: "À vrai dire, franchement, honnêtement", nuance: "Très répandu à l’oral pour nuancer ou dire ce qu’on pense vraiment.", exDjeun: "En vrai, j’avais trop pas le moral.", exFr: "Franchement, je n’avais pas le moral." },
    { expr: "Frérot / Le sang / Mgl", cat: "courant", regLabel: "Courant / Ado", fr: "Ami proche, complice (mgl = « ma gueule »)", nuance: "Terme affectueux entre amis ; « mgl » est plus familier.", exDjeun: "Bien ou quoi le sang ?", exFr: "Comment vas-tu, mon ami ?" },
    { expr: "Jure / Juré", cat: "courant", regLabel: "Courant / Ado", fr: "Vraiment ? Sérieusement ? C’est vrai ?", nuance: "Exclamation d’étonnement très fréquente à l’oral.", exDjeun: "Jure t’as gagné ?", exFr: "Tu as vraiment gagné ?" },
    { expr: "Le crush", cat: "courant", regLabel: "Courant / Ado", fr: "La personne pour qui on a un coup de cœur", nuance: "Anglicisme entré dans l’usage courant des ados.", exDjeun: "J’ai croisé mon crush dans le couloir.", exFr: "J’ai croisé la personne qui me plaît dans le couloir." },
    { expr: "Osef", cat: "courant", regLabel: "Courant / Ado", fr: "On s’en moque, peu importe (acronyme de « on s’en fout »)", nuance: "Utilisé surtout par message ou à l’oral entre pairs ; familier.", exDjeun: "Osef de ce détail.", exFr: "Peu importe ce détail." },
    { expr: "Prendre la tête", cat: "courant", regLabel: "Courant / Ado", fr: "Agacer, contrarier, importuner, obséder", nuance: "Familier courant. Plus expressif qu’« embêter ».", exDjeun: "Arrête de me prendre la tête.", exFr: "Cesse de m’importuner." },
    { expr: "Relou", cat: "courant", regLabel: "Courant / Ado", fr: "Pénible, agaçant, contrariant (verlan de « lourd »)", nuance: "Familier courant, acceptable entre proches, à éviter en contexte professionnel.", exDjeun: "C’est un peu relou comme situation.", exFr: "Cette situation est assez pénible." },
    { expr: "T’abuses / Abuser", cat: "courant", regLabel: "Courant / Ado", fr: "Exagérer, dépasser les bornes", nuance: "Oral courant pour critiquer un prix, une attitude ou une demande.", exDjeun: "20 euros le sandwich, ils abusent !", exFr: "20 euros le sandwich, c’est vraiment exagéré !" },
    { expr: "Téma", cat: "courant", regLabel: "Courant / Ado", fr: "Regarde ! Observe ! (verlan de « mate »)", nuance: "Exclamation familière issue d’un mème populaire.", exDjeun: "Téma la taille du rat.", exFr: "Regarde la taille de ce rat." },
    { expr: "Trop pas", cat: "courant", regLabel: "Courant / Ado", fr: "Pas du tout, vraiment pas", nuance: "Emploi intensif oral (« trop » devant une négation) : incorrect à l’écrit soutenu.", exDjeun: "J’avais trop pas envie de venir.", exFr: "Je n’avais vraiment pas envie de venir." },
    { expr: "Wesh", cat: "courant", regLabel: "Courant / Ado", fr: "Salut / Quoi de neuf ? / Eh bien !", nuance: "Interjection d’accueil ou de surprise issue de l’arabe algérien (« comment ? »). Familier.", exDjeun: "Wesh, bien ou quoi ?", exFr: "Salut, comment vas-tu ?" },
    { expr: "Assumer (à 100 %)", cat: "courant", regLabel: "Courant / Jeunes adultes", fr: "Assumer pleinement ses choix, son style ou ses erreurs sans honte", nuance: "Employé souvent sans complément d’objet (« j’assume »).", exDjeun: "J’ai mis cette tenue, j’assume à 100 %.", exFr: "J’ai choisi cette tenue et je l’assume pleinement." },
    { expr: "Être en PLS", cat: "courant", regLabel: "Courant / Jeunes adultes", fr: "Être épuisé, malade, dépassé ou en lendemain de soirée difficile", nuance: "Référence humoristique à la Position Latérale de Sécurité.", exDjeun: "Après ce partiel, je suis en PLS.", exFr: "Après cet examen, je suis complètement épuisé." },
    { expr: "Faire un before / Un after", cat: "courant", regLabel: "Courant / Jeunes adultes", fr: "Boire un verre avant de sortir (before) ou prolonger après la fermeture (after)", nuance: "Anglicismes courants de la vie nocturne étudiante.", exDjeun: "On fait un before chez moi à 21h.", exFr: "Nous prenons un verre chez moi à 21h avant de sortir." },
    { expr: "Lâcher prise / Être chill", cat: "courant", regLabel: "Courant / Jeunes adultes", fr: "Être détendu, ne pas se prendre la tête", nuance: "Style apaisé et décontracté.", exDjeun: "Reste chill, on va y arriver.", exFr: "Reste détendu, nous allons y parvenir." },
    { expr: "Péter un câble / Un plomb", cat: "courant", regLabel: "Courant / Jeunes adultes", fr: "S’énerver brutalement ou perdre son sang-froid", nuance: "Familier très répandu à l’oral.", exDjeun: "Il a pété un câble en voyant la facture.", exFr: "Il a perdu son sang-froid en voyant la facture." },
    { expr: "Un bail / Les bails", cat: "courant", regLabel: "Courant / Jeunes adultes", fr: "Une histoire, une affaire, un rendez-vous ou une longue durée", nuance: "« Ça fait un bail » (= longtemps) vs « c’est quoi les bails ? » (= quoi de prévu ?).", exDjeun: "C’est quoi les bails ce soir ?", exFr: "Qu’est-ce qui est prévu ce soir ?" },

    // Urbain / Argot
    { expr: "Avoir le seum", cat: "urbain", regLabel: "Urbain / Argot", fr: "Être déçu, amer, contrarié ou frustré", nuance: "Issu de l’arabe maghrébin (« venin / rage »), passé dans le français familier.", exDjeun: "J’ai raté mon train, j’ai trop le seum.", exFr: "J’ai manqué mon train, je suis vraiment contrarié." },
    { expr: "C’est carré", cat: "urbain", regLabel: "Urbain / Argot", fr: "C’est bien fait, fiable, honnête, impeccable", nuance: "Très positif. Équivalent de « rigoureux » ou « sans problème ».", exDjeun: "T’inquiète, c’est carré.", exFr: "Ne vous inquiétez pas, tout est fiable et en ordre." },
    { expr: "C’est guez", cat: "urbain", regLabel: "Urbain / Argot", fr: "C’est nul, raté ou de mauvaise qualité", nuance: "Abréviation de « merguez ». Argot urbain négatif.", exDjeun: "Ton téléphone est complètement guez.", exFr: "Votre téléphone fonctionne très mal." },
    { expr: "C’est une dinguerie / Un poulet", cat: "urbain", regLabel: "Urbain / Argot", fr: "C’est incroyable, génial ou exceptionnel", nuance: "« Poulet » est un superlatif très positif (comme « un régal »).", exDjeun: "Ce film, c’est un poulet !", exFr: "Ce film est vraiment exceptionnel !" },
    { expr: "Chanmé", cat: "urbain", regLabel: "Urbain / Argot", fr: "Formidable, impressionnant (verlan de « méchant »)", nuance: "Argot positif malgré l’origine du mot.", exDjeun: "Ce concert était chanmé.", exFr: "Ce concert était remarquable." },
    { expr: "Charbonner", cat: "urbain", regLabel: "Urbain / Argot", fr: "Travailler dur, fournir beaucoup d’efforts", nuance: "Métaphore du travail intense, souvent valorisée.", exDjeun: "Il a charbonné pour avoir son bac.", exFr: "Il a travaillé avec acharnement pour réussir son bac." },
    { expr: "Cheh", cat: "urbain", regLabel: "Urbain / Argot", fr: "Bien fait pour toi ! (retour de bâton mérité)", nuance: "Exclamation moqueuse ou taquine, à proscrire dans un échange formel.", exDjeun: "Il a triché et perdu ? Cheh !", exFr: "Il a triché et perdu ? C’est bien fait." },
    { expr: "Chockbar (de bz)", cat: "urbain", regLabel: "Urbain / Argot", fr: "Stupéfait, sous le choc (verlan de « choqué »)", nuance: "La variante « de bz » (« de baisé ») est vulgaire : à éviter en contexte poli.", exDjeun: "Je suis chockbar par cette annonce.", exFr: "Je suis stupéfait par cette annonce." },
    { expr: "La hess", cat: "urbain", regLabel: "Urbain / Argot", fr: "La galère, le manque d’argent, une situation difficile", nuance: "Argot urbain très répandu.", exDjeun: "C’est la fin du mois, c’est la hess.", exFr: "La fin du mois est financièrement difficile." },
    { expr: "La street", cat: "urbain", regLabel: "Urbain / Argot", fr: "La rue, la culture urbaine, les codes de la débrouille", nuance: "Anglicisme désignant le milieu urbain ou l’expérience du terrain.", exDjeun: "C’est la street qui parle.", exFr: "C’est l’expérience de la rue qui s’exprime." },
    { expr: "Masterclass", cat: "urbain", regLabel: "Urbain / Argot", fr: "Performance ou œuvre parfaite, chef-d’œuvre", nuance: "Très positif, utilisé pour un film, un plat ou une prestation.", exDjeun: "Son concert était une masterclass.", exFr: "Son concert était magistral." },
    { expr: "Mytho / Cap", cat: "urbain", regLabel: "Urbain / Argot", fr: "Mensonge, vantardise (mythonner = mentir)", nuance: "« Cap » vient de l’anglais (cf. « No cap »).", exDjeun: "Arrête ton mytho, personne te croit.", exFr: "Cesse de mentir, personne ne vous croit." },
    { expr: "No cap", cat: "urbain", regLabel: "Urbain / Argot", fr: "Sans mentir, pour de vrai, authentiquement", nuance: "Anglicisme signifiant « sans exagération ».", exDjeun: "Meilleur match de l’année, no cap.", exFr: "C’était sans conteste le meilleur match de l’année." },
    { expr: "Taf / Tafer", cat: "urbain", regLabel: "Urbain / Argot", fr: "Travail / Travailler", nuance: "Familier très répandu à l’oral.", exDjeun: "Je dois tafer tard ce soir.", exFr: "Je dois travailler tard ce soir." },
    { expr: "Tracer", cat: "urbain", regLabel: "Urbain / Argot", fr: "Partir vite, s’en aller sans s’attarder", nuance: "Familier/argotique. Synonyme de « filer ».", exDjeun: "Allez, je trace, à plus.", exFr: "Je m’en vais, à bientôt." },
    { expr: "Vénère", cat: "urbain", regLabel: "Urbain / Argot", fr: "Très énervé, furieux (verlan d’« énervé »)", nuance: "Familier/argotique.", exDjeun: "Il était vénère après la réunion.", exFr: "Il était très contrarié après la réunion." },

    // TikTok / Gen Z
    { expr: "Aura (perdre de l’aura)", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Charisme, prestige social, prestance", nuance: "Trébucher en public fait « perdre 1000 points d’aura ».", exDjeun: "Il a trop d’aura quand il entre.", exFr: "Il dégage beaucoup de charisme en arrivant." },
    { expr: "Bader / Être en bad", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Déprimer, broyer du noir, être morose", nuance: "De l’anglais bad mood / bad trip.", exDjeun: "Cette musique me fait trop bader.", exFr: "Cette musique me rend mélancolique." },
    { expr: "Bad mood / Zéro vibe", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Mauvaise humeur, baisse de moral, manque d’entrain", nuance: "Anglicisme Gen Z exprimant un état d’esprit morose.", exDjeun: "J’étais en full bad mood hier.", exFr: "J’avais vraiment le moral à zéro hier." },
    { expr: "Banger / Pépite", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Œuvre, idée ou morceau exceptionnel, réussite totale", nuance: "« Pépite » est plus français et passe même à l’écrit léger.", exDjeun: "Ce film est un vrai banger.", exFr: "Ce film est une véritable réussite." },
    { expr: "Brainrot", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Sensation de cerveau « ramolli » par les vidéos courtes en boucle", nuance: "Mot-valise anglais désignant l’abrutissement numérique sur les réseaux.", exDjeun: "Arrête le brainrot sur TikTok.", exFr: "Cesse de regarder ces vidéos absurdes en boucle." },
    { expr: "Ça give", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Cela dégage une certaine énergie ou un style réussi", nuance: "De l’anglais « it’s giving ».", exDjeun: "Ta tenue ça give vraiment !", exFr: "Votre tenue dégage beaucoup d’allure !" },
    { expr: "Claqué / Éclaté au sol", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Nul, médiocre, raté, sans intérêt", nuance: "Expression imagée très critique, familière.", exDjeun: "Sa blague est éclatée au sol.", exFr: "Sa plaisanterie est vraiment ratée." },
    { expr: "Cringe / Malaisant", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Gênant, embarrassant, qui met mal à l’aise", nuance: "Anglicisme courant chez les jeunes.", exDjeun: "Arrête de danser comme ça, t’es cringe.", exFr: "Cessez de danser ainsi, c’est embarrassant." },
    { expr: "Être dans son prime", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Être au sommet de sa forme, de son talent ou de sa popularité", nuance: "De l’anglais prime (apogée).", exDjeun: "Ce joueur est dans son prime.", exFr: "Ce joueur est au sommet de sa forme." },
    { expr: "EZ", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Trop facile, sans difficulté (prononcé « izi », de easy)", nuance: "Issu des jeux vidéo compétitifs.", exDjeun: "Le contrôle d’aujourd’hui, EZ.", exFr: "L’évaluation d’aujourd’hui était très facile." },
    { expr: "Flex", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Frimer, étaler sa réussite ou ses biens", nuance: "Anglicisme familier.", exDjeun: "Il passe son temps à flex.", exFr: "Il passe son temps à se vanter." },
    { expr: "Flop / Floper", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Faire un bide total, rater une blague ou une publication", nuance: "Très utilisé sur les réseaux sociaux.", exDjeun: "Sa vidéo a complètement flopé.", exFr: "Sa vidéo n’a rencontré aucun succès." },
    { expr: "Ghoster", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Couper brutalement tout contact sans explication", nuance: "De l’anglais ghost (fantôme), surtout par message.", exDjeun: "Il m’a ghostée depuis trois jours.", exFr: "Il ne répond plus à mes messages depuis trois jours." },
    { expr: "Glow up", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Transformation physique ou mentale très positive", nuance: "À l’opposé de « glow down » (déclin).", exDjeun: "Il a fait un sacré glow up cet été.", exFr: "Il s’est beaucoup épanoui et amélioré cet été." },
    { expr: "GOAT", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Le meilleur de tous les temps (Greatest Of All Time)", nuance: "Titre honorifique très positif pour une personne ou une œuvre.", exDjeun: "C’est le GOAT de sa discipline.", exFr: "C’est la référence absolue dans son domaine." },
    { expr: "Hype", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Enthousiasmant, à la mode, qui suscite l’attente", nuance: "Anglicisme courant.", exDjeun: "Rien ne me hype ici.", exFr: "Rien ne m’enthousiasme ici." },
    { expr: "Mid", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Moyen, banal, sans grand intérêt (de middle)", nuance: "Jugement tiède plutôt dépréciatif.", exDjeun: "Le dernier épisode était un peu mid.", exFr: "Le dernier épisode était assez banal." },
    { expr: "PNJ", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Personne qui manque de personnalité ou suit sans réfléchir", nuance: "Acronyme de « Personnage Non-Joueur » (jeux vidéo). Peut devenir moqueur.", exDjeun: "Il réagit comme un PNJ.", exFr: "Il réagit de manière mécanique, sans recul." },
    { expr: "Quoicoubeh / Apagnan", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Jeu de mots absurde sans sens précis pour piéger « quoi ? / hein ? »", nuance: "Blague générationnelle de collégiens/lycéens, purement ludique.", exDjeun: "— Quoi ? — Quoicoubeh !", exFr: "Plaisanterie absurde sans signification littérale." },
    { expr: "Red flag / Green flag", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Signal d’alarme (comportement toxique) vs bon signe", nuance: "Très utilisé pour évaluer des relations ou attitudes.", exDjeun: "Ne jamais s’excuser, c’est un red flag.", exFr: "Ne jamais présenter d’excuses est un signal d’alerte." },
    { expr: "Six-seven (6-7)", cat: "genz", regLabel: "TikTok / Gen Z", fr: "Référence virale absurde répétée comme code de reconnaissance", nuance: "Issu de mèmes et musiques TikTok, sans sens littéral.", exDjeun: "Ils répètent 6-7 en boucle.", exFr: "Ils répètent une référence virale de connivence." },
    { expr: "Gaslighter", cat: "genz", regLabel: "Dating / Gen Z", fr: "Manipuler psychologiquement quelqu’un pour le faire douter de sa perception", nuance: "De l’anglais gaslighting (emprise psychologique). Utile pour nommer une manipulation.", exDjeun: "Il essaie de me gaslighter.", exFr: "Il tente de me manipuler pour me faire douter de ma mémoire." },
    { expr: "Love bombing", cat: "genz", regLabel: "Dating / Gen Z", fr: "Couvrir quelqu’un d’attentions excessives au début d’une relation pour le séduire ou manipuler", nuance: "Terme de psychologie populaire fréquent dans les discussions amoureuses.", exDjeun: "Méfie-toi, c’est du love bombing.", exFr: "Méfie-toi, cet excès d’attentions peut être manipulateur." },
    { expr: "Un ick", cat: "genz", regLabel: "Dating / Gen Z", fr: "Détail soudain chez quelqu’un qui coupe net toute attirance", nuance: "Anglicisme exprimant un blocage ou dégoût subit.", exDjeun: "Il a couru après son bus, ça m’a donné un ick.", exFr: "Ce détail m’a brusquement fait perdre toute attirance." },
    { expr: "Une situationship", cat: "genz", regLabel: "Dating / Gen Z", fr: "Relation amoureuse floue sans statut officiel de couple", nuance: "Mot-valise (situation + relationship), plus sérieux qu’un flirt mais non engagé.", exDjeun: "On est dans une situationship depuis six mois.", exFr: "Nous vivons une relation amoureuse sans statut défini depuis six mois." },

    // Vulgaire / À éviter (et termes à surveiller — harcèlement)
    { expr: "Bodycount", cat: "vulgaire", regLabel: "À surveiller / Intime", fr: "Nombre de partenaires sexuels d’une personne", nuance: "Souvent utilisé au collège pour lancer des rumeurs ou pratiquer le slut-shaming.", exDjeun: "Ils se moquent de son bodycount.", exFr: "Alerte : rumeur et humiliation liées à la vie intime." },
    { expr: "Ça me saoule", cat: "vulgaire", regLabel: "Familier fort / À éviter", fr: "Cela m’ennuie profondément, cela m’excède", nuance: "Très familier : préférer « cela me pèse » ou « cela me lasse ».", exDjeun: "Tout me saoule ici.", exFr: "Tout me déplaît ici." },
    { expr: "C’est mort / Nique tout", cat: "vulgaire", regLabel: "Vulgaire / À proscrire", fr: "C’est hors de question / Cela gâche tout", nuance: "« Niquer » est grossier/vulgaire : à proscrire dans tout contexte poli.", exDjeun: "Laisse tomber, c’est mort.", exFr: "C’est impossible, n’y comptez pas." },
    { expr: "FDP / NTM / TG", cat: "vulgaire", regLabel: "Vulgaire / Insulte", fr: "Acronymes d’insultes graves (ta gueule, etc.)", nuance: "Souvent masqués en sigles pour contourner la modération ; très violents contre un élève isolé.", exDjeun: "TG dans le chat.", exFr: "Injonction brutale et insultante à se taire." },
    { expr: "Feuj / Rebeu / Renois", cat: "vulgaire", regLabel: "Contextuel / Vigilance", fr: "Verlan de juif, arabe, noir", nuance: "Neutres entre amis, mais peuvent devenir stigmatisants selon le ton et le contexte d’exclusion.", exDjeun: "Mon pote rebeu.", exFr: "Mon ami d’origine maghrébine (attention au contexte)." },
    { expr: "Foutre le camp", cat: "vulgaire", regLabel: "Vulgaire / À éviter", fr: "Partir précipitamment, quitter un endroit", nuance: "Vulgaire : à éviter en contexte formel, scolaire ou professionnel.", exDjeun: "J’ai décidé de foutre le camp.", exFr: "J’ai décidé de partir." },
    { expr: "Kys (Kill Yourself)", cat: "vulgaire", regLabel: "Alerte grave / À proscrire", fr: "Incitation au suicide (« suicide-toi »)", nuance: "Acronyme anglais fréquent dans les jeux en ligne et TikTok : alerte sérieuse de cyberharcèlement.", exDjeun: "Commentaire « kys » sous un post.", exFr: "Message grave d’incitation à l’automutilation à signaler." },
    { expr: "Mongol / Triso / Autiste", cat: "vulgaire", regLabel: "Péjoratif / À proscrire", fr: "Détournement insultant de handicaps pour dire « idiot »", nuance: "Usage validiste et très blessant : à proscrire.", exDjeun: "Arrête de faire le triso.", exFr: "Cesse d’agir de façon inconsidérée (insulte à éviter)." },
    { expr: "PD / Tapette / Gouine", cat: "vulgaire", regLabel: "Insulte homophobe", fr: "Insultes homophobes employées à tort comme « faible »", nuance: "Propos discriminatoires graves, fréquents en cour de récréation.", exDjeun: "Fais pas ta tapette.", exFr: "Insulte homophobe à proscrire totalement." },
    { expr: "Ratio", cat: "vulgaire", regLabel: "Moquerie / Réseaux", fr: "Humilier publiquement quelqu’un en obtenant plus de likes que lui", nuance: "À l’oral, dire « ratio » sert à couper la parole et ridiculiser devant le groupe.", exDjeun: "Ratio, t’as rien à dire.", exFr: "Tentative de discréditer publiquement son interlocuteur." },
    { expr: "Schlag", cat: "vulgaire", regLabel: "Insulte / Dégradant", fr: "À l’origine toxicomane ; insulte pour « sale / négligé / minable »", nuance: "Péjoratif et méprisant : à éviter.", exDjeun: "Il a une tête de schlag.", exFr: "Il a l’air très négligé (formulation insultante)." },
    { expr: "Se casser / Se barrer", cat: "vulgaire", regLabel: "Vulgaire / À éviter", fr: "Partir, s’en aller, quitter les lieux", nuance: "Très familier à vulgaire (« se barrer ») : à éviter absolument à l’écrit pro ou poli.", exDjeun: "Je te préviens, je me barre.", exFr: "Je vous informe que je m’en vais." },
    { expr: "Tchoin / Keh / Charo / Simp", cat: "vulgaire", regLabel: "Sexiste / Réputation", fr: "Insultes sexistes (tchoin/keh) ou moqueries (charo = dragueur, simp = soumis)", nuance: "Asymétrie sexiste forte et pratique fréquente de slut-shaming au collège.", exDjeun: "C’est qu’un simp.", exFr: "Moquerie visant un garçon jugé trop attentionné." },
    { expr: "Un(e) victime / Random / Bot", cat: "vulgaire", regLabel: "Harcèlement / Rejet", fr: "Cible facile (« victime »), personne insignifiante (« random »), lent/stupide (« bot »)", nuance: "Marqueurs directs de mise à l’écart ou de harcèlement scolaire lorsqu’ils sont répétés en groupe.", exDjeun: "C’est juste un random / un bot.", exFr: "Propos méprisant visant à isoler quelqu’un." },
  ];

  const djeunEl = {
    railBtn: document.getElementById("rail-djeun"),
    backdrop: document.getElementById("djeun-backdrop"),
    closeBtn: document.getElementById("btn-close-djeun"),
    filterBar: document.getElementById("djeun-filter-bar"),
    sortBar: document.getElementById("djeun-sort-bar"),
    searchInput: document.getElementById("djeun-search"),
    grid: document.getElementById("djeun-grid"),
  };
  let activeDjeunCat = "index";
  let activeDjeunSort = "alpha";
  const DJEUN_CAT_ORDER = { courant: 0, urbain: 1, genz: 2, vulgaire: 3 };

  function renderDjeunGrid() {
    if (!djeunEl.grid) return;
    if (djeunEl.sortBar) {
      djeunEl.sortBar.classList.toggle("hidden", activeDjeunCat !== "index");
    }
    const q = djeunEl.searchInput ? djeunEl.searchInput.value.trim().toLowerCase() : "";
    let filtered = DJEUN_LEXICON.filter((item) => {
      if (activeDjeunCat !== "index" && item.cat !== activeDjeunCat) {
        return false;
      }
      if (!q) return true;
      return (
        item.expr.toLowerCase().includes(q) ||
        item.fr.toLowerCase().includes(q) ||
        item.nuance.toLowerCase().includes(q)
      );
    });
    if (activeDjeunCat === "index") {
      filtered = [...filtered].sort((a, b) => {
        if (activeDjeunSort === "cat") {
          const cmp = (DJEUN_CAT_ORDER[a.cat] ?? 9) - (DJEUN_CAT_ORDER[b.cat] ?? 9);
          if (cmp !== 0) return cmp;
        }
        return a.expr.localeCompare(b.expr, "fr");
      });
    }
    if (filtered.length === 0) {
      djeunEl.grid.innerHTML =
        '<div class="empty-state"><p class="empty-title">Aucune expression trouvée</p><p class="empty-desc">Essayez un autre mot-clé ou réinitialisez le filtre.</p></div>';
      return;
    }
    djeunEl.grid.innerHTML = filtered
      .map(
        (item) => `
      <article class="fig-card">
        <div class="fig-card-head">
          <h3 class="fig-name">${escapeHtml(item.expr)}</h3>
          <span class="djeun-reg-badge djeun-reg-${escapeHtml(item.cat)}">${escapeHtml(item.regLabel)}</span>
        </div>
        <p class="fig-def"><strong>Français clair :</strong> ${escapeHtml(item.fr)}</p>
        <p class="fig-row"><strong>Nuance :</strong> ${escapeHtml(item.nuance)}</p>
        <p class="fig-row"><em>« ${escapeHtml(item.exDjeun)} »</em> → <strong>« ${escapeHtml(item.exFr)} »</strong></p>
      </article>`
      )
      .join("");
  }

  function openDjeun() {
    if (isSettingsOpen() && settingsDirty) {
      requestCloseSettings(() => openDjeun());
      return;
    }
    forceCloseSettings();
    closeHelp();
    closeLexicon();
    closeFigures();
    closeForgotten();
    closeNotebook();
    renderDjeunGrid();
    if (djeunEl.backdrop) {
      djeunEl.backdrop.classList.remove("hidden");
      djeunEl.backdrop.setAttribute("aria-hidden", "false");
    }
    if (djeunEl.railBtn) djeunEl.railBtn.classList.add("active");
    if (djeunEl.searchInput) djeunEl.searchInput.focus();
  }

  function closeDjeun() {
    if (!djeunEl.backdrop) return;
    djeunEl.backdrop.classList.add("hidden");
    djeunEl.backdrop.setAttribute("aria-hidden", "true");
    if (djeunEl.railBtn) djeunEl.railBtn.classList.remove("active");
  }

  if (djeunEl.railBtn) djeunEl.railBtn.addEventListener("click", openDjeun);
  if (djeunEl.closeBtn) djeunEl.closeBtn.addEventListener("click", closeDjeun);
  if (djeunEl.backdrop) {
    djeunEl.backdrop.addEventListener("click", (e) => {
      if (e.target === djeunEl.backdrop) closeDjeun();
    });
  }
  if (djeunEl.searchInput) {
    djeunEl.searchInput.addEventListener("input", renderDjeunGrid);
  }
  if (djeunEl.filterBar) {
    djeunEl.filterBar.querySelectorAll("[data-djeun-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDjeunCat = btn.dataset.djeunCat || "all";
        djeunEl.filterBar.querySelectorAll("[data-djeun-cat]").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        renderDjeunGrid();
      });
    });
  }
  if (djeunEl.sortBar) {
    djeunEl.sortBar.querySelectorAll("[data-djeun-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDjeunSort = btn.dataset.djeunSort || "alpha";
        djeunEl.sortBar.querySelectorAll("[data-djeun-sort]").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        renderDjeunGrid();
      });
    });
  }

  // =========================================================================
  // Guide hors-ligne « Figures de style » (14 figures, 4 familles, sources)
  // =========================================================================
  const STYLE_FIGURES_CATALOG = [
    {
      id: "comparaison",
      name: "Comparaison",
      familyKey: "analogie",
      familyLabel: "Analogie",
      definition: "Rapprochement explicite entre deux éléments grâce à un outil de comparaison (« comme », « tel », « semblable à », « pareil à »).",
      interest: "Rend une idée abstraite immédiatement visuelle, claire et pédagogique sans perdre le lecteur.",
      examples: [
        "Il avance prudemment comme un funambule sur un fil.",
        "Sa voix était douce comme du velours.",
      ],
      risk: "modéré",
      heaviness: "Enchaîner plusieurs comparaisons (« comme…, tel… ») ou utiliser des clichés éculés (« fort comme un bœuf ») alourdit le texte et dilue sa force.",
    },
    {
      id: "metaphore",
      name: "Métaphore",
      familyKey: "analogie",
      familyLabel: "Analogie",
      definition: "Rapprochement direct et implicite entre deux réalités, sans outil de comparaison.",
      interest: "Frappe davantage l’imagination que la comparaison ; crée une image dense, poétique ou mémorable.",
      examples: [
        "Ce projet est un chantier titanesque.",
        "Les nuages sont des voiles d’encre au-dessus de la ville.",
      ],
      risk: "modéré",
      heaviness: "Attention aux métaphores filées trop longues ou incohérentes (« mêler deux images ») : dans un texte professionnel, une image simple suffit.",
    },
    {
      id: "personnification",
      name: "Personnification",
      familyKey: "analogie",
      familyLabel: "Analogie",
      definition: "Attribution de traits, d’actions ou d’émotions humaines à un objet, une idée ou un animal.",
      interest: "Donne vie à un récit ou à une explication technique en créant de la proximité et de l’émotion.",
      examples: [
        "Le vent hurle derrière les volets.",
        "Le serveur refuse obstinément de répondre ce matin.",
      ],
      risk: "faible",
      heaviness: "Dans un écrit factuel ou juridique, trop de personnifications peuvent paraître enfantines ou flouter la responsabilité réelle.",
    },
    {
      id: "hyperbole",
      name: "Hyperbole",
      familyKey: "amplification",
      familyLabel: "Amplification et insistance",
      definition: "Exagération marquée d’une idée, d’une quantité ou d’un sentiment au-delà du réel.",
      interest: "Souligne fortement l’émotion, l’urgence, l’admiration ou l’ironie pour capter l’attention.",
      examples: [
        "Je vous l’ai déjà répété mille fois.",
        "Ce rapport pèse une tonne.",
      ],
      risk: "élevé",
      heaviness: "À manier avec parcimonie : abusée à l’écrit (« incroyable », « catastrophique », « énorme »), elle crée de l’emphase creuse et fait perdre en crédibilité.",
    },
    {
      id: "gradation",
      name: "Gradation",
      familyKey: "amplification",
      familyLabel: "Amplification et insistance",
      definition: "Succession de termes ordonnés selon une intensité croissante (climax) ou décroissante.",
      interest: "Crée un rythme dramatique ou persuasif qui conduit le lecteur jusqu’au point culminant.",
      examples: [
        "Va, cours, vole et nous venge.",
        "Il a hésité, puis douté, puis fini par renoncer.",
      ],
      risk: "modéré",
      heaviness: "Au-delà de trois termes, l’énumération risque de devenir lourde et théâtrale ; préférez un rythme ternaire net.",
    },
    {
      id: "anaphore",
      name: "Anaphore",
      familyKey: "amplification",
      familyLabel: "Amplification et insistance",
      definition: "Répétition d’un même mot ou groupe de mots en début de phrase, de proposition ou de vers.",
      interest: "Martèle une conviction, structure un discours et installe une cadence immédiatement reconnaissable.",
      examples: [
        "Partir pour comprendre. Partir pour changer. Partir pour grandir.",
        "Il faut vérifier les faits, il faut citer les sources, il faut rester clair.",
      ],
      risk: "élevé",
      heaviness: "En dehors d’un discours oratoire ou poétique, elle passe vite pour une simple répétition involontaire qui alourdit la lecture.",
    },
    {
      id: "antithese",
      name: "Antithèse",
      familyKey: "opposition",
      familyLabel: "Opposition et atténuation",
      definition: "Contraste net entre deux idées, deux mots ou deux structures symétriques dans la même phrase.",
      interest: "Clarifie un dilemme, renforce un argument et produit des formules percutantes faciles à retenir.",
      examples: [
        "Il promet la simplicité mais livre la complexité.",
        "Les paroles passent, les écrits restent.",
      ],
      risk: "faible",
      heaviness: "Enchaîner trop de phrases binaires (« pas X, mais Y ») rend le ton mécanique et artificiellement solennel.",
    },
    {
      id: "oxymore",
      name: "Oxymore",
      familyKey: "opposition",
      familyLabel: "Opposition et atténuation",
      definition: "Alliance directe, côte à côte, de deux mots de sens contraire au sein d’un même groupe.",
      interest: "Condense un paradoxe en une seule expression frappante qui invite à réfléchir.",
      examples: [
        "Une obscure clarté.",
        "Un silence assourdissant.",
      ],
      risk: "modéré",
      heaviness: "Plusieurs formules sont devenues des clichés (« urgence calme », « silence assourdissant ») ; réservez-la à une vraie nuance.",
    },
    {
      id: "euphemisme",
      name: "Euphémisme",
      familyKey: "opposition",
      familyLabel: "Opposition et atténuation",
      definition: "Formulation adoucie pour évoquer une réalité dure, gênante ou choquante.",
      interest: "Apporte du tact, de la diplomatie ou de la pudeur dans un message délicat.",
      examples: [
        "Il nous a quittés hier soir (pour « il est mort »).",
        "Un ajustement d’effectifs (pour « des licenciements »).",
      ],
      risk: "modéré",
      heaviness: "En excès, il vire à la langue de bois : il rallonge la phrase et brouille la transparence du propos.",
    },
    {
      id: "litote",
      name: "Litote",
      familyKey: "opposition",
      familyLabel: "Opposition et atténuation",
      definition: "Dire moins pour suggérer davantage, souvent par une tournure négative.",
      interest: "Donne de la retenue élégante, de l’humour pince-sans-rire ou une force d’insistance subtile.",
      examples: [
        "Ce n’est pas faux (pour « c’est tout à fait vrai »).",
        "Va, je ne te hais point (pour « je t’aime »).",
      ],
      risk: "faible",
      heaviness: "Trop de doubles négations (« il n’est pas impossible que… ») ralentissent la compréhension et rendent la phrase hésitante.",
    },
    {
      id: "periphrase",
      name: "Périphrase",
      familyKey: "substitution",
      familyLabel: "Substitution et sonorité",
      definition: "Expression développée remplaçant un mot unique pour décrire l’objet ou l’être autrement.",
      interest: "Évite une répétition immédiate ou met en lumière une qualité précise du référent.",
      examples: [
        "La Ville Lumière (pour Paris).",
        "Le roi des animaux (pour le lion).",
      ],
      risk: "élevé",
      heaviness: "C’est l’une des premières sources de lourdeur : multiplier les périphrases alourdit inutilement le texte là où un mot juste suffit.",
    },
    {
      id: "metonymie",
      name: "Métonymie",
      familyKey: "substitution",
      familyLabel: "Substitution et sonorité",
      definition: "Remplacement d’un mot par un autre uni par un lien logique (contenant/contenu, lieu/institution, outil/métier).",
      interest: "Resserre l’expression et apporte un ton naturel, vif ou journalistique.",
      examples: [
        "Boire un verre (le contenant pour le contenu).",
        "L’Élysée a publié un communiqué (le lieu pour la présidence).",
      ],
      risk: "faible",
      heaviness: "Très fluide lorsqu’elle est usuelle ; elle ne devient lourde ou obscure que si le lien logique reste ambigu pour le lecteur.",
    },
    {
      id: "alliteration",
      name: "Allitération",
      familyKey: "substitution",
      familyLabel: "Substitution et sonorité",
      definition: "Répétition rapprochée d’un même son consonantique dans une phrase ou un vers.",
      interest: "Crée une harmonie imitative ou un effet rythmique qui renforce le sens (sifflement, dureté, rapidité).",
      examples: [
        "Pour qui sont ces serpents qui sifflent sur vos têtes ?",
        "Le bruit brusque des branches brisées.",
      ],
      risk: "modéré",
      heaviness: "Involontaire en prose (« ces solutions suscitent souvent… »), elle produit une cacophonie agaçante à l’oreille et freine la lecture à voix haute.",
    },
    {
      id: "assonance",
      name: "Assonance",
      familyKey: "substitution",
      familyLabel: "Substitution et sonorité",
      definition: "Répétition rapprochée d’un même son vocalique (voyelle) dans une phrase ou un vers.",
      interest: "Installe une musicalité douce, mélancolique, ample ou entêtante.",
      examples: [
        "Les sanglots longs des violons de l’automne.",
        "Tout m’afflige et me nuit et conspire à me nuire.",
      ],
      risk: "modéré",
      heaviness: "Comme l’allitération, trop de voyelles identiques non voulues (« il faudra avoir à… ») créent un écho disgracieux et alourdissent la phrase.",
    },
  ];

  const STYLE_FIGURES_SOURCES = [
    {
      label: "Alloprof — Les figures de style",
      url: "https://www.alloprof.qc.ca/fr/eleves/bv/francais/les-figures-de-style-secondaire-4-5-f1349",
    },
    {
      label: "Projet Voltaire — Les figures de style",
      url: "https://www.projet-voltaire.fr/ressources/les-figures-de-style/",
    },
    {
      label: "Scribbr — Figures de style en français",
      url: "https://www.scribbr.fr/elements-linguistiques/les-figures-de-style-en-francais/",
    },
    {
      label: "Wikipédia — Figure de style",
      url: "https://fr.wikipedia.org/wiki/Figure_de_style",
    },
    {
      label: "Cours Legendre — Liste complète",
      url: "https://cours-legendre.fr/liste-des-figures-de-style/",
    },
    {
      label: "Français Facile — Exercices & synthèse",
      url: "https://www.francaisfacile.com/cgi2/myexam/voir2.php?id=42796",
    },
    {
      label: "Superprof — Comparaison, métaphore, allégorie",
      url: "https://www.superprof.fr/ressources/francais/francais-3eme/comparaison-metaphore-allegorie.html",
    },
  ];

  const figEl = {
    railBtn: document.getElementById("rail-figures"),
    backdrop: document.getElementById("figures-backdrop"),
    closeBtn: document.getElementById("btn-close-figures"),
    filterBar: document.getElementById("figures-filter-bar"),
    body: document.getElementById("figures-body"),
    contextCard: document.getElementById("figures-context-card"),
    grid: document.getElementById("figures-grid"),
    sourcesList: document.getElementById("figures-sources-list"),
  };

  let activeFigureFamily = "all";

  function normalizeFigureId(raw) {
    return String(raw || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z]/g, "");
  }

  function figureFamilyCssClass(familyOrId) {
    const k = normalizeFigureId(familyOrId);
    if (k.includes("analog") || ["comparaison", "metaphore", "personnification"].includes(k)) {
      return "is-analogie";
    }
    if (k.includes("amplif") || k.includes("insist") || ["hyperbole", "gradation", "anaphore"].includes(k)) {
      return "is-amplification";
    }
    if (k.includes("oppos") || k.includes("attenu") || ["antithese", "oxymore", "euphemisme", "litote"].includes(k)) {
      return "is-opposition";
    }
    return "is-substitution";
  }

  function renderFiguresSources() {
    if (!figEl.sourcesList) return;
    figEl.sourcesList.innerHTML = STYLE_FIGURES_SOURCES.map(
      (s) =>
        `<a class="fig-source-link" href="${escapeHtml(s.url)}" data-external-url="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.label)} ↗</a>`
    ).join("");
    figEl.sourcesList.querySelectorAll("[data-external-url]").forEach((a) => {
      a.addEventListener("click", (e) => {
        if (isTauri) {
          e.preventDefault();
          openExternalUrl(a.dataset.externalUrl);
        }
      });
    });
  }

  function renderFiguresGrid(familyKey = "all", highlightId = "") {
    if (!figEl.grid) return;
    activeFigureFamily = familyKey;
    if (figEl.filterBar) {
      figEl.filterBar.querySelectorAll("[data-fig-family]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.figFamily === familyKey);
      });
    }
    const items =
      familyKey === "all"
        ? STYLE_FIGURES_CATALOG
        : STYLE_FIGURES_CATALOG.filter((f) => f.familyKey === familyKey);
    const normHighlight = normalizeFigureId(highlightId);

    figEl.grid.innerHTML = items
      .map((f) => {
        const isHl = normHighlight && f.id === normHighlight;
        return `
          <article class="fig-card ${isHl ? "is-highlighted" : ""}" data-fig-card-id="${escapeHtml(f.id)}">
            <div class="fig-card-head">
              <h3 class="fig-card-name">${escapeHtml(f.name)}</h3>
              <span class="fig-family-badge is-${escapeHtml(f.familyKey)}">${escapeHtml(f.familyLabel)}</span>
            </div>
            <p class="fig-def">${escapeHtml(f.definition)}</p>
            <div class="fig-row"><strong>Intérêt &amp; effet :</strong> ${escapeHtml(f.interest)}</div>
            <ul class="fig-examples">
              ${f.examples.map((ex) => `<li>« ${escapeHtml(ex)} »</li>`).join("")}
            </ul>
            <div class="fig-heaviness">
              <span class="fig-risk-tag">Lourdeur (${escapeHtml(f.risk)})</span>
              ${escapeHtml(f.heaviness)}
            </div>
          </article>
        `;
      })
      .join("");

    if (normHighlight) {
      const target = figEl.grid.querySelector(`[data-fig-card-id="${normHighlight}"]`);
      if (target) {
        setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
      }
    }
  }

  function renderDetectedFigureContext(detectedItem) {
    if (!figEl.contextCard) return;
    if (!detectedItem) {
      figEl.contextCard.classList.add("hidden");
      figEl.contextCard.innerHTML = "";
      return;
    }
    const normId = normalizeFigureId(detectedItem.id || detectedItem.name);
    const ref = STYLE_FIGURES_CATALOG.find((f) => f.id === normId);
    figEl.contextCard.innerHTML = `
      <div class="fig-context-head">
        <span class="fig-context-title">Détectée dans votre texte : ${escapeHtml(detectedItem.name || (ref ? ref.name : "Figure"))}</span>
        <span class="fig-family-badge ${escapeHtml(figureFamilyCssClass(detectedItem.family || normId))}">${escapeHtml(detectedItem.family || (ref ? ref.familyLabel : ""))}</span>
      </div>
      ${detectedItem.excerpt ? `<div class="fig-context-excerpt">« ${escapeHtml(detectedItem.excerpt)} »</div>` : ""}
      <div class="fig-context-steps">
        <div class="fig-context-step"><strong>1. Procédé repéré :</strong><br />${escapeHtml(detectedItem.procedure || (ref ? ref.definition : "—"))}</div>
        <div class="fig-context-step"><strong>2. Figure nommée :</strong><br />${escapeHtml(detectedItem.name || (ref ? ref.name : "—"))}</div>
        <div class="fig-context-step"><strong>3. Effet visé :</strong><br />${escapeHtml(detectedItem.effect || (ref ? ref.interest : "—"))}</div>
      </div>
      ${detectedItem.heaviness_note ? `<div class="fig-row"><strong>Note de lourdeur :</strong> ${escapeHtml(detectedItem.heaviness_note)}</div>` : ""}
    `;
    figEl.contextCard.classList.remove("hidden");
    if (figEl.body) figEl.body.scrollTop = 0;
  }

  function openFigures(focusId = "", detectedItem = null) {
    if (!figEl.backdrop) return;
    if (isSettingsOpen() && settingsDirty) {
      requestCloseSettings(() => openFigures(focusId, detectedItem));
      return;
    }
    forceCloseSettings();
    closeHelp();
    closeLexicon();
    closeForgotten();
    renderFiguresSources();
    const normFocus = normalizeFigureId(focusId || (detectedItem && (detectedItem.id || detectedItem.name)));
    renderDetectedFigureContext(detectedItem);
    renderFiguresGrid("all", normFocus);
    figEl.backdrop.classList.remove("hidden");
    figEl.backdrop.setAttribute("aria-hidden", "false");
    if (figEl.railBtn) figEl.railBtn.classList.add("active");
  }

  function closeFigures() {
    if (!figEl.backdrop) return;
    figEl.backdrop.classList.add("hidden");
    figEl.backdrop.setAttribute("aria-hidden", "true");
    if (figEl.railBtn) figEl.railBtn.classList.remove("active");
  }

  if (figEl.railBtn) figEl.railBtn.addEventListener("click", () => openFigures());
  if (figEl.closeBtn) figEl.closeBtn.addEventListener("click", closeFigures);
  if (figEl.backdrop) {
    figEl.backdrop.addEventListener("click", (e) => {
      if (e.target === figEl.backdrop) closeFigures();
    });
  }
  if (figEl.filterBar) {
    figEl.filterBar.querySelectorAll("[data-fig-family]").forEach((btn) => {
      btn.addEventListener("click", () => {
        renderFiguresGrid(btn.dataset.figFamily || "all", "");
      });
    });
  }

  function initLexiconScrollHint() {
    const bar = document.getElementById("lexicon-bar");
    const leftHint = document.getElementById("lexicon-scroll-hint-left");
    const rightHint = document.getElementById("lexicon-scroll-hint");
    if (!bar || (!leftHint && !rightHint)) return;
    const syncHint = () => {
      if (leftHint) {
        const canScrollLeft = bar.scrollLeft > 8;
        leftHint.classList.toggle("is-hidden", !canScrollLeft);
      }
      if (rightHint) {
        const canScrollRight = bar.scrollWidth - bar.clientWidth - bar.scrollLeft > 8;
        rightHint.classList.toggle("is-hidden", !canScrollRight);
      }
    };
    if (leftHint) {
      leftHint.addEventListener("click", () => {
        bar.scrollBy({ left: -160, behavior: "smooth" });
      });
    }
    if (rightHint) {
      rightHint.addEventListener("click", () => {
        bar.scrollBy({ left: 160, behavior: "smooth" });
      });
    }
    bar.addEventListener("scroll", syncHint, { passive: true });
    window.addEventListener("resize", syncHint);
    syncHint();
  }

  const transitivityBackdrop = document.getElementById("transitivity-backdrop");
  const transitivityCloseBtn = document.getElementById("btn-close-transitivity");

  function openTransitivity() {
    if (!transitivityBackdrop) return;
    transitivityBackdrop.classList.remove("hidden");
    transitivityBackdrop.setAttribute("aria-hidden", "false");
  }

  function closeTransitivity() {
    if (!transitivityBackdrop) return;
    transitivityBackdrop.classList.add("hidden");
    transitivityBackdrop.setAttribute("aria-hidden", "true");
  }

  if (transitivityCloseBtn) transitivityCloseBtn.addEventListener("click", closeTransitivity);
  if (transitivityBackdrop) {
    transitivityBackdrop.addEventListener("click", (e) => {
      if (e.target === transitivityBackdrop) closeTransitivity();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && transitivityBackdrop && !transitivityBackdrop.classList.contains("hidden")) {
      closeTransitivity();
    }
  });

  // Init thème & réglages
  const savedTheme = localStorage.getItem("plume-theme");
  if (savedTheme === "dark" || (!savedTheme && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
    document.documentElement.dataset.theme = "dark";
  }
  initLexiconScrollHint();
  updateInputStats();
  loadSettings().finally(consumePendingServiceAction);
})();
