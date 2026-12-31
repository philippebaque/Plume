use std::time::{Duration, Instant};

use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::diff::compute_word_diff;
use crate::markup::{resolve_markup, verify_markup_integrity};
use crate::prompts::{
    build_response_schema_with_options, build_system_instruction_with_options,
};
use crate::types::{
    CorrectionItem, ProcessRequest, ProcessResponse, ProviderAttempt, ProviderId, ProviderOrder,
    ReformulationItem, StyleFigureItem, ThinkingLevel, VocabSuggestionItem,
};
use crate::PlumeError;

const GEMINI_API_BASE: &str = "https://generativelanguage.googleapis.com/v1beta/models";

use crate::fallback::{
    build_groq_model_chain, call_openai_compatible_json_detailed, short_fallback_reason,
    DecodingProfile, FallbackConfig, FallbackProvider,
};
use crate::grammalecte::{check_grammalecte, GrammalecteConfig};
use crate::languagetool::{apply_languagetool_matches, check_languagetool, LanguageToolConfig};
use crate::spellcheck::check_local_spellcheck;

enum ChainOutput {
    JsonText(String),
    LanguageTool {
        result_text: String,
        changes: Vec<CorrectionItem>,
    },
}

/// Client HTTP asynchrone orchestrant la chaîne personnalisable (défaut : Gemini → Groq → LanguageTool → Grammalecte → Mistral AI).
#[derive(Clone)]
pub struct GeminiClient {
    http: Client,
    api_key: String,
    default_model: String,
    default_thinking_level: ThinkingLevel,
    provider_order: ProviderOrder,
    provider_chain: Vec<ProviderId>,
    fallback: FallbackConfig,
    languagetool: LanguageToolConfig,
    grammalecte: GrammalecteConfig,
    local_spell_enabled: bool,
}

#[derive(Debug, Deserialize)]
struct GeminiEnvelope {
    #[serde(default)]
    candidates: Vec<GeminiCandidate>,
    #[serde(default)]
    error: Option<GeminiApiError>,
}

#[derive(Debug, Deserialize)]
struct GeminiApiError {
    message: String,
}

#[derive(Debug, Deserialize)]
struct GeminiCandidate {
    content: GeminiContent,
}

#[derive(Debug, Deserialize)]
struct GeminiContent {
    #[serde(default)]
    parts: Vec<GeminiPart>,
}

#[derive(Debug, Deserialize)]
struct GeminiPart {
    #[serde(default)]
    text: String,
}

#[derive(Debug, Deserialize)]
struct ModelPayload {
    #[serde(default)]
    result_text: String,
    #[serde(default)]
    changes: Vec<CorrectionItem>,
    #[serde(default)]
    reformulations: Vec<ReformulationItem>,
    #[serde(default)]
    style_figures: Vec<StyleFigureItem>,
    #[serde(default)]
    vocab_suggestions: Vec<VocabSuggestionItem>,
}

/// Ordre dédié à « Mot oublié » : Gemini d'abord (culture littéraire & offre gratuite),
/// puis Groq (gratuit, instantané), et Mistral AI en dernier afin d'économiser les jetons Mistral payants.
pub const FORGOTTEN_WORD_ORDER: [ProviderId; 3] = [
    ProviderId::Gemini,
    ProviderId::Groq,
    ProviderId::Mistral,
];

impl GeminiClient {
    pub fn new(api_key: impl Into<String>, default_model: impl Into<String>) -> Self {
        let http = Client::builder()
            .timeout(Duration::from_secs(60))
            .build()
            .unwrap_or_default();
        Self {
            http,
            api_key: api_key.into().trim().to_string(),
            default_model: normalize_model_name(&default_model.into()),
            default_thinking_level: ThinkingLevel::default(),
            provider_order: ProviderOrder::default(),
            provider_chain: crate::types::default_provider_chain(),
            fallback: FallbackConfig::default(),
            languagetool: LanguageToolConfig::default(),
            grammalecte: GrammalecteConfig::default(),
            local_spell_enabled: true,
        }
    }

    pub fn with_thinking_level(mut self, level: ThinkingLevel) -> Self {
        self.default_thinking_level = level;
        self
    }

    pub fn with_provider_order(mut self, order: ProviderOrder) -> Self {
        self.provider_order = order;
        self.provider_chain = order.sequence();
        self
    }

    pub fn with_provider_chain(mut self, chain: Vec<ProviderId>) -> Self {
        self.provider_chain = crate::types::normalize_provider_chain(&chain);
        self
    }

    pub fn with_fallback(mut self, fallback: FallbackConfig) -> Self {
        self.fallback = fallback;
        self
    }

    pub fn with_languagetool(mut self, lt: LanguageToolConfig) -> Self {
        self.languagetool = lt;
        self
    }

    pub fn with_grammalecte(mut self, gr: GrammalecteConfig) -> Self {
        self.grammalecte = gr;
        self
    }

    pub fn with_local_spell(mut self, enabled: bool) -> Self {
        self.local_spell_enabled = enabled;
        self
    }

    pub fn has_api_key(&self) -> bool {
        !self.api_key.is_empty()
    }

    pub fn has_any_api_key(&self) -> bool {
        !self.api_key.is_empty() || self.fallback.has_any()
    }

    pub fn can_handle_mode(&self, mode: crate::types::TaskMode) -> bool {
        let is_rule_mode = matches!(
            mode,
            crate::types::TaskMode::Strict | crate::types::TaskMode::StyleCheck
        );
        self.has_any_api_key()
            || (is_rule_mode
                && (self.languagetool.enabled
                    || self.grammalecte.enabled
                    || self.local_spell_enabled))
    }

    /// Exécute une correction, vérification de style ou reformulation via Gemini (ou secours Mistral / Groq / LanguageTool / Grammalecte).
    pub async fn process(&self, req: &ProcessRequest) -> Result<ProcessResponse, PlumeError> {
        self.process_with_trace(req, |_| {}).await
    }

    /// Version instrumentée de `process` qui notifie chaque tentative (et bascule de modèle) en direct.
    pub async fn process_with_trace<F>(
        &self,
        req: &ProcessRequest,
        mut on_trace: F,
    ) -> Result<ProcessResponse, PlumeError>
    where
        F: FnMut(&[ProviderAttempt]) + Send,
    {
        if req.text.trim().is_empty() {
            return Err(PlumeError::EmptyInput);
        }
        if req.forced_provider.is_none() && !self.can_handle_mode(req.mode) {
            return Err(PlumeError::MissingApiKey);
        }

        let model = req
            .model
            .as_deref()
            .filter(|m| !m.trim().is_empty())
            .map(normalize_model_name)
            .unwrap_or_else(|| self.default_model.clone());
        let thinking_level = req.thinking_level.unwrap_or(self.default_thinking_level);

        let effective_markup = resolve_markup(&req.text, req.markup);
        let system_instruction = build_system_instruction_with_options(
            req.mode,
            effective_markup,
            req.preserve_markup,
            &req.tones,
            req.vocab_suggestions,
        );
        let response_schema =
            build_response_schema_with_options(req.mode, req.vocab_suggestions);

        let user_prompt = format!(
            "Texte à traiter :\n<<<\n{}\n>>>",
            req.text
        );

        let profile = match req.mode {
            crate::types::TaskMode::Strict | crate::types::TaskMode::StyleCheck => {
                DecodingProfile::Strict
            }
            crate::types::TaskMode::Reformulate => DecodingProfile::Balanced,
        };

        let lt_ctx = if matches!(
            req.mode,
            crate::types::TaskMode::Strict | crate::types::TaskMode::StyleCheck
        ) {
            Some((req.text.as_str(), req.mode, req.preserve_markup))
        } else {
            None
        };

        // Si l'utilisateur force un moteur précis depuis l'en-tête, on ne tente QUE celui-ci.
        let forced_slice: Vec<ProviderId>;
        let order: &[ProviderId] = if let Some(forced) = req.forced_provider {
            forced_slice = vec![forced];
            &forced_slice
        } else {
            &self.provider_chain
        };

        let (provider_label, chain_out, fallback_warning, attempts) = self
            .execute_provider_chain_with_order(
                order,
                &model,
                thinking_level,
                &system_instruction,
                &response_schema,
                &user_prompt,
                profile,
                lt_ctx,
                &mut on_trace,
            )
            .await?;

        let (result_text, changes, reformulations, style_figures, vocab_suggestions) = match chain_out {
            ChainOutput::LanguageTool {
                result_text,
                changes,
            } => (result_text, changes, Vec::new(), Vec::new(), Vec::new()),
            ChainOutput::JsonText(model_text) => {
                let mut payload = parse_model_payload(&model_text)?;
                if effective_markup != crate::types::MarkupFormat::Html {
                    payload.result_text =
                        crate::lexicon::decode_html_entities(&payload.result_text);
                    for ch in &mut payload.changes {
                        ch.original = crate::lexicon::decode_html_entities(&ch.original);
                        ch.corrected = crate::lexicon::decode_html_entities(&ch.corrected);
                        ch.reason = crate::lexicon::decode_html_entities(&ch.reason);
                        ch.tip = crate::lexicon::decode_html_entities(&ch.tip);
                    }
                    for rf in &mut payload.reformulations {
                        rf.label = crate::lexicon::decode_html_entities(&rf.label);
                        rf.text = crate::lexicon::decode_html_entities(&rf.text);
                        rf.summary = crate::lexicon::decode_html_entities(&rf.summary);
                    }
                    for sf in &mut payload.style_figures {
                        sf.name = crate::lexicon::decode_html_entities(&sf.name);
                        sf.family = crate::lexicon::decode_html_entities(&sf.family);
                        sf.excerpt = crate::lexicon::decode_html_entities(&sf.excerpt);
                        sf.procedure = crate::lexicon::decode_html_entities(&sf.procedure);
                        sf.effect = crate::lexicon::decode_html_entities(&sf.effect);
                        sf.heaviness_note = crate::lexicon::decode_html_entities(&sf.heaviness_note);
                    }
                    for vs in &mut payload.vocab_suggestions {
                        vs.original = crate::lexicon::decode_html_entities(&vs.original);
                        vs.suggestion = crate::lexicon::decode_html_entities(&vs.suggestion);
                        vs.reason = crate::lexicon::decode_html_entities(&vs.reason);
                    }
                }
                let result_text = if payload.result_text.is_empty() {
                    req.text.clone()
                } else {
                    payload.result_text
                };
                (
                    result_text,
                    payload.changes,
                    payload.reformulations,
                    payload.style_figures,
                    payload.vocab_suggestions,
                )
            }
        };

        let mut warnings = if req.preserve_markup {
            verify_markup_integrity(&req.text, &result_text, effective_markup)
        } else {
            Vec::new()
        };
        if let Some(w) = fallback_warning {
            warnings.push(w);
        }

        let diff = compute_word_diff(&req.text, &result_text);

        Ok(ProcessResponse {
            mode: req.mode,
            detected_markup: effective_markup,
            original_text: req.text.clone(),
            result_text,
            changes,
            reformulations,
            style_figures,
            vocab_suggestions,
            diff,
            warnings,
            provider: provider_label,
            attempts,
        })
    }

    /// Exécute une recherche lexicale (dictionnaire, conjugaison, synonymes, antonymes, étymologie).
    pub async fn lookup_lexicon(
        &self,
        req: &crate::lexicon::LexiconRequest,
    ) -> Result<crate::lexicon::LexiconResponse, PlumeError> {
        self.lookup_lexicon_with_trace(req, |_| {}).await
    }

    /// Version instrumentée de `lookup_lexicon` qui notifie chaque tentative (et bascule de modèle) en direct.
    pub async fn lookup_lexicon_with_trace<F>(
        &self,
        req: &crate::lexicon::LexiconRequest,
        mut on_trace: F,
    ) -> Result<crate::lexicon::LexiconResponse, PlumeError>
    where
        F: FnMut(&[ProviderAttempt]) + Send,
    {
        let word = req.word.trim();
        if word.is_empty() {
            return Err(PlumeError::EmptyInput);
        }

        // Vérification stricte anti-hallucination avant d'appeler le LLM :
        // si c'est un mot isolé inconnu de Dicollecte ET absent du Wiktionnaire français,
        // on ne laisse jamais le LLM inventer une définition.
        if !word.contains(char::is_whitespace) && !crate::spellcheck::is_known_french_word(word) {
            let attested_wiktionary =
                crate::forgotten_words::verify_french_word_wiktionary(&self.http, word, 4)
                    .await
                    .unwrap_or(false);
            if !attested_wiktionary {
                let model_for_suggest = req
                    .model
                    .as_deref()
                    .filter(|m| !m.trim().is_empty())
                    .map(normalize_model_name)
                    .unwrap_or_else(|| self.default_model.clone());
                let llm_candidates = if self.has_any_api_key() {
                    self.suggest_real_french_from_llm(word, &model_for_suggest).await
                } else {
                    Vec::new()
                };
                let mut suggestions = self.filter_verified_suggestions(llm_candidates, word, 5).await;
                if suggestions.is_empty() {
                    let local_candidates = crate::spellcheck::suggest_french_words(word, 5);
                    suggestions = self.filter_verified_suggestions(local_candidates, word, 5).await;
                }
                let msg = if suggestions.is_empty() {
                    format!(
                        "« {word} » n’est pas attesté dans les dictionnaires français (Dicollecte / Wiktionnaire). Vérifiez l’orthographe."
                    )
                } else {
                    format!(
                        "« {word} » n’est pas attesté dans les dictionnaires français (Dicollecte / Wiktionnaire). Vouliez-vous dire : {} ?",
                        suggestions.join(", ")
                    )
                };
                let attempt = ProviderAttempt {
                    provider: "Vérification locale".to_string(),
                    model: "Dicollecte + Wiktionnaire".to_string(),
                    tier: "local".to_string(),
                    attempt: 1,
                    status: "ok".to_string(),
                    code: None,
                    elapsed_ms: 0,
                    detail: "Mot non attesté (anti-hallucination)".to_string(),
                };
                on_trace(std::slice::from_ref(&attempt));
                return Ok(crate::lexicon::LexiconResponse {
                    word: word.to_string(),
                    kind: req.kind,
                    summary: msg,
                    dictionary: None,
                    conjugation: None,
                    entries: Vec::new(),
                    etymology: None,
                    did_you_mean: suggestions,
                    provider: "local:verification".to_string(),
                    attempts: vec![attempt],
                });
            }
        }

        if !self.has_any_api_key() {
            return Err(PlumeError::MissingApiKey);
        }

        let model = req
            .model
            .as_deref()
            .filter(|m| !m.trim().is_empty())
            .map(normalize_model_name)
            .unwrap_or_else(|| self.default_model.clone());

        let system_instruction = crate::lexicon::build_lexicon_instruction(req.kind);
        let response_schema = crate::lexicon::build_lexicon_schema(req.kind);
        let user_prompt = format!(
            "Mot ou expression à analyser ({}) :\n<<<\n{}\n>>>",
            req.kind.label_fr(),
            word
        );

        let (provider_label, chain_out, fallback_warning, attempts) = self
            .execute_provider_chain_with_order(
                &self.provider_chain,
                &model,
                self.default_thinking_level,
                &system_instruction,
                &response_schema,
                &user_prompt,
                DecodingProfile::Balanced,
                None,
                &mut on_trace,
            )
            .await?;
        let model_text = match chain_out {
            ChainOutput::JsonText(s) => s,
            ChainOutput::LanguageTool { .. } => {
                return Err(PlumeError::InvalidResponse(
                    "Réponse inattendue de LanguageTool pour une recherche lexicale.".to_string(),
                ));
            }
        };

        #[derive(Debug, Deserialize)]
        struct LexiconPayload {
            #[serde(default)]
            summary: String,
            #[serde(default)]
            dictionary: Option<crate::lexicon::DictionaryData>,
            #[serde(default)]
            conjugation: Option<crate::lexicon::ConjugationData>,
            #[serde(default)]
            entries: Vec<crate::lexicon::LexicalEntry>,
            #[serde(default)]
            etymology: Option<crate::lexicon::EtymologyData>,
            #[serde(default)]
            did_you_mean: Vec<String>,
        }

        let payload: LexiconPayload = parse_json_payload(&model_text)?;
        let dictionary = payload.dictionary.map(|mut d| {
            let lookup_term = if !d.headword.trim().is_empty() {
                d.headword.as_str()
            } else {
                word
            };
            d.sources = crate::lexicon::default_dictionary_sources(lookup_term);
            d
        });

        let provider = if fallback_warning.is_some() {
            format!("{provider_label} (secours)")
        } else {
            provider_label
        };

        let verified_dym = if payload.did_you_mean.is_empty() {
            Vec::new()
        } else {
            self.filter_verified_suggestions(payload.did_you_mean, word, 5)
                .await
        };

        let mut response = crate::lexicon::LexiconResponse {
            word: word.to_string(),
            kind: req.kind,
            summary: payload.summary,
            dictionary,
            conjugation: payload.conjugation,
            entries: payload.entries,
            etymology: payload.etymology,
            did_you_mean: verified_dym,
            provider,
            attempts,
        };
        crate::lexicon::sanitize_lexicon_response(&mut response);
        Ok(response)
    }

    /// Demande au LLM uniquement des mots français réels proches d'une faute de frappe (sans définition).
    async fn suggest_real_french_from_llm(&self, word: &str, model: &str) -> Vec<String> {
        let sys = "Tu es un correcteur orthographique français. L'utilisateur a saisi un mot inexistant ou mal orthographié. Propose uniquement jusqu'à 5 VRAIS mots français courants et attestés (ex. pour « mangeotier » → « manguier », « mangeoire »). N'invente jamais de mot. Réponds strictement en JSON : {\"did_you_mean\": [\"...\"]}.";
        let schema = json!({
            "type": "OBJECT",
            "properties": {
                "did_you_mean": { "type": "ARRAY", "items": { "type": "STRING" } }
            },
            "required": ["did_you_mean"]
        });
        let user_prompt = format!("Faute de frappe probable à corriger :\n<<<\n{word}\n>>>");
        let mut noop = |_: &[ProviderAttempt]| {};
        let Ok((_, ChainOutput::JsonText(json_str), _, _)) = self
            .execute_provider_chain_with_order(
                &self.provider_chain,
                model,
                ThinkingLevel::Low,
                sys,
                &schema,
                &user_prompt,
                DecodingProfile::Strict,
                None,
                &mut noop,
            )
            .await
        else {
            return Vec::new();
        };
        #[derive(Deserialize)]
        struct DymPayload {
            #[serde(default)]
            did_you_mean: Vec<String>,
        }
        parse_json_payload::<DymPayload>(&json_str)
            .map(|p| p.did_you_mean)
            .unwrap_or_default()
    }

    /// Ne conserve que des suggestions attestées dans Dicollecte ET dans le Wiktionnaire français.
    async fn filter_verified_suggestions(
        &self,
        raw: Vec<String>,
        target_word: &str,
        limit: usize,
    ) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        let target_lower = target_word.trim().to_lowercase();
        for item in raw {
            let clean = item.trim().to_string();
            if clean.is_empty()
                || clean.to_lowercase() == target_lower
                || out.iter().any(|x| x.eq_ignore_ascii_case(&clean))
            {
                continue;
            }
            if !crate::spellcheck::is_known_french_word(&clean) {
                continue;
            }
            // Double vérification sur le Wiktionnaire français (si accessible en ligne).
            let wik_ok = crate::forgotten_words::verify_french_word_wiktionary(&self.http, &clean, 3)
                .await
                .unwrap_or(true);
            if !wik_ok {
                continue;
            }
            out.push(clean);
            if out.len() >= limit {
                break;
            }
        }
        out
    }

    /// Génère une fiche de « mot oublié » en interrogeant Gemini en priorité, puis Groq, puis Mistral AI.
    pub async fn generate_forgotten_word(
        &self,
        req: &crate::lexicon::ForgottenWordRequest,
    ) -> Result<crate::lexicon::ForgottenWordResponse, PlumeError> {
        self.generate_forgotten_word_with_trace(req, |_| {}).await
    }

    /// Version instrumentée de `generate_forgotten_word` qui notifie chaque tentative en direct.
    pub async fn generate_forgotten_word_with_trace<F>(
        &self,
        req: &crate::lexicon::ForgottenWordRequest,
        mut on_trace: F,
    ) -> Result<crate::lexicon::ForgottenWordResponse, PlumeError>
    where
        F: FnMut(&[ProviderAttempt]) + Send,
    {
        if !self.has_any_api_key() {
            return Err(PlumeError::MissingApiKey);
        }

        let model = req
            .model
            .as_deref()
            .filter(|m| !m.trim().is_empty())
            .map(normalize_model_name)
            .unwrap_or_else(|| self.default_model.clone());

        let system_instruction = crate::lexicon::build_forgotten_word_instruction();
        let response_schema = crate::lexicon::build_forgotten_word_schema();

        let excluded: Vec<String> = req
            .exclude_words
            .iter()
            .map(|w| w.trim().to_string())
            .filter(|w| !w.is_empty())
            .take(250)
            .collect();

        // Anti-hallucination : le mot n'est JAMAIS choisi librement par le LLM.
        // Il est tiré sans remise dans la banque curatée vérifiée sur fr.wiktionary.org.
        let entry = crate::forgotten_words::pick_forgotten_word(&excluded);

        let user_prompt = format!(
            "Construis la fiche pédagogique en 6 blocs pour ce mot français IMPOSÉ et vérifié :\n\
- Mot exact : {}\n\
- Catégorie grammaticale : {}\n\
- Sens vérifié de référence : {}\n\n\
Ne remplace JAMAIS ce mot par un autre, respecte strictement son sens réel, n'invente aucune fausse citation ni étymologie douteuse.",
            entry.word, entry.part_of_speech, entry.gloss
        );

        let (provider_label, chain_out, fallback_warning, attempts) = self
            .execute_provider_chain_with_order(
                &FORGOTTEN_WORD_ORDER,
                &model,
                self.default_thinking_level,
                &system_instruction,
                &response_schema,
                &user_prompt,
                DecodingProfile::Balanced,
                None,
                &mut on_trace,
            )
            .await?;
        let model_text = match chain_out {
            ChainOutput::JsonText(s) => s,
            ChainOutput::LanguageTool { .. } => {
                return Err(PlumeError::InvalidResponse(
                    "Réponse inattendue de LanguageTool pour Mot oublié.".to_string(),
                ));
            }
        };

        let mut data: crate::lexicon::ForgottenWordData = parse_json_payload(&model_text)?;
        // Verrou anti-dérive : force le mot exact tiré de la banque vérifiée si l'IA l'altère.
        if data.word.trim().to_lowercase() != entry.word.to_lowercase() {
            data.word = entry.word.to_string();
        }
        if data.part_of_speech.trim().is_empty() {
            data.part_of_speech = entry.part_of_speech.to_string();
        }
        if data.short_definition.trim().is_empty() {
            data.short_definition = entry.gloss.to_string();
        }
        data.sources = crate::lexicon::default_dictionary_sources(&data.word);

        // Vérification en direct sur le Wiktionnaire français (API gratuite sans clé, timeout court).
        match crate::forgotten_words::verify_french_word_wiktionary(&self.http, &data.word, 4).await {
            Ok(true) => {
                data.verified = true;
                data.verification_source = "Wiktionnaire".to_string();
            }
            Ok(false) => {
                // La banque interne a déjà été validée sur Wiktionnaire : protège contre une casse/variante API.
                data.verified = true;
                data.verification_source = "Banque vérifiée".to_string();
            }
            Err(_) => {
                data.verified = true;
                data.verification_source = "Banque vérifiée".to_string();
            }
        }

        let provider = if fallback_warning.is_some() {
            format!("{provider_label} (secours)")
        } else {
            provider_label
        };

        let mut response = crate::lexicon::ForgottenWordResponse {
            data,
            provider,
            attempts,
        };
        crate::lexicon::sanitize_forgotten_word_response(&mut response);
        Ok(response)
    }

    #[allow(clippy::too_many_arguments)]
    async fn execute_provider_chain_with_order<F>(
        &self,
        order: &[ProviderId],
        requested_model: &str,
        thinking_level: ThinkingLevel,
        system_instruction: &str,
        response_schema: &Value,
        user_prompt: &str,
        profile: DecodingProfile,
        lt_ctx: Option<(&str, crate::types::TaskMode, bool)>,
        on_trace: &mut F,
    ) -> Result<(String, ChainOutput, Option<String>, Vec<ProviderAttempt>), PlumeError>
    where
        F: FnMut(&[ProviderAttempt]) + Send,
    {
        let mut errors: Vec<String> = Vec::new();
        let mut attempts: Vec<ProviderAttempt> = Vec::new();

        // Conserve uniquement les fournisseurs configurés et compatibles avec la tâche demandée.
        let active_chain: Vec<ProviderId> = order
            .iter()
            .copied()
            .filter(|id| match id {
                ProviderId::Mistral => !self.fallback.mistral_api_key.trim().is_empty(),
                ProviderId::Gemini => !self.api_key.is_empty(),
                ProviderId::Groq => !self.fallback.groq_api_key.trim().is_empty(),
                ProviderId::LanguageTool => self.languagetool.enabled && lt_ctx.is_some(),
                ProviderId::Grammalecte => self.grammalecte.enabled && lt_ctx.is_some(),
                ProviderId::LocalSpell => self.local_spell_enabled && lt_ctx.is_some(),
            })
            .collect();

        if active_chain.is_empty() {
            return Err(PlumeError::MissingApiKey);
        }

        let mut failed_providers: Vec<&'static str> = Vec::new();

        for (pos, provider_id) in active_chain.iter().copied().enumerate() {
            let tier_label = match pos {
                0 => "principal",
                1 => "secours 1",
                2 => "secours 2",
                3 => "secours 3",
                _ => "secours 4",
            };
            let has_more_providers = pos + 1 < active_chain.len();

            match provider_id {
                ProviderId::Gemini => {
                    let body = json!({
                        "system_instruction": {
                            "parts": [{ "text": system_instruction }]
                        },
                        "contents": [{
                            "role": "user",
                            "parts": [{ "text": user_prompt }]
                        }],
                        "generationConfig": {
                            "responseMimeType": "application/json",
                            "responseSchema": response_schema,
                            "thinkingConfig": {
                                "thinkingLevel": thinking_level.as_api_str()
                            }
                        }
                    });

                    match self
                        .send_with_retry_and_fallback(
                            requested_model,
                            &body,
                            has_more_providers,
                            tier_label,
                            &mut attempts,
                            on_trace,
                        )
                        .await
                    {
                        Ok((used_model, raw_text)) => {
                            let envelope: GeminiEnvelope = serde_json::from_str(&raw_text)
                                .map_err(|e| {
                                    PlumeError::InvalidResponse(format!(
                                        "Enveloppe JSON invalide : {e}"
                                    ))
                                })?;
                            let model_text = envelope
                                .candidates
                                .first()
                                .and_then(|c| c.content.parts.first())
                                .map(|p| p.text.clone())
                                .ok_or_else(|| {
                                    PlumeError::InvalidResponse("Réponse Gemini vide.".to_string())
                                })?;
                            let warning = if !failed_providers.is_empty() {
                                Some(format!(
                                    "{} indisponible(s) : réponse générée via le {tier_label} (Gemini — {used_model}).",
                                    failed_providers.join(" / ")
                                ))
                            } else if used_model != requested_model {
                                Some(format!(
                                    "Le modèle choisi ({requested_model}) était temporairement surchargé : la réponse a été générée automatiquement avec {used_model}."
                                ))
                            } else {
                                None
                            };
                            return Ok((
                                format!("gemini:{used_model}"),
                                ChainOutput::JsonText(model_text),
                                warning,
                                attempts,
                            ));
                        }
                        Err(err) => {
                            if !has_more_providers && errors.is_empty() {
                                return Err(err);
                            }
                            failed_providers.push("Gemini");
                            errors.push(err.to_string());
                        }
                    }
                }

                ProviderId::Mistral => {
                    let mistral_key = self.fallback.mistral_api_key.trim();
                    let mistral_model = self.fallback.mistral_model_or_default();
                    let idx = attempts.len();
                    attempts.push(ProviderAttempt {
                        provider: "Mistral AI".to_string(),
                        model: mistral_model.clone(),
                        tier: tier_label.to_string(),
                        attempt: 1,
                        status: "trying".to_string(),
                        code: None,
                        elapsed_ms: 0,
                        detail: String::new(),
                    });
                    on_trace(&attempts);
                    let started = Instant::now();

                    match call_openai_compatible_json_detailed(
                        &self.http,
                        FallbackProvider::Mistral,
                        mistral_key,
                        &mistral_model,
                        system_instruction,
                        response_schema,
                        user_prompt,
                        25,
                        profile,
                    )
                    .await
                    {
                        Ok(model_text) => {
                            attempts[idx].status = "ok".to_string();
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = "OK".to_string();
                            on_trace(&attempts);
                            let warning = if !failed_providers.is_empty() {
                                Some(format!(
                                    "{} indisponible(s) : réponse générée via le {tier_label} (Mistral AI — {mistral_model}).",
                                    failed_providers.join(" / ")
                                ))
                            } else {
                                None
                            };
                            return Ok((
                                format!("mistral:{mistral_model}"),
                                ChainOutput::JsonText(model_text),
                                warning,
                                attempts,
                            ));
                        }
                        Err(call_err) => {
                            attempts[idx].status = if call_err.is_timeout {
                                "timeout".to_string()
                            } else {
                                "error".to_string()
                            };
                            attempts[idx].code = call_err.code;
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = call_err.short_reason.clone();
                            on_trace(&attempts);
                            failed_providers.push("Mistral AI");
                            errors.push(call_err.error.to_string());
                        }
                    }
                }

                ProviderId::Groq => {
                    let groq_key = self.fallback.groq_api_key.trim();
                    let configured = self.fallback.groq_model_or_default();
                    let groq_chain = build_groq_model_chain(&configured);
                    let mut groq_last: Option<PlumeError> = None;
                    for (g_idx, groq_model) in groq_chain.into_iter().enumerate() {
                        let idx = attempts.len();
                        attempts.push(ProviderAttempt {
                            provider: "Groq".to_string(),
                            model: groq_model.clone(),
                            tier: tier_label.to_string(),
                            attempt: g_idx + 1,
                            status: "trying".to_string(),
                            code: None,
                            elapsed_ms: 0,
                            detail: String::new(),
                        });
                        on_trace(&attempts);
                        let started = Instant::now();

                        match call_openai_compatible_json_detailed(
                            &self.http,
                            FallbackProvider::Groq,
                            groq_key,
                            &groq_model,
                            system_instruction,
                            response_schema,
                            user_prompt,
                            20,
                            profile,
                        )
                        .await
                        {
                            Ok(model_text) => {
                                attempts[idx].status = "ok".to_string();
                                attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                                attempts[idx].detail = "OK".to_string();
                                on_trace(&attempts);
                                let warning = if !failed_providers.is_empty() {
                                    Some(format!(
                                        "{} indisponible(s) : réponse générée via le {tier_label} (Groq — {groq_model}).",
                                        failed_providers.join(" / ")
                                    ))
                                } else {
                                    None
                                };
                                return Ok((
                                    format!("groq:{groq_model}"),
                                    ChainOutput::JsonText(model_text),
                                    warning,
                                    attempts,
                                ));
                            }
                            Err(call_err) => {
                                attempts[idx].status = if call_err.is_timeout {
                                    "timeout".to_string()
                                } else {
                                    "error".to_string()
                                };
                                attempts[idx].code = call_err.code;
                                attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                                attempts[idx].detail = call_err.short_reason.clone();
                                on_trace(&attempts);

                                let msg = call_err.error.to_string();
                                let try_next = call_err.is_timeout
                                    || msg.contains("introuvable")
                                    || msg.contains("déprécié")
                                    || msg.contains("surchargé");
                                groq_last = Some(call_err.error);
                                if !try_next {
                                    break;
                                }
                            }
                        }
                    }
                    failed_providers.push("Groq");
                    if let Some(err) = groq_last {
                        errors.push(err.to_string());
                    }
                }

                ProviderId::LanguageTool => {
                    let Some((raw_text, mode, preserve_markup)) = lt_ctx else {
                        continue;
                    };
                    let idx = attempts.len();
                    attempts.push(ProviderAttempt {
                        provider: "LanguageTool".to_string(),
                        model: "v2/check".to_string(),
                        tier: tier_label.to_string(),
                        attempt: 1,
                        status: "trying".to_string(),
                        code: None,
                        elapsed_ms: 0,
                        detail: String::new(),
                    });
                    on_trace(&attempts);
                    let started = Instant::now();

                    match check_languagetool(&self.http, &self.languagetool, raw_text, mode, 15)
                        .await
                    {
                        Ok(lt_resp) => {
                            let (result_text, changes) = apply_languagetool_matches(
                                raw_text,
                                &lt_resp.matches,
                                mode,
                                preserve_markup,
                            );
                            attempts[idx].status = "ok".to_string();
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = "OK".to_string();
                            on_trace(&attempts);
                            let warning = if !failed_providers.is_empty() {
                                Some(format!(
                                    "{} indisponible(s) : correction effectuée via le {tier_label} (LanguageTool gratuit).",
                                    failed_providers.join(" / ")
                                ))
                            } else {
                                None
                            };
                            return Ok((
                                "languagetool:v2".to_string(),
                                ChainOutput::LanguageTool {
                                    result_text,
                                    changes,
                                },
                                warning,
                                attempts,
                            ));
                        }
                        Err(call_err) => {
                            attempts[idx].status = if call_err.is_timeout {
                                "timeout".to_string()
                            } else {
                                "error".to_string()
                            };
                            attempts[idx].code = call_err.code;
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = call_err.short_reason.clone();
                            on_trace(&attempts);
                            failed_providers.push("LanguageTool");
                            errors.push(call_err.error.to_string());
                        }
                    }
                }

                ProviderId::Grammalecte => {
                    let Some((raw_text, mode, preserve_markup)) = lt_ctx else {
                        continue;
                    };
                    let idx = attempts.len();
                    attempts.push(ProviderAttempt {
                        provider: "Grammalecte".to_string(),
                        model: "local".to_string(),
                        tier: tier_label.to_string(),
                        attempt: 1,
                        status: "trying".to_string(),
                        code: None,
                        elapsed_ms: 0,
                        detail: String::new(),
                    });
                    on_trace(&attempts);
                    let started = Instant::now();

                    match check_grammalecte(
                        &self.http,
                        &self.grammalecte,
                        raw_text,
                        mode,
                        preserve_markup,
                        10,
                    )
                    .await
                    {
                        Ok((result_text, changes, source_kind)) => {
                            attempts[idx].model = source_kind.clone();
                            attempts[idx].status = "ok".to_string();
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = "OK (local)".to_string();
                            on_trace(&attempts);
                            let warning = if !failed_providers.is_empty() {
                                Some(format!(
                                    "{} indisponible(s) : correction effectuée hors-ligne via le {tier_label} (Grammalecte — {source_kind}).",
                                    failed_providers.join(" / ")
                                ))
                            } else {
                                None
                            };
                            return Ok((
                                format!("grammalecte:{source_kind}"),
                                ChainOutput::LanguageTool {
                                    result_text,
                                    changes,
                                },
                                warning,
                                attempts,
                            ));
                        }
                        Err(call_err) => {
                            attempts[idx].status = if call_err.is_timeout {
                                "timeout".to_string()
                            } else {
                                "error".to_string()
                            };
                            attempts[idx].code = call_err.code;
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = call_err.short_reason.clone();
                            on_trace(&attempts);
                            failed_providers.push("Grammalecte");
                            errors.push(call_err.error.to_string());
                        }
                    }
                }

                ProviderId::LocalSpell => {
                    let Some((raw_text, mode, preserve_markup)) = lt_ctx else {
                        continue;
                    };
                    let idx = attempts.len();
                    attempts.push(ProviderAttempt {
                        provider: "Orthographe locale".to_string(),
                        model: "dictionnaire Rust".to_string(),
                        tier: tier_label.to_string(),
                        attempt: 1,
                        status: "trying".to_string(),
                        code: None,
                        elapsed_ms: 0,
                        detail: String::new(),
                    });
                    on_trace(&attempts);
                    let started = Instant::now();

                    match check_local_spellcheck(raw_text, mode, preserve_markup) {
                        Ok((result_text, changes)) => {
                            attempts[idx].status = "ok".to_string();
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = "OK (natif hors-ligne)".to_string();
                            on_trace(&attempts);
                            let warning = if !failed_providers.is_empty() {
                                Some(format!(
                                    "{} indisponible(s) : correction orthographique effectuée hors-ligne via le {tier_label} (Orthographe locale Rust).",
                                    failed_providers.join(" / ")
                                ))
                            } else {
                                None
                            };
                            return Ok((
                                "local_spell:rust".to_string(),
                                ChainOutput::LanguageTool {
                                    result_text,
                                    changes,
                                },
                                warning,
                                attempts,
                            ));
                        }
                        Err(err_msg) => {
                            attempts[idx].status = "error".to_string();
                            attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                            attempts[idx].detail = err_msg.clone();
                            on_trace(&attempts);
                            failed_providers.push("Orthographe locale");
                            errors.push(err_msg);
                        }
                    }
                }
            }
        }

        Err(PlumeError::Api(format!(
            "Tous les fournisseurs de la chaîne ont échoué : {}",
            errors.join(" | ")
        )))
    }

    async fn send_once(
        &self,
        model: &str,
        body: &Value,
        timeout_secs: u64,
    ) -> Result<String, (u16, String, bool, bool)> {
        let url = format!("{GEMINI_API_BASE}/{model}:generateContent");
        let resp = match self
            .http
            .post(&url)
            .timeout(Duration::from_secs(timeout_secs))
            .header("x-goog-api-key", &self.api_key)
            .json(body)
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => return Err((0, e.to_string(), true, e.is_timeout())),
        };

        let status = resp.status().as_u16();
        let raw_text = match resp.text().await {
            Ok(t) => t,
            Err(e) => return Err((0, e.to_string(), true, e.is_timeout())),
        };

        if (200..300).contains(&status) {
            return Ok(raw_text);
        }

        let api_msg = serde_json::from_str::<GeminiEnvelope>(&raw_text)
            .ok()
            .and_then(|env| env.error.map(|e| e.message))
            .unwrap_or_else(|| raw_text.chars().take(240).collect());
        Err((status, api_msg, false, status == 504))
    }

    /// Tente la requête sur Gemini (relances rapides et timeout plus court si un autre fournisseur suit).
    async fn send_with_retry_and_fallback<F>(
        &self,
        requested_model: &str,
        body: &Value,
        fast_fail_for_external: bool,
        base_tier: &str,
        attempts: &mut Vec<ProviderAttempt>,
        on_trace: &mut F,
    ) -> Result<(String, String), PlumeError>
    where
        F: FnMut(&[ProviderAttempt]) + Send,
    {
        let mut chain = build_fallback_chain(requested_model);
        if fast_fail_for_external && chain.len() > 2 {
            // Garde le modèle demandé + 1 modèle Gemini de secours avant de basculer vite sur le suivant.
            chain.truncate(2);
        }
        let per_attempt_timeout_secs = if fast_fail_for_external { 20 } else { 45 };
        let mut last_error: Option<PlumeError> = None;

        for (model_idx, model) in chain.iter().enumerate() {
            let max_attempts: usize = if model_idx == 0 {
                if fast_fail_for_external { 2 } else { 3 }
            } else {
                1
            };
            let tier = if model_idx == 0 {
                base_tier
            } else {
                "secours Gemini"
            };
            for attempt in 0..max_attempts {
                if attempt > 0 {
                    let wait_secs = if fast_fail_for_external {
                        1
                    } else if attempt == 1 {
                        2
                    } else {
                        4
                    };
                    tokio::time::sleep(Duration::from_secs(wait_secs)).await;
                } else if model_idx > 0 {
                    tokio::time::sleep(Duration::from_millis(600)).await;
                }

                let idx = attempts.len();
                attempts.push(ProviderAttempt {
                    provider: "Gemini".to_string(),
                    model: model.clone(),
                    tier: tier.to_string(),
                    attempt: attempt + 1,
                    status: "trying".to_string(),
                    code: None,
                    elapsed_ms: 0,
                    detail: String::new(),
                });
                on_trace(attempts);
                let started = Instant::now();

                match self.send_once(model, body, per_attempt_timeout_secs).await {
                    Ok(raw_text) => {
                        attempts[idx].status = "ok".to_string();
                        attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                        attempts[idx].detail = "OK".to_string();
                        on_trace(attempts);
                        return Ok((model.clone(), raw_text));
                    }
                    Err((status, api_msg, is_network, is_timeout)) => {
                        attempts[idx].elapsed_ms = started.elapsed().as_millis() as u64;
                        if is_network {
                            attempts[idx].status = if is_timeout {
                                "timeout".to_string()
                            } else {
                                "error".to_string()
                            };
                            attempts[idx].detail = if is_timeout {
                                format!("timeout ({per_attempt_timeout_secs}s)")
                            } else {
                                "réseau".to_string()
                            };
                            on_trace(attempts);

                            last_error = Some(PlumeError::Network(if is_timeout {
                                format!(
                                    "Délai d’attente dépassé ({per_attempt_timeout_secs} s) vers Google Gemini ({model})."
                                )
                            } else {
                                format!(
                                    "Connexion impossible vers Google Gemini ({model}). Vérifiez votre connexion Internet."
                                )
                            }));
                            if attempt + 1 < max_attempts {
                                continue;
                            }
                            break;
                        }

                        attempts[idx].status = if is_timeout {
                            "timeout".to_string()
                        } else {
                            "error".to_string()
                        };
                        attempts[idx].code = Some(status);
                        attempts[idx].detail = short_fallback_reason(status, &api_msg);
                        on_trace(attempts);

                        let formatted = format_gemini_api_error(status, &api_msg, model);
                        last_error = Some(PlumeError::Api(formatted));

                        if is_retryable_gemini_error(status, &api_msg) && attempt + 1 < max_attempts {
                            continue;
                        }
                        if should_fallback_model(status, &api_msg) {
                            break;
                        }
                        return Err(PlumeError::Api(format_gemini_api_error(
                            status,
                            &api_msg,
                            model,
                        )));
                    }
                }
            }
        }

        if let Some(PlumeError::Api(msg)) = last_error {
            return Err(PlumeError::Api(msg));
        }
        Err(last_error.unwrap_or_else(|| {
            PlumeError::Api(format_gemini_api_error(503, "high demand", requested_model))
        }))
    }
}

/// Modèles standard non-payants utilisés automatiquement en secours si le modèle choisi est saturé.
pub const STANDARD_FALLBACK_MODELS: &[&str] = &[
    "gemini-3.5-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
    "gemini-helium",
];

/// Construit la chaîne ordonnée des modèles à tenter sans jamais basculer silencieusement vers un modèle payant.
pub fn build_fallback_chain(requested_model: &str) -> Vec<String> {
    let mut chain = vec![normalize_model_name(requested_model)];
    for &candidate in STANDARD_FALLBACK_MODELS {
        if !chain.iter().any(|m| m == candidate) {
            chain.push(candidate.to_string());
        }
    }
    chain
}

/// Indique si une erreur Gemini est temporaire et justifie une nouvelle tentative après quelques secondes.
pub fn is_retryable_gemini_error(status: u16, api_msg: &str) -> bool {
    let lower = api_msg.to_lowercase();
    matches!(status, 429 | 500 | 502 | 503 | 504)
        || lower.contains("high demand")
        || lower.contains("overloaded")
        || lower.contains("unavailable")
        || lower.contains("resource_exhausted")
        || lower.contains("quota")
        || lower.contains("rate limit")
        || lower.contains("deadline")
        || lower.contains("timeout")
}

/// Indique s'il est pertinent de basculer vers un modèle de secours.
pub fn should_fallback_model(status: u16, api_msg: &str) -> bool {
    let lower = api_msg.to_lowercase();
    is_retryable_gemini_error(status, api_msg)
        || status == 404
        || lower.contains("no longer available")
        || lower.contains("not found")
}

pub fn normalize_model_name(name: &str) -> String {
    let trimmed = name.trim();
    let stripped = trimmed.strip_prefix("models/").unwrap_or(trimmed);
    match stripped {
        "" | "gemini-2.5-flash" | "gemini-2.5-pro" | "gemini-2.0-flash" => {
            "gemini-3.5-flash-lite".to_string()
        }
        "gemini-3.5-flash" => "gemini-3.6-flash".to_string(),
        other => other.to_string(),
    }
}

/// Traduit les erreurs HTTP / API de Google Gemini en messages clairs et actionnables en français.
pub fn format_gemini_api_error(status: u16, api_msg: &str, model: &str) -> String {
    let lower = api_msg.to_lowercase();

    if status == 503
        || lower.contains("high demand")
        || lower.contains("overloaded")
        || lower.contains("unavailable")
    {
        return format!(
            "Le modèle Gemini ({model}) est temporairement surchargé (forte demande). \
Les pics d’activité sont généralement passagers : réessayez dans quelques instants ou choisissez un autre modèle."
        );
    }

    if status == 429
        || lower.contains("quota")
        || lower.contains("rate limit")
        || lower.contains("resource_exhausted")
    {
        return format!(
            "Quota Gemini atteint momentanément ({model}). \
Patientez quelques instants avant de réessayer ou choisissez un modèle plus léger."
        );
    }

    if status == 401
        || lower.contains("api key not valid")
        || lower.contains("api_key_invalid")
    {
        return "Clé API Gemini invalide ou non reconnue. Vérifiez-la dans les Réglages de Plume."
            .to_string();
    }

    if status == 403 {
        if lower.contains("billing") || lower.contains("paid") {
            return format!(
                "Le modèle ({model}) nécessite un compte API Google AI Studio avec facturation activée, \
ou votre clé n’y a pas accès. Choisissez un autre modèle en haut du volet résultat."
            );
        }
        return format!(
            "Clé API Gemini refusée ou accès insuffisant pour le modèle ({model}). \
Vérifiez votre clé dans les Réglages."
        );
    }

    if status == 404 || lower.contains("no longer available") || lower.contains("not found") {
        return format!(
            "Le modèle Gemini ({model}) est introuvable ou n’est plus disponible pour cette clé API. \
Sélectionnez un autre modèle (par exemple gemini-3.5-flash-lite)."
        );
    }

    if status == 504 || lower.contains("deadline") || lower.contains("timeout") {
        return format!(
            "Le service Gemini a mis trop de temps à répondre ({model}). \
Réessayez dans quelques instants ou raccourcissez le texte."
        );
    }

    if status == 500 || status == 502 {
        return format!(
            "Erreur interne temporaire des serveurs Google Gemini (code {status}). \
Réessayez dans quelques instants."
        );
    }

    if status == 400 {
        if lower.contains("thinking") {
            return format!(
                "Le niveau de réflexion sélectionné n’est pas pris en charge par le modèle ({model}). \
Essayez le niveau « Bas » ou un autre modèle."
            );
        }
        return format!(
            "Requête refusée par Gemini ({model}, erreur 400). \
Vérifiez vos réglages ou la longueur du texte."
        );
    }

    format!(
        "Erreur temporaire du service Gemini (code {status}, modèle {model}). \
Réessayez dans quelques instants."
    )
}

fn parse_model_payload(raw: &str) -> Result<ModelPayload, PlumeError> {
    parse_json_payload(raw)
}

fn parse_json_payload<T: serde::de::DeserializeOwned>(raw: &str) -> Result<T, PlumeError> {
    let cleaned = raw
        .trim()
        .strip_prefix("```json")
        .or_else(|| raw.trim().strip_prefix("```"))
        .map(|s| s.strip_suffix("```").unwrap_or(s).trim())
        .unwrap_or_else(|| raw.trim());

    if let Ok(parsed) = serde_json::from_str::<T>(cleaned) {
        return Ok(parsed);
    }

    // Secours : extraire le premier objet JSON équilibré si Gemini ajoute du texte autour
    if let (Some(start), Some(end)) = (cleaned.find('{'), cleaned.rfind('}')) {
        if start < end {
            let slice = &cleaned[start..=end];
            if let Ok(value) = serde_json::from_str::<Value>(slice) {
                if let Ok(parsed) = serde_json::from_value::<T>(value) {
                    return Ok(parsed);
                }
            }
        }
    }

    Err(PlumeError::InvalidResponse(
        "Impossible de parser la réponse structurée de Gemini.".to_string(),
    ))
}
