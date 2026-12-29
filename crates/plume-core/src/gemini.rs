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

        let url = format!("{GEMINI_API_BASE}/{model}:generateContent");
        let resp = self
            .http
            .post(&url)
            .header("x-goog-api-key", &self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| PlumeError::Network(e.to_string()))?;

        let status = resp.status();
        let raw_text = resp
            .text()
            .await
            .map_err(|e| PlumeError::Network(e.to_string()))?;

        if !status.is_success() {
            let api_msg = serde_json::from_str::<GeminiEnvelope>(&raw_text)
                .ok()
                .and_then(|env| env.error.map(|e| e.message))
                .unwrap_or_else(|| raw_text.chars().take(240).collect());
            return Err(match status.as_u16() {
                401 | 403 => PlumeError::Api(format!("Clé API Gemini invalide ou refusée : {api_msg}")),
                429 => PlumeError::Api(format!("Quota Gemini atteint momentanément : {api_msg}")),
                _ => PlumeError::Api(format!("Erreur Gemini ({status}) : {api_msg}")),
            });
        }

        let envelope: GeminiEnvelope = serde_json::from_str(&raw_text)
            .map_err(|e| PlumeError::InvalidResponse(format!("Enveloppe JSON invalide : {e}")))?;

        let model_text = envelope
            .candidates
            .first()
            .and_then(|c| c.content.parts.first())
            .map(|p| p.text.as_str())
            .ok_or_else(|| PlumeError::InvalidResponse("Réponse Gemini vide.".to_string()))?;

        let payload = parse_model_payload(model_text)?;
        let result_text = if payload.result_text.is_empty() {
            req.text.clone()
        } else {
            payload.result_text
        };

        let warnings = if req.preserve_markup {
            verify_markup_integrity(&req.text, &result_text, effective_markup)
        } else {
            Vec::new()
        };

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
            provider: format!("gemini:{model}"),
        })
    }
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

fn parse_model_payload(raw: &str) -> Result<ModelPayload, PlumeError> {
    let cleaned = raw
        .trim()
        .strip_prefix("```json")
        .or_else(|| raw.trim().strip_prefix("```"))
        .map(|s| s.strip_suffix("```").unwrap_or(s).trim())
        .unwrap_or_else(|| raw.trim());

    if let Ok(parsed) = serde_json::from_str::<ModelPayload>(cleaned) {
        return Ok(parsed);
    }

    // Secours : extraire le premier objet JSON équilibré si Gemini ajoute du texte autour
    if let (Some(start), Some(end)) = (cleaned.find('{'), cleaned.rfind('}')) {
        if start < end {
            let slice = &cleaned[start..=end];
            if let Ok(value) = serde_json::from_str::<Value>(slice) {
                if let Ok(parsed) = serde_json::from_value::<ModelPayload>(value) {
                    return Ok(parsed);
                }
            }
        }
    }

    Err(PlumeError::InvalidResponse(
        "Impossible de parser la réponse structurée de Gemini.".to_string(),
    ))
}
