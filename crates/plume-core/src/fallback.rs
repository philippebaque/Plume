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

/// Erreur structurée d'un appel Mistral AI / Groq permettant de tracer le code HTTP et les timeouts.
#[derive(Debug)]
pub struct FallbackCallError {
    pub error: PlumeError,
    pub code: Option<u16>,
    pub is_timeout: bool,
    pub short_reason: String,
}

impl From<FallbackCallError> for PlumeError {
    fn from(value: FallbackCallError) -> Self {
        value.error
    }
}

/// Résume une erreur HTTP de secours en étiquette courte pour la trace en entête.
pub fn short_fallback_reason(status: u16, api_msg: &str) -> String {
    let lower = api_msg.to_lowercase();
    match status {
        401 => "401 clé invalide".to_string(),
        402 => "402 crédits".to_string(),
        403 => "403 refusé".to_string(),
        404 => "404 introuvable".to_string(),
        429 => "429 quota".to_string(),
        503 => "503 surchargé".to_string(),
        504 => "504 timeout".to_string(),
        500 | 502 => format!("{status} serveur"),
        _ if lower.contains("decommissioned") || lower.contains("deprecated") => {
            "déprécié".to_string()
        }
        _ => format!("HTTP {status}"),
    }
}

/// Profil d'échantillonnage adapté à la tâche (Mistral AI / Groq).
/// Note : pour Gemini 3.x / 4, Google recommande officiellement de conserver
/// la température par défaut (1.0 / omise) et de piloter la rigueur via `thinkingLevel`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum DecodingProfile {
    /// Correction stricte / style : déterminisme maximal (`temperature: 0.0`, `top_p: 0.1`).
    Strict,
    /// Reformulation / lexique : fidélité élevée avec légère souplesse (`temperature: 0.2`, `top_p: 0.8`).
    Balanced,
    /// Mot oublié : variété lexicale pour éviter les répétitions (`temperature: 0.85`, `top_p: 0.9`).
    Creative,
}

impl DecodingProfile {
    pub fn temperature(self) -> f64 {
        match self {
            Self::Strict => 0.0,
            Self::Balanced => 0.2,
            Self::Creative => 0.85,
        }
    }

    pub fn top_p(self) -> f64 {
        match self {
            Self::Strict => 0.1,
            Self::Balanced => 0.8,
            Self::Creative => 0.9,
        }
    }
}

/// Indique si un modèle Groq accepte le paramètre `reasoning_effort: "low"`
/// (évite une erreur HTTP 400 sur les modèles non-raisonnants comme `llama-3.3-70b-versatile`).
pub fn supports_groq_reasoning_effort(model: &str) -> bool {
    let m = model.trim().to_ascii_lowercase();
    m.contains("gpt-oss-120b") || m.contains("gpt-oss-20b") || m.contains("qwen3.8")
}

/// Construit le corps JSON compatible OpenAI Chat Completions pour Mistral AI ou Groq.
pub fn build_openai_compatible_body(
    provider: FallbackProvider,
    model: &str,
    full_system: &str,
    user_prompt: &str,
    profile: DecodingProfile,
) -> Value {
    let mut body = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": full_system },
            { "role": "user", "content": user_prompt }
        ],
        "response_format": { "type": "json_object" },
        "temperature": profile.temperature(),
        "top_p": profile.top_p(),
    });
    if provider == FallbackProvider::Groq && supports_groq_reasoning_effort(model) {
        if let Some(obj) = body.as_object_mut() {
            obj.insert("reasoning_effort".to_string(), json!("low"));
        }
    }
    body
}

/// Appelle un endpoint compatible OpenAI Chat Completions (Mistral AI ou Groq) en mode JSON
/// avec délai maximal explicite, paramètres d'échantillonnage stricts et métadonnées d'erreur.
#[allow(clippy::too_many_arguments)]
pub async fn call_openai_compatible_json_detailed(
    http: &Client,
    provider: FallbackProvider,
    api_key: &str,
    model: &str,
    system_instruction: &str,
    response_schema: &Value,
    user_prompt: &str,
    timeout_secs: u64,
    profile: DecodingProfile,
) -> Result<String, FallbackCallError> {
    let schema_json = serde_json::to_string(&normalize_schema_types(response_schema))
        .unwrap_or_else(|_| "{}".to_string());
    let full_system = format!(
        "{system_instruction}\n\n\
Renvoie EXCLUSIVEMENT un objet JSON valide (sans texte ni balise Markdown autour) respectant exactement ce schéma :\n{schema_json}"
    );

    let body = build_openai_compatible_body(provider, model, &full_system, user_prompt, profile);

    let resp = http
        .post(provider.endpoint())
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .header("Authorization", format!("Bearer {}", api_key.trim()))
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            let is_timeout = e.is_timeout();
            let short_reason = if is_timeout {
                format!("timeout ({timeout_secs}s)")
            } else {
                "réseau".to_string()
            };
            let msg = if is_timeout {
                format!(
                    "Délai d’attente dépassé ({timeout_secs} s) vers {} ({model}).",
                    provider.label()
                )
            } else {
                format!(
                    "Connexion impossible vers {} ({model}) : {e}",
                    provider.label()
                )
            };
            FallbackCallError {
                error: PlumeError::Network(msg),
                code: None,
                is_timeout,
                short_reason,
            }
        })?;

    let status = resp.status().as_u16();
    let raw_text = resp.text().await.map_err(|e| {
        let is_timeout = e.is_timeout();
        FallbackCallError {
            error: PlumeError::Network(format!(
                "Lecture de la réponse {} impossible : {e}",
                provider.label()
            )),
            code: Some(status),
            is_timeout,
            short_reason: if is_timeout {
                format!("timeout ({timeout_secs}s)")
            } else {
                "lecture".to_string()
            },
        }
    })?;

    if !(200..300).contains(&status) {
        let api_msg = serde_json::from_str::<ChatEnvelope>(&raw_text)
            .ok()
            .and_then(|e| e.error.map(|err| err.message))
            .unwrap_or_else(|| raw_text.chars().take(240).collect());
        return Err(FallbackCallError {
            error: PlumeError::Api(format_fallback_error(provider, status, &api_msg, model)),
            code: Some(status),
            is_timeout: status == 504,
            short_reason: short_fallback_reason(status, &api_msg),
        });
    }

    let envelope: ChatEnvelope = serde_json::from_str(&raw_text).map_err(|e| FallbackCallError {
        error: PlumeError::InvalidResponse(format!(
            "Enveloppe JSON {} invalide : {e}",
            provider.label()
        )),
        code: Some(status),
        is_timeout: false,
        short_reason: "JSON invalide".to_string(),
    })?;

    envelope
        .choices
        .first()
        .map(|c| c.message.content.clone())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| FallbackCallError {
            error: PlumeError::InvalidResponse(format!("Réponse {} vide.", provider.label())),
            code: Some(status),
            is_timeout: false,
            short_reason: "réponse vide".to_string(),
        })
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
    call_openai_compatible_json_detailed(
        http,
        provider,
        api_key,
        model,
        system_instruction,
        response_schema,
        user_prompt,
        25,
        DecodingProfile::Strict,
    )
    .await
    .map_err(Into::into)
}
