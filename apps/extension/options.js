const DEFAULT_CHAIN = ["gemini", "groq", "languagetool", "mistral"];

const META = {
  gemini: { name: "Google Gemini", sub: "Gratuit · textes longs & balisage" },
  groq: { name: "Groq", sub: "Gratuit · ultra rapide" },
  languagetool: { name: "LanguageTool", sub: "Gratuit, sans clé · strict & style" },
  mistral: { name: "Mistral AI", sub: "Payant (peu cher) · meilleur en français" },
};

const DEFAULTS = {
  providerMode: "auto",
  providerChain: DEFAULT_CHAIN,
  webServerUrl: "",
  geminiApiKey: "",
  model: "gemini-3.5-flash-lite",
  thinkingLevel: "low",
  mistralApiKey: "",
  mistralModel: "mistral-small-latest",
  groqApiKey: "",
  groqModel: "openai/gpt-oss-120b",
  languagetoolEnabled: true,
  languagetoolUrl: "",
  bridgePort: 47831,
  preserveMarkup: true,
  showFloatingPill: true,
};

function normalizeChain(raw) {
  const out = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (DEFAULT_CHAIN.includes(id) && !out.includes(id)) out.push(id);
    }
  }
  for (const id of DEFAULT_CHAIN) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function normalizeModel(name) {
  const s = String(name || "").trim().replace(/^models\//, "");
  if (!s || s === "gemini-2.5-flash" || s === "gemini-2.5-pro" || s === "gemini-2.0-flash") {
    return "gemini-3.5-flash-lite";
  }
  if (s === "gemini-3.5-flash") return "gemini-3.6-flash";
  return s;
}

const chainListEl = document.getElementById("providerChainList");
const btnSave = document.getElementById("btnSave");
const webServerField = document.getElementById("webServerField");
let currentChain = [...DEFAULT_CHAIN];
let savedSnapshot = "";
let isDirty = false;

const fields = {
  providerMode: document.getElementById("providerMode"),
  webServerUrl: document.getElementById("webServerUrl"),
  geminiApiKey: document.getElementById("geminiApiKey"),
  model: document.getElementById("model"),
  thinkingLevel: document.getElementById("thinkingLevel"),
  mistralApiKey: document.getElementById("mistralApiKey"),
  mistralModel: document.getElementById("mistralModel"),
  groqApiKey: document.getElementById("groqApiKey"),
  groqModel: document.getElementById("groqModel"),
  languagetoolEnabled: document.getElementById("languagetoolEnabled"),
  languagetoolUrl: document.getElementById("languagetoolUrl"),
  bridgePort: document.getElementById("bridgePort"),
  preserveMarkup: document.getElementById("preserveMarkup"),
  showFloatingPill: document.getElementById("showFloatingPill"),
};
const savedEl = document.getElementById("saved");

function toggleWebField() {
  if (webServerField) {
    webServerField.style.display = fields.providerMode.value === "web" ? "flex" : "none";
  }
}

function getSnapshot() {
  return JSON.stringify({
    providerMode: fields.providerMode.value,
    webServerUrl: fields.webServerUrl.value,
    providerChain: currentChain,
    geminiApiKey: fields.geminiApiKey.value,
    model: fields.model.value,
    thinkingLevel: fields.thinkingLevel.value,
    mistralApiKey: fields.mistralApiKey.value,
    mistralModel: fields.mistralModel.value,
    groqApiKey: fields.groqApiKey.value,
    groqModel: fields.groqModel.value,
    languagetoolEnabled: fields.languagetoolEnabled.checked,
    languagetoolUrl: fields.languagetoolUrl.value,
    bridgePort: fields.bridgePort.value,
    preserveMarkup: fields.preserveMarkup.checked,
    showFloatingPill: fields.showFloatingPill.checked,
  });
}

function setDirty(dirty) {
  isDirty = Boolean(dirty);
  if (!btnSave) return;
  btnSave.classList.toggle("is-dirty", isDirty);
  btnSave.classList.toggle("is-saved", !isDirty);
  btnSave.textContent = isDirty ? "Enregistrer" : "✓ Enregistré";
}

function refreshDirty() {
  if (!savedSnapshot) return;
  setDirty(getSnapshot() !== savedSnapshot);
}

function renderChain() {
  chainListEl.innerHTML = currentChain
    .map((id, idx) => {
      const m = META[id];
      return `
        <div class="chain-row">
          <span class="chain-rank">${idx + 1}</span>
          <div class="chain-meta">
            <span class="chain-name">${m.name}</span>
            <span class="chain-sub">${m.sub}</span>
          </div>
          <button type="button" class="chain-btn" data-dir="-1" data-idx="${idx}" ${idx === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="chain-btn" data-dir="1" data-idx="${idx}" ${idx === currentChain.length - 1 ? "disabled" : ""}>↓</button>
        </div>`;
    })
    .join("");
  chainListEl.querySelectorAll(".chain-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      const target = idx + Number(btn.dataset.dir);
      if (target < 0 || target >= currentChain.length) return;
      [currentChain[idx], currentChain[target]] = [currentChain[target], currentChain[idx]];
      renderChain();
      refreshDirty();
    });
  });
}

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentChain = normalizeChain(btn.dataset.preset.split(","));
    renderChain();
    refreshDirty();
  });
});

const formEl = document.getElementById("form");
formEl.addEventListener("input", refreshDirty);
formEl.addEventListener("change", () => {
  toggleWebField();
  refreshDirty();
});

window.addEventListener("beforeunload", (e) => {
  if (!isDirty) return;
  e.preventDefault();
  e.returnValue = "";
});

chrome.storage.local.get(DEFAULTS, (cfg) => {
  fields.providerMode.value = cfg.providerMode;
  fields.webServerUrl.value = cfg.webServerUrl || "";
  toggleWebField();
  currentChain = normalizeChain(cfg.providerChain);
  renderChain();
  fields.geminiApiKey.value = cfg.geminiApiKey;
  fields.model.value = normalizeModel(cfg.model);
  if (!fields.model.value) fields.model.value = "gemini-3.5-flash-lite";
  fields.thinkingLevel.value = ["low", "medium", "high"].includes(cfg.thinkingLevel)
    ? cfg.thinkingLevel
    : "low";
  fields.mistralApiKey.value = cfg.mistralApiKey || "";
  fields.mistralModel.value = cfg.mistralModel || "mistral-small-latest";
  fields.groqApiKey.value = cfg.groqApiKey || "";
  fields.groqModel.value = cfg.groqModel || "openai/gpt-oss-120b";
  fields.languagetoolEnabled.checked = cfg.languagetoolEnabled !== false;
  fields.languagetoolUrl.value = cfg.languagetoolUrl || "";
  fields.bridgePort.value = cfg.bridgePort;
  fields.preserveMarkup.checked = Boolean(cfg.preserveMarkup);
  fields.showFloatingPill.checked = Boolean(cfg.showFloatingPill);
  savedSnapshot = getSnapshot();
  setDirty(false);
});

formEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  const mode = fields.providerMode.value;
  const rawWebUrl = fields.webServerUrl.value.trim().replace(/\/+$/, "");

  if (mode === "web" && rawWebUrl) {
    try {
      const parsed = new URL(rawWebUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new Error("invalid_protocol");
      }
      if (chrome.permissions && typeof chrome.permissions.request === "function") {
        const granted = await chrome.permissions.request({
          origins: [`${parsed.origin}/*`],
        });
        if (!granted) {
          savedEl.textContent = "Permission d’accès au serveur refusée.";
          savedEl.style.color = "#C6362E";
          return;
        }
      }
    } catch {
      savedEl.textContent = "URL Plume Web invalide (utilisez https://… ou http://…).";
      savedEl.style.color = "#C6362E";
      return;
    }
  }

  savedEl.style.color = "";
  chrome.storage.local.set(
    {
      providerMode: mode,
      webServerUrl: rawWebUrl,
      providerChain: currentChain,
      geminiApiKey: fields.geminiApiKey.value.trim(),
      model: fields.model.value,
      thinkingLevel: fields.thinkingLevel.value,
      mistralApiKey: fields.mistralApiKey.value.trim(),
      mistralModel: fields.mistralModel.value.trim() || "mistral-small-latest",
      groqApiKey: fields.groqApiKey.value.trim(),
      groqModel: fields.groqModel.value.trim() || "openai/gpt-oss-120b",
      languagetoolEnabled: fields.languagetoolEnabled.checked,
      languagetoolUrl: fields.languagetoolUrl.value.trim(),
      bridgePort: Number(fields.bridgePort.value) || 47831,
      preserveMarkup: fields.preserveMarkup.checked,
      showFloatingPill: fields.showFloatingPill.checked,
    },
    () => {
      savedSnapshot = getSnapshot();
      setDirty(false);
      savedEl.textContent = "Réglages enregistrés ✓";
      setTimeout(() => (savedEl.textContent = ""), 2200);
    }
  );
});
