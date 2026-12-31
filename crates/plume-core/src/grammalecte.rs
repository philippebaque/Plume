use std::path::Path;
use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};

use crate::languagetool::collect_protected_ranges;
use crate::types::{ChangeCategory, CorrectionItem, TaskMode};
use crate::PlumeError;

pub const DEFAULT_GRAMMALECTE_URL: &str = "http://127.0.0.1:8080/gc_text/fr";

/// Configuration du correcteur local Grammalecte (100 % hors-ligne, sans clé API).
/// Fonctionne soit via un serveur local `grammalecte-server.py`, soit via la CLI `grammalecte-cli`.
#[derive(Debug, Clone)]
pub struct GrammalecteConfig {
    pub enabled: bool,
    pub url: String,
    pub allow_cli: bool,
}

impl Default for GrammalecteConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            url: String::new(),
            allow_cli: true,
        }
    }
}

impl GrammalecteConfig {
    pub fn endpoint(&self) -> String {
        let trimmed = self.url.trim().trim_end_matches('/');
        if trimmed.is_empty() {
            DEFAULT_GRAMMALECTE_URL.to_string()
        } else if trimmed.ends_with("/gc_text/fr") {
            trimmed.to_string()
        } else {
            format!("{trimmed}/gc_text/fr")
        }
    }
}

#[derive(Debug)]
pub struct GrammalecteCallError {
    pub error: PlumeError,
    pub code: Option<u16>,
    pub is_timeout: bool,
    pub short_reason: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GrammalecteResponse {
    #[serde(default)]
    pub data: Vec<GrammalecteParagraph>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GrammalecteParagraph {
    #[serde(default, rename = "iParagraph")]
    pub i_paragraph: usize,
    #[serde(default, rename = "lGrammarErrors")]
    pub grammar_errors: Vec<GrammalecteErrorItem>,
    #[serde(default, rename = "lSpellingErrors")]
    pub spelling_errors: Vec<GrammalecteErrorItem>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GrammalecteErrorItem {
    #[serde(rename = "nStart")]
    pub n_start: usize,
    #[serde(rename = "nEnd")]
    pub n_end: usize,
    #[serde(default, rename = "sType")]
    pub s_type: String,
    #[serde(default, rename = "sRuleId")]
    pub s_rule_id: String,
    #[serde(default, rename = "sMessage")]
    pub s_message: String,
    #[serde(default, rename = "sValue")]
    pub s_value: String,
    #[serde(default, rename = "aSuggestions")]
    pub suggestions: Vec<String>,
}

fn char_to_byte_index(text: &str, char_idx: usize) -> Option<usize> {
    if char_idx == 0 {
        return Some(0);
    }
    let mut count = 0usize;
    for (byte_idx, _) in text.char_indices() {
        if count == char_idx {
            return Some(byte_idx);
        }
        count += 1;
    }
    if count == char_idx {
        Some(text.len())
    } else {
        None
    }
}

fn overlaps_any(start: usize, end: usize, ranges: &[std::ops::Range<usize>]) -> bool {
    ranges.iter().any(|r| start < r.end && end > r.start)
}

fn map_grammalecte_category(err: &GrammalecteErrorItem, is_spelling: bool) -> ChangeCategory {
    if is_spelling {
        return ChangeCategory::Orthographe;
    }
    let t = err.s_type.to_ascii_lowercase();
    let r = err.s_rule_id.to_ascii_lowercase();
    if t.contains("typo") || t.contains("esp") || t.contains("apos") || t.contains("nb") {
        return ChangeCategory::Typographie;
    }
    if t.contains("ponct") || r.contains("ponct") {
        return ChangeCategory::Ponctuation;
    }
    if t.contains("rep") || r.contains("rep") {
        return ChangeCategory::Repetition;
    }
    if t.contains("style") || t.contains("lourd") {
        return ChangeCategory::Lourdeur;
    }
    ChangeCategory::Grammaire
}

/// Applique les corrections Grammalecte (offsets par paragraphe en caractères Unicode)
/// sans jamais modifier le balisage Markdown/LaTeX/HTML, le code, les URL ou les e-mails.
pub fn apply_grammalecte_response(
    text: &str,
    resp: &GrammalecteResponse,
    mode: TaskMode,
    preserve_markup: bool,
) -> (String, Vec<CorrectionItem>) {
    let protected = if preserve_markup {
        collect_protected_ranges(text)
    } else {
        Vec::new()
    };

    // Découpe les paragraphes en gardant l'offset octet de début dans `text`.
    let mut paragraphs: Vec<(usize, &str)> = Vec::new();
    let mut cursor = 0usize;
    for line in text.split('\n') {
        paragraphs.push((cursor, line));
        cursor += line.len() + 1;
    }

    let mut resolved: Vec<(usize, usize, &GrammalecteErrorItem, bool)> = Vec::new();
    for (idx, p) in resp.data.iter().enumerate() {
        // Grammalecte numérote iParagraph à partir de 1 ; repli sur l'index 0-based si absent.
        let p_idx = if p.i_paragraph >= 1 {
            p.i_paragraph - 1
        } else {
            idx
        };
        let Some(&(base_byte, line)) = paragraphs.get(p_idx) else {
            continue;
        };

        for (item, is_spelling) in p
            .grammar_errors
            .iter()
            .map(|e| (e, false))
            .chain(p.spelling_errors.iter().map(|e| (e, true)))
        {
            if item.n_end <= item.n_start {
                continue;
            }
            let Some(rel_start) = char_to_byte_index(line, item.n_start) else {
                continue;
            };
            let Some(rel_end) = char_to_byte_index(line, item.n_end) else {
                continue;
            };
            let abs_start = base_byte + rel_start;
            let abs_end = base_byte + rel_end;
            if abs_end > text.len() || abs_start >= abs_end {
                continue;
            }
            if preserve_markup && overlaps_any(abs_start, abs_end, &protected) {
                continue;
            }
            resolved.push((abs_start, abs_end, item, is_spelling));
        }
    }

    // Trie de la fin vers le début pour préserver les offsets restants.
    resolved.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    let mut result = text.to_string();
    let mut changes: Vec<CorrectionItem> = Vec::new();
    let mut last_start = usize::MAX;

    for (start, end, item, is_spelling) in resolved {
        if end > last_start {
            continue;
        }
        let original = text[start..end].to_string();
        let best = item
            .suggestions
            .first()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let msg = if !item.s_message.trim().is_empty() {
            item.s_message.trim().to_string()
        } else if is_spelling {
            "Orthographe incertaine".to_string()
        } else {
            "Règle grammaticale Grammalecte".to_string()
        };
        let category = map_grammalecte_category(item, is_spelling);

        match mode {
            TaskMode::Strict => {
                if let Some(repl) = best {
                    if repl != original {
                        result.replace_range(start..end, &repl);
                        last_start = start;
                        changes.push(CorrectionItem {
                            original,
                            corrected: repl,
                            category,
                            reason: msg,
                            tip: String::new(),
                        });
                    }
                }
            }
            TaskMode::StyleCheck => {
                let suggestion = best
                    .as_deref()
                    .filter(|s| *s != original)
                    .unwrap_or(msg.as_str());
                if !suggestion.is_empty() {
                    let note = format!(" (suggestion : {suggestion})");
                    result.insert_str(end, &note);
                    last_start = start;
                    changes.push(CorrectionItem {
                        original,
                        corrected: suggestion.to_string(),
                        category,
                        reason: msg,
                        tip: String::new(),
                    });
                }
            }
            TaskMode::Reformulate => {}
        }
    }

    changes.reverse();
    (result, changes)
}

#[derive(Debug, Clone, Serialize)]
pub struct GrammalecteTestResult {
    pub ok: bool,
    pub mode: String,
    pub detail: String,
}

fn cli_candidates() -> Vec<String> {
    let mut list = vec![
        "grammalecte-cli".to_string(),
        "grammalecte-cli.py".to_string(),
        "/opt/homebrew/bin/grammalecte-cli".to_string(),
        "/opt/homebrew/bin/grammalecte-cli.py".to_string(),
        "/usr/local/bin/grammalecte-cli".to_string(),
        "/usr/local/bin/grammalecte-cli.py".to_string(),
    ];
    if let Some(home) = dirs::home_dir() {
        for name in ["grammalecte-cli", "grammalecte-cli.py"] {
            list.push(home.join(".local/bin").join(name).to_string_lossy().into_owned());
        }
    }
    list
}

async fn find_grammalecte_cli() -> Option<String> {
    for bin in cli_candidates() {
        if bin.contains('/') && !Path::new(&bin).is_file() {
            continue;
        }
        let probe = tokio::process::Command::new(&bin)
            .arg("--version")
            .output()
            .await;
        if let Ok(out) = probe {
            if out.status.success() {
                return Some(bin);
            }
        }
    }
    None
}

async fn try_grammalecte_cli(text: &str) -> Result<GrammalecteResponse, String> {
    let Some(bin) = find_grammalecte_cli().await else {
        return Err("grammalecte-cli introuvable".to_string());
    };

    let tmp_path = std::env::temp_dir().join(format!(
        "plume-grammalecte-{}-{}.txt",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    tokio::fs::write(&tmp_path, text)
        .await
        .map_err(|e| format!("Écriture fichier temporaire impossible : {e}"))?;

    let out = tokio::process::Command::new(&bin)
        .args(["-j", "-f"])
        .arg(&tmp_path)
        .output()
        .await;
    let _ = tokio::fs::remove_file(&tmp_path).await;

    let output = out.map_err(|e| format!("Échec exécution {bin} : {e}"))?;
    if !output.status.success() {
        return Err(format!("Erreur {bin} (code {:?})", output.status.code()));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    serde_json::from_str::<GrammalecteResponse>(stdout.trim())
        .map_err(|e| format!("JSON Grammalecte CLI invalide : {e}"))
}

/// Teste la disponibilité de Grammalecte avec un client HTTP par défaut.
pub async fn test_grammalecte_default(cfg: &GrammalecteConfig) -> GrammalecteTestResult {
    let http = Client::new();
    test_grammalecte_connection(&http, cfg).await
}

/// Teste la disponibilité de Grammalecte (serveur HTTP local puis CLI).
pub async fn test_grammalecte_connection(
    http: &Client,
    cfg: &GrammalecteConfig,
) -> GrammalecteTestResult {
    let endpoint = cfg.endpoint();
    let http_probe = http
        .post(&endpoint)
        .form(&[("text", "Bonjour le monde.")])
        .timeout(Duration::from_secs(4))
        .send()
        .await;

    if let Ok(resp) = http_probe {
        if resp.status().is_success() {
            return GrammalecteTestResult {
                ok: true,
                mode: "serveur local".to_string(),
                detail: format!("Serveur Grammalecte actif sur {endpoint}."),
            };
        }
    }

    if cfg.allow_cli {
        if let Some(bin) = find_grammalecte_cli().await {
            return GrammalecteTestResult {
                ok: true,
                mode: "CLI locale".to_string(),
                detail: format!("Grammalecte CLI détectée ({bin})."),
            };
        }
    }

    GrammalecteTestResult {
        ok: false,
        mode: "indisponible".to_string(),
        detail: format!(
            "Aucun serveur sur {endpoint} et grammalecte-cli introuvable (PATH, /opt/homebrew/bin, /usr/local/bin, ~/.local/bin). Astuce : Plume dispose déjà de l’Orthographe locale intégrée sans installation."
        ),
    }
}

/// Appelle Grammalecte en local (serveur HTTP `grammalecte-server.py`, puis repli CLI si présent).
pub async fn check_grammalecte(
    http: &Client,
    cfg: &GrammalecteConfig,
    text: &str,
    mode: TaskMode,
    preserve_markup: bool,
    timeout_secs: u64,
) -> Result<(String, Vec<CorrectionItem>, String), GrammalecteCallError> {
    if !cfg.enabled {
        return Err(GrammalecteCallError {
            error: PlumeError::Network("Grammalecte est désactivé dans les réglages.".to_string()),
            code: None,
            is_timeout: false,
            short_reason: "désactivé".to_string(),
        });
    }
    if mode == TaskMode::Reformulate {
        return Err(GrammalecteCallError {
            error: PlumeError::Network(
                "Grammalecte ne prend en charge que la correction stricte et le style.".to_string(),
            ),
            code: None,
            is_timeout: false,
            short_reason: "non applicable".to_string(),
        });
    }

    let endpoint = cfg.endpoint();
    let http_attempt = http
        .post(&endpoint)
        .form(&[("text", text)])
        .timeout(Duration::from_secs(timeout_secs))
        .send()
        .await;

    match http_attempt {
        Ok(resp) if resp.status().is_success() => {
            let parsed: GrammalecteResponse = resp.json().await.map_err(|e| GrammalecteCallError {
                error: PlumeError::InvalidResponse(format!(
                    "Réponse JSON Grammalecte invalide : {e}"
                )),
                code: None,
                is_timeout: false,
                short_reason: "JSON invalide".to_string(),
            })?;
            let (out, changes) = apply_grammalecte_response(text, &parsed, mode, preserve_markup);
            return Ok((out, changes, "serveur local".to_string()));
        }
        Ok(resp) => {
            let status = resp.status().as_u16();
            if !cfg.allow_cli {
                return Err(GrammalecteCallError {
                    error: PlumeError::Network(format!(
                        "Serveur Grammalecte local indisponible (code {status}) sur {endpoint}."
                    )),
                    code: Some(status),
                    is_timeout: status == 504,
                    short_reason: format!("HTTP {status}"),
                });
            }
        }
        Err(err) => {
            if !cfg.allow_cli {
                let is_timeout = err.is_timeout();
                return Err(GrammalecteCallError {
                    error: PlumeError::Network(format!(
                        "Grammalecte local inaccessible sur {endpoint}. Lancez grammalecte-server.py ou installez grammalecte-cli."
                    )),
                    code: None,
                    is_timeout,
                    short_reason: if is_timeout {
                        format!("timeout ({timeout_secs}s)")
                    } else {
                        "inactif".to_string()
                    },
                });
            }
        }
    }

    // Repli automatique sur grammalecte-cli si disponible localement.
    match try_grammalecte_cli(text).await {
        Ok(parsed) => {
            let (out, changes) = apply_grammalecte_response(text, &parsed, mode, preserve_markup);
            Ok((out, changes, "CLI local".to_string()))
        }
        Err(_) => Err(GrammalecteCallError {
            error: PlumeError::Network(format!(
                "Grammalecte local n’est pas démarré (aucun serveur sur {endpoint} et grammalecte-cli absent)."
            )),
            code: None,
            is_timeout: false,
            short_reason: "inactif".to_string(),
        }),
    }
}
