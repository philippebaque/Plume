use std::io::Read;
use std::ops::Range;
use std::sync::OnceLock;

use flate2::read::GzDecoder;
use regex::Regex;
use spellbook::Dictionary;

use crate::languagetool::collect_protected_ranges;
use crate::types::{ChangeCategory, CorrectionItem, TaskMode};

static FR_AFF_GZ: &[u8] = include_bytes!("../data/fr.aff.gz");
static FR_DIC_GZ: &[u8] = include_bytes!("../data/fr.dic.gz");

static DICTIONARY: OnceLock<Result<Dictionary, String>> = OnceLock::new();
static WORD_RE: OnceLock<Regex> = OnceLock::new();

fn decompress_gzip(bytes: &[u8]) -> Result<String, String> {
    let mut decoder = GzDecoder::new(bytes);
    let mut out = String::new();
    decoder
        .read_to_string(&mut out)
        .map_err(|e| format!("Décompression dictionnaire français impossible : {e}"))?;
    Ok(out)
}

fn dictionary() -> Result<&'static Dictionary, String> {
    DICTIONARY
        .get_or_init(|| {
            let aff = decompress_gzip(FR_AFF_GZ)?;
            let dic = decompress_gzip(FR_DIC_GZ)?;
            Dictionary::new(&aff, &dic)
                .map_err(|e| format!("Initialisation dictionnaire français impossible : {e:?}"))
        })
        .as_ref()
        .map_err(|e| e.clone())
}

fn word_regex() -> &'static Regex {
    WORD_RE.get_or_init(|| {
        Regex::new(r"\p{L}+(?:['’\-]\p{L}+)*").expect("regex mot français valide")
    })
}

fn overlaps_any(start: usize, end: usize, ranges: &[Range<usize>]) -> bool {
    ranges.iter().any(|r| start < r.end && end > r.start)
}

fn is_all_uppercase(word: &str) -> bool {
    let mut has_alpha = false;
    for ch in word.chars() {
        if ch.is_alphabetic() {
            has_alpha = true;
            if !ch.is_uppercase() {
                return false;
            }
        }
    }
    has_alpha
}

/// Détermine si le mot commence par une majuscule en milieu de phrase (nom propre probable).
fn is_mid_sentence_proper_noun(text: &str, byte_start: usize, word: &str) -> bool {
    let Some(first) = word.chars().next() else {
        return false;
    };
    if !first.is_uppercase() {
        return false;
    }
    let before = text[..byte_start].trim_end();
    if before.is_empty() {
        return false;
    }
    !matches!(
        before.chars().last(),
        Some('.' | '!' | '?' | '…' | '\n' | ':' | '«' | '(' | '[' | '"')
    )
}

/// Normalise les apostrophes typographiques en apostrophe droite et retire les élisions courantes
/// (`l'`, `d'`, `qu'`, `j'`, `n'`, `s'`, `t'`, `c'`, `m'`, `jusqu'`, `lorsqu'`, `puisqu'`).
fn split_french_elision(token: &str) -> Option<(&str, &str)> {
    let apos_idx = token.find('\'').or_else(|| token.find('’'))?;
    let apos_len = if token[apos_idx..].starts_with('’') {
        '’'.len_utf8()
    } else {
        1
    };
    let prefix_with_apos = &token[..apos_idx + apos_len];
    let prefix_lower = token[..apos_idx].to_lowercase();
    let rest = &token[apos_idx + apos_len..];
    if rest.is_empty() {
        return None;
    }
    if matches!(
        prefix_lower.as_str(),
        "l" | "d" | "j" | "n" | "s" | "t" | "c" | "m" | "qu" | "jusqu" | "lorsqu" | "puisqu" | "quoiqu"
    ) {
        Some((prefix_with_apos, rest))
    } else {
        None
    }
}

fn check_token_or_elision(dict: &Dictionary, token: &str) -> Option<(usize, String)> {
    let normalized = token.replace('’', "'");
    if dict.check(&normalized) || dict.check(token) {
        return None;
    }
    // Si le mot contient un trait d'union (ex. "peut-être", "c'est-à-dire"), on vérifie tel quel puis par segments.
    if let Some((prefix, rest)) = split_french_elision(token) {
        let rest_norm = rest.replace('’', "'");
        if dict.check(&rest_norm) || dict.check(rest) {
            return None;
        }
        let mut suggestions = Vec::new();
        dict.suggest(&rest_norm, &mut suggestions);
        if let Some(best) = suggestions.into_iter().next() {
            let best = preserve_leading_case(rest, &best);
            if best != rest {
                return Some((prefix.len(), best));
            }
        }
        return None;
    }

    if token.contains('-') {
        let parts: Vec<&str> = token.split('-').collect();
        if parts.iter().all(|p| !p.is_empty() && dict.check(p)) {
            return None;
        }
    }

    let mut suggestions = Vec::new();
    dict.suggest(&normalized, &mut suggestions);
    let best = suggestions.into_iter().next()?;
    let best = preserve_leading_case(token, &best);
    if best == token {
        return None;
    }
    Some((0, best))
}

fn preserve_leading_case(original: &str, suggestion: &str) -> String {
    let Some(orig_first) = original.chars().next() else {
        return suggestion.to_string();
    };
    let Some(sug_first) = suggestion.chars().next() else {
        return suggestion.to_string();
    };
    if orig_first.is_uppercase() && sug_first.is_lowercase() {
        let mut out = String::with_capacity(suggestion.len());
        for ch in sug_first.to_uppercase() {
            out.push(ch);
        }
        out.push_str(&suggestion[sug_first.len_utf8()..]);
        out
    } else {
        suggestion.to_string()
    }
}

/// Exécute une vérification orthographique française 100 % native en Rust (dictionnaire Dicollecte embarqué).
/// Protège strictement Markdown, LaTeX, HTML, code, URLs et e-mails.
pub fn check_local_spellcheck(
    text: &str,
    mode: TaskMode,
    preserve_markup: bool,
) -> Result<(String, Vec<CorrectionItem>), String> {
    if text.trim().is_empty() || matches!(mode, TaskMode::Reformulate) {
        return Ok((text.to_string(), Vec::new()));
    }

    let dict = dictionary()?;
    let protected = if preserve_markup {
        collect_protected_ranges(text)
    } else {
        Vec::new()
    };

    let mut edits: Vec<(usize, usize, String, String)> = Vec::new();
    for m in word_regex().find_iter(text) {
        let start = m.start();
        let end = m.end();
        let token = m.as_str();

        if token.chars().count() <= 1 || is_all_uppercase(token) {
            continue;
        }
        if preserve_markup && overlaps_any(start, end, &protected) {
            continue;
        }
        if is_mid_sentence_proper_noun(text, start, token) {
            continue;
        }

        if let Some((rel_offset, suggestion)) = check_token_or_elision(dict, token) {
            let edit_start = start + rel_offset;
            let original = text[edit_start..end].to_string();
            if suggestion != original {
                edits.push((edit_start, end, original, suggestion));
            }
        }
    }

    let mut result = text.to_string();
    let mut changes: Vec<CorrectionItem> = Vec::new();

    for (start, end, original, suggestion) in edits.into_iter().rev() {
        match mode {
            TaskMode::Strict => {
                result.replace_range(start..end, &suggestion);
                changes.push(CorrectionItem {
                    original,
                    corrected: suggestion,
                    category: ChangeCategory::Orthographe,
                    reason: "Correction orthographique locale (dictionnaire français intégré)."
                        .to_string(),
                    tip: String::new(),
                });
            }
            TaskMode::StyleCheck => {
                let note = format!(" (orthographe : {suggestion})");
                result.insert_str(end, &note);
                changes.push(CorrectionItem {
                    original,
                    corrected: suggestion,
                    category: ChangeCategory::Orthographe,
                    reason: "Orthographe incertaine détectée par le dictionnaire local."
                        .to_string(),
                    tip: String::new(),
                });
            }
            TaskMode::Reformulate => {}
        }
    }

    changes.reverse();
    Ok((result, changes))
}

/// Vérifie si un mot isolé (ou composé avec trait d'union) existe dans le dictionnaire français Dicollecte.
pub fn is_known_french_word(word: &str) -> bool {
    let trimmed = word.trim();
    if trimmed.is_empty() {
        return false;
    }
    let Ok(dict) = dictionary() else {
        return true; // En cas d'erreur improbable de chargement, ne pas bloquer l'utilisateur.
    };
    let check_part = |part: &str| -> bool {
        let norm = part.replace('’', "'");
        let lower = norm.to_lowercase();
        dict.check(&norm) || dict.check(&lower)
    };
    if check_part(trimmed) {
        return true;
    }
    if let Some((_, rest)) = split_french_elision(trimmed) {
        if check_part(rest) {
            return true;
        }
    }
    if trimmed.contains('-') {
        let parts: Vec<&str> = trimmed.split('-').filter(|p| !p.is_empty()).collect();
        if !parts.is_empty() && parts.iter().all(|p| check_part(p)) {
            return true;
        }
    }
    false
}

/// Retourne jusqu'à `limit` suggestions orthographiques françaises depuis Dicollecte pour un mot inconnu.
pub fn suggest_french_words(word: &str, limit: usize) -> Vec<String> {
    let trimmed = word.trim();
    if trimmed.is_empty() || limit == 0 {
        return Vec::new();
    }
    let Ok(dict) = dictionary() else {
        return Vec::new();
    };
    let norm = trimmed.replace('’', "'");
    let mut raw = Vec::new();
    dict.suggest(&norm, &mut raw);
    if raw.is_empty() {
        dict.suggest(&norm.to_lowercase(), &mut raw);
    }
    let mut out = Vec::new();
    for s in raw {
        let s = s.trim().to_string();
        if !s.is_empty() && !s.eq_ignore_ascii_case(trimmed) && !out.contains(&s) {
            out.push(s);
            if out.len() >= limit {
                break;
            }
        }
    }
    out
}
