import {
  applyLocalTypography,
  buildResponseSchema,
  buildSystemInstruction,
  detectMarkup,
} from "./prompts.js";

const DEFAULT_SETTINGS = {
  providerMode: "auto", // "auto" | "bridge" | "direct"
  bridgePort: 47831,
  geminiApiKey: "",
  model: "gemini-3.5-flash-lite",
  thinkingLevel: "low",
  preserveMarkup: true,
  showFloatingPill: true,
};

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

async function callGeminiDirect(settings, request) {
  const apiKey = (settings.geminiApiKey || "").trim();
  if (!apiKey) {
    throw new Error(
      "Aucune clé API Gemini configurée. Ouvrez les options de l'extension Plume ou lancez l'app desktop."
    );
  }
  const model = normalizeModelName(settings.model);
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

  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [
      {
        role: "user",
        parts: [{ text: `Texte à traiter :\n<<<\n${request.text}\n>>>` }],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: buildResponseSchema(request.mode),
      thinkingConfig: {
        thinkingLevel: ["low", "medium", "high"].includes(settings.thinkingLevel)
          ? settings.thinkingLevel
          : "low",
      },
    },
  };

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
    }
  );

  const raw = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = raw?.error?.message || `Erreur Gemini (${resp.status})`;
    throw new Error(msg);
  }

  const textPart = raw?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const cleaned = textPart
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/, "")
    .replace(/```$/, "")
    .trim();

  const parsed = JSON.parse(cleaned);
  return {
    mode: request.mode,
    detected_markup: effectiveMarkup,
    original_text: request.text,
    result_text: parsed.result_text || request.text,
    changes: parsed.changes || [],
    reformulations: parsed.reformulations || [],
    warnings: [],
    provider: `gemini:${model}`,
  };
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
