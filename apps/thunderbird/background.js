// Arrière-plan Thunderbird MailExtension (MV2) — pont local, Plume Web et API directes
(function () {
  "use strict";

  const api = globalThis.browser || globalThis.chrome;
  const P = globalThis.PlumePrompts;

  const DEFAULT_PROVIDER_CHAIN = ["gemini", "groq", "languagetool", "mistral"];
  const DEFAULT_LANGUAGETOOL_URL = "https://api.languagetool.org/v2/check";
  const MISTRAL_API_URL = "https://api.mistral.ai/v1/chat/completions";
  const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
  const GROQ_MODEL_FALLBACKS = [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
  ];

  const DEFAULT_SETTINGS = {
    providerMode: "auto", // "auto" | "bridge" | "web" | "direct"
    providerChain: DEFAULT_PROVIDER_CHAIN,
    bridgePort: 47831,
    webServerUrl: "",
    geminiApiKey: "",
    model: "gemini-3.5-flash-lite",
    thinkingLevel: "low",
    groqApiKey: "",
    groqModel: "openai/gpt-oss-120b",
    mistralApiKey: "",
    mistralModel: "mistral-small-latest",
    languagetoolEnabled: true,
    languagetoolUrl: "",
    preserveMarkup: true,
  };

  function normalizeProviderChain(raw) {
    const out = [];
    if (Array.isArray(raw)) {
      for (const id of raw) {
        if (DEFAULT_PROVIDER_CHAIN.includes(id) && !out.includes(id)) out.push(id);
      }
    }
    for (const id of DEFAULT_PROVIDER_CHAIN) {
      if (!out.includes(id)) out.push(id);
    }
    return out;
  }

  function normalizeModelName(name) {
    const stripped = String(name || "").trim().replace(/^models\//, "");
    if (
      !stripped ||
      stripped === "gemini-2.5-flash" ||
      stripped === "gemini-2.5-pro" ||
      stripped === "gemini-2.0-flash"
    ) {
      return "gemini-3.5-flash-lite";
    }
    if (stripped === "gemini-3.5-flash") return "gemini-3.6-flash";
    return stripped;
  }

  async function getSettings() {
    const stored = await api.storage.local.get(DEFAULT_SETTINGS);
    const merged = { ...DEFAULT_SETTINGS, ...stored };
    merged.model = normalizeModelName(merged.model);
    merged.providerChain = normalizeProviderChain(merged.providerChain);
    return merged;
  }

  async function registerComposeScript() {
    if (!api.composeScripts || typeof api.composeScripts.register !== "function") return;
    try {
      await api.composeScripts.register({
        js: [{ file: "compose_script.js" }],
      });
    } catch (_) {
      // Déjà enregistré ou version Thunderbird ne nécessitant pas de ré-enregistrement
    }
  }

  function setupContextMenus() {
    const menuApi = api.menus || api.contextMenus;
    if (!menuApi) return;
    menuApi.removeAll(() => {
      const items = [
        { id: "plume-tb-strict", title: "Plume — Correction stricte" },
        { id: "plume-tb-style", title: "Plume — Style & lourdeurs" },
        { id: "plume-tb-reformulate", title: "Plume — Reformuler (7 tons)" },
        { id: "plume-tb-sep", type: "separator" },
        { id: "plume-tb-dict", title: "Plume — Dictionnaire" },
        { id: "plume-tb-conj", title: "Plume — Conjugaison" },
        { id: "plume-tb-syn", title: "Plume — Synonymes" },
        { id: "plume-tb-ant", title: "Plume — Antonymes" },
      ];
      for (const item of items) {
        menuApi.create({
          ...item,
          contexts: ["selection", "compose_body"],
        });
      }
    });
  }

  api.runtime.onInstalled.addListener(() => {
    registerComposeScript();
    setupContextMenus();
  });

  if (api.runtime.onStartup) {
    api.runtime.onStartup.addListener(() => {
      registerComposeScript();
      setupContextMenus();
    });
  }
  registerComposeScript();
  setupContextMenus();

  const menuApi = api.menus || api.contextMenus;
  if (menuApi && menuApi.onClicked) {
    menuApi.onClicked.addListener(async (info, tab) => {
      const id = String(info.menuItemId || "");
      if (!id.startsWith("plume-tb-")) return;

      const selectedText = String(info.selectionText || "").trim();
      let action = { tab: "analyze", mode: "strict", text: selectedText };
      if (id === "plume-tb-style") action = { tab: "analyze", mode: "style_check", text: selectedText };
      else if (id === "plume-tb-reformulate") action = { tab: "analyze", mode: "reformulate", text: selectedText };
      else if (id === "plume-tb-dict") action = { tab: "lexicon", kind: "dictionary", word: selectedText };
      else if (id === "plume-tb-conj") action = { tab: "lexicon", kind: "conjugation", word: selectedText };
      else if (id === "plume-tb-syn") action = { tab: "lexicon", kind: "synonyms", word: selectedText };
      else if (id === "plume-tb-ant") action = { tab: "lexicon", kind: "antonyms", word: selectedText };

      await api.storage.local.set({ pendingContextAction: { ...action, ts: Date.now(), tabId: tab?.id || null } });

      if (api.composeAction && typeof api.composeAction.openPopup === "function") {
        try {
          await api.composeAction.openPopup();
          return;
        } catch (_) {}
      }
      if (api.windows && typeof api.windows.create === "function") {
        api.windows.create({
          url: api.runtime.getURL("compose_popup.html"),
          type: "popup",
          width: 470,
          height: 640,
        });
      }
    });
  }

  function extractJson(text) {
    const trimmed = String(text || "").trim();
    try {
      return JSON.parse(trimmed);
    } catch (_) {
      const start = trimmed.indexOf("{");
      const end = trimmed.lastIndexOf("}");
      if (start !== -1 && end > start) {
        return JSON.parse(trimmed.slice(start, end + 1));
      }
      throw new Error("Réponse JSON invalide reçue du modèle.");
    }
  }

  function formatGeminiApiError(status, apiMsg, model) {
    const lower = String(apiMsg || "").toLowerCase();
    if (status === 503 || lower.includes("high demand") || lower.includes("overloaded")) {
      return `Le modèle Gemini (${model}) est temporairement surchargé. Réessayez dans quelques instants.`;
    }
    if (status === 429 || lower.includes("quota") || lower.includes("rate limit")) {
      return `Quota Gemini atteint momentanément (${model}).`;
    }
    if (status === 401 || lower.includes("api key not valid") || lower.includes("api_key_invalid")) {
      return "Clé API Gemini invalide. Vérifiez-la dans Configuration.";
    }
    if (status === 403) {
      return `Accès Gemini refusé (${model}). Vérifiez votre clé ou vos droits.`;
    }
    return `Erreur Gemini (${status}, ${model}).`;
  }

  async function callGeminiJson(settings, systemPrompt, userPrompt, schema, temperature = 1.0) {
    if (!settings.geminiApiKey) throw new Error("Clé API Gemini manquante.");
    const model = normalizeModelName(settings.model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.geminiApiKey)}`;
    const generationConfig = {
      responseMimeType: "application/json",
      responseSchema: schema,
    };
    if (temperature !== 1.0) generationConfig.temperature = temperature;
    if (settings.thinkingLevel) {
      generationConfig.thinkingConfig = { thinkingLevel: settings.thinkingLevel.toUpperCase() };
    }

    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(formatGeminiApiError(resp.status, data?.error?.message, model));
    }
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    return { parsed: extractJson(text), providerLabel: `Gemini (${model})` };
  }

  async function callGroqJson(settings, systemPrompt, userPrompt, schemaName, schema, temperature = 0.0) {
    if (!settings.groqApiKey) throw new Error("Clé API Groq manquante.");
    const models = [settings.groqModel, ...GROQ_MODEL_FALLBACKS].filter(
      (v, i, a) => v && a.indexOf(v) === i
    );
    let lastErr = null;
    for (const model of models) {
      try {
        const body = {
          model,
          temperature,
          top_p: temperature === 0 ? 0.1 : 0.9,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: schemaName, strict: false, schema },
          },
        };
        if (/gpt-oss|qwen/i.test(model)) body.reasoning_effort = "low";
        const resp = await fetch(GROQ_API_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${settings.groqApiKey}`,
          },
          body: JSON.stringify(body),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(data?.error?.message || `Erreur Groq (${resp.status})`);
        }
        const content = data?.choices?.[0]?.message?.content || "";
        return { parsed: extractJson(content), providerLabel: `Groq (${model})` };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("Groq indisponible.");
  }

  async function callMistralJson(settings, systemPrompt, userPrompt, schemaName, schema, temperature = 0.0) {
    if (!settings.mistralApiKey) throw new Error("Clé API Mistral AI manquante.");
    const model = settings.mistralModel || "mistral-small-latest";
    const resp = await fetch(MISTRAL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.mistralApiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature,
        top_p: temperature === 0 ? 0.1 : 0.9,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: schemaName, strict: true, schema },
        },
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error?.message || `Erreur Mistral (${resp.status})`);
    }
    const content = data?.choices?.[0]?.message?.content || "";
    return { parsed: extractJson(content), providerLabel: `Mistral AI (${model})` };
  }

  async function callLanguageTool(settings, text, mode) {
    if (!settings.languagetoolEnabled) throw new Error("LanguageTool désactivé.");
    if (mode === "reformulate") throw new Error("LanguageTool ne gère pas la reformulation.");
    const url = (settings.languagetoolUrl || "").trim() || DEFAULT_LANGUAGETOOL_URL;
    const params = new URLSearchParams({
      text,
      language: "fr",
      enabledOnly: "false",
    });
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    if (!resp.ok) throw new Error(`LanguageTool HTTP ${resp.status}`);
    const data = await resp.json();
    const matches = Array.isArray(data.matches) ? data.matches : [];
    const sorted = [...matches].sort((a, b) => (b.offset || 0) - (a.offset || 0));

    let resultText = text;
    const changes = [];
    for (const m of sorted) {
      const rep = m.replacements?.[0]?.value;
      const start = m.offset || 0;
      const end = start + (m.length || 0);
      const orig = text.slice(start, end);
      if (mode === "style_check") {
        const hint = rep ? `(${m.shortMessage || "suggestion"} : ${rep})` : `(${m.message || "lourdeur"})`;
        resultText = resultText.slice(0, end) + " " + hint + resultText.slice(end);
        changes.push({
          kind: "lourdeur",
          original: orig,
          corrected: rep || "",
          reason: m.shortMessage || m.message || "Vérification de style",
        });
      } else if (rep) {
        resultText = resultText.slice(0, start) + rep + resultText.slice(end);
        changes.push({
          kind: "grammaire",
          original: orig,
          corrected: rep,
          reason: m.shortMessage || m.message || "Correction LanguageTool",
        });
      }
    }
    if (mode === "strict") resultText = P.applyLocalTypography(resultText);
    return {
      parsed: {
        result_text: resultText,
        detected_markup: P.detectMarkup(text),
        changes: changes.reverse(),
      },
      providerLabel: "LanguageTool (gratuit)",
    };
  }

  async function tryBridge(settings, path, payload) {
    const port = Number(settings.bridgePort) || 47831;
    const resp = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data?.error || `Pont local HTTP ${resp.status}`);
    return data;
  }

  async function tryWebServer(settings, path, payload) {
    const base = String(settings.webServerUrl || "").trim().replace(/\/+$/, "");
    if (!base) throw new Error("URL Plume Web non configurée.");
    const resp = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        gemini_api_key: settings.geminiApiKey || undefined,
        gemini_model: settings.model || undefined,
        groq_api_key: settings.groqApiKey || undefined,
        groq_model: settings.groqModel || undefined,
        mistral_api_key: settings.mistralApiKey || undefined,
        mistral_model: settings.mistralModel || undefined,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data?.error || `Serveur Plume Web HTTP ${resp.status}`);
    return data;
  }

  async function runAnalyze(payload) {
    const settings = await getSettings();
    const text = String(payload.text || "");
    const mode = payload.mode || "strict";
    const tones = Array.isArray(payload.tones) ? payload.tones : ["clear"];

    if (settings.providerMode === "bridge" || settings.providerMode === "auto") {
      try {
        const res = await tryBridge(settings, "/analyze", { text, mode, tones, preserve_markup: settings.preserveMarkup });
        return { ...res, provider: res.provider || "Plume Desktop (127.0.0.1)" };
      } catch (e) {
        if (settings.providerMode === "bridge") throw e;
      }
    }

    if ((settings.providerMode === "web" || settings.providerMode === "auto") && settings.webServerUrl) {
      try {
        const res = await tryWebServer(settings, "/api/analyze", { text, mode, tones, preserve_markup: settings.preserveMarkup });
        return { ...res, provider: res.provider || "Plume Web" };
      } catch (e) {
        if (settings.providerMode === "web") throw e;
      }
    }

    const effectiveMarkup = P.detectMarkup(text);
    const systemPrompt = P.buildSystemInstruction(mode, effectiveMarkup, settings.preserveMarkup, tones);
    const userPrompt = `<<<\n${text}\n>>>`;
    const schema = P.buildResponseSchema(mode);
    const temp = mode === "reformulate" ? 0.5 : 0.0;

    const errors = [];
    for (const id of settings.providerChain) {
      try {
        if (id === "gemini" && settings.geminiApiKey) {
          const r = await callGeminiJson(settings, systemPrompt, userPrompt, schema, mode === "reformulate" ? 1.0 : 1.0);
          return { ...r.parsed, provider: r.providerLabel };
        }
        if (id === "groq" && settings.groqApiKey) {
          const r = await callGroqJson(settings, systemPrompt, userPrompt, `plume_${mode}`, schema, temp);
          return { ...r.parsed, provider: r.providerLabel };
        }
        if (id === "languagetool" && settings.languagetoolEnabled && mode !== "reformulate") {
          const r = await callLanguageTool(settings, text, mode);
          return { ...r.parsed, provider: r.providerLabel };
        }
        if (id === "mistral" && settings.mistralApiKey) {
          const r = await callMistralJson(settings, systemPrompt, userPrompt, `plume_${mode}`, schema, temp);
          return { ...r.parsed, provider: r.providerLabel };
        }
      } catch (e) {
        errors.push(`${id} : ${e.message || e}`);
      }
    }

    throw new Error(
      errors.length
        ? `Aucun fournisseur disponible :\n- ${errors.join("\n- ")}`
        : "Aucune clé API configurée et LanguageTool indisponible. Ouvrez Configuration pour renseigner une clé Gemini, Groq ou Mistral AI."
    );
  }

  async function runLexicon(payload) {
    const settings = await getSettings();
    const kind = payload.kind || "dictionary";
    const word = String(payload.word || "").trim();
    if (!word) throw new Error("Saisissez un mot ou un verbe.");

    if (settings.providerMode === "bridge" || settings.providerMode === "auto") {
      try {
        const res = await tryBridge(settings, "/lexicon", { kind, word });
        return { ...res, kind, provider: res.provider || "Plume Desktop (127.0.0.1)" };
      } catch (e) {
        if (settings.providerMode === "bridge") throw e;
      }
    }

    if ((settings.providerMode === "web" || settings.providerMode === "auto") && settings.webServerUrl) {
      try {
        const res = await tryWebServer(settings, "/api/lexicon", { kind, word });
        return { ...res, kind, provider: res.provider || "Plume Web" };
      } catch (e) {
        if (settings.providerMode === "web") throw e;
      }
    }

    const systemPrompt = P.buildLexiconInstruction(kind, word);
    const userPrompt = `Terme à analyser : « ${word} »`;
    const schema = P.buildLexiconSchema(kind);

    const errors = [];
    for (const id of settings.providerChain) {
      if (id === "languagetool") continue;
      try {
        if (id === "gemini" && settings.geminiApiKey) {
          const r = await callGeminiJson(settings, systemPrompt, userPrompt, schema, 0.2);
          return { ...r.parsed, kind, provider: r.providerLabel };
        }
        if (id === "groq" && settings.groqApiKey) {
          const r = await callGroqJson(settings, systemPrompt, userPrompt, `plume_lex_${kind}`, schema, 0.2);
          return { ...r.parsed, kind, provider: r.providerLabel };
        }
        if (id === "mistral" && settings.mistralApiKey) {
          const r = await callMistralJson(settings, systemPrompt, userPrompt, `plume_lex_${kind}`, schema, 0.2);
          return { ...r.parsed, kind, provider: r.providerLabel };
        }
      } catch (e) {
        errors.push(`${id} : ${e.message || e}`);
      }
    }

    throw new Error(
      errors.length
        ? `Outil de langue indisponible :\n- ${errors.join("\n- ")}`
        : "Les outils de langue (Dictionnaire, Conjugaison, Synonymes, Antonymes) nécessitent une clé Gemini, Groq ou Mistral AI, ou le pont local vers l’application desktop Plume."
    );
  }

  async function findActiveComposeTab() {
    if (!api.tabs) return null;
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const active = tabs?.[0];
    if (active && active.type === "messageCompose") return active;
    const allCompose = await api.tabs.query({ type: "messageCompose" });
    return allCompose?.[0] || active || null;
  }

  api.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== "string") return undefined;

    if (msg.type === "plume:analyze") {
      return runAnalyze(msg).then((data) => ({ ok: true, data })).catch((err) => ({ ok: false, error: String(err.message || err) }));
    }

    if (msg.type === "plume:lexicon") {
      return runLexicon(msg).then((data) => ({ ok: true, data })).catch((err) => ({ ok: false, error: String(err.message || err) }));
    }

    if (msg.type === "plume:get-compose-text") {
      return findActiveComposeTab()
        .then(async (tab) => {
          if (!tab) return { ok: false, error: "Aucune fenêtre de rédaction ouverte." };
          const res = await api.tabs.sendMessage(tab.id, { type: "plume:compose-read" });
          return { ok: true, tabId: tab.id, ...res };
        })
        .catch((err) => ({ ok: false, error: String(err.message || err) }));
    }

    if (msg.type === "plume:replace-compose-text") {
      return findActiveComposeTab()
        .then(async (tab) => {
          if (!tab) return { ok: false, error: "Aucune fenêtre de rédaction ouverte." };
          const res = await api.tabs.sendMessage(tab.id, {
            type: "plume:compose-replace",
            text: msg.text,
            onlySelection: Boolean(msg.onlySelection),
          });
          return { ok: Boolean(res?.ok) };
        })
        .catch((err) => ({ ok: false, error: String(err.message || err) }));
    }

    if (msg.type === "plume:test-bridge") {
      return getSettings().then(async (s) => {
        try {
          const r = await fetch(`http://127.0.0.1:${Number(s.bridgePort) || 47831}/health`);
          return { ok: r.ok };
        } catch (e) {
          return { ok: false, error: String(e.message || e) };
        }
      });
    }

    if (msg.type === "plume:test-web") {
      return getSettings().then(async (s) => {
        const base = String(s.webServerUrl || "").trim().replace(/\/+$/, "");
        if (!base) return { ok: false, error: "URL Plume Web vide." };
        try {
          const r = await fetch(`${base}/health`);
          return { ok: r.ok };
        } catch (e) {
          return { ok: false, error: String(e.message || e) };
        }
      });
    }

    return undefined;
  });
})();
