import {
  applyLocalTypography,
  buildResponseSchema,
  buildSystemInstruction,
  detectMarkup,
} from "./prompts.js";

const DEFAULT_SETTINGS = {
  providerMode: "auto", // "auto" | "bridge" | "direct"
  providerOrder: "mistral_gemini_groq",
  bridgePort: 47831,
  geminiApiKey: "",
  model: "gemini-3.5-flash-lite",
  thinkingLevel: "low",
  mistralApiKey: "",
  mistralModel: "mistral-small-latest",
  groqApiKey: "",
  groqModel: "openai/gpt-oss-120b",
  preserveMarkup: true,
  showFloatingPill: true,
};

const PROVIDER_SEQUENCES = {
  mistral_gemini_groq: ["mistral", "gemini", "groq"],
  gemini_mistral_groq: ["gemini", "mistral", "groq"],
  groq_gemini_mistral: ["groq", "gemini", "mistral"],
};

const MISTRAL_API_URL = "https://api.mistral.ai/v1/chat/completions";
const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL_FALLBACKS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile",
];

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

function formatGeminiApiError(status, apiMsg, model) {
  const lower = String(apiMsg || "").toLowerCase();
  if (
    status === 503 ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("unavailable")
  ) {
    return `Le modèle Gemini (${model}) est temporairement surchargé (forte demande). Les pics d’activité sont généralement passagers : réessayez dans quelques instants ou choisissez un autre modèle.`;
  }
  if (
    status === 429 ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("resource_exhausted")
  ) {
    return `Quota Gemini atteint momentanément (${model}). Patientez quelques instants avant de réessayer ou choisissez un modèle plus léger.`;
  }
  if (status === 401 || lower.includes("api key not valid") || lower.includes("api_key_invalid")) {
    return "Clé API Gemini invalide ou non reconnue. Vérifiez-la dans les options de l’extension Plume.";
  }
  if (status === 403) {
    if (lower.includes("billing") || lower.includes("paid")) {
      return `Le modèle (${model}) nécessite un compte API Google AI Studio avec facturation activée, ou votre clé n’y a pas accès. Choisissez un autre modèle.`;
    }
    return `Clé API Gemini refusée ou accès insuffisant pour le modèle (${model}). Vérifiez votre clé dans les options.`;
  }
  if (status === 404 || lower.includes("no longer available") || lower.includes("not found")) {
    return `Le modèle Gemini (${model}) est introuvable ou n’est plus disponible pour cette clé API. Sélectionnez un autre modèle (par exemple gemini-3.5-flash-lite).`;
  }
  if (status === 504 || lower.includes("deadline") || lower.includes("timeout")) {
    return `Le service Gemini a mis trop de temps à répondre (${model}). Réessayez dans quelques instants ou raccourcissez le texte.`;
  }
  if (status === 500 || status === 502) {
    return `Erreur interne temporaire des serveurs Google Gemini (code ${status}). Réessayez dans quelques instants.`;
  }
  if (status === 400) {
    if (lower.includes("thinking")) {
      return `Le niveau de réflexion sélectionné n’est pas pris en charge par le modèle (${model}). Essayez le niveau « Bas » ou un autre modèle.`;
    }
    return `Requête refusée par Gemini (${model}, erreur 400). Vérifiez vos réglages ou la longueur du texte.`;
  }
  return `Erreur temporaire du service Gemini (code ${status}, modèle ${model}). Réessayez dans quelques instants.`;
}

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  merged.model = normalizeModelName(merged.model);
  return merged;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "plume-root",
      title: "Plume — Corriger / reformuler",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "plume-strict",
      parentId: "plume-root",
      title: "Correction stricte (orthographe & typographie)",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "plume-style",
      parentId: "plume-root",
      title: "Vérifier le style / lourdeurs",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "plume-reformulate",
      parentId: "plume-root",
      title: "Reformuler (6 tons : clair, précis, formel, pro, familier, technique)",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "plume-typo",
      parentId: "plume-root",
      title: "Typographie française locale (hors-ligne)",
      contexts: ["selection"],
    });
  });
});

function sendToTab(tabId, message) {
  return chrome.tabs.sendMessage(tabId, message).catch(() => {});
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id || !info.selectionText) return;
  const map = {
    "plume-strict": "strict",
    "plume-style": "style_check",
    "plume-reformulate": "reformulate",
    "plume-typo": "local_typo",
  };
  const mode = map[info.menuItemId];
  if (!mode) return;
  await sendToTab(tab.id, {
    type: "PLUME_OPEN_WITH_TEXT",
    text: info.selectionText,
    mode,
  });
});

chrome.commands.onCommand.addListener(async (command) => {
  const modeMap = {
    "plume-correct-selection": "strict",
    "plume-style-selection": "style_check",
    "plume-reformulate-selection": "reformulate",
  };
  const mode = modeMap[command];
  if (!mode) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  await sendToTab(tab.id, { type: "PLUME_TRIGGER_SELECTION", mode });
});

async function callDesktopBridge(settings, request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const endpoint =
      request.mode === "local_typo" ? "/api/typography" : "/api/process";
    const resp = await fetch(
      `http://127.0.0.1:${settings.bridgePort}${endpoint}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...request,
          mode: request.mode === "local_typo" ? "strict" : request.mode,
        }),
        signal: controller.signal,
      }
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.error || `Erreur pont local (${resp.status})`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeSchemaTypes(schema) {
  if (Array.isArray(schema)) return schema.map(normalizeSchemaTypes);
  if (schema && typeof schema === "object") {
    const out = {};
    for (const [k, v] of Object.entries(schema)) {
      if (k === "type" && typeof v === "string") {
        out[k] = v.toLowerCase();
      } else {
        out[k] = normalizeSchemaTypes(v);
      }
    }
    return out;
  }
  return schema;
}

function buildGroqModelChain(configured) {
  const chain = [];
  const trimmed = String(configured || "").trim();
  if (trimmed) chain.push(trimmed);
  for (const candidate of GROQ_MODEL_FALLBACKS) {
    if (!chain.includes(candidate)) chain.push(candidate);
  }
  return chain;
}

function formatFallbackError(label, status, apiMsg, model) {
  const lower = String(apiMsg || "").toLowerCase();
  if (status === 401) {
    return `Clé API ${label} invalide ou non reconnue. Vérifiez-la dans les options de l’extension Plume.`;
  }
  if (status === 402) {
    return `Crédits API ${label} épuisés ou facturation non activée (erreur 402). Activez le pay-as-you-go sur la console ${label} ou utilisez Groq / Gemini.`;
  }
  if (status === 403) {
    return `Clé API ${label} refusée ou accès insuffisant pour le modèle (${model}).`;
  }
  if (status === 404) {
    return `Modèle ${label} (${model}) introuvable ou retiré. Vérifiez le nom du modèle dans les options.`;
  }
  if (status === 429) {
    return `Quota ${label} atteint momentanément (${model}). Patientez quelques instants.`;
  }
  if ([500, 502, 503, 504].includes(status)) {
    return `Le service ${label} (${model}) est temporairement surchargé ou indisponible (code ${status}).`;
  }
  if (lower.includes("decommissioned") || lower.includes("deprecated")) {
    return `Le modèle ${label} (${model}) est déprécié. Sélectionnez un modèle plus récent dans les options.`;
  }
  return `Erreur temporaire de ${label} (code ${status}, modèle ${model}).`;
}

function cleanJsonFence(text) {
  return String(text || "")
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/, "")
    .replace(/```$/, "")
    .trim();
}

function shortHttpReason(status, apiMsg) {
  const lower = String(apiMsg || "").toLowerCase();
  if (status === 401) return "401 clé invalide";
  if (status === 402) return "402 crédits";
  if (status === 403) return "403 refusé";
  if (status === 404) return "404 introuvable";
  if (status === 429) return "429 quota";
  if (status === 503) return "503 surchargé";
  if (status === 504) return "504 timeout";
  if (status === 500 || status === 502) return `${status} serveur`;
  if (lower.includes("decommissioned") || lower.includes("deprecated")) return "déprécié";
  return `HTTP ${status}`;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function supportsGroqReasoningEffort(model) {
  const m = String(model || "").trim().toLowerCase();
  return m.includes("gpt-oss-120b") || m.includes("gpt-oss-20b") || m.includes("qwen3.8");
}

async function callOpenAiCompatibleJson(
  endpoint,
  label,
  apiKey,
  model,
  systemInstruction,
  responseSchema,
  userPrompt,
  timeoutMs = 25000,
  mode = "strict"
) {
  const schemaJson = JSON.stringify(normalizeSchemaTypes(responseSchema));
  const fullSystem = `${systemInstruction}\n\nRenvoie EXCLUSIVEMENT un objet JSON valide (sans texte ni balise Markdown autour) respectant exactement ce schéma :\n${schemaJson}`;
  const isStrict = mode === "strict" || mode === "style_check";
  const payload = {
    model,
    messages: [
      { role: "system", content: fullSystem },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: isStrict ? 0.0 : 0.2,
    top_p: isStrict ? 0.1 : 0.8,
  };
  if (label === "Groq" && supportsGroqReasoningEffort(model)) {
    payload.reasoning_effort = "low";
  }

  let resp;
  try {
    resp = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
      timeoutMs
    );
  } catch (err) {
    const isTimeout = err?.name === "AbortError";
    const wrapped = new Error(
      isTimeout
        ? `Délai d’attente dépassé (${Math.round(timeoutMs / 1000)} s) vers ${label} (${model}).`
        : `Connexion impossible vers ${label} (${model}). Vérifiez votre connexion Internet.`
    );
    wrapped.isTimeout = isTimeout;
    wrapped.shortReason = isTimeout ? `timeout (${Math.round(timeoutMs / 1000)}s)` : "réseau";
    throw wrapped;
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const apiMsg = data?.error?.message || "";
    const wrapped = new Error(formatFallbackError(label, resp.status, apiMsg, model));
    wrapped.code = resp.status;
    wrapped.isTimeout = resp.status === 504;
    wrapped.shortReason = shortHttpReason(resp.status, apiMsg);
    throw wrapped;
  }

  const content = data?.choices?.[0]?.message?.content || "";
  if (!content.trim()) {
    const wrapped = new Error(`Réponse vide reçue de ${label} (${model}).`);
    wrapped.shortReason = "réponse vide";
    throw wrapped;
  }
  return JSON.parse(cleanJsonFence(content));
}

async function callGeminiDirect(settings, request) {
  const geminiKey = (settings.geminiApiKey || "").trim();
  const mistralKey = (settings.mistralApiKey || "").trim();
  const groqKey = (settings.groqApiKey || "").trim();
  const hasExternalFallback = Boolean(mistralKey || groqKey);

  if (!geminiKey && !hasExternalFallback) {
    throw new Error(
      "Aucune clé API configurée (Gemini, Mistral AI ou Groq). Ouvrez les options de l’extension Plume ou lancez l’app desktop."
    );
  }

  const model = normalizeModelName(settings.model);
  const mistralModel = (settings.mistralModel || "").trim() || "mistral-small-latest";
  const groqModel = (settings.groqModel || "").trim() || "openai/gpt-oss-120b";
  const effectiveMarkup =
    request.markup && request.markup !== "auto"
      ? request.markup
      : detectMarkup(request.text);

  const systemInstruction = buildSystemInstruction(
    request.mode,
    effectiveMarkup,
    request.preserve_markup ?? settings.preserveMarkup,
    request.tones || []
  );
  const responseSchema = buildResponseSchema(request.mode);
  const userPrompt = `Texte à traiter :\n<<<\n${request.text}\n>>>`;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const warnings = [];
  const errors = [];
  const attempts = [];

  const finalize = (parsed, providerId) => ({
    mode: request.mode,
    detected_markup: effectiveMarkup,
    original_text: request.text,
    result_text: parsed.result_text || request.text,
    changes: parsed.changes || [],
    reformulations: parsed.reformulations || [],
    warnings,
    provider: providerId,
    attempts,
  });

  const sequence =
    PROVIDER_SEQUENCES[settings.providerOrder] || PROVIDER_SEQUENCES.mistral_gemini_groq;
  const activeChain = sequence.filter((id) =>
    id === "mistral" ? Boolean(mistralKey) : id === "gemini" ? Boolean(geminiKey) : Boolean(groqKey)
  );
  const failedProviders = [];

  for (let pos = 0; pos < activeChain.length; pos++) {
    const providerId = activeChain[pos];
    const tierLabel = pos === 0 ? "principal" : pos === 1 ? "secours 1" : "secours 2";
    const hasMoreProviders = pos + 1 < activeChain.length;

    if (providerId === "gemini") {
      const body = {
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema,
          thinkingConfig: {
            thinkingLevel: ["low", "medium", "high"].includes(settings.thinkingLevel)
              ? settings.thinkingLevel
              : "low",
          },
        },
      };

      const fallbackModels = [
        "gemini-3.5-flash-lite",
        "gemini-3.6-flash",
        "gemini-3.8-flash",
        "gemini-helium",
      ];
      const fullChain = [model, ...fallbackModels.filter((m) => m !== model)];
      const chain = hasMoreProviders ? fullChain.slice(0, 2) : fullChain;
      const perAttemptTimeoutMs = hasMoreProviders ? 20000 : 45000;

      const isRetryable = (status, msg) => {
        const lower = String(msg || "").toLowerCase();
        return (
          [429, 500, 502, 503, 504].includes(status) ||
          lower.includes("high demand") ||
          lower.includes("overloaded") ||
          lower.includes("unavailable") ||
          lower.includes("resource_exhausted") ||
          lower.includes("quota") ||
          lower.includes("rate limit") ||
          lower.includes("deadline") ||
          lower.includes("timeout")
        );
      };
      const shouldFallback = (status, msg) => {
        const lower = String(msg || "").toLowerCase();
        return isRetryable(status, msg) || status === 404 || lower.includes("no longer available");
      };

      let lastGeminiError = null;
      for (let mi = 0; mi < chain.length; mi++) {
        const candidate = chain[mi];
        const maxAttempts = mi === 0 ? (hasMoreProviders ? 2 : 3) : 1;
        const tier = mi === 0 ? tierLabel : "secours Gemini";
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (attempt > 0) await sleep(hasMoreProviders ? 1000 : attempt === 1 ? 2000 : 4000);
          else if (mi > 0) await sleep(hasMoreProviders ? 600 : 1000);

          const rec = {
            provider: "Gemini",
            model: candidate,
            tier,
            attempt: attempt + 1,
            status: "trying",
            code: null,
            elapsed_ms: 0,
            detail: "",
          };
          attempts.push(rec);
          const started = Date.now();

          let resp;
          try {
            resp = await fetchWithTimeout(
              `https://generativelanguage.googleapis.com/v1beta/models/${candidate}:generateContent`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "x-goog-api-key": geminiKey,
                },
                body: JSON.stringify(body),
              },
              perAttemptTimeoutMs
            );
          } catch (err) {
            const isTimeout = err?.name === "AbortError";
            rec.elapsed_ms = Date.now() - started;
            rec.status = isTimeout ? "timeout" : "error";
            rec.detail = isTimeout
              ? `timeout (${Math.round(perAttemptTimeoutMs / 1000)}s)`
              : "réseau";
            lastGeminiError = new Error(
              isTimeout
                ? `Délai d’attente dépassé (${Math.round(perAttemptTimeoutMs / 1000)} s) vers Google Gemini (${candidate}).`
                : `Connexion impossible vers Google Gemini (${candidate}). Vérifiez votre connexion Internet.`
            );
            if (attempt + 1 < maxAttempts) continue;
            break;
          }

          const data = await resp.json().catch(() => ({}));
          rec.elapsed_ms = Date.now() - started;
          if (resp.ok) {
            rec.status = "ok";
            rec.detail = "OK";
            const textPart = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
            const parsed = JSON.parse(cleanJsonFence(textPart));
            if (failedProviders.length > 0) {
              warnings.push(
                `${failedProviders.join(" / ")} indisponible(s) : réponse générée via le ${tierLabel} (Gemini — ${candidate}).`
              );
            } else if (candidate !== model) {
              warnings.push(
                `Le modèle choisi (${model}) était temporairement surchargé : réponse générée automatiquement avec ${candidate}.`
              );
            }
            return finalize(parsed, `gemini:${candidate}`);
          }

          const apiMsg = data?.error?.message || "";
          rec.status = resp.status === 504 ? "timeout" : "error";
          rec.code = resp.status;
          rec.detail = shortHttpReason(resp.status, apiMsg);
          lastGeminiError = new Error(formatGeminiApiError(resp.status, apiMsg, candidate));
          if (isRetryable(resp.status, apiMsg) && attempt + 1 < maxAttempts) continue;
          if (shouldFallback(resp.status, apiMsg)) break;
          if (!hasMoreProviders && errors.length === 0) throw lastGeminiError;
          mi = chain.length;
          break;
        }
      }
      failedProviders.push("Gemini");
      if (lastGeminiError) errors.push(lastGeminiError.message);
    } else if (providerId === "mistral") {
      const rec = {
        provider: "Mistral AI",
        model: mistralModel,
        tier: tierLabel,
        attempt: 1,
        status: "trying",
        code: null,
        elapsed_ms: 0,
        detail: "",
      };
      attempts.push(rec);
      const started = Date.now();
      try {
        const parsed = await callOpenAiCompatibleJson(
          MISTRAL_API_URL,
          "Mistral AI",
          mistralKey,
          mistralModel,
          systemInstruction,
          responseSchema,
          userPrompt,
          25000,
          request.mode
        );
        rec.elapsed_ms = Date.now() - started;
        rec.status = "ok";
        rec.detail = "OK";
        if (failedProviders.length > 0) {
          warnings.push(
            `${failedProviders.join(" / ")} indisponible(s) : réponse générée via le ${tierLabel} (Mistral AI — ${mistralModel}).`
          );
        }
        return finalize(parsed, `mistral:${mistralModel}`);
      } catch (err) {
        rec.elapsed_ms = Date.now() - started;
        rec.status = err?.isTimeout ? "timeout" : "error";
        rec.code = err?.code || null;
        rec.detail = err?.shortReason || "erreur";
        failedProviders.push("Mistral AI");
        errors.push(err?.message || String(err));
      }
    } else if (providerId === "groq") {
      const groqChain = buildGroqModelChain(groqModel);
      let lastGroqError = null;
      for (let gi = 0; gi < groqChain.length; gi++) {
        const candidate = groqChain[gi];
        const rec = {
          provider: "Groq",
          model: candidate,
          tier: tierLabel,
          attempt: gi + 1,
          status: "trying",
          code: null,
          elapsed_ms: 0,
          detail: "",
        };
        attempts.push(rec);
        const started = Date.now();
        try {
          const parsed = await callOpenAiCompatibleJson(
            GROQ_API_URL,
            "Groq",
            groqKey,
            candidate,
            systemInstruction,
            responseSchema,
            userPrompt,
            20000,
            request.mode
          );
          rec.elapsed_ms = Date.now() - started;
          rec.status = "ok";
          rec.detail = "OK";
          if (failedProviders.length > 0) {
            warnings.push(
              `${failedProviders.join(" / ")} indisponible(s) : réponse générée via le ${tierLabel} (Groq — ${candidate}).`
            );
          }
          return finalize(parsed, `groq:${candidate}`);
        } catch (err) {
          rec.elapsed_ms = Date.now() - started;
          rec.status = err?.isTimeout ? "timeout" : "error";
          rec.code = err?.code || null;
          rec.detail = err?.shortReason || "erreur";
          lastGroqError = err?.message || String(err);
        }
      }
      failedProviders.push("Groq");
      if (lastGroqError) errors.push(lastGroqError);
    }
  }

  throw new Error(
    errors.length > 0
      ? errors.join(" · ")
      : "Aucun fournisseur IA n’a pu répondre pour le moment."
  );
}

async function handleProcessRequest(request) {
  const settings = await getSettings();
  if (!request.text || !request.text.trim()) {
    throw new Error("Aucun texte sélectionné.");
  }

  if (request.mode === "local_typo") {
    return applyLocalTypography(request.text);
  }

  if (settings.providerMode === "bridge") {
    return callDesktopBridge(settings, request);
  }

  if (settings.providerMode === "direct") {
    return callGeminiDirect(settings, request);
  }

  // Mode "auto" : essaie d'abord le pont local Plume Desktop (partage clé & moteur Rust),
  // puis bascule sur l'appel direct à Gemini si l'app desktop n'est pas lancée.
  try {
    return await callDesktopBridge(settings, request);
  } catch {
    return callGeminiDirect(settings, request);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "PLUME_PROCESS") {
    handleProcessRequest(message.payload)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }
  if (message?.type === "PLUME_GET_SETTINGS") {
    getSettings().then((settings) => sendResponse({ ok: true, settings }));
    return true;
  }
  if (message?.type === "PLUME_OPEN_OPTIONS") {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
