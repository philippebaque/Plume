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
let currentChain = [...DEFAULT_CHAIN];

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
    });
  });
}

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentChain = normalizeChain(btn.dataset.preset.split(","));
    renderChain();
  });
});

const fields = {
  providerMode: document.getElementById("providerMode"),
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

chrome.storage.local.get(DEFAULTS, (cfg) => {
  fields.providerMode.value = cfg.providerMode;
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
});

document.getElementById("form").addEventListener("submit", (e) => {
  e.preventDefault();
  chrome.storage.local.set(
    {
      providerMode: fields.providerMode.value,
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
      savedEl.textContent = "Réglages enregistrés ✓";
      setTimeout(() => (savedEl.textContent = ""), 2200);
    }
  );
});
