pub mod config;
pub mod diff;
pub mod fallback;
pub mod forgotten_words;
pub mod gemini;
pub mod grammalecte;
pub mod languagetool;
pub mod lexicon;
pub mod markup;
pub mod prompts;
pub mod server;
pub mod spellcheck;
pub mod typography;
pub mod types;
pub mod updater;

use thiserror::Error;

pub use config::{config_path, load_config, save_config};
pub use diff::compute_word_diff;
pub use fallback::{
    build_groq_model_chain, build_openai_compatible_body, call_openai_compatible_json_detailed,
    format_fallback_error, normalize_schema_types, short_fallback_reason,
    supports_groq_reasoning_effort, DecodingProfile, FallbackCallError, FallbackConfig,
    FallbackProvider, DEFAULT_GROQ_MODEL, DEFAULT_MISTRAL_MODEL,
};
pub use forgotten_words::{
    pick_forgotten_word, pick_forgotten_word_with_seed, verify_french_word_wiktionary,
    ForgottenWordEntry, VERIFIED_FORGOTTEN_WORDS,
};
pub use gemini::{GeminiClient, FORGOTTEN_WORD_ORDER};
pub use grammalecte::{
    apply_grammalecte_response, check_grammalecte, test_grammalecte_connection, GrammalecteConfig,
    GrammalecteErrorItem, GrammalecteParagraph, GrammalecteResponse, GrammalecteTestResult,
    DEFAULT_GRAMMALECTE_URL,
};
pub use languagetool::{
    apply_languagetool_matches, check_languagetool, collect_protected_ranges,
    utf16_offset_to_byte_index, LanguageToolConfig, LtMatch, LtReplacement, LtResponse,
    DEFAULT_LANGUAGETOOL_URL,
};
pub use lexicon::{
    build_forgotten_word_instruction, build_forgotten_word_schema, build_lexicon_instruction,
    build_lexicon_schema, decode_html_entities, default_dictionary_sources,
    sanitize_forgotten_word_response, sanitize_lexicon_response, ConjugationData, ConjugationMood,
    ConjugationTense, DictionaryData, DictionarySense, DictionarySource, EtymologyData,
    ForgottenWordContexts, ForgottenWordData, ForgottenWordRequest, ForgottenWordResponse,
    LexicalEntry, LexiconKind, LexiconRequest, LexiconResponse,
};
pub use markup::{detect_markup, resolve_markup, verify_markup_integrity};
pub use prompts::{
    build_response_schema, build_system_instruction, MARKUP_PRESERVATION_PROMPT,
    STRICT_CORRECTION_PROMPT, STYLE_CHECK_PROMPT,
};
pub use server::{build_router, serve_bridge, BridgeState};
pub use spellcheck::check_local_spellcheck;
pub use typography::{apply_french_typography, NARROW_NBSP, NBSP};
pub use types::*;
pub use updater::{
    app_info, check_for_updates, download_installer_to_downloads, is_newer_version, parse_semver,
    APP_AUTHOR, APP_NAME, APP_RELEASE_DATE, APP_VERSION, GITHUB_RELEASES_URL, GITHUB_REPO_URL,
};

#[derive(Debug, Error)]
pub enum PlumeError {
    #[error("Aucun texte sélectionné ou saisi.")]
    EmptyInput,
    #[error("Aucune clé API Gemini configurée. Ajoutez-la dans les réglages de Plume ou via GEMINI_API_KEY.")]
    MissingApiKey,
    #[error("Erreur réseau : {0}")]
    Network(String),
    #[error("{0}")]
    Api(String),
    #[error("Réponse invalide : {0}")]
    InvalidResponse(String),
    #[error("Erreur de configuration : {0}")]
    Config(String),
}

/// Exécute immédiatement une passe de typographie française locale (sans réseau ni clé API).
pub fn process_local_typography(text: &str, requested_markup: MarkupFormat) -> ProcessResponse {
    let detected = resolve_markup(text, requested_markup);
    let (result_text, changes) = apply_french_typography(text, detected);
    let warnings = verify_markup_integrity(text, &result_text, detected);
    let diff = compute_word_diff(text, &result_text);

    ProcessResponse {
        mode: TaskMode::Strict,
        detected_markup: detected,
        original_text: text.to_string(),
        result_text,
        changes,
        reformulations: Vec::new(),
        style_figures: Vec::new(),
        vocab_suggestions: Vec::new(),
        diff,
        warnings,
        provider: "local:typographie".to_string(),
        attempts: vec![ProviderAttempt {
            provider: "Local".to_string(),
            model: "typographie".to_string(),
            tier: "local".to_string(),
            attempt: 1,
            status: "ok".to_string(),
            code: None,
            elapsed_ms: 0,
            detail: "OK (hors-ligne)".to_string(),
        }],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_user_prompts_are_included() {
        let strict = build_system_instruction(TaskMode::Strict, MarkupFormat::Latex, true, &[]);
        assert!(strict.contains(STRICT_CORRECTION_PROMPT));
        assert!(strict.contains(MARKUP_PRESERVATION_PROMPT));
        assert!(strict.contains("Zéro reformulation"));
        assert!(strict.contains("variables, URL, adresses e-mail ni noms propres"));
        assert!(strict.contains("Sécurité anti-instruction"));

        let style = build_system_instruction(TaskMode::StyleCheck, MarkupFormat::Plain, true, &[]);
        assert!(style.contains(STYLE_CHECK_PROMPT));
        assert!(!style.contains(MARKUP_PRESERVATION_PROMPT));
        assert!(style.contains("Sécurité anti-instruction"));

        let reform = build_system_instruction(
            TaskMode::Reformulate,
            MarkupFormat::Markdown,
            true,
            &[
                ReformulationTone::Clear,
                ReformulationTone::Professional,
                ReformulationTone::Familiar,
                ReformulationTone::Technical,
            ],
        );
        assert!(reform.contains("Plus clair"));
        assert!(reform.contains("Professionnel"));
        assert!(reform.contains("Familier"));
        assert!(reform.contains("Plus technique"));
        assert!(reform.contains(MARKUP_PRESERVATION_PROMPT));

        let reform_default = build_system_instruction(TaskMode::Reformulate, MarkupFormat::Plain, false, &[]);
        assert!(reform_default.contains("Plus clair"));
        assert!(!reform_default.contains("Plus précis"));
        assert!(!reform_default.contains("Plus formel"));
        assert!(!reform_default.contains("Professionnel"));
        assert!(!reform_default.contains("Familier"));
        assert!(!reform_default.contains("Plus technique"));
    }

    #[test]
    fn semver_comparison_works_for_updates() {
        assert_eq!(parse_semver("v0.2.0"), Some((0, 2, 0)));
        assert_eq!(parse_semver("1.4.2-beta.1"), Some((1, 4, 2)));
        assert!(is_newer_version("0.2.0", "v0.2.1"));
        assert!(is_newer_version("0.2.0", "0.3.0"));
        assert!(is_newer_version("0.2.0", "1.0.0"));
        assert!(!is_newer_version("0.2.0", "0.2.0"));
        assert!(!is_newer_version("0.2.0", "0.1.9"));
        assert_eq!(app_info().author, "Philippe BAQUÉ - philippe@baque.fr");
    }

    #[test]
    fn normalizes_deprecated_gemini_models() {
        assert_eq!(
            gemini::normalize_model_name("gemini-2.5-flash"),
            "gemini-3.5-flash-lite"
        );
        assert_eq!(
            gemini::normalize_model_name("models/gemini-2.5-pro"),
            "gemini-3.5-flash-lite"
        );
        assert_eq!(
            gemini::normalize_model_name("gemini-3.5-flash"),
            "gemini-3.6-flash"
        );
        assert_eq!(
            gemini::normalize_model_name("gemini-helium"),
            "gemini-helium"
        );
        assert_eq!(
            gemini::normalize_model_name("gemini-4-neon"),
            "gemini-4-neon"
        );
        assert_eq!(ThinkingLevel::default().as_api_str(), "low");
        assert_eq!(ThinkingLevel::Medium.as_api_str(), "medium");
        assert_eq!(ThinkingLevel::High.as_api_str(), "high");
    }

    #[test]
    fn lexicon_prompts_and_schemas_cover_all_kinds() {
        for kind in [
            LexiconKind::Dictionary,
            LexiconKind::Conjugation,
            LexiconKind::Synonyms,
            LexiconKind::Antonyms,
            LexiconKind::Etymology,
        ] {
            let instr = build_lexicon_instruction(kind);
            let schema = build_lexicon_schema(kind);
            assert!(!instr.is_empty());
            assert_eq!(schema["type"], "OBJECT");
        }
        assert!(build_lexicon_instruction(LexiconKind::Dictionary).contains("Larousse"));
        let sources = default_dictionary_sources("écrire");
        assert_eq!(sources.len(), 5);
        assert!(sources.iter().any(|s| s.name == "Larousse" && s.url.starts_with("https://www.larousse.fr/") && s.url.contains("%C3%A9crire")));
        assert!(sources.iter().any(|s| s.name == "Le Robert"));
        assert!(sources.iter().any(|s| s.name == "CNRTL / TLFi"));
        assert!(build_lexicon_instruction(LexiconKind::Conjugation).contains("Indicatif"));
        assert!(build_lexicon_instruction(LexiconKind::Etymology).contains("is_relevant"));
    }

    #[test]
    fn formats_gemini_api_errors_in_french() {
        let e503 = gemini::format_gemini_api_error(
            503,
            "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
            "gemini-3.6-flash",
        );
        assert!(e503.contains("temporairement surchargé"));
        assert!(e503.contains("gemini-3.6-flash"));
        assert!(!e503.contains("Please try again later"));

        let e429 = gemini::format_gemini_api_error(429, "Quota exceeded", "gemini-3.5-flash-lite");
        assert!(e429.contains("Quota Gemini atteint"));

        let e401 = gemini::format_gemini_api_error(401, "API key not valid", "gemini-3.5-flash-lite");
        assert!(e401.contains("Clé API Gemini invalide"));

        let e403 = gemini::format_gemini_api_error(403, "Requires paid billing", "gemini-4-neon");
        assert!(e403.contains("facturation"));

        let e404 = gemini::format_gemini_api_error(404, "Model no longer available", "gemini-2.5-flash");
        assert!(e404.contains("n’est plus disponible"));

        let e504 = gemini::format_gemini_api_error(504, "Deadline exceeded", "gemini-3.8-flash");
        assert!(e504.contains("trop de temps"));
    }

    #[test]
    fn builds_safe_fallback_chain_and_retry_flags() {
        let chain = gemini::build_fallback_chain("gemini-3.6-flash");
        assert_eq!(chain[0], "gemini-3.6-flash");
        assert!(chain.contains(&"gemini-3.5-flash-lite".to_string()));
        assert!(chain.contains(&"gemini-3.8-flash".to_string()));
        assert!(chain.contains(&"gemini-helium".to_string()));
        // Ne bascule jamais silencieusement vers un modèle payant.
        assert!(!chain.contains(&"gemini-4-neon".to_string()));

        assert!(gemini::is_retryable_gemini_error(503, "high demand"));
        assert!(gemini::is_retryable_gemini_error(429, "Quota exceeded"));
        assert!(gemini::is_retryable_gemini_error(504, "Deadline exceeded"));
        assert!(!gemini::is_retryable_gemini_error(401, "API key not valid"));
        assert!(!gemini::is_retryable_gemini_error(403, "Requires paid billing"));
        assert!(gemini::should_fallback_model(404, "Model not found"));
        assert!(gemini::should_fallback_model(503, "Service Unavailable"));
        assert!(!gemini::should_fallback_model(401, "API key not valid"));
    }

    #[test]
    fn decodes_french_html_entities() {
        assert_eq!(
            decode_html_entities("se d&eacute;t&eacute;riorer"),
            "se détériorer"
        );
        assert_eq!(
            decode_html_entities("l&rsquo;&oelig;uvre &laquo;&nbsp;caf&#xE9; cr&#232;me&nbsp;&raquo;"),
            "l’œuvre «\u{00A0}café crème\u{00A0}»"
        );
        assert_eq!(
            decode_html_entities("&Eacute;t&eacute; &agrave; fran&ccedil;ais"),
            "Été à français"
        );
        // Ne transforme pas de texte déjà sain ni des balises inconnues.
        assert_eq!(decode_html_entities("a & b <script>"), "a & b <script>");
    }

    #[test]
    fn fallback_helpers_and_legacy_config_compatibility() {
        let legacy_json = r#"{"gemini_api_key":"AIzaTest","model":"gemini-3.5-flash-lite"}"#;
        let cfg: PlumeConfig = serde_json::from_str(legacy_json).expect("legacy config");
        assert_eq!(cfg.mistral_model, DEFAULT_MISTRAL_MODEL);
        assert_eq!(cfg.groq_model, DEFAULT_GROQ_MODEL);

        let groq_chain = build_groq_model_chain("openai/gpt-oss-120b");
        assert_eq!(groq_chain[0], "openai/gpt-oss-120b");
        assert!(groq_chain.contains(&"openai/gpt-oss-20b".to_string()));
        assert!(groq_chain.contains(&"llama-3.3-70b-versatile".to_string()));

        let schema = normalize_schema_types(&serde_json::json!({
            "type": "OBJECT",
            "properties": { "items": { "type": "ARRAY", "items": { "type": "STRING" } } }
        }));
        assert_eq!(schema["type"], "object");
        assert_eq!(schema["properties"]["items"]["type"], "array");

        let err402 = format_fallback_error(FallbackProvider::Mistral, 402, "Payment required", "mistral-small-latest");
        assert!(err402.contains("Crédits API Mistral AI"));
        let err401 = format_fallback_error(FallbackProvider::Groq, 401, "Invalid API key", "openai/gpt-oss-120b");
        assert!(err401.contains("Clé API Groq invalide"));
    }

    #[test]
    fn detects_markdown_latex_html_and_plain() {
        assert_eq!(detect_markup("Bonjour tout le monde."), MarkupFormat::Plain);
        assert_eq!(
            detect_markup("# Titre\nUn **texte** avec `code`."),
            MarkupFormat::Markdown
        );
        assert_eq!(
            detect_markup(r"\section{Intro} Voici $\frac{a}{b}$."),
            MarkupFormat::Latex
        );
        assert_eq!(
            detect_markup("<p>Bonjour <strong>monde</strong></p>"),
            MarkupFormat::Html
        );
    }

    #[test]
    fn french_typography_adds_nbsp_and_guillemets() {
        let input = r#"Il a dit "bonjour"! Et ensuite: vraiment ? Oui,bien sûr."#;
        let (out, changes) = apply_french_typography(input, MarkupFormat::Plain);
        assert!(out.contains(&format!("«{NBSP}bonjour{NBSP}»")));
        assert!(out.contains(&format!("»{NARROW_NBSP}!")));
        assert!(out.contains(&format!("ensuite{NBSP}:")));
        assert!(out.contains(&format!("vraiment{NARROW_NBSP}?")));
        assert!(out.contains("Oui, bien sûr."));
        assert!(!changes.is_empty());
    }

    #[test]
    fn french_typography_preserves_markdown_latex_and_html() {
        let md = "Voici \"test\"! Voir `a:b;c!` et [lien](https://example.com/a:b?x=1).";
        let (out_md, _) = apply_french_typography(md, MarkupFormat::Markdown);
        assert!(out_md.contains("`a:b;c!`"));
        assert!(out_md.contains("https://example.com/a:b?x=1"));
        assert!(out_md.contains(&format!("«{NBSP}test{NBSP}»")));

        let latex = r#"Texte "ici"! \textbf{foo:bar} et $x=1; y=2$."#;
        let (out_latex, _) = apply_french_typography(latex, MarkupFormat::Latex);
        assert!(out_latex.contains(r"\textbf{foo:bar}"));
        assert!(out_latex.contains("$x=1; y=2$"));
        assert!(out_latex.contains(&format!("«{NBSP}ici{NBSP}»")));

        let html = r#"<p class="lead">Bonjour! <code>a:b;</code></p>"#;
        let (out_html, _) = apply_french_typography(html, MarkupFormat::Html);
        assert!(out_html.contains(r#"<p class="lead">"#));
        assert!(out_html.contains("<code>a:b;</code>"));
        assert!(out_html.contains(&format!("Bonjour{NARROW_NBSP}!")));
        assert!(verify_markup_integrity(html, &out_html, MarkupFormat::Html).is_empty());
    }

    #[test]
    fn verify_markup_integrity_detects_missing_tag() {
        let orig = "<p>Bonjour <strong>monde</strong></p>";
        let broken = "<p>Bonjour monde</p>";
        let warnings = verify_markup_integrity(orig, broken, MarkupFormat::Html);
        assert_eq!(warnings.len(), 1);
    }

    #[test]
    fn word_diff_highlights_changes() {
        let diff = compute_word_diff("je vais au marches", "Je vais au marché");
        assert!(diff.iter().any(|s| s.kind == DiffKind::Delete));
        assert!(diff.iter().any(|s| s.kind == DiffKind::Insert));
        assert!(diff.iter().any(|s| s.kind == DiffKind::Equal && s.text.contains("vais au")));
    }

    #[test]
    fn provider_attempts_and_short_reasons() {
        assert_eq!(short_fallback_reason(503, "high demand"), "503 surchargé");
        assert_eq!(short_fallback_reason(402, "credits"), "402 crédits");
        assert_eq!(short_fallback_reason(429, "quota"), "429 quota");
        assert_eq!(short_fallback_reason(504, "deadline"), "504 timeout");
        assert_eq!(short_fallback_reason(400, "model deprecated"), "déprécié");

        let resp = process_local_typography("Bonjour!", MarkupFormat::Auto);
        assert_eq!(resp.attempts.len(), 1);
        assert_eq!(resp.attempts[0].provider, "Local");
        assert_eq!(resp.attempts[0].status, "ok");

        // Vérifie la rétrocompatibilité serde quand `attempts` est absent.
        let json = serde_json::json!({
            "word": "plume",
            "kind": "dictionary",
            "provider": "gemini:gemini-3.5-flash-lite"
        });
        let lex: LexiconResponse = serde_json::from_value(json).unwrap();
        assert!(lex.attempts.is_empty());
    }

    #[test]
    fn provider_order_defaults_to_gemini_groq_lt_mistral() {
        assert_eq!(
            default_provider_chain(),
            vec![
                ProviderId::Gemini,
                ProviderId::Groq,
                ProviderId::LanguageTool,
                ProviderId::Grammalecte,
                ProviderId::LocalSpell,
                ProviderId::Mistral,
            ]
        );
        assert_eq!(ProviderOrder::default(), ProviderOrder::GeminiGroqLtMistral);
        assert_eq!(
            normalize_provider_chain(&[ProviderId::Mistral, ProviderId::Mistral, ProviderId::Gemini]),
            vec![
                ProviderId::Mistral,
                ProviderId::Gemini,
                ProviderId::Groq,
                ProviderId::LanguageTool,
                ProviderId::Grammalecte,
                ProviderId::LocalSpell,
            ]
        );
        let cfg: PlumeConfig = serde_json::from_str("{}").unwrap();
        assert_eq!(cfg.provider_chain, default_provider_chain());
        assert!(cfg.languagetool_enabled);
        assert!(cfg.grammalecte_enabled);
        assert!(cfg.local_spell_enabled);
    }

    #[test]
    fn languagetool_utf16_and_markup_protection() {
        let text = "Été : il a mangé `code` et un erreure.";
        // UTF-16 offset of "erreure"
        let byte_idx = text.find("erreure").unwrap();
        let utf16_off = text[..byte_idx].encode_utf16().count();
        assert_eq!(utf16_offset_to_byte_index(text, utf16_off), Some(byte_idx));

        let code_idx = text.find("code").unwrap();
        let code_off = text[..code_idx].encode_utf16().count();

        let matches = vec![
            LtMatch {
                message: "Faute d'orthographe".to_string(),
                short_message: "Orthographe".to_string(),
                offset: code_off,
                length: 4,
                replacements: vec![LtReplacement { value: "CODE".to_string() }],
                rule: None,
            },
            LtMatch {
                message: "Genre incorrect".to_string(),
                short_message: "Orthographe".to_string(),
                offset: utf16_off,
                length: 7,
                replacements: vec![LtReplacement { value: "erreur".to_string() }],
                rule: None,
            },
        ];

        let (strict_out, strict_changes) =
            apply_languagetool_matches(text, &matches, TaskMode::Strict, true);
        assert!(strict_out.contains("`code`"));
        assert!(strict_out.contains("un erreur."));
        assert_eq!(strict_changes.len(), 1);

        let (style_out, style_changes) =
            apply_languagetool_matches(text, &matches, TaskMode::StyleCheck, true);
        assert!(style_out.contains("`code`"));
        assert!(style_out.contains("erreure (suggestion : erreur)"));
        assert_eq!(style_changes.len(), 1);
    }

    #[test]
    fn forgotten_word_prompt_schema_sanitize_and_order() {
        assert_eq!(
            FORGOTTEN_WORD_ORDER,
            [ProviderId::Gemini, ProviderId::Groq, ProviderId::Mistral]
        );
        let instr = build_forgotten_word_instruction();
        assert!(instr.contains("word"));
        assert!(instr.contains("instead_of"));
        assert!(instr.contains("unique_nuance"));
        assert!(instr.contains("golden_age"));
        assert!(instr.contains("UTF-8"));

        let schema = build_forgotten_word_schema();
        assert_eq!(schema["type"], "OBJECT");
        assert!(schema["properties"]["contexts"]["properties"]["work"].is_object());
        assert!(schema["properties"]["contexts"]["properties"]["friends"].is_object());
        assert!(schema["properties"]["contexts"]["properties"]["oral"].is_object());

        let mut resp = ForgottenWordResponse {
            data: ForgottenWordData {
                word: "morig&eacute;ner".to_string(),
                pronunciation: "[mɔ.ʁi.ʒe.ne]".to_string(),
                stress_tip: "mo-ri-g&eacute;-ner".to_string(),
                part_of_speech: "verbe transitif".to_string(),
                usage_badge: "Plut&ocirc;t piquant".to_string(),
                instead_of: "Il m&rsquo;a fait la le&ccedil;on".to_string(),
                say_instead: "Il m&rsquo;a morig&eacute;n&eacute;".to_string(),
                short_definition: "R&eacute;primander sur un ton moralisateur.".to_string(),
                unique_nuance: "Plus aga&ccedil;ant que conseiller.".to_string(),
                contexts: ForgottenWordContexts {
                    work: "R&eacute;union tendue.".to_string(),
                    friends: "SMS d&eacute;contract&eacute;.".to_string(),
                    oral: "En pens&eacute;e.".to_string(),
                },
                etymology: "Du latin m&omacr;s.".to_string(),
                golden_age: "XVIIe si&egrave;cle".to_string(),
                literary_quote: String::new(),
                quote_author: String::new(),
                sources: vec![],
                verified: true,
                verification_source: "Wiktionnaire".to_string(),
            },
            provider: "gemini:gemini-3.5-flash-lite".to_string(),
            attempts: vec![],
        };
        sanitize_forgotten_word_response(&mut resp);
        assert_eq!(resp.data.word, "morigéner");
        assert_eq!(resp.data.usage_badge, "Plutôt piquant");
        assert_eq!(resp.data.instead_of, "Il m’a fait la leçon");
        assert_eq!(resp.data.say_instead, "Il m’a morigéné");
        assert_eq!(resp.data.unique_nuance, "Plus agaçant que conseiller.");
        assert_eq!(resp.data.golden_age, "XVIIe siècle");
        assert!(resp.data.verified);
    }

    #[test]
    fn verified_forgotten_word_bank_and_draw_without_replacement() {
        use std::collections::HashSet;
        assert!(
            VERIFIED_FORGOTTEN_WORDS.len() >= 200,
            "La banque vérifiée doit contenir au moins 200 mots"
        );
        let mut seen = HashSet::new();
        for entry in VERIFIED_FORGOTTEN_WORDS {
            assert!(!entry.word.trim().is_empty());
            assert!(!entry.part_of_speech.trim().is_empty());
            assert!(!entry.gloss.trim().is_empty());
            assert!(
                seen.insert(entry.word.to_lowercase()),
                "Doublon détecté : {}",
                entry.word
            );
        }
        assert!(!seen.contains("gabefait"));
        assert!(seen.contains("oripeau"));
        assert!(seen.contains("morigéner"));

        // Tirage sans remise : si on exclut tous les mots sauf un, ce dernier est choisi.
        let all_but_last: Vec<String> = VERIFIED_FORGOTTEN_WORDS
            [..VERIFIED_FORGOTTEN_WORDS.len() - 1]
            .iter()
            .map(|e| e.word.to_string())
            .collect();
        let last = pick_forgotten_word_with_seed(&all_but_last, 42);
        assert_eq!(
            last.word,
            VERIFIED_FORGOTTEN_WORDS[VERIFIED_FORGOTTEN_WORDS.len() - 1].word
        );

        // Quand toute la banque est épuisée, on recycle sans répéter les 30 plus récents.
        let all: Vec<String> = VERIFIED_FORGOTTEN_WORDS
            .iter()
            .map(|e| e.word.to_string())
            .collect();
        let recent_30: HashSet<&str> = VERIFIED_FORGOTTEN_WORDS
            [VERIFIED_FORGOTTEN_WORDS.len() - 30..]
            .iter()
            .map(|e| e.word)
            .collect();
        let recycled = pick_forgotten_word_with_seed(&all, 7);
        assert!(!recent_30.contains(recycled.word));
    }

    #[test]
    fn strict_decoding_profile_and_groq_reasoning_effort() {
        let mistral_body = build_openai_compatible_body(
            FallbackProvider::Mistral,
            "mistral-small-latest",
            "sys",
            "user",
            DecodingProfile::Strict,
        );
        assert_eq!(mistral_body["temperature"], 0.0);
        assert_eq!(mistral_body["top_p"], 0.1);
        assert!(mistral_body.get("reasoning_effort").is_none());

        let groq_oss = build_openai_compatible_body(
            FallbackProvider::Groq,
            "openai/gpt-oss-120b",
            "sys",
            "user",
            DecodingProfile::Strict,
        );
        assert_eq!(groq_oss["temperature"], 0.0);
        assert_eq!(groq_oss["top_p"], 0.1);
        assert_eq!(groq_oss["reasoning_effort"], "low");

        let groq_llama = build_openai_compatible_body(
            FallbackProvider::Groq,
            "llama-3.3-70b-versatile",
            "sys",
            "user",
            DecodingProfile::Strict,
        );
        assert!(groq_llama.get("reasoning_effort").is_none());

        assert!(supports_groq_reasoning_effort("openai/gpt-oss-120b"));
        assert!(supports_groq_reasoning_effort("openai/gpt-oss-20b"));
        assert!(supports_groq_reasoning_effort("qwen/qwen3.8-27b"));
        assert!(!supports_groq_reasoning_effort("llama-3.3-70b-versatile"));
    }

    #[test]
    fn grammalecte_unicode_paragraphs_and_markup_protection() {
        let text = "Été : il a mangé `code`.\nUn erreure à coriger.";
        let p2_line = "Un erreure à coriger.";
        let err1_start = p2_line[..p2_line.find("erreure").unwrap()].chars().count();
        let err1_end = err1_start + "erreure".chars().count();
        let err2_start = p2_line[..p2_line.find("coriger").unwrap()].chars().count();
        let err2_end = err2_start + "coriger".chars().count();

        let p1_line = "Été : il a mangé `code`.";
        let code_start = p1_line[..p1_line.find("code").unwrap()].chars().count();
        let code_end = code_start + "code".chars().count();

        let resp = GrammalecteResponse {
            data: vec![
                GrammalecteParagraph {
                    i_paragraph: 1,
                    grammar_errors: vec![],
                    spelling_errors: vec![GrammalecteErrorItem {
                        n_start: code_start,
                        n_end: code_end,
                        s_type: String::new(),
                        s_rule_id: String::new(),
                        s_message: "Mot inconnu".to_string(),
                        s_value: "code".to_string(),
                        suggestions: vec!["CODE".to_string()],
                    }],
                },
                GrammalecteParagraph {
                    i_paragraph: 2,
                    grammar_errors: vec![GrammalecteErrorItem {
                        n_start: err1_start,
                        n_end: err1_end,
                        s_type: "gn".to_string(),
                        s_rule_id: "g_accord".to_string(),
                        s_message: "Accord en genre".to_string(),
                        s_value: "erreure".to_string(),
                        suggestions: vec!["erreur".to_string()],
                    }],
                    spelling_errors: vec![GrammalecteErrorItem {
                        n_start: err2_start,
                        n_end: err2_end,
                        s_type: String::new(),
                        s_rule_id: String::new(),
                        s_message: "Orthographe".to_string(),
                        s_value: "coriger".to_string(),
                        suggestions: vec!["corriger".to_string()],
                    }],
                },
            ],
        };

        let (strict_out, strict_changes) =
            apply_grammalecte_response(text, &resp, TaskMode::Strict, true);
        assert_eq!(strict_out, "Été : il a mangé `code`.\nUn erreur à corriger.");
        assert_eq!(strict_changes.len(), 2);

        let (style_out, style_changes) =
            apply_grammalecte_response(text, &resp, TaskMode::StyleCheck, true);
        assert!(style_out.contains("`code`"));
        assert!(style_out.contains("erreure (suggestion : erreur)"));
        assert!(style_out.contains("coriger (suggestion : corriger)"));
        assert_eq!(style_changes.len(), 2);
    }

    #[test]
    fn style_figures_prompt_schema_and_serde_compat() {
        let prompt = build_system_instruction(TaskMode::StyleCheck, MarkupFormat::Plain, false, &[]);
        assert!(prompt.contains(STYLE_CHECK_PROMPT));
        assert!(prompt.contains("Analogie"));
        assert!(prompt.contains("Amplification et insistance"));
        assert!(prompt.contains("Opposition et atténuation"));
        assert!(prompt.contains("Substitution et sonorité"));
        assert!(prompt.contains("méthode d'analyse rapide"));

        let schema = build_response_schema(TaskMode::StyleCheck);
        assert!(schema["properties"]["style_figures"].is_object());
        let enum_vals = schema["properties"]["style_figures"]["items"]["properties"]["id"]["enum"]
            .as_array()
            .unwrap();
        assert_eq!(enum_vals.len(), 14);

        // Rétrocompatibilité serde quand style_figures est absent d'une ancienne réponse.
        let legacy_json = serde_json::json!({
            "mode": "style_check",
            "detected_markup": "plain",
            "original_text": "Bonjour",
            "result_text": "Bonjour",
            "changes": [],
            "reformulations": [],
            "diff": [],
            "warnings": [],
            "provider": "gemini:gemini-3.5-flash-lite"
        });
        let resp: ProcessResponse = serde_json::from_value(legacy_json).unwrap();
        assert!(resp.style_figures.is_empty());
    }

    #[test]
    fn local_spellcheck_corrects_french_and_protects_markup() {
        let input = "L'orthografe de `l'orthografe` et le dévelopement avec Philippe.";
        let (strict_out, strict_changes) =
            check_local_spellcheck(input, TaskMode::Strict, true).expect("spellcheck strict ok");
        assert!(strict_out.contains("L'orthographe"));
        assert!(strict_out.contains("`l'orthografe`"));
        assert!(strict_out.contains("développement"));
        assert!(strict_out.contains("Philippe"));
        assert_eq!(strict_changes.len(), 2);

        let (style_out, style_changes) =
            check_local_spellcheck(input, TaskMode::StyleCheck, true).expect("spellcheck style ok");
        assert!(style_out.contains("orthografe (orthographe : orthographe)"));
        assert!(style_out.contains("`l'orthografe`"));
        assert_eq!(style_changes.len(), 2);

        assert!(default_provider_chain().contains(&ProviderId::LocalSpell));
    }

    #[test]
    fn vocab_suggestions_prompt_and_schema_are_opt_in() {
        let off_prompt =
            build_system_instruction(TaskMode::Strict, MarkupFormat::Plain, false, &[]);
        assert!(!off_prompt.contains("vocab_suggestions"));

        let on_prompt = prompts::build_system_instruction_with_options(
            TaskMode::Strict,
            MarkupFormat::Plain,
            false,
            &[],
            true,
        );
        assert!(on_prompt.contains("vocab_suggestions"));

        let on_schema = prompts::build_response_schema_with_options(TaskMode::Strict, true);
        assert!(on_schema["properties"]["vocab_suggestions"].is_object());
    }

    #[test]
    fn dictionary_rejects_invented_words_and_suggests_real_french() {
        assert!(!spellcheck::is_known_french_word("mangeotier"));
        assert!(!spellcheck::is_known_french_word("mangetier"));
        assert!(!spellcheck::is_known_french_word("manhuier"));
        assert!(spellcheck::is_known_french_word("manguier"));

        let s_mangeotier = spellcheck::suggest_french_words("mangeotier", 5);
        assert!(!s_mangeotier.is_empty());
        assert!(s_mangeotier.iter().all(|w| spellcheck::is_known_french_word(w)));

        let s_manhuier = spellcheck::suggest_french_words("manhuier", 5);
        assert!(
            s_manhuier.iter().any(|s| s == "manguier"),
            "Suggestions attendues avec 'manguier', reçu: {s_manhuier:?}"
        );
    }

    #[test]
    fn updater_picks_apk_for_android_and_native_assets_for_desktop() {
        let assets = vec![
            updater::GithubAsset {
                name: "Plume_0.9.8_amd64.deb".to_string(),
                browser_download_url: "https://example.com/Plume.deb".to_string(),
            },
            updater::GithubAsset {
                name: "Plume_0.9.8_android.apk".to_string(),
                browser_download_url: "https://example.com/Plume.apk".to_string(),
            },
            updater::GithubAsset {
                name: "Plume_0.9.8_universal.dmg".to_string(),
                browser_download_url: "https://example.com/Plume.dmg".to_string(),
            },
            updater::GithubAsset {
                name: "Plume_0.9.8_x64_en-US.msi".to_string(),
                browser_download_url: "https://example.com/Plume.msi".to_string(),
            },
        ];
        assert_eq!(
            updater::pick_asset_for_platform(&assets, "android").as_deref(),
            Some("https://example.com/Plume.apk")
        );
        assert_eq!(
            updater::pick_asset_for_platform(&assets, "macos").as_deref(),
            Some("https://example.com/Plume.dmg")
        );
        assert_eq!(
            updater::pick_asset_for_platform(&assets, "windows").as_deref(),
            Some("https://example.com/Plume.msi")
        );
        assert_eq!(
            updater::pick_asset_for_platform(&assets, "linux").as_deref(),
            Some("https://example.com/Plume.deb")
        );
    }
}
