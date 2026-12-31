use std::ops::Range;
use std::time::Duration;

use regex::Regex;
use reqwest::Client;
use serde::Deserialize;

use crate::types::{ChangeCategory, CorrectionItem, TaskMode};
use crate::PlumeError;

pub const DEFAULT_LANGUAGETOOL_URL: &str = "https://api.languagetool.org/v2/check";
pub const MAX_PUBLIC_TEXT_BYTES: usize = 19_500;

/// Configuration optionnelle LanguageTool (fonctionne gratuitement sans clé via l'API publique).
#[derive(Debug, Clone)]
pub struct LanguageToolConfig {
    pub enabled: bool,
    pub url: String,
    pub username: String,
    pub api_key: String,
}

impl Default for LanguageToolConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            url: String::new(),
            username: String::new(),
            api_key: String::new(),
        }
    }
}

impl LanguageToolConfig {
    pub fn endpoint(&self) -> &str {
        let trimmed = self.url.trim();
        if trimmed.is_empty() {
            DEFAULT_LANGUAGETOOL_URL
        } else {
            trimmed
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct LtResponse {
    #[serde(default)]
    pub matches: Vec<LtMatch>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LtMatch {
    #[serde(default)]
    pub message: String,
    #[serde(default, rename = "shortMessage")]
    pub short_message: String,
    pub offset: usize,
    pub length: usize,
    #[serde(default)]
    pub replacements: Vec<LtReplacement>,
    #[serde(default)]
    pub rule: Option<LtRule>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LtReplacement {
    pub value: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LtRule {
    #[serde(default)]
    pub id: String,
    #[serde(default, rename = "issueType")]
    pub issue_type: String,
    #[serde(default)]
    pub category: Option<LtCategory>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LtCategory {
    #[serde(default)]
    pub id: String,
}

/// Erreur structurée d'un appel LanguageTool (code HTTP, timeout, résumé court).
#[derive(Debug)]
pub struct LtCallError {
    pub error: PlumeError,
    pub code: Option<u16>,
    pub is_timeout: bool,
    pub short_reason: String,
}

/// Convertit un index UTF-16 (format d'offset de l'API LanguageTool / Java)
/// en index octet UTF-8 valide pour une tranche `&str` Rust.
pub fn utf16_offset_to_byte_index(text: &str, utf16_offset: usize) -> Option<usize> {
    let mut cur_utf16 = 0usize;
    for (byte_idx, ch) in text.char_indices() {
        if cur_utf16 == utf16_offset {
            return Some(byte_idx);
        }
        cur_utf16 += ch.len_utf16();
        if cur_utf16 > utf16_offset {
            return None;
        }
    }
    if cur_utf16 == utf16_offset {
        Some(text.len())
    } else {
        None
    }
}

/// Repère les plages protégées (code, balises HTML, commandes/formules LaTeX, URL, e-mails).
pub fn collect_protected_ranges(text: &str) -> Vec<Range<usize>> {
    let re = Regex::new(
        r"(?s)```.*?```|`[^`\n]+`|\$\$.*?\$\$|\$[^$\n]+\$|</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?/?>|\\[a-zA-Z]+(?:\{[^}]*\})*|https?://\S+|[\w.+-]+@[\w-]+\.[\w.-]+",
    )
    .expect("valid protected regex");
    re.find_iter(text).map(|m| m.start()..m.end()).collect()
}

fn overlaps_any(start: usize, end: usize, ranges: &[Range<usize>]) -> bool {
    ranges.iter().any(|r| start < r.end && end > r.start)
}

fn map_lt_category(rule: Option<&LtRule>, mode: TaskMode) -> ChangeCategory {
    if let Some(r) = rule {
        let cat = r
            .category
            .as_ref()
            .map(|c| c.id.to_ascii_uppercase())
            .unwrap_or_default();
        let issue = r.issue_type.to_ascii_lowercase();
        let id = r.id.to_ascii_uppercase();

        if id.contains("REPETITION") || cat.contains("REDUNDANCY") {
            return ChangeCategory::Repetition;
        }
        if cat.contains("STYLE") || issue == "style" {
            return ChangeCategory::Lourdeur;
        }
        if cat.contains("TYPOS") || issue == "misspelling" {
            return ChangeCategory::Orthographe;
        }
        if cat.contains("TYPOGRAPHY") || cat.contains("CASING") || issue == "typographical" {
            return ChangeCategory::Typographie;
        }
        if cat.contains("PUNCTUATION") {
            return ChangeCategory::Ponctuation;
        }
        if cat.contains("GRAMMAR") || issue == "grammar" {
            return ChangeCategory::Grammaire;
        }
    }
    if mode == TaskMode::StyleCheck {
        ChangeCategory::Lourdeur
    } else {
        ChangeCategory::Autre
    }
}

/// Applique les corrections/remarques retournées par LanguageTool sans toucher au balisage ni réécrire le style.
pub fn apply_languagetool_matches(
    text: &str,
    matches: &[LtMatch],
    mode: TaskMode,
    preserve_markup: bool,
) -> (String, Vec<CorrectionItem>) {
    let protected = if preserve_markup {
        collect_protected_ranges(text)
    } else {
        Vec::new()
    };

    // Convertit chaque alerte en plage UTF-8 valide et ignore celles touchant du balisage/code.
    let mut resolved: Vec<(usize, usize, &LtMatch)> = matches
        .iter()
        .filter_map(|m| {
            let start = utf16_offset_to_byte_index(text, m.offset)?;
            let end = utf16_offset_to_byte_index(text, m.offset + m.length)?;
            if start >= end || end > text.len() {
                return None;
            }
            if preserve_markup && overlaps_any(start, end, &protected) {
                return None;
            }
            Some((start, end, m))
        })
        .collect();

    // Tri décroissant pour appliquer les remplacements sans décaler les offsets restants.
    resolved.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    let mut result = text.to_string();
    let mut changes: Vec<CorrectionItem> = Vec::new();
    let mut last_start = usize::MAX;

    for (start, end, m) in resolved {
        if end > last_start {
            // Évite les chevauchements.
            continue;
        }
        let original = text[start..end].to_string();
        let best_replacement = m.replacements.first().map(|r| r.value.trim().to_string());
        let short_msg = if !m.short_message.trim().is_empty() {
            m.short_message.trim()
        } else {
            m.message.trim()
        };
        let category = map_lt_category(m.rule.as_ref(), mode);

        match mode {
            TaskMode::Strict => {
                if let Some(repl) = best_replacement {
                    if repl != original {
                        result.replace_range(start..end, &repl);
                        last_start = start;
                        changes.push(CorrectionItem {
                            original,
                            corrected: repl,
                            category,
                            reason: short_msg.to_string(),
                            tip: String::new(),
                        });
                    }
                }
            }
            TaskMode::StyleCheck => {
                let suggestion = best_replacement
                    .as_deref()
                    .filter(|s| !s.is_empty() && *s != original)
                    .unwrap_or(short_msg);
                if !suggestion.is_empty() {
                    let note = format!(" (suggestion : {suggestion})");
                    result.insert_str(end, &note);
                    last_start = start;
                    changes.push(CorrectionItem {
                        original,
                        corrected: suggestion.to_string(),
                        category,
                        reason: short_msg.to_string(),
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

/// Appelle l'API HTTP LanguageTool (`POST /v2/check`, gratuite sans clé par défaut).
pub async fn check_languagetool(
    http: &Client,
    cfg: &LanguageToolConfig,
    text: &str,
    mode: TaskMode,
    timeout_secs: u64,
) -> Result<LtResponse, LtCallError> {
    if !cfg.enabled {
        return Err(LtCallError {
            error: PlumeError::Api("LanguageTool est désactivé dans les réglages.".to_string()),
            code: None,
            is_timeout: false,
            short_reason: "désactivé".to_string(),
        });
    }

    let endpoint = cfg.endpoint();
    let is_public = endpoint.contains("api.languagetool.org");
    if is_public && text.len() > MAX_PUBLIC_TEXT_BYTES {
        return Err(LtCallError {
            error: PlumeError::Api(
                "Texte trop long pour l’API publique gratuite LanguageTool (limite ~20 Ko).".to_string(),
            ),
            code: None,
            is_timeout: false,
            short_reason: "texte >20Ko".to_string(),
        });
    }

    let mut form: Vec<(&str, &str)> = vec![("text", text), ("language", "fr")];
    if mode == TaskMode::StyleCheck {
        form.push(("level", "picky"));
    }
    if !cfg.username.trim().is_empty() && !cfg.api_key.trim().is_empty() {
        form.push(("username", cfg.username.trim()));
        form.push(("apiKey", cfg.api_key.trim()));
    }

    let resp = http
        .post(endpoint)
        .timeout(Duration::from_secs(timeout_secs))
        .header("Accept", "application/json")
        .form(&form)
        .send()
        .await
        .map_err(|e| {
            let is_timeout = e.is_timeout();
            LtCallError {
                error: PlumeError::Network(if is_timeout {
                    format!("Délai d’attente dépassé ({timeout_secs} s) vers LanguageTool.")
                } else {
                    "Connexion impossible vers LanguageTool. Vérifiez votre connexion Internet.".to_string()
                }),
                code: None,
                is_timeout,
                short_reason: if is_timeout {
                    format!("timeout ({timeout_secs}s)")
                } else {
                    "réseau".to_string()
                },
            }
        })?;

    let status = resp.status().as_u16();
    let raw = resp.text().await.unwrap_or_default();

    if status < 200 || status >= 300 {
        let (msg, short) = match status {
            429 => (
                "Limite de requêtes de l’API publique LanguageTool atteinte (20 req/min).".to_string(),
                "429 quota".to_string(),
            ),
            403 | 401 => (
                "Accès refusé par LanguageTool (vérifiez vos identifiants Plus éventuels).".to_string(),
                format!("{status} refusé"),
            ),
            500 | 502 | 503 | 504 => (
                format!("Le service LanguageTool est temporairement indisponible (code {status})."),
                if status == 504 {
                    "504 timeout".to_string()
                } else {
                    format!("{status} surchargé")
                },
            ),
            _ => (
                format!("Erreur LanguageTool (code {status})."),
                format!("HTTP {status}"),
            ),
        };
        return Err(LtCallError {
            error: PlumeError::Api(msg),
            code: Some(status),
            is_timeout: status == 504,
            short_reason: short,
        });
    }

    serde_json::from_str::<LtResponse>(&raw).map_err(|e| LtCallError {
        error: PlumeError::InvalidResponse(format!("Réponse JSON LanguageTool invalide : {e}")),
        code: Some(status),
        is_timeout: false,
        short_reason: "JSON invalide".to_string(),
    })
}
