use similar::{ChangeTag, TextDiff};

use crate::types::{DiffKind, DiffSegment};

/// Calcule un diff mot-à-mot entre le texte original et le texte corrigé,
/// en fusionnant les segments consécutifs de même nature.
pub fn compute_word_diff(original: &str, corrected: &str) -> Vec<DiffSegment> {
    if original == corrected {
        return if original.is_empty() {
            Vec::new()
        } else {
            vec![DiffSegment {
                kind: DiffKind::Equal,
                text: original.to_string(),
            }]
        };
    }

    let diff = TextDiff::from_words(original, corrected);
    let mut segments: Vec<DiffSegment> = Vec::new();

    for change in diff.iter_all_changes() {
        let kind = match change.tag() {
            ChangeTag::Equal => DiffKind::Equal,
            ChangeTag::Delete => DiffKind::Delete,
            ChangeTag::Insert => DiffKind::Insert,
        };
        let value = change.value();
        if let Some(last) = segments.last_mut() {
            if last.kind == kind {
                last.text.push_str(value);
                continue;
            }
        }
        segments.push(DiffSegment {
            kind,
            text: value.to_string(),
        });
    }

    segments
}
