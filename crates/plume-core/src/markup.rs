use std::collections::BTreeMap;
use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;

use crate::types::MarkupFormat;

/// Détecte automatiquement le type de balisage présent dans un texte.
pub fn detect_markup(text: &str) -> MarkupFormat {
    static LATEX_RE: OnceLock<Regex> = OnceLock::new();
    static HTML_RE: OnceLock<Regex> = OnceLock::new();
    static MD_RE: OnceLock<Regex> = OnceLock::new();

    let latex_re = LATEX_RE.get_or_init(|| {
        Regex::new(r"\\(documentclass|usepackage|begin|end|section|subsection|chapter|textbf|textit|emph|cite|ref|frac|sum|label)\b|\$\$[\s\S]+?\$\$").unwrap()
    });
    let html_re = HTML_RE.get_or_init(|| {
        Regex::new(r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?/?>").unwrap()
    });
    let md_re = MD_RE.get_or_init(|| {
        Regex::new(r"(?m)(^```|^#{1,6}\s+|\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|^\s*[-*+]\s+|^\s*\d+\.\s+)").unwrap()
    });

    if latex_re.is_match(text) {
        MarkupFormat::Latex
    } else if html_re.is_match(text) {
        MarkupFormat::Html
    } else if md_re.is_match(text) {
        MarkupFormat::Markdown
    } else {
        MarkupFormat::Plain
    }
}

/// Retourne le format de balisage effectif après résolution de `Auto`.
pub fn resolve_markup(text: &str, requested: MarkupFormat) -> MarkupFormat {
    match requested {
        MarkupFormat::Auto => detect_markup(text),
        other => other,
    }
}

/// Extrait les plages d'octets protégées (balises, code, commandes LaTeX, formules, URLs)
/// qui ne doivent jamais être modifiées par la correction typographique locale.
pub fn protected_ranges(text: &str, format: MarkupFormat) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();

    let patterns: &[&str] = match format {
        MarkupFormat::Plain => &[r"https?://\S+"],
        MarkupFormat::Markdown => &[
            r"(?s)```.*?```",
            r"`[^`\n]+`",
            r"\[[^\]]*\]\([^)]+\)",
            r"https?://\S+",
            r"(?m)^#{1,6}\s+",
            r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?/?>",
        ],
        MarkupFormat::Latex => &[
            r"(?s)\$\$.*?\$\$",
            r"\$[^$\n]+\$",
            r"(?s)\\begin\{[^}]+\}.*?\\end\{[^}]+\}",
            r"\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?",
            r"(?m)%.*$",
            r"https?://\S+",
        ],
        MarkupFormat::Html => &[
            r"(?s)<!--.*?-->",
            r"(?s)<(script|style|code|pre)\b[^>]*>.*?</(script|style|code|pre)>",
            r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?/?>",
            r"&[a-zA-Z0-9#]+;",
            r"https?://\S+",
        ],
        MarkupFormat::Auto => return protected_ranges(text, detect_markup(text)),
    };

    for pat in patterns {
        if let Ok(re) = Regex::new(pat) {
            for m in re.find_iter(text) {
                ranges.push(m.start()..m.end());
            }
        }
    }

    // Fusionner les plages qui se chevauchent
    if ranges.is_empty() {
        return ranges;
    }
    ranges.sort_by_key(|r| (r.start, r.end));
    let mut merged: Vec<Range<usize>> = Vec::with_capacity(ranges.len());
    for r in ranges {
        if let Some(last) = merged.last_mut() {
            if r.start <= last.end {
                last.end = last.end.max(r.end);
                continue;
            }
        }
        merged.push(r);
    }
    merged
}

/// Vérifie qu'aucune balise HTML, commande LaTeX ou bloc de code Markdown n'a disparu
/// ou n'a été altéré après correction. Retourne une liste d'avertissements en français.
pub fn verify_markup_integrity(original: &str, corrected: &str, format: MarkupFormat) -> Vec<String> {
    if format == MarkupFormat::Plain {
        return Vec::new();
    }

    let token_patterns: Vec<(&str, &str)> = match format {
        MarkupFormat::Html => vec![("balise HTML", r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?/?>")],
        MarkupFormat::Latex => vec![
            ("commande LaTeX", r"\\[a-zA-Z@]+\*?"),
            ("mathématique $", r"\$"),
        ],
        MarkupFormat::Markdown => vec![
            ("bloc de code", r"```"),
            ("code en ligne", r"`[^`\n]+`"),
            ("lien Markdown", r"\]\([^)]+\)"),
        ],
        MarkupFormat::Auto => return verify_markup_integrity(original, corrected, detect_markup(original)),
        MarkupFormat::Plain => vec![],
    };

    let mut warnings = Vec::new();
    for (label, pat) in token_patterns {
        let Ok(re) = Regex::new(pat) else { continue };
        let orig_counts = count_matches(&re, original);
        let corr_counts = count_matches(&re, corrected);
        if orig_counts != corr_counts {
            warnings.push(format!(
                "Vérification du balisage : un ou plusieurs éléments ({label}) ont changé entre le texte original et le texte corrigé."
            ));
        }
    }
    warnings
}

fn count_matches<'a>(re: &Regex, text: &'a str) -> BTreeMap<&'a str, usize> {
    let mut map = BTreeMap::new();
    for m in re.find_iter(text) {
        *map.entry(m.as_str()).or_insert(0) += 1;
    }
    map
}
