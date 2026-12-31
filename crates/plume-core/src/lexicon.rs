use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Type de recherche linguistique accessible depuis la barre d'outils de langue.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LexiconKind {
    Dictionary,
    Conjugation,
    Synonyms,
    Antonyms,
    Etymology,
}

impl LexiconKind {
    pub fn label_fr(self) -> &'static str {
        match self {
            Self::Dictionary => "Dictionnaire",
            Self::Conjugation => "Conjugaison",
            Self::Synonyms => "Synonymes",
            Self::Antonyms => "Antonymes",
            Self::Etymology => "Étymologie",
        }
    }
}

/// Requête de recherche linguistique (dictionnaire, conjugaison, synonymes, antonymes ou étymologie).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LexiconRequest {
    pub word: String,
    pub kind: LexiconKind,
    #[serde(default)]
    pub model: Option<String>,
}

/// Un sens numéroté d'une entrée de dictionnaire.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DictionarySense {
    #[serde(default)]
    pub number: usize,
    #[serde(default)]
    pub register: String,
    #[serde(default)]
    pub domain: String,
    #[serde(default)]
    pub definition: String,
    #[serde(default)]
    pub example: String,
}

/// Une source lexicographique de référence affichée sous la définition.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DictionarySource {
    pub name: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub url: String,
}

/// Entrée complète de dictionnaire (style Larousse / Le Robert).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DictionaryData {
    #[serde(default)]
    pub headword: String,
    #[serde(default)]
    pub part_of_speech: String,
    #[serde(default)]
    pub gender: String,
    #[serde(default)]
    pub pronunciation: String,
    #[serde(default)]
    pub senses: Vec<DictionarySense>,
    #[serde(default)]
    pub expressions: Vec<String>,
    #[serde(default)]
    pub usage_note: String,
    #[serde(default)]
    pub sources: Vec<DictionarySource>,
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
    pub dictionary: Option<DictionaryData>,
    #[serde(default)]
    pub conjugation: Option<ConjugationData>,
    #[serde(default)]
    pub entries: Vec<LexicalEntry>,
    #[serde(default)]
    pub etymology: Option<EtymologyData>,
    /// Suggestions orthographiques proches si le mot n'est pas attesté en français.
    #[serde(default)]
    pub did_you_mean: Vec<String>,
    pub provider: String,
    /// Historique des tentatives et bascules de modèles effectuées pour cette recherche.
    #[serde(default)]
    pub attempts: Vec<crate::types::ProviderAttempt>,
}

/// Requête de découverte d'un mot oublié de la langue française.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ForgottenWordRequest {
    /// Mots déjà découverts ou adoptés à éviter pour renouveler les propositions.
    #[serde(default)]
    pub exclude_words: Vec<String>,
    /// Modèle Gemini souhaité (surcharge optionnelle de la config).
    #[serde(default)]
    pub model: Option<String>,
}

/// Trois exemples prêts à l'emploi adaptés à des sphères du quotidien.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct ForgottenWordContexts {
    #[serde(default)]
    pub work: String,
    #[serde(default)]
    pub friends: String,
    #[serde(default)]
    pub oral: String,
}

/// Fiche quotidienne structurée en 6 blocs pour s'approprier un mot oublié.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ForgottenWordData {
    #[serde(default)]
    pub word: String,
    #[serde(default)]
    pub pronunciation: String,
    #[serde(default)]
    pub stress_tip: String,
    #[serde(default)]
    pub part_of_speech: String,
    #[serde(default)]
    pub usage_badge: String,
    #[serde(default)]
    pub instead_of: String,
    #[serde(default)]
    pub say_instead: String,
    #[serde(default)]
    pub short_definition: String,
    #[serde(default)]
    pub unique_nuance: String,
    #[serde(default)]
    pub contexts: ForgottenWordContexts,
    #[serde(default)]
    pub etymology: String,
    #[serde(default)]
    pub golden_age: String,
    #[serde(default)]
    pub literary_quote: String,
    #[serde(default)]
    pub quote_author: String,
    #[serde(default)]
    pub sources: Vec<DictionarySource>,
    #[serde(default)]
    pub verified: bool,
    #[serde(default)]
    pub verification_source: String,
}

/// Réponse structurée retournée par Plume pour un mot oublié.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForgottenWordResponse {
    pub data: ForgottenWordData,
    pub provider: String,
    #[serde(default)]
    pub attempts: Vec<crate::types::ProviderAttempt>,
}

fn encode_url_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.trim().bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push_str(&format!("{b:02X}"));
        }
    }
    out
}

/// Décode les entités HTML nommées et numériques (françaises/typographiques)
/// afin qu'un retour Gemini contenant `&eacute;` s'affiche bien `é`.
pub fn decode_html_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp_idx) = rest.find('&') {
        out.push_str(&rest[..amp_idx]);
        let after_amp = &rest[amp_idx + 1..];
        if let Some(semi_idx) = after_amp.find(';').filter(|&i| i > 0 && i <= 12) {
            let entity = &after_amp[..semi_idx];
            if let Some(decoded) = resolve_html_entity(entity) {
                out.push_str(&decoded);
                rest = &after_amp[semi_idx + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after_amp;
    }
    out.push_str(rest);
    out
}

fn resolve_html_entity(entity: &str) -> Option<String> {
    if let Some(num) = entity.strip_prefix("#x").or_else(|| entity.strip_prefix("#X")) {
        let code = u32::from_str_radix(num, 16).ok()?;
        let ch = char::from_u32(code)?;
        return Some(ch.to_string());
    }
    if let Some(num) = entity.strip_prefix('#') {
        let code = num.parse::<u32>().ok()?;
        let ch = char::from_u32(code)?;
        return Some(ch.to_string());
    }
    let mapped = match entity {
        "eacute" => "é", "Eacute" => "É",
        "egrave" => "è", "Egrave" => "È",
        "ecirc" => "ê", "Ecirc" => "Ê",
        "euml" => "ë", "Euml" => "Ë",
        "agrave" => "à", "Agrave" => "À",
        "acirc" => "â", "Acirc" => "Â",
        "auml" => "ä", "Auml" => "Ä",
        "aacute" => "á", "Aacute" => "Á",
        "ccedil" => "ç", "Ccedil" => "Ç",
        "icirc" => "î", "Icirc" => "Î",
        "iuml" => "ï", "Iuml" => "Ï",
        "iacute" => "í", "Iacute" => "Í",
        "igrave" => "ì", "Igrave" => "Ì",
        "ocirc" => "ô", "Ocirc" => "Ô",
        "ouml" => "ö", "Ouml" => "Ö",
        "oacute" => "ó", "Oacute" => "Ó",
        "ograve" => "ò", "Ograve" => "Ò",
        "ugrave" => "ù", "Ugrave" => "Ù",
        "ucirc" => "û", "Ucirc" => "Û",
        "uuml" => "ü", "Uuml" => "Ü",
        "uacute" => "ú", "Uacute" => "Ú",
        "yuml" => "ÿ", "Yuml" => "Ÿ",
        "oelig" => "œ", "OElig" => "Œ",
        "aelig" => "æ", "AElig" => "Æ",
        "ntilde" => "ñ", "Ntilde" => "Ñ",
        "rsquo" => "’", "lsquo" => "‘",
        "rdquo" => "”", "ldquo" => "“",
        "laquo" => "«", "raquo" => "»",
        "nbsp" => "\u{00A0}", "thinsp" => "\u{202F}",
        "hellip" => "…", "ndash" => "–", "mdash" => "—",
        "apos" => "'", "quot" => "\"", "amp" => "&",
        "deg" => "°", "euro" => "€",
        _ => return None,
    };
    Some(mapped.to_string())
}

/// Nettoie tous les champs texte d'une réponse lexicale contre d'éventuelles entités HTML renvoyées par Gemini.
pub fn sanitize_lexicon_response(resp: &mut LexiconResponse) {
    resp.summary = decode_html_entities(&resp.summary);
    if let Some(d) = resp.dictionary.as_mut() {
        d.headword = decode_html_entities(&d.headword);
        d.part_of_speech = decode_html_entities(&d.part_of_speech);
        d.gender = decode_html_entities(&d.gender);
        d.pronunciation = decode_html_entities(&d.pronunciation);
        d.usage_note = decode_html_entities(&d.usage_note);
        for s in &mut d.senses {
            s.register = decode_html_entities(&s.register);
            s.domain = decode_html_entities(&s.domain);
            s.definition = decode_html_entities(&s.definition);
            s.example = decode_html_entities(&s.example);
        }
        for ex in &mut d.expressions {
            *ex = decode_html_entities(ex);
        }
    }
    if let Some(c) = resp.conjugation.as_mut() {
        c.infinitive = decode_html_entities(&c.infinitive);
        c.group = decode_html_entities(&c.group);
        c.auxiliary = decode_html_entities(&c.auxiliary);
        c.notes = decode_html_entities(&c.notes);
        for m in &mut c.moods {
            m.mood = decode_html_entities(&m.mood);
            for t in &mut m.tenses {
                t.name = decode_html_entities(&t.name);
                t.usage = decode_html_entities(&t.usage);
                for f in &mut t.forms {
                    *f = decode_html_entities(f);
                }
            }
        }
    }
    for e in &mut resp.entries {
        e.word = decode_html_entities(&e.word);
        e.register = decode_html_entities(&e.register);
        e.nuance = decode_html_entities(&e.nuance);
        e.example = decode_html_entities(&e.example);
    }
    if let Some(et) = resp.etymology.as_mut() {
        et.summary = decode_html_entities(&et.summary);
        et.origin_language = decode_html_entities(&et.origin_language);
        et.root = decode_html_entities(&et.root);
        et.evolution = decode_html_entities(&et.evolution);
        et.spelling_tip = decode_html_entities(&et.spelling_tip);
        for f in &mut et.family {
            *f = decode_html_entities(f);
        }
    }
}

/// Construit les liens de consultation directe vers les dictionnaires français de référence.
pub fn default_dictionary_sources(word: &str) -> Vec<DictionarySource> {
    let clean = word.trim().to_lowercase();
    let enc = encode_url_component(&clean);
    vec![
        DictionarySource {
            name: "Larousse".to_string(),
            note: "Dictionnaire de français".to_string(),
            url: format!("https://www.larousse.fr/dictionnaires/francais/{enc}"),
        },
        DictionarySource {
            name: "Le Robert".to_string(),
            note: "Dico en ligne".to_string(),
            url: format!("https://dictionnaire.lerobert.com/definition/{enc}"),
        },
        DictionarySource {
            name: "CNRTL / TLFi".to_string(),
            note: "Trésor de la langue française informatisé".to_string(),
            url: format!("https://www.cnrtl.fr/definition/{enc}"),
        },
        DictionarySource {
            name: "Wiktionnaire".to_string(),
            note: "Dictionnaire collaboratif francophone".to_string(),
            url: format!("https://fr.wiktionary.org/wiki/{enc}"),
        },
        DictionarySource {
            name: "Académie française".to_string(),
            note: "Dictionnaire de l'Académie (9e édition)".to_string(),
            url: format!("https://www.dictionnaire-academie.fr/search?term={enc}"),
        },
    ]
}

/// Construit les instructions système Gemini pour une recherche lexicale en français.
pub fn build_lexicon_instruction(kind: LexiconKind) -> String {
    let base = "Tu es Plume, un grammairien, lexicographe et linguiste de référence en langue française. \
Réponds strictement en JSON valide conforme au schéma fourni, sans texte ni bloc Markdown autour. \
RÈGLE ANTI-HALLUCINATION STRICTE : n'invente JAMAIS un mot, une définition, une phonétique ni un exemple pour une faute de frappe ou un mot inexistant. Si le mot demandé n'existe pas en français, laisse `senses` / `moods` / `entries` vides, explique clairement dans `summary` que le mot n'est pas attesté en français et propose uniquement de vrais mots proches dans `did_you_mean`. \
Respecte scrupuleusement la typographie et l'orthographe françaises. \
Utilise exclusivement de vrais caractères UTF-8 accentués (é, è, ê, ë, à, â, ç, î, ï, ô, ù, û, ü, œ, ’) : n'utilise JAMAIS d'entités HTML comme &eacute;, &egrave;, &agrave; ou &#233;.";

    let specific = match kind {
        LexiconKind::Dictionary => {
            "Rédige une fiche de dictionnaire française complète et rigoureuse, dans l'esprit de Larousse ou du Robert, dans `dictionary` :\n\
- `headword` : forme canonique du mot (infinitif pour un verbe, masculin singulier pour un nom/adjectif le cas échéant).\n\
- `part_of_speech` : classe grammaticale précise (ex. \"nom\", \"verbe transitif\", \"adjectif\", \"adverbe\", \"locution\").\n\
- `gender` : genre si applicable (ex. \"masculin\", \"féminin\", \"épicène\", sinon chaîne vide).\n\
- `pronunciation` : transcription phonétique API fiable entre crochets (ex. \"[pli.m]\") ; laisse vide si incertain.\n\
- `senses` : liste ordonnée des sens principaux (1 à 8 sens), chacun avec `number` (1, 2, 3…), `register` (courant, soutenu, familier, littéraire, vieilli, ou vide), `domain` (ex. droit, informatique, médecine, ou vide), `definition` claire et précise, et `example` (une phrase naturelle illustrant ce sens).\n\
- `expressions` : 0 à 6 locutions ou expressions courantes contenant le mot (ex. \"à plume\", \"tenir la plume\").\n\
- `usage_note` : difficulté d'orthographe, accord particulier, confusion fréquente ou remarque d'usage (chaîne vide si aucune).\n\
- `summary` : synthèse très brève (1 phrase) présentant la nature et le sens dominant du mot.\n\
- Ne copie pas mot pour mot un dictionnaire protégé : rédige une définition originale, exacte et claire. N'invente pas de citations ou de numéros de page : laisse `sources` vide (l'application affiche automatiquement les liens vers les dictionnaires de référence)."
        }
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
        LexiconKind::Dictionary => json!({
            "type": "OBJECT",
            "properties": {
                "summary": { "type": "STRING" },
                "did_you_mean": { "type": "ARRAY", "items": { "type": "STRING" } },
                "dictionary": {
                    "type": "OBJECT",
                    "properties": {
                        "headword": { "type": "STRING" },
                        "part_of_speech": { "type": "STRING" },
                        "gender": { "type": "STRING" },
                        "pronunciation": { "type": "STRING" },
                        "senses": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "number": { "type": "INTEGER" },
                                    "register": { "type": "STRING" },
                                    "domain": { "type": "STRING" },
                                    "definition": { "type": "STRING" },
                                    "example": { "type": "STRING" }
                                },
                                "required": ["number", "register", "domain", "definition", "example"]
                            }
                        },
                        "expressions": { "type": "ARRAY", "items": { "type": "STRING" } },
                        "usage_note": { "type": "STRING" }
                    },
                    "required": ["headword", "part_of_speech", "gender", "pronunciation", "senses", "expressions", "usage_note"]
                }
            },
            "required": ["summary", "dictionary"]
        }),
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

/// Nettoie tous les champs texte d'une fiche de mot oublié contre d'éventuelles entités HTML.
pub fn sanitize_forgotten_word_response(resp: &mut ForgottenWordResponse) {
    let d = &mut resp.data;
    d.word = decode_html_entities(&d.word);
    d.pronunciation = decode_html_entities(&d.pronunciation);
    d.stress_tip = decode_html_entities(&d.stress_tip);
    d.part_of_speech = decode_html_entities(&d.part_of_speech);
    d.usage_badge = decode_html_entities(&d.usage_badge);
    d.instead_of = decode_html_entities(&d.instead_of);
    d.say_instead = decode_html_entities(&d.say_instead);
    d.short_definition = decode_html_entities(&d.short_definition);
    d.unique_nuance = decode_html_entities(&d.unique_nuance);
    d.contexts.work = decode_html_entities(&d.contexts.work);
    d.contexts.friends = decode_html_entities(&d.contexts.friends);
    d.contexts.oral = decode_html_entities(&d.contexts.oral);
    d.etymology = decode_html_entities(&d.etymology);
    d.golden_age = decode_html_entities(&d.golden_age);
    d.literary_quote = decode_html_entities(&d.literary_quote);
    d.quote_author = decode_html_entities(&d.quote_author);
}

/// Construit les instructions système pour générer une fiche éducative et ludique de « mot oublié ».
pub fn build_forgotten_word_instruction() -> String {
    "Tu es Plume, un passeur de langue française passionné, érudit et rigoureux. \
Ta mission : rédiger une fiche éducative et ludique en 6 blocs pour le VRAI mot oublié de la langue française \
qui t'est IMPOSÉ dans le message utilisateur (accompagné de sa catégorie grammaticale et de son sens vérifié de référence).\n\n\
RÈGLES ANTI-HALLUCINATION ABSOLUES :\n\
- Utilise STRICTEMENT le mot imposé (ne le modifie pas, ne le remplace jamais, n'invente aucun mot).\n\
- Respecte fidèlement le sens vérifié de référence fourni.\n\
- Si tu n'es pas certain à 100 % d'une citation littéraire, laisse `quote_author` vide et rédige une courte anecdote historique factuelle (ou laisse `literary_quote` vide).\n\
- N'invente jamais d'étymologie : si l'origine est incertaine, indique-le sobrement (« origine discutée »).\n\n\
Réponds strictement en JSON valide conforme au schéma fourni, sans texte ni bloc Markdown autour. \
Utilise exclusivement de vrais caractères UTF-8 accentués (é, è, ê, ë, à, â, ç, î, ï, ô, ù, û, ü, œ, ’) : \
n'utilise JAMAIS d'entités HTML comme &eacute; ou &#233;.\n\n\
Respecte la structure en 6 blocs pour une lecture en 15 secondes :\n\
1. `word` : le mot exact imposé à la forme canonique.\n\
   `pronunciation` : transcription phonétique API entre crochets (ex. \"[mɔ.ʁi.ʒe.ne]\").\n\
   `stress_tip` : découpage syllabique ou aide de prononciation simple si utile (ex. \"mo-ri-gé-ner\"), sinon chaîne vide.\n\
   `part_of_speech` : catégorie grammaticale concise (ex. \"verbe transitif\", \"adjectif\", \"nom masculin\").\n\
   `usage_badge` : un repère immédiat de ton en 1 à 3 mots (ex. \"Plutôt piquant\", \"Soutenu\", \"Ironique\", \"Poétique\", \"Malicieux\", \"Nuancé\").\n\
2. `instead_of` : une tournure courante banale (ex. \"Il m’a fait la leçon\").\n\
   `say_instead` : la phrase équivalente élégante employant le mot imposé (ex. \"Il m’a morigéné\").\n\
3. `short_definition` : définition limpide en 1 ou 2 lignes maximum fidèle au sens de référence.\n\
   `unique_nuance` : une comparaison percutante avec un synonyme proche (ex. \"Plus agaçant que conseiller, moins violent que gronder.\").\n\
4. `contexts` : 3 phrases courtes, naturelles et prêtes à l'emploi :\n\
   - `work` : au travail (mail ou réunion)\n\
   - `friends` : entre amis / famille (SMS naturel)\n\
   - `oral` : à l'oral ou en pensée (situation quotidienne)\n\
5. `etymology` : origine réelle et évolution du sens en 2 à 3 phrases claires (sans jamais inventer).\n\
   `golden_age` : époque où le mot était courant ou brillant (ex. \"XVIIe–XVIIIe siècle\").\n\
   `literary_quote` : courte anecdote historique vérifiée OU citation littéraire exacte si tu en es certain à 100 %.\n\
   `quote_author` : auteur et œuvre si `literary_quote` est une vraie citation, sinon chaîne vide."
        .to_string()
}

/// Construit le schéma JSON garantissant une fiche de mot oublié complète.
pub fn build_forgotten_word_schema() -> Value {
    json!({
        "type": "OBJECT",
        "properties": {
            "word": { "type": "STRING" },
            "pronunciation": { "type": "STRING" },
            "stress_tip": { "type": "STRING" },
            "part_of_speech": { "type": "STRING" },
            "usage_badge": { "type": "STRING" },
            "instead_of": { "type": "STRING" },
            "say_instead": { "type": "STRING" },
            "short_definition": { "type": "STRING" },
            "unique_nuance": { "type": "STRING" },
            "contexts": {
                "type": "OBJECT",
                "properties": {
                    "work": { "type": "STRING" },
                    "friends": { "type": "STRING" },
                    "oral": { "type": "STRING" }
                },
                "required": ["work", "friends", "oral"]
            },
            "etymology": { "type": "STRING" },
            "golden_age": { "type": "STRING" },
            "literary_quote": { "type": "STRING" },
            "quote_author": { "type": "STRING" }
        },
        "required": [
            "word",
            "pronunciation",
            "stress_tip",
            "part_of_speech",
            "usage_badge",
            "instead_of",
            "say_instead",
            "short_definition",
            "unique_nuance",
            "contexts",
            "etymology",
            "golden_age",
            "literary_quote",
            "quote_author"
        ]
    })
}
