use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Type de recherche linguistique accessible depuis les onglets verticaux de droite.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LexiconKind {
    Conjugation,
    Synonyms,
    Antonyms,
    Etymology,
}

impl LexiconKind {
    pub fn label_fr(self) -> &'static str {
        match self {
            Self::Conjugation => "Conjugaison",
            Self::Synonyms => "Synonymes",
            Self::Antonyms => "Antonymes",
            Self::Etymology => "Étymologie",
        }
    }
}

/// Requête de recherche linguistique (conjugaison, synonymes, antonymes ou étymologie).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LexiconRequest {
    pub word: String,
    pub kind: LexiconKind,
    #[serde(default)]
    pub model: Option<String>,
}

/// Un temps de conjugaison avec ses formes et son aide d'usage.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConjugationTense {
    pub name: String,
    #[serde(default)]
    pub usage: String,
    #[serde(default)]
    pub forms: Vec<String>,
}

/// Un mode de conjugaison regroupant ses temps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConjugationMood {
    pub mood: String,
    #[serde(default)]
    pub tenses: Vec<ConjugationTense>,
}

/// Détails complets d'une conjugaison française.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConjugationData {
    #[serde(default)]
    pub infinitive: String,
    #[serde(default)]
    pub group: String,
    #[serde(default)]
    pub auxiliary: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub moods: Vec<ConjugationMood>,
}

/// Une entrée de synonyme ou d'antonyme avec registre, nuance et exemple.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LexicalEntry {
    pub word: String,
    #[serde(default)]
    pub register: String,
    #[serde(default)]
    pub nuance: String,
    #[serde(default)]
    pub example: String,
}

/// Informations étymologiques d'un mot français.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EtymologyData {
    /// Indique si l'étymologie est réellement pertinente et éclairante.
    #[serde(default)]
    pub is_relevant: bool,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub origin_language: String,
    #[serde(default)]
    pub root: String,
    #[serde(default)]
    pub evolution: String,
    #[serde(default)]
    pub family: Vec<String>,
    #[serde(default)]
    pub spelling_tip: String,
}

/// Réponse structurée retournée par Plume pour une recherche linguistique.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LexiconResponse {
    pub word: String,
    pub kind: LexiconKind,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub conjugation: Option<ConjugationData>,
    #[serde(default)]
    pub entries: Vec<LexicalEntry>,
    #[serde(default)]
    pub etymology: Option<EtymologyData>,
    pub provider: String,
}

/// Construit les instructions système Gemini pour une recherche lexicale en français.
pub fn build_lexicon_instruction(kind: LexiconKind) -> String {
    let base = "Tu es Plume, un grammairien, lexicographe et linguiste de référence en langue française. \
Réponds strictement en JSON valide conforme au schéma fourni, sans texte ni bloc Markdown autour. \
Respecte scrupuleusement la typographie et l'orthographe françaises.";

    let specific = match kind {
        LexiconKind::Conjugation => {
            "Conjugue le verbe saisi (ramène-le à son infinitif si une forme conjuguée est fournie) \
dans TOUS les temps courants et littéraires du français, groupés dans `conjugation.moods` :\n\
- Indicatif : Présent, Imparfait, Passé simple, Futur simple, Passé composé, Plus-que-parfait, Passé antérieur, Futur antérieur\n\
- Subjonctif : Présent, Imparfait, Passé, Plus-que-parfait\n\
- Conditionnel : Présent, Passé (1re forme)\n\
- Impératif : Présent, Passé\n\
- Participe & Infinitif : Participe présent, Participe passé, Infinitif passé\n\
Pour chaque temps, fournis :\n\
- `name` : nom exact du temps\n\
- `usage` : explication claire et concise (1 à 2 phrases) indiquant QUAND utiliser ce temps en français et CE QU'IL signifie\n\
- `forms` : toutes les personnes (ex. \"je parle\", \"tu parles\", … ; 3 personnes pour l'impératif ; formes de base pour participe/infinitif).\n\
Renseigne `group`, `auxiliary` (avoir, être, ou avoir/être), `notes` (irrégularités, accord, verbe défectif ou pronominal) et un `summary` court. \
Si le mot n'est pas un verbe, explique-le clairement dans `summary` et laisse `moods` vide."
        }
        LexiconKind::Synonyms => {
            "Propose 6 à 12 synonymes pertinents du mot ou de l'expression saisis dans `entries`, classés du plus fidèle au plus nuancé. \
Varie les registres quand c'est utile (courant, soutenu, familier, technique, littéraire). \
Pour chaque entrée, renseigne `word`, `register`, `nuance` (ce qui le distingue du mot d'origine) et `example` (une courte phrase naturelle). \
Renseigne aussi un `summary` d'une phrase précisant la classe grammaticale et le sens principal."
        }
        LexiconKind::Antonyms => {
            "Propose 4 à 10 antonymes (contraires directs et nuancés) du mot ou de l'expression saisis dans `entries`. \
Pour chaque entrée, renseigne `word`, `register`, `nuance` (en quoi il s'oppose au mot d'origine) et `example` (une courte phrase naturelle). \
Si le mot n'a pas de véritable antonyme, explique-le honnêtement dans `summary` et laisse `entries` vide."
        }
        LexiconKind::Etymology => {
            "Fournis l'étymologie fiable et vérifiée du mot saisi dans `etymology` sans jamais inventer.\n\
- Renseigne `is_relevant` à `true` seulement si l'origine est réellement éclairante (sens, famille de mots ou orthographe) ; sinon mets `is_relevant` à `false` et explique pourquoi sobrement dans `summary`.\n\
- Précise `origin_language` (latin, grec ancien, ancien français, francique, arabe, etc.), `root` (étymon précis), `evolution` (évolution du sens jusqu'au français moderne), `family` (3 à 6 mots français de la même famille) et `spelling_tip` (aide orthographique concrète si applicable : consonne double, h/ph/th/y étymologique, accent, etc.)."
        }
    };

    format!("{base}\n\n{specific}")
}

/// Construit le schéma JSON Gemini garantissant une sortie structurée pour le lexique.
pub fn build_lexicon_schema(kind: LexiconKind) -> Value {
    match kind {
        LexiconKind::Conjugation => json!({
            "type": "OBJECT",
            "properties": {
                "summary": { "type": "STRING" },
                "conjugation": {
                    "type": "OBJECT",
                    "properties": {
                        "infinitive": { "type": "STRING" },
                        "group": { "type": "STRING" },
                        "auxiliary": { "type": "STRING" },
                        "notes": { "type": "STRING" },
                        "moods": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "mood": { "type": "STRING" },
                                    "tenses": {
                                        "type": "ARRAY",
                                        "items": {
                                            "type": "OBJECT",
                                            "properties": {
                                                "name": { "type": "STRING" },
                                                "usage": { "type": "STRING" },
                                                "forms": { "type": "ARRAY", "items": { "type": "STRING" } }
                                            },
                                            "required": ["name", "usage", "forms"]
                                        }
                                    }
                                },
                                "required": ["mood", "tenses"]
                            }
                        }
                    },
                    "required": ["infinitive", "group", "auxiliary", "notes", "moods"]
                }
            },
            "required": ["summary", "conjugation"]
        }),
        LexiconKind::Synonyms | LexiconKind::Antonyms => json!({
            "type": "OBJECT",
            "properties": {
                "summary": { "type": "STRING" },
                "entries": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "word": { "type": "STRING" },
                            "register": { "type": "STRING" },
                            "nuance": { "type": "STRING" },
                            "example": { "type": "STRING" }
                        },
                        "required": ["word", "register", "nuance", "example"]
                    }
                }
            },
            "required": ["summary", "entries"]
        }),
        LexiconKind::Etymology => json!({
            "type": "OBJECT",
            "properties": {
                "summary": { "type": "STRING" },
                "etymology": {
                    "type": "OBJECT",
                    "properties": {
                        "is_relevant": { "type": "BOOLEAN" },
                        "summary": { "type": "STRING" },
                        "origin_language": { "type": "STRING" },
                        "root": { "type": "STRING" },
                        "evolution": { "type": "STRING" },
                        "family": { "type": "ARRAY", "items": { "type": "STRING" } },
                        "spelling_tip": { "type": "STRING" }
                    },
                    "required": ["is_relevant", "summary", "origin_language", "root", "evolution", "family", "spelling_tip"]
                }
            },
            "required": ["summary", "etymology"]
        }),
    }
}
