(() => {
  if (window.__plumeInjected) return;
  window.__plumeInjected = true;

  let hostEl = null;
  let shadow = null;
  let pillBtn = null;
  let popover = null;
  let currentSelectionText = "";
  let savedRange = null;
  let savedEditable = null;
  let savedSelStart = 0;
  let savedSelEnd = 0;
  let currentMode = "strict";
  let lastResult = null;
  let showFloatingPill = true;

  chrome.runtime.sendMessage({ type: "PLUME_GET_SETTINGS" }, (resp) => {
    if (resp?.ok && resp.settings) {
      showFloatingPill = resp.settings.showFloatingPill !== false;
    }
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.showFloatingPill) {
      showFloatingPill = changes.showFloatingPill.newValue !== false;
      if (!showFloatingPill && pillBtn) pillBtn.style.display = "none";
    }
  });

  const SHADOW_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif; }
    .pill {
      position: fixed;
      z-index: 2147483646;
      display: none;
      align-items: center;
      gap: 5px;
      padding: 4px 10px 4px 7px;
      border-radius: 999px;
      border: 1px solid #DDD5C7;
      background: #FAF7F2;
      color: #1C2229;
      font-size: 12px;
      font-weight: 600;
      box-shadow: 0 6px 18px rgba(28, 34, 41, 0.16);
      cursor: pointer;
      transition: transform 120ms ease, background 120ms ease;
    }
    .pill:hover { background: #FFFFFF; transform: translateY(-1px); }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: #C44D34; }
    .popover {
      position: fixed;
      z-index: 2147483647;
      display: none;
      flex-direction: column;
      width: min(440px, calc(100vw - 24px));
      max-height: min(520px, calc(100vh - 24px));
      background: #FAF7F2;
      color: #1C2229;
      border: 1px solid #DDD5C7;
      border-radius: 12px;
      box-shadow: 0 18px 44px rgba(28, 34, 41, 0.24);
      overflow: hidden;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      background: #FFFFFF;
      border-bottom: 1px solid #E6DFD3;
    }
    .title { display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 13px; }
    .close {
      border: none; background: transparent; color: #6B655D;
      width: 24px; height: 24px; border-radius: 6px; cursor: pointer; font-size: 14px;
    }
    .close:hover { background: #EFEAE1; color: #1C2229; }
    .tabs {
      display: flex; gap: 3px; padding: 8px 10px; background: #F2EDE4;
      border-bottom: 1px solid #E6DFD3;
    }
    .tab {
      flex: 1; border: none; background: transparent; color: #5C5750;
      font-size: 11.5px; font-weight: 500; padding: 5px 6px; border-radius: 6px; cursor: pointer;
    }
    .tab.active { background: #FFFFFF; color: #1C2229; font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,0.06); }
    .body { padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
    .opt-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; color: #5C5750; }
    .opt-row label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
    .opt-row input { accent-color: #C44D34; }
    .status { font-size: 12px; color: #6B655D; padding: 12px 0; text-align: center; }
    .error { font-size: 12px; color: #C44D34; background: #FBECE8; border: 1px solid #F0CFC7; padding: 8px 10px; border-radius: 7px; line-height: 1.4; }
    .result-box {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 14.5px; line-height: 1.55; white-space: pre-wrap;
      background: #FFFFFF; border: 1px solid #E6DFD3; border-radius: 8px; padding: 10px 12px;
      color: #1C2229;
    }
    .note-inline { font-family: -apple-system, sans-serif; font-size: 11.5px; background: #FBF3E4; color: #8E5B10; padding: 1px 4px; border-radius: 4px; }
    .card {
      background: #FFFFFF; border: 1px solid #E6DFD3; border-radius: 8px;
      padding: 9px 10px; display: flex; flex-direction: column; gap: 5px;
    }
    .card-head { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #6B655D; }
    .badge { font-size: 10px; font-weight: 600; text-transform: uppercase; padding: 2px 6px; border-radius: 4px; background: #FBECE8; color: #C44D34; }
    .badge.ok { background: #E8F4EE; color: #1F6E4E; }
    .del { color: #C44D34; background: #FBECE8; text-decoration: line-through; padding: 0 2px; border-radius: 3px; font-size: 12.5px; }
    .ins { color: #1F6E4E; background: #E8F4EE; padding: 0 2px; border-radius: 3px; font-size: 12.5px; }
    .reason { font-size: 11.5px; color: #6B655D; }
    .foot {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 9px 12px; background: #FFFFFF; border-top: 1px solid #E6DFD3;
    }
    .provider { font-size: 10.5px; color: #77726A; font-family: ui-monospace, monospace; }
    .btns { display: flex; gap: 6px; }
    .btn {
      border: 1px solid #CFC6B7; background: #FFFFFF; color: #1C2229;
      font-size: 12px; font-weight: 500; padding: 6px 11px; border-radius: 7px; cursor: pointer;
    }
    .btn:hover { background: #EFEAE1; }
    .btn.primary { background: #1C2229; color: #FFFFFF; border-color: #1C2229; }
    .btn.primary:hover { background: #C44D34; border-color: #C44D34; }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .mini-btn { border: none; background: transparent; color: #C44D34; font-size: 11px; font-weight: 600; cursor: pointer; padding: 2px 4px; }
    .mini-btn:hover { text-decoration: underline; }
  `;

  function ensureUI() {
    if (hostEl) return;
    hostEl = document.createElement("div");
    hostEl.id = "plume-extension-root";
    shadow = hostEl.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = SHADOW_CSS;
    shadow.appendChild(style);

    pillBtn = document.createElement("button");
    pillBtn.className = "pill";
    pillBtn.innerHTML = `<span class="dot"></span><span>Plume</span>`;
    pillBtn.addEventListener("mousedown", (e) => e.preventDefault());
    pillBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      captureSelectionContext();
      openPopover(currentSelectionText, "strict");
    });
    shadow.appendChild(pillBtn);

    popover = document.createElement("div");
    popover.className = "popover";
    popover.innerHTML = `
      <div class="head">
        <div class="title"><span class="dot"></span><span>Plume — Correcteur</span></div>
        <button class="close" title="Fermer">✕</button>
      </div>
      <div class="tabs">
        <button class="tab active" data-mode="strict">Strict</button>
        <button class="tab" data-mode="style_check">Style</button>
        <button class="tab" data-mode="reformulate">Reformuler</button>
        <button class="tab" data-mode="local_typo">Typo locale</button>
      </div>
      <div class="body">
        <div class="opt-row">
          <label><input type="checkbox" class="chk-markup" checked /> Préserver le balisage (MD/LaTeX/HTML)</label>
          <button class="mini-btn btn-options">Options</button>
        </div>
        <div class="content-area"></div>
      </div>
      <div class="foot">
        <span class="provider"></span>
        <div class="btns">
          <button class="btn btn-copy" disabled>Copier</button>
          <button class="btn primary btn-replace" disabled>Remplacer</button>
        </div>
      </div>
    `;
    shadow.appendChild(popover);

    popover.querySelector(".close").addEventListener("click", hidePopover);
    popover.querySelector(".btn-options").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "PLUME_OPEN_OPTIONS" });
    });
    popover.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        currentMode = tab.dataset.mode;
        updateTabUI();
        runAnalysis();
      });
    });
    popover.querySelector(".btn-copy").addEventListener("click", () => {
      if (lastResult?.result_text) {
        navigator.clipboard.writeText(lastResult.result_text).catch(() => {});
        const btn = popover.querySelector(".btn-copy");
        btn.textContent = "Copié ✓";
        setTimeout(() => (btn.textContent = "Copier"), 1400);
      }
    });
    popover.querySelector(".btn-replace").addEventListener("click", () => {
      if (lastResult?.result_text) {
        replaceSavedSelection(lastResult.result_text);
        hidePopover();
      }
    });

    document.documentElement.appendChild(hostEl);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function captureSelectionContext() {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === "TEXTAREA" ||
        (active.tagName === "INPUT" &&
          /^(text|search|url|email)$/i.test(active.type || "text")))
    ) {
      const start = active.selectionStart ?? 0;
      const end = active.selectionEnd ?? 0;
      if (end > start) {
        savedEditable = active;
        savedSelStart = start;
        savedSelEnd = end;
        savedRange = null;
        currentSelectionText = active.value.slice(start, end);
        return true;
      }
    }

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      const text = sel.toString();
      if (text.trim()) {
        savedEditable = null;
        savedRange = sel.getRangeAt(0).cloneRange();
        currentSelectionText = text;
        return true;
      }
    }
    return false;
  }

  function replaceSavedSelection(newText) {
    if (savedEditable) {
      savedEditable.focus();
      const val = savedEditable.value;
      savedEditable.value =
        val.slice(0, savedSelStart) + newText + val.slice(savedSelEnd);
      savedEditable.selectionStart = savedSelStart;
      savedEditable.selectionEnd = savedSelStart + newText.length;
      savedEditable.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }

    if (savedRange) {
      const container = savedRange.commonAncestorContainer;
      const el =
        container.nodeType === Node.ELEMENT_NODE
          ? container
          : container.parentElement;
      if (el && el.isContentEditable) {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(savedRange);
        document.execCommand("insertText", false, newText);
        return;
      }
    }

    navigator.clipboard.writeText(newText).catch(() => {});
  }

  function canReplaceInPlace() {
    if (savedEditable) return true;
    if (savedRange) {
      const container = savedRange.commonAncestorContainer;
      const el =
        container.nodeType === Node.ELEMENT_NODE
          ? container
          : container.parentElement;
      return Boolean(el && el.isContentEditable);
    }
    return false;
  }

  function positionElement(target, x, y, widthGuess = 440, heightGuess = 320) {
    const pad = 12;
    const left = Math.min(Math.max(pad, x), window.innerWidth - widthGuess - pad);
    const top = Math.min(Math.max(pad, y), window.innerHeight - heightGuess - pad);
    target.style.left = `${left}px`;
    target.style.top = `${top}px`;
  }

  function updateTabUI() {
    popover.querySelectorAll(".tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.mode === currentMode);
    });
  }

  function openPopover(text, mode = "strict") {
    ensureUI();
    if (pillBtn) pillBtn.style.display = "none";
    currentSelectionText = text;
    currentMode = mode;
    updateTabUI();

    let x = window.innerWidth / 2 - 220;
    let y = 70;
    if (savedRange) {
      const rect = savedRange.getBoundingClientRect();
      if (rect.width || rect.height) {
        x = rect.left;
        y = rect.bottom + 8;
      }
    }
    positionElement(popover, x, y, 440, 360);
    popover.style.display = "flex";
    runAnalysis();
  }

  function hidePopover() {
    if (popover) popover.style.display = "none";
  }

  function renderResult(data) {
    lastResult = data;
    const area = popover.querySelector(".content-area");
    const traceText = Array.isArray(data.attempts) && data.attempts.length
      ? data.attempts
          .map((a) => {
            if (a.status === "ok") return `${a.provider} · ${a.model} ✓`;
            const why = a.status === "timeout" ? "timeout" : a.detail || "err";
            return `${a.provider} (${why})`;
          })
          .join(" → ")
      : data.provider || "";
    popover.querySelector(".provider").textContent = traceText;
    popover.querySelector(".btn-copy").disabled = false;
    const replaceBtn = popover.querySelector(".btn-replace");
    replaceBtn.disabled = false;
    replaceBtn.textContent = canReplaceInPlace() ? "Remplacer" : "Copier & fermer";

    let html = "";
    if (data.mode === "style_check") {
      const highlighted = escapeHtml(data.result_text).replace(
        /\(([^()\n]{3,160})\)/g,
        '<span class="note-inline">($1)</span>'
      );
      html += `<div class="result-box">${highlighted}</div>`;
    } else if (data.mode === "reformulate" && data.reformulations?.length) {
      html += data.reformulations
        .map(
          (r, i) => `
          <div class="card">
            <div class="card-head">
              <span class="badge ok">${escapeHtml(r.label)}</span>
              <button class="mini-btn" data-use="${i}">Utiliser</button>
            </div>
            <div style="font-family: Georgia, serif; font-size: 13.5px; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(r.text)}</div>
            <div class="reason">${escapeHtml(r.summary || "")}</div>
          </div>
        `
        )
        .join("");
    } else {
      html += `<div class="result-box">${escapeHtml(data.result_text)}</div>`;
    }

    if (data.changes?.length) {
      html += data.changes
        .slice(0, 12)
        .map(
          (c) => `
          <div class="card">
            <div class="card-head"><span class="badge ${c.category === "typographie" ? "ok" : ""}">${escapeHtml(c.category)}</span></div>
            <div><span class="del">${escapeHtml(c.original)}</span> → <span class="ins">${escapeHtml(c.corrected)}</span></div>
            <div class="reason">${escapeHtml(c.reason)}</div>
          </div>
        `
        )
        .join("");
    }

    area.innerHTML = html;

    if (data.reformulations?.length) {
      area.querySelectorAll("[data-use]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = data.reformulations[Number(btn.dataset.use)];
          lastResult.result_text = item.text;
          replaceSavedSelection(item.text);
          hidePopover();
        });
      });
    }
  }

  function runAnalysis() {
    const area = popover.querySelector(".content-area");
    popover.querySelector(".btn-copy").disabled = true;
    popover.querySelector(".btn-replace").disabled = true;
    popover.querySelector(".provider").textContent = "Analyse en cours…";
    area.innerHTML = `<div class="status">Relecture avec Plume…</div>`;

    const preserveMarkup = popover.querySelector(".chk-markup").checked;
    chrome.runtime.sendMessage(
      {
        type: "PLUME_PROCESS",
        payload: {
          text: currentSelectionText,
          mode: currentMode,
          markup: "auto",
          preserve_markup: preserveMarkup,
        },
      },
      (resp) => {
        if (!resp?.ok) {
          popover.querySelector(".provider").textContent = "Erreur";
          area.innerHTML = `<div class="error">${escapeHtml(resp?.error || "Erreur inconnue.")}</div>`;
          return;
        }
        renderResult(resp.data);
      }
    );
  }

  document.addEventListener("mouseup", (e) => {
    if (hostEl && e.composedPath().includes(hostEl)) return;
    if (!showFloatingPill) return;
    setTimeout(() => {
      if (popover && popover.style.display === "flex") return;
      if (captureSelectionContext() && currentSelectionText.trim().length >= 3) {
        ensureUI();
        positionElement(pillBtn, e.clientX + 10, e.clientY + 14, 92, 30);
        pillBtn.style.display = "inline-flex";
      } else if (pillBtn) {
        pillBtn.style.display = "none";
      }
    }, 10);
  });

  document.addEventListener("mousedown", (e) => {
    if (hostEl && e.composedPath().includes(hostEl)) return;
    if (pillBtn) pillBtn.style.display = "none";
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hidePopover();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "PLUME_OPEN_WITH_TEXT") {
      captureSelectionContext();
      openPopover(msg.text, msg.mode || "strict");
    } else if (msg?.type === "PLUME_TRIGGER_SELECTION") {
      if (captureSelectionContext()) {
        openPopover(currentSelectionText, msg.mode || "strict");
      }
    }
  });
})();
