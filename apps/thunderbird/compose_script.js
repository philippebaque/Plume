// Script injecté dans l'éditeur de rédaction Thunderbird (composeScripts)
(function () {
  "use strict";
  if (globalThis.__plumeComposeInjected) return;
  globalThis.__plumeComposeInjected = true;

  const api = globalThis.browser || globalThis.chrome;

  function getSelectedText() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return "";
    return sel.toString().trim();
  }

  function getDraftBodyWithoutQuotes() {
    const body = document.body;
    if (!body) return "";
    const clone = body.cloneNode(true);
    clone
      .querySelectorAll('blockquote[type="cite"], .moz-cite-prefix, .moz-signature, .moz-forward-container')
      .forEach((el) => el.remove());
    return (clone.innerText || clone.textContent || "").trim();
  }

  function replaceDraftBodyPreservingQuotes(newText) {
    const body = document.body;
    if (!body) return false;

    const firstProtected = body.querySelector(
      'blockquote[type="cite"], .moz-cite-prefix, .moz-signature, .moz-forward-container'
    );
    const range = document.createRange();
    if (firstProtected) {
      range.setStart(body, 0);
      range.setEndBefore(firstProtected);
    } else {
      range.selectNodeContents(body);
    }

    const sel = window.getSelection();
    if (!sel) return false;
    sel.removeAllRanges();
    sel.addRange(range);
    const ok = document.execCommand("insertText", false, newText + (firstProtected ? "\n\n" : ""));
    if (!ok) {
      range.deleteContents();
      const frag = document.createDocumentFragment();
      const lines = String(newText || "").split("\n");
      lines.forEach((line, idx) => {
        if (idx > 0) frag.appendChild(document.createElement("br"));
        frag.appendChild(document.createTextNode(line));
      });
      if (firstProtected) {
        frag.appendChild(document.createElement("br"));
        frag.appendChild(document.createElement("br"));
      }
      range.insertNode(frag);
    }
    return true;
  }

  api.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== "string") return undefined;

    if (msg.type === "plume:compose-read") {
      const selected = getSelectedText();
      if (selected) {
        return Promise.resolve({ text: selected, hasSelection: true });
      }
      return Promise.resolve({ text: getDraftBodyWithoutQuotes(), hasSelection: false });
    }

    if (msg.type === "plume:compose-replace") {
      const newText = String(msg.text || "");
      const onlySelection = Boolean(msg.onlySelection);
      const selected = getSelectedText();
      if (onlySelection && selected) {
        const ok = document.execCommand("insertText", false, newText);
        return Promise.resolve({ ok });
      }
      return Promise.resolve({ ok: replaceDraftBodyPreservingQuotes(newText) });
    }

    return undefined;
  });
})();
