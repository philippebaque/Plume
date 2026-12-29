use std::time::Duration;

use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::diff::compute_word_diff;
use crate::markup::{resolve_markup, verify_markup_integrity};
use crate::prompts::{build_response_schema, build_system_instruction};
use crate::types::{
    CorrectionItem, ProcessRequest, ProcessResponse, ReformulationItem, ThinkingLevel,
};
use crate::PlumeError;

const GEMINI_API_BASE: &str = "https://generativelanguage.googleapis.com/v1beta/models";

/// Client HTTP asynchrone pour l'API Google Gemini.
#[derive(Clone)]
pub struct GeminiClient {
    http: Client,
    api_key: String,
    default_model: String,
    default_thinking_level: ThinkingLevel,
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
}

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
        }
    }

    pub fn with_thinking_level(mut self, level: ThinkingLevel) -> Self {
        self.default_thinking_level = level;
        self
    }

    pub fn has_api_key(&self) -> bool {
        !self.api_key.is_empty()
    }

    /// Exécute une correction, vérification de style ou reformulation via Gemini.
    pub async fn process(&self, req: &ProcessRequest) -> Result<ProcessResponse, PlumeError> {
        if req.text.trim().is_empty() {
            return Err(PlumeError::EmptyInput);
        }
        if self.api_key.is_empty() {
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
        let system_instruction = build_system_instruction(
            req.mode,
            effective_markup,
            req.preserve_markup,
            &req.tones,
        );
        let response_schema = build_response_schema(req.mode);

        let user_prompt = format!(
            "Texte à traiter :\n<<<\n{}\n>>>",
            req.text
        );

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

        let (used_model, raw_text) = self
            .send_with_retry_and_fallback(&model, &body)
            .await?;

        let envelope: GeminiEnvelope = serde_json::from_str(&raw_text)
            .map_err(|e| PlumeError::InvalidResponse(format!("Enveloppe JSON invalide : {e}")))?;

        let model_text = envelope
            .candidates
            .first()
            .and_then(|c| c.content.parts.first())
            .map(|p| p.text.as_str())
            .ok_or_else(|| PlumeError::InvalidResponse("Réponse Gemini vide.".to_string()))?;

        let mut payload = parse_model_payload(model_text)?;
        if effective_markup != crate::types::MarkupFormat::Html {
            payload.result_text = crate::lexicon::decode_html_entities(&payload.result_text);
            for ch in &mut payload.changes {
                ch.original = crate::lexicon::decode_html_entities(&ch.original);
                ch.corrected = crate::lexicon::decode_html_entities(&ch.corrected);
                ch.reason = crate::lexicon::decode_html_entities(&ch.reason);
            }
            for rf in &mut payload.reformulations {
                rf.label = crate::lexicon::decode_html_entities(&rf.label);
                rf.text = crate::lexicon::decode_html_entities(&rf.text);
                rf.summary = crate::lexicon::decode_html_entities(&rf.summary);
            }
        }
        let result_text = if payload.result_text.is_empty() {
            req.text.clone()
        } else {
            payload.result_text
        };

        let mut warnings = if req.preserve_markup {
            verify_markup_integrity(&req.text, &result_text, effective_markup)
        } else {
            Vec::new()
        };
        if used_model != model {
            warnings.push(format!(
                "Le modèle choisi ({model}) était temporairement surchargé : la réponse a été générée automatiquement avec {used_model}."
            ));
        }

        let diff = compute_word_diff(&req.text, &result_text);

        Ok(ProcessResponse {
            mode: req.mode,
            detected_markup: effective_markup,
            original_text: req.text.clone(),
            result_text,
            changes: payload.changes,
            reformulations: payload.reformulations,
            diff,
            warnings,
            provider: format!("gemini:{used_model}"),
        })
    }

    /// Exécute une recherche lexicale (conjugaison, synonymes, antonymes, étymologie).
    pub async fn lookup_lexicon(
        &self,
        req: &crate::lexicon::LexiconRequest,
    ) -> Result<crate::lexicon::LexiconResponse, PlumeError> {
        let word = req.word.trim();
        if word.is_empty() {
            return Err(PlumeError::EmptyInput);
        }
        if self.api_key.is_empty() {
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
                    "thinkingLevel": self.default_thinking_level.as_api_str()
                }
            }
        });

        let (used_model, raw_text) = self
            .send_with_retry_and_fallback(&model, &body)
            .await?;

        let envelope: GeminiEnvelope = serde_json::from_str(&raw_text)
            .map_err(|e| PlumeError::InvalidResponse(format!("Enveloppe JSON invalide : {e}")))?;

        let model_text = envelope
            .candidates
            .first()
            .and_then(|c| c.content.parts.first())
            .map(|p| p.text.as_str())
            .ok_or_else(|| PlumeError::InvalidResponse("Réponse Gemini vide.".to_string()))?;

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
        }

        let payload: LexiconPayload = parse_json_payload(model_text)?;
        let dictionary = payload.dictionary.map(|mut d| {
            let lookup_term = if !d.headword.trim().is_empty() {
                d.headword.as_str()
            } else {
                word
            };
            d.sources = crate::lexicon::default_dictionary_sources(lookup_term);
            d
        });

        let provider = if used_model != model {
            format!("gemini:{used_model} (secours)")
        } else {
            format!("gemini:{used_model}")
        };

        let mut response = crate::lexicon::LexiconResponse {
            word: word.to_string(),
            kind: req.kind,
            summary: payload.summary,
            dictionary,
            conjugation: payload.conjugation,
            entries: payload.entries,
            etymology: payload.etymology,
            provider,
        };
        crate::lexicon::sanitize_lexicon_response(&mut response);
        Ok(response)
    }

    async fn send_once(&self, model: &str, body: &Value) -> Result<String, (u16, String, bool)> {
        let url = format!("{GEMINI_API_BASE}/{model}:generateContent");
        let resp = match self
            .http
            .post(&url)
            .header("x-goog-api-key", &self.api_key)
            .json(body)
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => return Err((0, e.to_string(), true)),
        };

        let status = resp.status().as_u16();
        let raw_text = match resp.text().await {
            Ok(t) => t,
            Err(e) => return Err((0, e.to_string(), true)),
        };

        if (200..300).contains(&status) {
            return Ok(raw_text);
        }

        let api_msg = serde_json::from_str::<GeminiEnvelope>(&raw_text)
            .ok()
            .and_then(|env| env.error.map(|e| e.message))
            .unwrap_or_else(|| raw_text.chars().take(240).collect());
        Err((status, api_msg, false))
    }

    /// Tente la requête sur le modèle choisi (3 essais avec pause 2 s puis 4 s),
    /// puis bascule automatiquement vers les modèles standard non-payants en cas de surcharge/503/429/404.
    async fn send_with_retry_and_fallback(
        &self,
        requested_model: &str,
        body: &Value,
    ) -> Result<(String, String), PlumeError> {
        let chain = build_fallback_chain(requested_model);
        let mut last_error: Option<PlumeError> = None;

        for (model_idx, model) in chain.iter().enumerate() {
            let max_attempts: usize = if model_idx == 0 { 3 } else { 1 };
            for attempt in 0..max_attempts {
                if attempt > 0 {
                    let wait_secs = if attempt == 1 { 2 } else { 4 };
                    tokio::time::sleep(Duration::from_secs(wait_secs)).await;
                } else if model_idx > 0 {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }

                match self.send_once(model, body).await {
                    Ok(raw_text) => return Ok((model.clone(), raw_text)),
                    Err((status, api_msg, is_network)) => {
                        if is_network {
                            last_error = Some(PlumeError::Network(format!(
                                "Connexion impossible vers Google Gemini ({model}). Vérifiez votre connexion Internet."
                            )));
                            if attempt + 1 < max_attempts {
                                continue;
                            }
                            break;
                        }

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
            return Err(PlumeError::Api(format!(
                "{msg} (Plume a déjà relancé automatiquement et testé les modèles de secours disponibles.)"
            )));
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
