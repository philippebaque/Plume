(function () {
  "use strict";

  const api = globalThis.browser || globalThis.chrome;
  const DEFAULT_CHAIN = ["gemini", "groq", "languagetool", "mistral"];
  const PROVIDER_LABELS = {
    gemini: "Google Gemini (gratuit)",
    groq: "Groq (gratuit, rapide)",
    languagetool: "LanguageTool (gratuit, sans clé)",
    mistral: "Mistral AI (payant, très bon en FR)",
  };

  let currentChain = [...DEFAULT_CHAIN];

  const tabBtnConfig = document.getElementById("tab-btn-config");
  const tabBtnHelp = document.getElementById("tab-btn-help");
  const panelConfig = document.getElementById("panel-config");
  const panelHelp = document.getElementById("panel-help");

  function switchTab(tab) {
    const isHelp = tab === "help";
    tabBtnConfig.classList.toggle("active", !isHelp);
    tabBtnHelp.classList.toggle("active", isHelp);
    panelConfig.classList.toggle("hidden", isHelp);
    panelHelp.classList.toggle("hidden", !isHelp);
  }

  tabBtnConfig.addEventListener("click", () => switchTab("config"));
  tabBtnHelp.addEventListener("click", () => switchTab("help"));
  if (window.location.hash === "#aide") switchTab("help");

  function renderOrderList() {
    const list = document.getElementById("provider-order-list");
    list.innerHTML = "";
    currentChain.forEach((id, idx) => {
      const row = document.createElement("div");
      row.className = "order-item";
      const label = document.createElement("span");
      label.textContent = `${idx + 1}. ${PROVIDER_LABELS[id] || id}`;
      const controls = document.createElement("div");
      controls.className = "order-controls";

      const up = document.createElement("button");
      up.type = "button";
      up.className = "btn";
      up.textContent = "↑";
      up.disabled = idx === 0;
      up.addEventListener("click", () => {
        if (idx === 0) return;
        [currentChain[idx - 1], currentChain[idx]] = [currentChain[idx], currentChain[idx - 1]];
        renderOrderList();
      });

      const down = document.createElement("button");
      down.type = "button";
      down.className = "btn";
      down.textContent = "↓";
      down.disabled = idx === currentChain.length - 1;
      down.addEventListener("click", () => {
        if (idx >= currentChain.length - 1) return;
        [currentChain[idx + 1], currentChain[idx]] = [currentChain[idx], currentChain[idx + 1]];
        renderOrderList();
      });

      controls.append(up, down);
      row.append(label, controls);
      list.appendChild(row);
    });
  }

  function showStatus(msg, isError = false) {
    const el = document.getElementById("save-status");
    el.textContent = msg;
    el.className = `status ${isError ? "err" : "ok"}`;
  }

  async function load() {
    const stored = await api.storage.local.get({
      providerMode: "auto",
      providerChain: DEFAULT_CHAIN,
      bridgePort: 47831,
      webServerUrl: "",
      geminiApiKey: "",
      model: "gemini-3.5-flash-lite",
      groqApiKey: "",
      groqModel: "openai/gpt-oss-120b",
      mistralApiKey: "",
      mistralModel: "mistral-small-latest",
      languagetoolEnabled: true,
      preserveMarkup: true,
    });

    document.getElementById("provider-mode").value = stored.providerMode || "auto";
    document.getElementById("bridge-port").value = stored.bridgePort || 47831;
    document.getElementById("web-server-url").value = stored.webServerUrl || "";
    document.getElementById("gemini-key").value = stored.geminiApiKey || "";
    document.getElementById("gemini-model").value = stored.model || "gemini-3.5-flash-lite";
    document.getElementById("groq-key").value = stored.groqApiKey || "";
    document.getElementById("groq-model").value = stored.groqModel || "openai/gpt-oss-120b";
    document.getElementById("mistral-key").value = stored.mistralApiKey || "";
    document.getElementById("mistral-model").value = stored.mistralModel || "mistral-small-latest";
    document.getElementById("lt-enabled").checked = stored.languagetoolEnabled !== false;
    document.getElementById("preserve-markup").checked = stored.preserveMarkup !== false;

    const raw = Array.isArray(stored.providerChain) ? stored.providerChain : DEFAULT_CHAIN;
    currentChain = raw.filter((id) => DEFAULT_CHAIN.includes(id));
    for (const id of DEFAULT_CHAIN) {
      if (!currentChain.includes(id)) currentChain.push(id);
    }
    renderOrderList();
  }

  document.getElementById("btn-save").addEventListener("click", async () => {
    await api.storage.local.set({
      providerMode: document.getElementById("provider-mode").value,
      providerChain: currentChain,
      bridgePort: Number(document.getElementById("bridge-port").value) || 47831,
      webServerUrl: document.getElementById("web-server-url").value.trim(),
      geminiApiKey: document.getElementById("gemini-key").value.trim(),
      model: document.getElementById("gemini-model").value,
      groqApiKey: document.getElementById("groq-key").value.trim(),
      groqModel: document.getElementById("groq-model").value,
      mistralApiKey: document.getElementById("mistral-key").value.trim(),
      mistralModel: document.getElementById("mistral-model").value,
      languagetoolEnabled: document.getElementById("lt-enabled").checked,
      preserveMarkup: document.getElementById("preserve-markup").checked,
    });
    showStatus("Configuration enregistrée ✓");
  });

  document.getElementById("btn-test-bridge").addEventListener("click", async () => {
    const res = await api.runtime.sendMessage({ type: "plume:test-bridge" });
    showStatus(res?.ok ? "Pont local Plume joignable ✓" : "Pont local injoignable (ouvrez l’app desktop Plume).", !res?.ok);
  });

  document.getElementById("btn-test-web").addEventListener("click", async () => {
    const res = await api.runtime.sendMessage({ type: "plume:test-web" });
    showStatus(res?.ok ? "Serveur Plume Web joignable ✓" : `Plume Web inaccessible : ${res?.error || ""}`, !res?.ok);
  });

  load();
})();
