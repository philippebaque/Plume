let mode = "strict";
let lastText = "";

const input = document.getElementById("input");
const outputWrap = document.getElementById("output-wrap");
const output = document.getElementById("output");
const meta = document.getElementById("meta");
const errorEl = document.getElementById("error");
const btnRun = document.getElementById("btn-run");
const btnTypo = document.getElementById("btn-typo");
const btnCopy = document.getElementById("btn-copy");
const preserveMarkup = document.getElementById("preserve-markup");

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => {
    mode = btn.dataset.mode;
    document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b === btn));
    btnRun.textContent = mode === "strict" ? "Corriger" : mode === "style_check" ? "Analyser" : "Reformuler";
  });
});

document.getElementById("btn-options").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

// Pré-remplir avec la sélection de l'onglet actif si disponible
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tabId = tabs?.[0]?.id;
  if (!tabId) return;
  chrome.scripting
    .executeScript({
      target: { tabId },
      func: () => window.getSelection()?.toString() || "",
    })
    .then((res) => {
      const sel = res?.[0]?.result?.trim();
      if (sel) input.value = sel;
    })
    .catch(() => {});
});

function run(targetMode) {
  const text = input.value;
  if (!text.trim()) {
    errorEl.textContent = "Saisissez ou sélectionnez d'abord un texte.";
    errorEl.classList.remove("hidden");
    return;
  }
  errorEl.classList.add("hidden");
  btnRun.disabled = true;
  btnTypo.disabled = true;

  chrome.runtime.sendMessage(
    {
      type: "PLUME_PROCESS",
      payload: {
        text,
        mode: targetMode,
        markup: "auto",
        preserve_markup: preserveMarkup.checked,
      },
    },
    (resp) => {
      btnRun.disabled = false;
      btnTypo.disabled = false;
      if (!resp?.ok) {
        errorEl.textContent = resp?.error || "Erreur inconnue.";
        errorEl.classList.remove("hidden");
        return;
      }
      const data = resp.data;
      if (data.mode === "reformulate" && data.reformulations?.length) {
        lastText = data.reformulations[0].text;
        output.textContent = data.reformulations
          .map((r) => `【${r.label}】\n${r.text}`)
          .join("\n\n");
      } else {
        lastText = data.result_text;
        output.textContent = data.result_text;
      }
      const traceSummary = Array.isArray(data.attempts) && data.attempts.length
        ? data.attempts
            .map((a) => {
              const s = a.status === "ok" ? "✓" : a.status === "timeout" ? "timeout" : a.detail || "err";
              return `${a.provider}${a.status === "ok" ? ` (${a.model}) ✓` : ` (${s})`}`;
            })
            .join(" → ")
        : data.provider || "";
      meta.textContent = `${traceSummary} · ${(data.changes || []).length} modif.`;
      outputWrap.classList.remove("hidden");
    }
  );
}

btnRun.addEventListener("click", () => run(mode));
btnTypo.addEventListener("click", () => run("local_typo"));
btnCopy.addEventListener("click", () => {
  if (!lastText) return;
  navigator.clipboard.writeText(lastText).catch(() => {});
  btnCopy.textContent = "Copié ✓";
  setTimeout(() => (btnCopy.textContent = "Copier"), 1300);
});
