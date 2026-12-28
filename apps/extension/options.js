const DEFAULTS = {
  providerMode: "auto",
  geminiApiKey: "",
  model: "gemini-2.5-flash",
  bridgePort: 47831,
  preserveMarkup: true,
  showFloatingPill: true,
};

const fields = {
  providerMode: document.getElementById("providerMode"),
  geminiApiKey: document.getElementById("geminiApiKey"),
  model: document.getElementById("model"),
  bridgePort: document.getElementById("bridgePort"),
  preserveMarkup: document.getElementById("preserveMarkup"),
  showFloatingPill: document.getElementById("showFloatingPill"),
};
const savedEl = document.getElementById("saved");

chrome.storage.local.get(DEFAULTS, (cfg) => {
  fields.providerMode.value = cfg.providerMode;
  fields.geminiApiKey.value = cfg.geminiApiKey;
  fields.model.value = cfg.model;
  fields.bridgePort.value = cfg.bridgePort;
  fields.preserveMarkup.checked = Boolean(cfg.preserveMarkup);
  fields.showFloatingPill.checked = Boolean(cfg.showFloatingPill);
});

document.getElementById("form").addEventListener("submit", (e) => {
  e.preventDefault();
  chrome.storage.local.set(
    {
      providerMode: fields.providerMode.value,
      geminiApiKey: fields.geminiApiKey.value.trim(),
      model: fields.model.value,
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
