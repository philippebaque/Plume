const DEFAULTS = {
  providerMode: "auto",
  providerOrder: "mistral_gemini_groq",
  geminiApiKey: "",
  model: "gemini-3.5-flash-lite",
  thinkingLevel: "low",
  mistralApiKey: "",
  mistralModel: "mistral-small-latest",
  groqApiKey: "",
  groqModel: "openai/gpt-oss-120b",
  bridgePort: 47831,
  preserveMarkup: true,
  showFloatingPill: true,
};

function normalizeModel(name) {
  const s = String(name || "").trim().replace(/^models\//, "");
  if (!s || s === "gemini-2.5-flash" || s === "gemini-2.5-pro" || s === "gemini-2.0-flash") {
    return "gemini-3.5-flash-lite";
  }
  if (s === "gemini-3.5-flash") return "gemini-3.6-flash";
  return s;
}

const fields = {
  providerMode: document.getElementById("providerMode"),
  providerOrder: document.getElementById("providerOrder"),
  geminiApiKey: document.getElementById("geminiApiKey"),
  model: document.getElementById("model"),
  thinkingLevel: document.getElementById("thinkingLevel"),
  mistralApiKey: document.getElementById("mistralApiKey"),
  mistralModel: document.getElementById("mistralModel"),
  groqApiKey: document.getElementById("groqApiKey"),
  groqModel: document.getElementById("groqModel"),
  bridgePort: document.getElementById("bridgePort"),
  preserveMarkup: document.getElementById("preserveMarkup"),
  showFloatingPill: document.getElementById("showFloatingPill"),
};
const savedEl = document.getElementById("saved");

chrome.storage.local.get(DEFAULTS, (cfg) => {
  fields.providerMode.value = cfg.providerMode;
  fields.providerOrder.value = cfg.providerOrder || "mistral_gemini_groq";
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
  fields.bridgePort.value = cfg.bridgePort;
  fields.preserveMarkup.checked = Boolean(cfg.preserveMarkup);
  fields.showFloatingPill.checked = Boolean(cfg.showFloatingPill);
});

document.getElementById("form").addEventListener("submit", (e) => {
  e.preventDefault();
  chrome.storage.local.set(
    {
      providerMode: fields.providerMode.value,
      providerOrder: fields.providerOrder.value || "mistral_gemini_groq",
      geminiApiKey: fields.geminiApiKey.value.trim(),
      model: fields.model.value,
      thinkingLevel: fields.thinkingLevel.value,
      mistralApiKey: fields.mistralApiKey.value.trim(),
      mistralModel: fields.mistralModel.value.trim() || "mistral-small-latest",
      groqApiKey: fields.groqApiKey.value.trim(),
      groqModel: fields.groqModel.value.trim() || "openai/gpt-oss-120b",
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
