use std::net::SocketAddr;
use std::sync::{Arc, RwLock};

use axum::extract::State;
use axum::http::{HeaderValue, Method, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::gemini::GeminiClient;
use crate::process_local_typography;
use crate::types::{PlumeConfig, ProcessRequest};

/// État partagé par le pont HTTP local destiné à l'extension Chrome.
#[derive(Clone)]
pub struct BridgeState {
    pub config: Arc<RwLock<PlumeConfig>>,
}

/// Construit le routeur `axum` local (boucle locale 127.0.0.1 uniquement).
pub fn build_router(state: BridgeState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
            let s = origin.to_str().unwrap_or("");
            s.starts_with("chrome-extension://")
                || s.starts_with("http://localhost")
                || s.starts_with("http://127.0.0.1")
        }))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([axum::http::header::CONTENT_TYPE]);

    Router::new()
        .route("/health", get(health_handler))
        .route("/api/process", post(process_handler))
        .route("/api/typography", post(typography_handler))
        .route("/api/lexicon", post(lexicon_handler))
        .route("/api/forgotten-word", post(forgotten_word_handler))
        .layer(cors)
        .with_state(state)
}

async fn health_handler(State(state): State<BridgeState>) -> Json<Value> {
    let cfg = state.config.read().expect("config lock").clone();
    Json(json!({
        "ok": true,
        "app": "plume",
        "version": crate::APP_VERSION,
        "release_date": crate::APP_RELEASE_DATE,
        "author": crate::APP_AUTHOR,
        "model": cfg.model,
        "provider_order": cfg.provider_order,
        "provider_chain": cfg.provider_chain,
        "languagetool_enabled": cfg.languagetool_enabled,
        "grammalecte_enabled": cfg.grammalecte_enabled,
        "thinking_level": cfg.thinking_level,
        "has_api_key": !cfg.gemini_api_key.trim().is_empty(),
        "has_mistral_key": !cfg.mistral_api_key.trim().is_empty(),
        "has_groq_key": !cfg.groq_api_key.trim().is_empty(),
    }))
}

fn build_client(cfg: &PlumeConfig) -> GeminiClient {
    GeminiClient::new(cfg.gemini_api_key.clone(), cfg.model.clone())
        .with_thinking_level(cfg.thinking_level)
        .with_provider_order(cfg.provider_order)
        .with_provider_chain(cfg.provider_chain.clone())
        .with_fallback(crate::fallback::FallbackConfig {
            mistral_api_key: cfg.mistral_api_key.clone(),
            mistral_model: cfg.mistral_model.clone(),
            groq_api_key: cfg.groq_api_key.clone(),
            groq_model: cfg.groq_model.clone(),
        })
        .with_languagetool(crate::languagetool::LanguageToolConfig {
            enabled: cfg.languagetool_enabled,
            url: cfg.languagetool_url.clone(),
            username: cfg.languagetool_username.clone(),
            api_key: cfg.languagetool_api_key.clone(),
        })
        .with_grammalecte(crate::grammalecte::GrammalecteConfig {
            enabled: cfg.grammalecte_enabled,
            url: cfg.grammalecte_url.clone(),
            allow_cli: true,
        })
}

async fn process_handler(
    State(state): State<BridgeState>,
    Json(req): Json<ProcessRequest>,
) -> Result<Json<crate::types::ProcessResponse>, (StatusCode, Json<Value>)> {
    let cfg = state.config.read().expect("config lock").clone();
    let client = build_client(&cfg);
    client.process(&req).await.map(Json).map_err(|err| {
        let code = match err {
            crate::PlumeError::EmptyInput => StatusCode::BAD_REQUEST,
            crate::PlumeError::MissingApiKey => StatusCode::PRECONDITION_FAILED,
            _ => StatusCode::BAD_GATEWAY,
        };
        (code, Json(json!({ "error": err.to_string() })))
    })
}

async fn lexicon_handler(
    State(state): State<BridgeState>,
    Json(req): Json<crate::lexicon::LexiconRequest>,
) -> Result<Json<crate::lexicon::LexiconResponse>, (StatusCode, Json<Value>)> {
    let cfg = state.config.read().expect("config lock").clone();
    let client = build_client(&cfg);
    client.lookup_lexicon(&req).await.map(Json).map_err(|err| {
        let code = match err {
            crate::PlumeError::EmptyInput => StatusCode::BAD_REQUEST,
            crate::PlumeError::MissingApiKey => StatusCode::PRECONDITION_FAILED,
            _ => StatusCode::BAD_GATEWAY,
        };
        (code, Json(json!({ "error": err.to_string() })))
    })
}

async fn forgotten_word_handler(
    State(state): State<BridgeState>,
    Json(req): Json<crate::lexicon::ForgottenWordRequest>,
) -> Result<Json<crate::lexicon::ForgottenWordResponse>, (StatusCode, Json<Value>)> {
    let cfg = state.config.read().expect("config lock").clone();
    let client = build_client(&cfg);
    client
        .generate_forgotten_word(&req)
        .await
        .map(Json)
        .map_err(|err| {
            let code = match err {
                crate::PlumeError::EmptyInput => StatusCode::BAD_REQUEST,
                crate::PlumeError::MissingApiKey => StatusCode::PRECONDITION_FAILED,
                _ => StatusCode::BAD_GATEWAY,
            };
            (code, Json(json!({ "error": err.to_string() })))
        })
}

async fn typography_handler(
    Json(req): Json<ProcessRequest>,
) -> Result<Json<crate::types::ProcessResponse>, (StatusCode, Json<Value>)> {
    if req.text.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": crate::PlumeError::EmptyInput.to_string() })),
        ));
    }
    Ok(Json(process_local_typography(&req.text, req.markup)))
}

/// Démarre le pont HTTP local sur `127.0.0.1:<port>`.
pub async fn serve_bridge(
    port: u16,
    config: Arc<RwLock<PlumeConfig>>,
) -> Result<(), std::io::Error> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    let app = build_router(BridgeState { config });
    axum::serve(listener, app).await
}
