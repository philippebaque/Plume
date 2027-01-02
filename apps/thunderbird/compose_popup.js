(function () {
  "use strict";

  const api = globalThis.browser || globalThis.chrome;
  const P = globalThis.PlumePrompts;

  let currentMode = "strict";
  let currentLexKind = "dictionary";
  let composeHasSelection = false;
  let lastResultText = "";

  const tabAnalyze = document.getElementById("tab-analyze");
  const tabLexicon = document.getElementById("tab-lexicon");
  const panelAnalyze = document.getElementById("panel-analyze");
  const panelLexicon = document.getElementById("panel-lexicon");
  const tonesRow = document.getElementById("tones-row");
  const inputText = document.getElementById("input-text");
  const sourceHint = document.getElementById("compose-source-hint");
  const btnRun = document.getElementById("btn-run");
  const btnTypo = document.getElementById("btn-typo");
  const btnReloadCompose = document.getElementById("btn-reload-compose");
  const analyzeError = document.getElementById("analyze-error");
  const analyzeWrap = document.getElementById("analyze-result-wrap");
  const analyzeProvider = document.getElementById("analyze-provider");
  const analyzeOutput = document.getElementById("analyze-output");
  const analyzeChanges = document.getElementById("analyze-changes");
  const analyzeReforms = document.getElementById("analyze-reformulations");
  const btnCopyResult = document.getElementById("btn-copy-result");
  const btnApplyCompose = document.getElementById("btn-apply-compose");

  const lexForm = document.getElementById("lex-form");
  const lexWord = document.getElementById("lex-word");
  const btnLexSearch = document.getElementById("btn-lex-search");
  const lexError = document.getElementById("lex-error");
  const lexOutput = document.getElementById("lex-output");

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function openOptionsPage(hash = "") {
    const url = api.runtime.getURL("options.html" + hash);
    if (api.tabs && typeof api.tabs.create === "function") {
      api.tabs.create({ url });
    } else {
      window.open(url, "_blank");
    }
  }

  document.getElementById("btn-options").addEventListener("click", () => openOptionsPage(""));
  document.getElementById("btn-help").addEventListener("click", () => openOptionsPage("#aide"));
  document.getElementById("link-config-footer").addEventListener("click", (e) => {
    e.preventDefault();
    openOptionsPage("");
  });

  function switchMainTab(tab) {
    const isAnalyze = tab === "analyze";
    tabAnalyze.classList.toggle("active", isAnalyze);
    tabLexicon.classList.toggle("active", !isAnalyze);
    panelAnalyze.classList.toggle("hidden", !isAnalyze);
    panelLexicon.classList.toggle("hidden", isAnalyze);
  }

  tabAnalyze.addEventListener("click", () => switchMainTab("analyze"));
  tabLexicon.addEventListener("click", () => switchMainTab("lexicon"));

  function setMode(mode) {
    currentMode = mode;
    document.querySelectorAll(".mode-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === mode);
    });
    tonesRow.classList.toggle("hidden", mode !== "reformulate");
    btnRun.textContent =
      mode === "strict" ? "Corriger" : mode === "style_check" ? "Analyser le style" : "Reformuler";
  }

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode || "strict"));
  });

  function setLexKind(kind) {
    currentLexKind = kind;
    document.querySelectorAll(".lex-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.kind === kind);
    });
  }

  document.querySelectorAll(".lex-tab").forEach((btn) => {
    btn.addEventListener("click", () => setLexKind(btn.dataset.kind || "dictionary"));
  });

  async function loadComposeText() {
    try {
      const res = await api.runtime.sendMessage({ type: "plume:get-compose-text" });
      if (res && res.ok && res.text) {
        inputText.value = res.text;
        composeHasSelection = Boolean(res.hasSelection);
        sourceHint.textContent = composeHasSelection
          ? "Sélection du mail chargée :"
          : "Brouillon du mail chargé (citations exclues) :";
        if (!lexWord.value && res.text.trim().split(/\s+/).length <= 3) {
          lexWord.value = res.text.trim();
        }
      } else {
        sourceHint.textContent = "Texte à analyser :";
      }
    } catch (_) {
      sourceHint.textContent = "Texte à analyser :";
    }
  }

  btnReloadCompose.addEventListener("click", loadComposeText);

  btnTypo.addEventListener("click", () => {
    const text = inputText.value;
    if (!text.trim()) return;
    const corrected = P.applyLocalTypography(text);
    lastResultText = corrected;
    analyzeError.classList.add("hidden");
    analyzeWrap.classList.remove("hidden");
    analyzeProvider.textContent = "Typo locale (hors-ligne)";
    analyzeOutput.textContent = corrected;
    analyzeChanges.innerHTML = "";
    analyzeReforms.innerHTML = "";
  });

  async function runAnalysis() {
    const text = inputText.value;
    if (!text.trim()) return;
    analyzeError.classList.add("hidden");
    btnRun.disabled = true;
    const origLabel = btnRun.textContent;
    btnRun.textContent = "Analyse…";

    const tones = Array.from(document.querySelectorAll('input[name="tone"]:checked')).map((el) => el.value);
    try {
      const res = await api.runtime.sendMessage({
        type: "plume:analyze",
        text,
        mode: currentMode,
        tones: tones.length ? tones : ["clear"],
      });
      if (!res || !res.ok) {
        throw new Error(res?.error || "Erreur inconnue");
      }
      const d = res.data;
      lastResultText = d.result_text || text;
      analyzeWrap.classList.remove("hidden");
      analyzeProvider.textContent = d.provider || "Plume";
      analyzeOutput.textContent = lastResultText;

      const changes = Array.isArray(d.changes) ? d.changes : [];
      analyzeChanges.innerHTML = changes
        .map(
          (c) =>
            `<li><strong>${esc(c.kind)}</strong> : «\u00A0${esc(c.original)}\u00A0» → «\u00A0${esc(c.corrected)}\u00A0» (${esc(c.reason)})</li>`
        )
        .join("");

      const reforms = Array.isArray(d.reformulations) ? d.reformulations : [];
      analyzeReforms.innerHTML = reforms
        .map(
          (r, idx) => `
            <div class="reform-card">
              <div class="reform-card-head">
                <span>${esc(r.label || r.tone)}</span>
                <button class="ghost-btn" type="button" data-use-reform="${idx}">Utiliser</button>
              </div>
              <div>${esc(r.text)}</div>
              ${r.note ? `<div class="hint-text" style="margin-top:3px;">${esc(r.note)}</div>` : ""}
            </div>
          `
        )
        .join("");
      analyzeReforms.querySelectorAll("[data-use-reform]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = reforms[Number(btn.dataset.useReform)];
          if (!item) return;
          lastResultText = item.text;
          analyzeOutput.textContent = item.text;
        });
      });
    } catch (e) {
      analyzeError.textContent = String(e.message || e);
      analyzeError.classList.remove("hidden");
    } finally {
      btnRun.disabled = false;
      btnRun.textContent = origLabel;
    }
  }

  btnRun.addEventListener("click", runAnalysis);

  btnCopyResult.addEventListener("click", async () => {
    if (!lastResultText) return;
    await navigator.clipboard.writeText(lastResultText).catch(() => {});
    btnCopyResult.textContent = "Copié ✓";
    setTimeout(() => (btnCopyResult.textContent = "Copier"), 1400);
  });

  btnApplyCompose.addEventListener("click", async () => {
    if (!lastResultText) return;
    const res = await api.runtime.sendMessage({
      type: "plume:replace-compose-text",
      text: lastResultText,
      onlySelection: composeHasSelection,
    });
    if (res && res.ok) {
      btnApplyCompose.textContent = "Appliqué ✓";
      setTimeout(() => (btnApplyCompose.textContent = "Remplacer dans le mail"), 1500);
    } else {
      analyzeError.textContent = "Impossible d’écrire dans le mail (vérifiez qu’une fenêtre de rédaction est ouverte).";
      analyzeError.classList.remove("hidden");
    }
  });

  function renderLexiconResult(data) {
    if (!data.exists) {
      const suggs = Array.isArray(data.suggestions) ? data.suggestions : [];
      lexOutput.innerHTML = `
        <p>${esc(data.summary || "Terme non attesté dans les dictionnaires français.")}</p>
        ${
          suggs.length
            ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">
                 ${suggs.map((s) => `<button type="button" class="ghost-btn" data-sugg="${esc(s)}">${esc(s)}</button>`).join("")}
               </div>`
            : ""
        }
      `;
      lexOutput.querySelectorAll("[data-sugg]").forEach((b) => {
        b.addEventListener("click", () => {
          lexWord.value = b.dataset.sugg;
          runLexicon();
        });
      });
      return;
    }

    if (data.kind === "dictionary" && data.dictionary) {
      const d = data.dictionary;
      const enc = encodeURIComponent(String(d.headword || data.word || "").trim().toLowerCase());
      const pos = [d.part_of_speech, d.gender].filter(Boolean).join(" · ");
      lexOutput.innerHTML = `
        <div class="dict-head">
          <span class="dict-word">${esc(d.headword || data.word)}</span>
          ${d.pronunciation ? `<span class="hint-text">${esc(d.pronunciation)}</span>` : ""}
          ${pos ? `<span class="dict-pos">${esc(pos)}</span>` : ""}
          <span class="provider-pill" style="margin-left:auto;">${esc(data.provider || "")}</span>
        </div>
        <ol class="dict-senses">
          ${(d.senses || [])
            .map(
              (s) =>
                `<li><strong>${esc(s.definition)}</strong>${
                  s.example ? `<br/><em>«\u00A0${esc(s.example)}\u00A0»</em>` : ""
                }</li>`
            )
            .join("")}
        </ol>
        ${d.usage_note ? `<p class="hint-text"><strong>Remarque :</strong> ${esc(d.usage_note)}</p>` : ""}
        <div class="dict-sources">
          <a href="https://www.larousse.fr/dictionnaires/francais/${enc}" target="_blank" rel="noopener">Larousse ↗</a>
          <a href="https://dictionnaire.lerobert.com/definition/${enc}" target="_blank" rel="noopener">Le Robert ↗</a>
          <a href="https://www.cnrtl.fr/definition/${enc}" target="_blank" rel="noopener">CNRTL ↗</a>
          <a href="https://fr.wiktionary.org/wiki/${enc}" target="_blank" rel="noopener">Wiktionnaire ↗</a>
          <a href="https://www.dictionnaire-academie.fr/search?term=${enc}" target="_blank" rel="noopener">Académie ↗</a>
        </div>
      `;
      return;
    }

    if (data.kind === "conjugation" && data.conjugation) {
      const c = data.conjugation;
      lexOutput.innerHTML = `
        <div class="dict-head">
          <span class="dict-word">${esc(c.infinitive || data.word)}</span>
          <span class="dict-pos">${esc(c.group || "")} · Aux. ${esc(c.auxiliary || "")}</span>
          <span class="provider-pill" style="margin-left:auto;">${esc(data.provider || "")}</span>
        </div>
        ${data.summary ? `<p class="hint-text">${esc(data.summary)}</p>` : ""}
        ${(c.moods || [])
          .map(
            (m) => `
            <div style="margin-top:8px;">
              <strong>${esc(m.mood)}</strong>
              ${(m.tenses || [])
                .map(
                  (t) => `
                  <div class="conj-tense">
                    <h4>${esc(t.tense)}</h4>
                    <div>${(t.forms || []).map((f) => esc(f)).join("<br/>")}</div>
                    ${t.usage ? `<div class="hint-text" style="margin-top:3px;">${esc(t.usage)}</div>` : ""}
                  </div>
                `
                )
                .join("")}
            </div>
          `
          )
          .join("")}
      `;
      return;
    }

    const items = Array.isArray(data.items) ? data.items : [];
    lexOutput.innerHTML = `
      <div class="dict-head">
        <span class="dict-word">${esc(data.word)}</span>
        <span class="provider-pill" style="margin-left:auto;">${esc(data.provider || "")}</span>
      </div>
      ${items
        .map(
          (it) => `
          <div class="lex-item">
            <strong>${esc(it.word)}</strong> <span class="hint-text">(${esc(it.register)})</span> — ${esc(it.nuance)}
            ${it.example ? `<div class="hint-text"><em>«\u00A0${esc(it.example)}\u00A0»</em></div>` : ""}
          </div>
        `
        )
        .join("")}
    `;
  }

  async function runLexicon() {
    const word = lexWord.value.trim();
    if (!word) return;
    lexError.classList.add("hidden");
    btnLexSearch.disabled = true;
    btnLexSearch.textContent = "…";
    try {
      const res = await api.runtime.sendMessage({
        type: "plume:lexicon",
        kind: currentLexKind,
        word,
      });
      if (!res || !res.ok) throw new Error(res?.error || "Erreur lexique");
      renderLexiconResult(res.data);
    } catch (e) {
      lexError.textContent = String(e.message || e);
      lexError.classList.remove("hidden");
    } finally {
      btnLexSearch.disabled = false;
      btnLexSearch.textContent = "Chercher";
    }
  }

  lexForm.addEventListener("submit", (e) => {
    e.preventDefault();
    runLexicon();
  });

  async function init() {
    const stored = await api.storage.local.get("pendingContextAction");
    const pending = stored?.pendingContextAction;
    if (pending && Date.now() - (pending.ts || 0) < 15000) {
      await api.storage.local.remove("pendingContextAction");
      if (pending.tab === "lexicon") {
        switchMainTab("lexicon");
        setLexKind(pending.kind || "dictionary");
        if (pending.word) {
          lexWord.value = pending.word;
          runLexicon();
          return;
        }
      } else {
        switchMainTab("analyze");
        setMode(pending.mode || "strict");
        if (pending.text) {
          inputText.value = pending.text;
          composeHasSelection = true;
          sourceHint.textContent = "Sélection du mail chargée :";
          runAnalysis();
          return;
        }
      }
    }
    await loadComposeText();
  }

  init();
})();
