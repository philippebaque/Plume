use std::net::SocketAddr;
use std::path::PathBuf;

use axum::extract::{DefaultBodyLimit, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use plume_core::{
    normalize_provider_chain, process_local_typography, FallbackConfig, ForgottenWordRequest,
    ForgottenWordResponse, GeminiClient, LanguageToolConfig, LexiconRequest, LexiconResponse,
    PlumeError, ProcessRequest, ProcessResponse, ProviderId, ThinkingLevel,
    APP_AUTHOR, APP_RELEASE_DATE, APP_VERSION, DEFAULT_GROQ_MODEL, DEFAULT_LANGUAGETOOL_URL,
    DEFAULT_MISTRAL_MODEL,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tower_http::services::{ServeDir, ServeFile};

const MAX_REQUEST_BYTES: usize = 512 * 1024; // 512 Ko max par requête

#[derive(Clone)]
struct WebState {
    allow_custom_lt_url: bool,
    default_lt_url: String,
}

/// Identifiants et préférences envoyés par le navigateur à chaque requête (BYOK strict :
/// jamais stockés sur le serveur, jamais écrits sur disque, jamais journalisés).
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(default)]
struct WebCredentials {
    gemini_api_key: String,
    model: String,
    thinking_level: ThinkingLevel,
    groq_api_key: String,
    groq_model: String,
    mistral_api_key: String,
    mistral_model: String,
    provider_chain: Vec<ProviderId>,
    #[serde(default = "default_true")]
    languagetool_enabled: bool,
    languagetool_url: String,
    #[serde(default)]
    grammalecte_enabled: bool,
    grammalecte_url: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
struct WebProcessEnvelope {
    #[serde(default)]
    credentials: WebCredentials,
    request: ProcessRequest,
}

#[derive(Debug, Deserialize)]
struct WebLexiconEnvelope {
    #[serde(default)]
    credentials: WebCredentials,
    request: LexiconRequest,
}

#[derive(Debug, Deserialize)]
struct WebForgottenEnvelope {
    #[serde(default)]
    credentials: WebCredentials,
    #[serde(default)]
    request: ForgottenWordRequest,
}

/// Valide l'URL LanguageTool en mode Web afin d'empêcher tout SSRF vers le réseau interne.
fn resolve_languagetool_url(raw: &str, state: &WebState) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(state.default_lt_url.clone());
    }
    if trimmed == DEFAULT_LANGUAGETOOL_URL {
        return Ok(DEFAULT_LANGUAGETOOL_URL.to_string());
    }
    if !state.allow_custom_lt_url {
        return Err(
            "URL LanguageTool personnalisée désactivée sur ce serveur Web (sécurité anti-SSRF). Laissez le champ vide pour utiliser l’API publique gratuite.".to_string(),
        );
    }
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("L’URL LanguageTool doit commencer par https:// ou http://.".to_string());
    }
    Ok(trimmed.to_string())
}

fn build_ephemeral_client(
    creds: &WebCredentials,
    state: &WebState,
) -> Result<GeminiClient, (StatusCode, Json<Value>)> {
    let lt_url = resolve_languagetool_url(&creds.languagetool_url, state)
        .map_err(|msg| (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))))?;

    let model = if creds.model.trim().is_empty() {
        "gemini-3.5-flash-lite".to_string()
    } else {
        creds.model.trim().to_string()
    };
    let mistral_model = if creds.mistral_model.trim().is_empty() {
        DEFAULT_MISTRAL_MODEL.to_string()
    } else {
        creds.mistral_model.trim().to_string()
    };
    let groq_model = if creds.groq_model.trim().is_empty() {
        DEFAULT_GROQ_MODEL.to_string()
    } else {
        creds.groq_model.trim().to_string()
    };

    let client = GeminiClient::new(creds.gemini_api_key.trim().to_string(), model)
        .with_thinking_level(creds.thinking_level)
        .with_provider_chain(normalize_provider_chain(&creds.provider_chain))
        .with_fallback(FallbackConfig {
            mistral_api_key: creds.mistral_api_key.trim().to_string(),
            mistral_model,
            groq_api_key: creds.groq_api_key.trim().to_string(),
            groq_model,
        })
        .with_languagetool(LanguageToolConfig {
            enabled: creds.languagetool_enabled,
            url: lt_url,
            username: String::new(),
            api_key: String::new(),
        })
        .with_grammalecte(plume_core::GrammalecteConfig {
            enabled: state.allow_custom_lt_url && creds.grammalecte_enabled,
            url: creds.grammalecte_url.clone(),
            allow_cli: false,
        });
    Ok(client)
}

fn map_plume_error(err: PlumeError) -> (StatusCode, Json<Value>) {
    let code = match err {
        PlumeError::EmptyInput => StatusCode::BAD_REQUEST,
        PlumeError::MissingApiKey => StatusCode::PRECONDITION_FAILED,
        _ => StatusCode::BAD_GATEWAY,
    };
    (code, Json(json!({ "error": err.to_string() })))
}

async fn health_handler(State(state): State<WebState>) -> Json<Value> {
    Json(json!({
        "ok": true,
        "app": "plume-web",
        "mode": "web",
        "byok": true,
        "version": APP_VERSION,
        "release_date": APP_RELEASE_DATE,
        "author": APP_AUTHOR,
        "allow_custom_lt_url": state.allow_custom_lt_url,
    }))
}

async fn web_process_handler(
    State(state): State<WebState>,
    Json(env): Json<WebProcessEnvelope>,
) -> Result<Json<ProcessResponse>, (StatusCode, Json<Value>)> {
    let client = build_ephemeral_client(&env.credentials, &state)?;
    client
        .process(&env.request)
        .await
        .map(Json)
        .map_err(map_plume_error)
}

async fn web_lexicon_handler(
    State(state): State<WebState>,
    Json(env): Json<WebLexiconEnvelope>,
) -> Result<Json<LexiconResponse>, (StatusCode, Json<Value>)> {
    let client = build_ephemeral_client(&env.credentials, &state)?;
    client
        .lookup_lexicon(&env.request)
        .await
        .map(Json)
        .map_err(map_plume_error)
}

async fn web_forgotten_word_handler(
    State(state): State<WebState>,
    Json(env): Json<WebForgottenEnvelope>,
) -> Result<Json<ForgottenWordResponse>, (StatusCode, Json<Value>)> {
    let client = build_ephemeral_client(&env.credentials, &state)?;
    client
        .generate_forgotten_word(&env.request)
        .await
        .map(Json)
        .map_err(map_plume_error)
}

async fn web_typography_handler(
    Json(req): Json<ProcessRequest>,
) -> Result<Json<ProcessResponse>, (StatusCode, Json<Value>)> {
    if req.text.trim().is_empty() {
        return Err(map_plume_error(PlumeError::EmptyInput));
    }
    Ok(Json(process_local_typography(&req.text, req.markup)))
}

fn build_app(state: WebState, static_dir: PathBuf) -> Router {
    let index_file = static_dir.join("index.html");
    let serve_dir = ServeDir::new(static_dir).fallback(ServeFile::new(index_file));

    Router::new()
        .route("/health", get(health_handler))
        .route("/api/web/process", post(web_process_handler))
        .route("/api/web/lexicon", post(web_lexicon_handler))
        .route("/api/web/forgotten-word", post(web_forgotten_word_handler))
        .route("/api/web/typography", post(web_typography_handler))
        .fallback_service(serve_dir)
        .layer(DefaultBodyLimit::max(MAX_REQUEST_BYTES))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    let host = std::env::var("PLUME_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let port: u16 = std::env::var("PLUME_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8080);

    let static_dir = std::env::var("PLUME_STATIC_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            let docker_path = PathBuf::from("/app/ui");
            if docker_path.exists() {
                docker_path
            } else {
                PathBuf::from("apps/desktop/ui")
            }
        });

    let allow_custom_lt_url = matches!(
        std::env::var("PLUME_ALLOW_CUSTOM_LT_URL")
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase()
            .as_str(),
        "1" | "true" | "yes"
    );

    let default_lt_url = std::env::var("PLUME_DEFAULT_LT_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_default();

    let state = WebState {
        allow_custom_lt_url,
        default_lt_url,
    };

    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .expect("PLUME_HOST / PLUME_PORT invalide");

    println!(
        "Plume Web v{APP_VERSION} (BYOK stateless) écoute sur http://{addr} — UI : {}",
        static_dir.display()
    );
    println!(
        "Sécurité : aucune clé API ni aucun texte n’est enregistré ou journalisé côté serveur."
    );

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Impossible de démarrer le serveur Plume Web");
    axum::serve(listener, build_app(state, static_dir))
        .await
        .expect("Erreur fatale du serveur Plume Web");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_languagetool_url_is_blocked_by_default() {
        let state = WebState {
            allow_custom_lt_url: false,
            default_lt_url: String::new(),
        };
        assert_eq!(resolve_languagetool_url("", &state).unwrap(), "");
        assert_eq!(
            resolve_languagetool_url(DEFAULT_LANGUAGETOOL_URL, &state).unwrap(),
            DEFAULT_LANGUAGETOOL_URL
        );
        assert!(resolve_languagetool_url("http://127.0.0.1:8010/v2/check", &state).is_err());
        assert!(resolve_languagetool_url("http://169.254.169.254/latest/meta-data", &state).is_err());

        let allowed_state = WebState {
            allow_custom_lt_url: true,
            default_lt_url: String::new(),
        };
        assert_eq!(
            resolve_languagetool_url("http://languagetool:8010/v2/check", &allowed_state).unwrap(),
            "http://languagetool:8010/v2/check"
        );
    }

    #[test]
    fn ephemeral_client_never_shares_keys() {
        let state = WebState {
            allow_custom_lt_url: false,
            default_lt_url: String::new(),
        };
        let empty = WebCredentials::default();
        let client_empty = build_ephemeral_client(&empty, &state).unwrap();
        assert!(!client_empty.has_any_api_key());

        let with_key = WebCredentials {
            gemini_api_key: "AIza-user-a".to_string(),
            ..Default::default()
        };
        let client_a = build_ephemeral_client(&with_key, &state).unwrap();
        assert!(client_a.has_any_api_key());
    }
}
