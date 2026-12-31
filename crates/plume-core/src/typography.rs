use std::ops::Range;

use regex::Regex;

use crate::markup::protected_ranges;
use crate::types::{ChangeCategory, CorrectionItem, MarkupFormat};

/// Espace insécable fine (U+202F) utilisée avant `;`, `!`, `?` en typographie française.
pub const NARROW_NBSP: char = '\u{202F}';
/// Espace insécable (U+00A0) utilisée avant `:` et à l'intérieur des guillemets « … ».
pub const NBSP: char = '\u{00A0}';

/// Applique les règles déterministes de typographie française uniquement sur le texte visible
/// (hors balises Markdown, LaTeX, HTML et URLs). Utile en aperçu instantané / hors-ligne.
pub fn apply_french_typography(text: &str, format: MarkupFormat) -> (String, Vec<CorrectionItem>) {
    let protected = protected_ranges(text, format);
    let mut result = String::with_capacity(text.len() + 32);
    let mut changes = Vec::new();
    let mut cursor = 0;

    for range in &protected {
        if cursor < range.start {
            let chunk = &text[cursor..range.start];
            let (fixed, mut chunk_changes) = fix_visible_chunk(chunk);
            result.push_str(&fixed);
            changes.append(&mut chunk_changes);
        }
        result.push_str(&text[range.start..range.end]);
        cursor = range.end;
    }

    if cursor < text.len() {
        let chunk = &text[cursor..];
        let (fixed, mut chunk_changes) = fix_visible_chunk(chunk);
        result.push_str(&fixed);
        changes.append(&mut chunk_changes);
    }

    // Limite aux vérifications locales sans doublons excessifs tout en gardant les exemples utiles.
    let _ = Range { start: 0, end: 0 };
    (result, changes)
}

fn fix_visible_chunk(input: &str) -> (String, Vec<CorrectionItem>) {
    let mut out = input.to_string();
    let mut changes = Vec::new();

    // 1. Guillemets droits "..." -> guillemets français « … »
    let quote_re = Regex::new(r#""([^"\n]{1,200})""#).unwrap();
    let replaced_quotes = quote_re.replace_all(&out, |caps: &regex::Captures| {
        let inner = caps[1].trim();
        let repl = format!("«{NBSP}{inner}{NBSP}»");
        changes.push(CorrectionItem {
            original: caps[0].to_string(),
            corrected: repl.clone(),
            category: ChangeCategory::Typographie,
            reason: "Guillemets français avec espaces insécables".to_string(),
            tip: String::new(),
        });
        repl
    });
    out = replaced_quotes.into_owned();

    // 2. Doubles espaces (en dehors de l'indentation de début de ligne)
    let multi_space_re = Regex::new(r"([^\s]) {2,}([^\s])").unwrap();
    let mut prev = String::new();
    while prev != out {
        prev = out.clone();
        let next = multi_space_re.replace_all(&out, |caps: &regex::Captures| {
            let orig = caps[0].to_string();
            let repl = format!("{} {}", &caps[1], &caps[2]);
            changes.push(CorrectionItem {
                original: orig,
                corrected: repl.clone(),
                category: ChangeCategory::Typographie,
                reason: "Suppression d'espaces multiples".to_string(),
                tip: String::new(),
            });
            repl
        });
        out = next.into_owned();
    }

    // 3. Espace insécable fine avant ; ! ?
    let narrow_punct_re = Regex::new(r"([^\s\u{00A0}\u{202F}]) ?([;!?])").unwrap();
    let mut count_narrow = 0usize;
    let next = narrow_punct_re.replace_all(&out, |caps: &regex::Captures| {
        let ch = &caps[1];
        // Ne pas insérer avant ?/! multiples (ex. "??") ou ponctuation déjà traitée
        if matches!(ch, ";" | "!" | "?" | "(" | "[" | "«" | "—") {
            return caps[0].to_string();
        }
        count_narrow += 1;
        format!("{ch}{NARROW_NBSP}{}", &caps[2])
    });
    if count_narrow > 0 {
        changes.push(CorrectionItem {
            original: "ponctuation haute".to_string(),
            corrected: format!("{NARROW_NBSP}; / ! / ?"),
            category: ChangeCategory::Typographie,
            reason: format!(
                "Ajout d'espace fine insécable avant la ponctuation haute ({count_narrow} occurrence(s))"
            ),
            tip: String::new(),
        });
    }
    out = next.into_owned();

    // 4. Espace insécable avant : (sauf heure 12:30 et schémas type key:value)
    let colon_re = Regex::new(r"([^\s\d\u{00A0}\u{202F}:]) ?(:)(?:\s|$)").unwrap();
    let mut count_colon = 0usize;
    let next = colon_re.replace_all(&out, |caps: &regex::Captures| {
        let full = &caps[0];
        let trailing = if full.ends_with(':') { "" } else { &full[full.len() - 1..] };
        count_colon += 1;
        format!("{}{NBSP}:{trailing}", &caps[1])
    });
    if count_colon > 0 {
        changes.push(CorrectionItem {
            original: ":".to_string(),
            corrected: format!("{NBSP}:"),
            category: ChangeCategory::Typographie,
            reason: format!(
                "Ajout d'espace insécable avant les deux-points ({count_colon} occurrence(s))"
            ),
            tip: String::new(),
        });
    }
    out = next.into_owned();

    // 5. Espace insécable à l'intérieur des guillemets français existants « ... »
    let open_guil = Regex::new(r"«\s*").unwrap();
    out = open_guil
        .replace_all(&out, |caps: &regex::Captures| {
            let target = format!("«{NBSP}");
            if caps[0] != target {
                changes.push(CorrectionItem {
                    original: caps[0].to_string(),
                    corrected: target.clone(),
                    category: ChangeCategory::Typographie,
                    reason: "Espace insécable après le guillemet ouvrant «".to_string(),
                    tip: String::new(),
                });
            }
            target
        })
        .into_owned();

    let close_guil = Regex::new(r"\s*»").unwrap();
    out = close_guil
        .replace_all(&out, |caps: &regex::Captures| {
            let target = format!("{NBSP}»");
            if caps[0] != target {
                changes.push(CorrectionItem {
                    original: caps[0].to_string(),
                    corrected: target.clone(),
                    category: ChangeCategory::Typographie,
                    reason: "Espace insécable avant le guillemet fermant »".to_string(),
                    tip: String::new(),
                });
            }
            target
        })
        .into_owned();

    // 6. Espace manquante après une virgule suivie d'une lettre
    let comma_re = Regex::new(r",(\p{L})").unwrap();
    out = comma_re
        .replace_all(&out, |caps: &regex::Captures| {
            let repl = format!(", {}", &caps[1]);
            changes.push(CorrectionItem {
                original: caps[0].to_string(),
                corrected: repl.clone(),
                category: ChangeCategory::Ponctuation,
                reason: "Espace manquante après une virgule".to_string(),
                tip: String::new(),
            });
            repl
        })
        .into_owned();

    (out, changes)
}
