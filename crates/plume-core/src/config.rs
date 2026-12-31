use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;

use crate::types::PlumeConfig;
use crate::PlumeError;

static CONFIG_DIR_OVERRIDE: OnceLock<PathBuf> = OnceLock::new();

/// Définit explicitement le dossier de configuration (utile sur Android/iOS où `dirs::config_dir()` est absent).
pub fn set_config_dir(dir: PathBuf) {
    let _ = CONFIG_DIR_OVERRIDE.set(dir);
}

/// Retourne le chemin du fichier de configuration Plume.
pub fn config_path() -> PathBuf {
    if let Some(dir) = CONFIG_DIR_OVERRIDE.get() {
        return dir.join("config.json");
    }
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("plume").join("config.json")
}

/// Charge la configuration depuis le disque (ou retourne les valeurs par défaut).
pub fn load_config() -> PlumeConfig {
    let path = config_path();
    let mut cfg: PlumeConfig = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    if cfg.gemini_api_key.trim().is_empty() {
        if let Ok(env_key) = std::env::var("GEMINI_API_KEY") {
            cfg.gemini_api_key = env_key;
        }
    }
    if cfg.mistral_api_key.trim().is_empty() {
        if let Ok(env_key) = std::env::var("MISTRAL_API_KEY") {
            cfg.mistral_api_key = env_key;
        }
    }
    if cfg.groq_api_key.trim().is_empty() {
        if let Ok(env_key) = std::env::var("GROQ_API_KEY") {
            cfg.groq_api_key = env_key;
        }
    }
    if cfg.mistral_model.trim().is_empty() {
        cfg.mistral_model = crate::types::default_mistral_model();
    }
    if cfg.groq_model.trim().is_empty() {
        cfg.groq_model = crate::types::default_groq_model();
    }
    cfg.provider_chain = crate::types::normalize_provider_chain(&cfg.provider_chain);
    cfg.model = crate::gemini::normalize_model_name(&cfg.model);
    cfg
}

/// Enregistre la configuration sur le disque avec des permissions restrictives sous Unix.
pub fn save_config(cfg: &PlumeConfig) -> Result<PathBuf, PlumeError> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| PlumeError::Config(e.to_string()))?;
    }
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| PlumeError::Config(e.to_string()))?;
    fs::write(&path, json).map_err(|e| PlumeError::Config(e.to_string()))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }

    Ok(path)
}
