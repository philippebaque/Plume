use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::PlumeError;

pub const MISTRAL_API_URL: &str = "https://api.mistral.ai/v1/chat/completions";
pub const GROQ_API_URL: &str = "https://api.groq.com/openai/v1/chat/completions";

pub const DEFAULT_MISTRAL_MODEL: &str = "mistral-small-latest";
pub const DEFAULT_GROQ_MODEL: &str = "openai/gpt-oss-120b";

/// Modèles Groq essayés automatiquement si le modèle configuré est indisponible/retiré.
pub const GROQ_MODEL_FALLBACKS: &[&str] = &[
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FallbackProvider {
    Mistral,
    Groq,
}

impl FallbackProvider {
    pub fn id(self) -> &'static str {
        match self {
            Self::Mistral => "mistral",
            Self::Groq => "groq",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Mistral => "Mistral AI",
            Self::Groq => "Groq",
        }
    }

    pub fn endpoint(self) -> &'static str {
        match self {
            Self::Mistral => MISTRAL_API_URL,
            Self::Groq => GROQ_API_URL,
        }
    }
}

/// Configuration des fournisseurs de secours à 2 niveaux (Mistral AI puis Groq).
#[derive(Debug, Clone, Default)]
pub struct FallbackConfig {
    pub mistral_api_key: String,
    pub mistral_model: String,
    pub groq_api_key: String,
    pub groq_model: String,
}

impl FallbackConfig {
    pub fn has_any(&self) -> bool {
        !self.mistral_api_key.trim().is_empty() || !self.groq_api_key.trim().is_empty()
    }

    pub fn mistral_model_or_default(&self) -> String {
        let m = self.mistral_model.trim();
        if m.is_empty() {
            DEFAULT_MISTRAL_MODEL.to_string()
        } else {
            m.to_string()
        }
    }

    pub fn groq_model_or_default(&self) -> String {
        let m = self.groq_model.trim();
        if m.is_empty() {
            DEFAULT_GROQ_MODEL.to_string()
        } else {
            m.to_string()
        }
    }
}

#[derive(Debug, Deserialize)]
struct ChatEnvelope {
    #[serde(default)]
    choices: Vec<ChatChoice>,
    #[serde(default)]
    error: Option<ChatError>,
}

#[derive(Debug, Deserialize)]
struct ChatChoice {
    message: ChatMessage,
}

#[derive(Debug, Deserialize)]
struct ChatMessage {
    #[serde(default)]
    content: String,
}

#[derive(Debug, Deserialize)]
struct ChatError {
    #[serde(default)]
    message: String,
}

/// Convertit un schéma Gemini (`OBJECT`, `ARRAY`, `STRING`, `INTEGER`, `BOOLEAN`)
/// en schéma JSON standard lisible dans les consignes Mistral / Groq.
pub fn normalize_schema_types(schema: &Value) -> Value {
    match schema {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (k, v) in map {
                if k == "type" {
                    if let Some(s) = v.as_str() {
                        out.insert(k.clone(), Value::String(s.to_lowercase()));
                        continue;
                    }
                }
                out.insert(k.clone(), normalize_schema_types(v));
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(normalize_schema_types).collect()),
        other => other.clone(),
    }
}

/// Construit la chaîne de modèles Groq à tester (le modèle configuré puis les alternatives actives).
pub fn build_groq_model_chain(configured: &str) -> Vec<String> {
    let mut chain = Vec::new();
    let trimmed = configured.trim();
    if !trimmed.is_empty() {
        chain.push(trimmed.to_string());
    }
    for &candidate in GROQ_MODEL_FALLBACKS {
        if !chain.iter().any(|m| m == candidate) {
            chain.push(candidate.to_string());
        }
    }
    chain
}

/// Traduit les erreurs HTTP / API de Mistral AI et Groq en français clair.
pub fn format_fallback_error(
    provider: FallbackProvider,
    status: u16,
    api_msg: &str,
    model: &str,
) -> String {
    let name = provider.label();
    let lower = api_msg.to_lowercase();
    match status {
        401 => format!(
            "Clé API {name} invalide ou non reconnue. Vérifiez-la dans les Réglages de Plume."
        ),
        402 => format!(
            "Crédits API {name} épuisés ou facturation non activée sur votre compte (erreur 402). \
Activez le mode pay-as-you-go sur la console {name} ou utilisez Groq / Gemini."
        ),
        403 => format!(
            "Clé API {name} refusée ou accès insuffisant pour le modèle ({model})."
        ),
        404 => format!(
            "Modèle {name} ({model}) introuvable ou retiré. Vérifiez le nom du modèle dans les Réglages."
        ),
        429 => format!(
            "Quota {name} atteint momentanément ({model}). Patientez quelques instants."
        ),
        503 | 500 | 502 | 504 => format!(
            "Le service {name} ({model}) est temporairement surchargé ou indisponible (code {status})."
        ),
        _ if lower.contains("decommissioned") || lower.contains("deprecated") => format!(
            "Le modèle {name} ({model}) est déprécié. Sélectionnez un modèle plus récent dans les Réglages."
        ),
        _ => format!("Erreur temporaire de {name} (code {status}, modèle {model})."),
    }
}

/// Appelle un endpoint compatible OpenAI Chat Completions (Mistral AI ou Groq) en mode JSON.
pub async fn call_openai_compatible_json(
    http: &Client,
    provider: FallbackProvider,
    api_key: &str,
    model: &str,
    system_instruction: &str,
    response_schema: &Value,
    user_prompt: &str,
) -> Result<String, PlumeError> {
    let schema_json = serde_json::to_string(&normalize_schema_types(response_schema))
        .unwrap_or_else(|_| "{}".to_string());
    let full_system = format!(
        "{system_instruction}\n\n\
Renvoie EXCLUSIVEMENT un objet JSON valide (sans texte ni balise Markdown autour) respectant exactement ce schéma :\n{schema_json}"
    );

    let body = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": full_system },
            { "role": "user", "content": user_prompt }
        ],
        "response_format": { "type": "json_object" },
        "temperature": 0.2
    });

    let resp = http
        .post(provider.endpoint())
        .header("Authorization", format!("Bearer {}", api_key.trim()))
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            PlumeError::Network(format!(
                "Connexion impossible vers {} ({model}) : {e}",
                provider.label()
            ))
        })?;

    let status = resp.status().as_u16();
    let raw_text = resp.text().await.map_err(|e| {
        PlumeError::Network(format!(
            "Lecture de la réponse {} impossible : {e}",
            provider.label()
        ))
    })?;

    if !(200..300).contains(&status) {
        let api_msg = serde_json::from_str::<ChatEnvelope>(&raw_text)
            .ok()
            .and_then(|e| e.error.map(|err| err.message))
            .unwrap_or_else(|| raw_text.chars().take(240).collect());
        return Err(PlumeError::Api(format_fallback_error(
            provider, status, &api_msg, model,
        )));
    }

    let envelope: ChatEnvelope = serde_json::from_str(&raw_text).map_err(|e| {
        PlumeError::InvalidResponse(format!(
            "Enveloppe JSON {} invalide : {e}",
            provider.label()
        ))
    })?;

    envelope
        .choices
        .first()
        .map(|c| c.message.content.clone())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            PlumeError::InvalidResponse(format!("Réponse {} vide.", provider.label()))
        })
}
