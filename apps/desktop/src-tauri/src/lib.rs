#[cfg(target_os = "macos")]
mod macos_services;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod selection;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod tray;

use std::collections::HashMap;
use std::sync::{Arc, RwLock};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use plume_core::serve_bridge;
use plume_core::{
    app_info, check_for_updates, download_installer_to_downloads, load_config,
    process_local_typography, save_config, AppInfo, FallbackConfig, ForgottenWordRequest,
    ForgottenWordResponse, GeminiClient, LexiconRequest, LexiconResponse, MarkupFormat,
    PlumeConfig, ProcessRequest, ProcessResponse, ProviderId, ProviderOrder, ThinkingLevel,
    UpdateInfo,
};
use serde::Serialize;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri::WindowEvent;
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use tauri_plugin_clipboard_manager::ClipboardExt;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;

struct AppState {
    config: Arc<RwLock<PlumeConfig>>,
    /// Associe chaque raccourci normalisé à l'action cible ("strict" | "style_check" | "reformulate").
    shortcut_modes: Arc<RwLock<HashMap<String, String>>>,
}

#[derive(Serialize)]
struct ConfigSummary {
    provider_chain: Vec<ProviderId>,
    provider_order: ProviderOrder,
    has_api_key: bool,
    api_key_masked: String,
    model: String,
    thinking_level: ThinkingLevel,
    has_mistral_key: bool,
    mistral_key_masked: String,
    mistral_model: String,
    has_groq_key: bool,
    groq_key_masked: String,
    groq_model: String,
    languagetool_enabled: bool,
    languagetool_url: String,
    grammalecte_enabled: bool,
    grammalecte_url: String,
    local_spell_enabled: bool,
    shortcut: String,
    shortcut_style: String,
    shortcut_reformulate: String,
    bridge_port: u16,
    bridge_enabled: bool,
    preserve_markup: bool,
    default_markup: MarkupFormat,
    start_in_tray: bool,
    launch_at_startup: bool,
    auto_check_updates: bool,
}

fn mask_key(key: &str) -> String {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 8 {
        return "••••••••".to_string();
    }
    let start: String = chars[..4].iter().collect();
    let end: String = chars[chars.len() - 4..].iter().collect();
    format!("{start}••••{end}")
}

fn to_summary(cfg: &PlumeConfig, autostart_enabled: bool) -> ConfigSummary {
    ConfigSummary {
        provider_chain: plume_core::normalize_provider_chain(&cfg.provider_chain),
        provider_order: cfg.provider_order,
        has_api_key: !cfg.gemini_api_key.trim().is_empty(),
        api_key_masked: mask_key(&cfg.gemini_api_key),
        model: cfg.model.clone(),
        thinking_level: cfg.thinking_level,
        has_mistral_key: !cfg.mistral_api_key.trim().is_empty(),
        mistral_key_masked: mask_key(&cfg.mistral_api_key),
        mistral_model: cfg.mistral_model.clone(),
        has_groq_key: !cfg.groq_api_key.trim().is_empty(),
        groq_key_masked: mask_key(&cfg.groq_api_key),
        groq_model: cfg.groq_model.clone(),
        languagetool_enabled: cfg.languagetool_enabled,
        languagetool_url: cfg.languagetool_url.clone(),
        grammalecte_enabled: cfg.grammalecte_enabled,
        grammalecte_url: cfg.grammalecte_url.clone(),
        local_spell_enabled: cfg.local_spell_enabled,
        shortcut: cfg.shortcut.clone(),
        shortcut_style: cfg.shortcut_style.clone(),
        shortcut_reformulate: cfg.shortcut_reformulate.clone(),
        bridge_port: cfg.bridge_port,
        bridge_enabled: cfg.bridge_enabled,
        preserve_markup: cfg.preserve_markup,
        default_markup: cfg.default_markup,
        start_in_tray: cfg.start_in_tray,
        launch_at_startup: autostart_enabled,
        auto_check_updates: cfg.auto_check_updates,
    }
}

fn build_client(cfg: &PlumeConfig) -> GeminiClient {
    GeminiClient::new(cfg.gemini_api_key.clone(), cfg.model.clone())
        .with_thinking_level(cfg.thinking_level)
        .with_provider_order(cfg.provider_order)
        .with_provider_chain(cfg.provider_chain.clone())
        .with_fallback(FallbackConfig {
            mistral_api_key: cfg.mistral_api_key.clone(),
            mistral_model: cfg.mistral_model.clone(),
            groq_api_key: cfg.groq_api_key.clone(),
            groq_model: cfg.groq_model.clone(),
        })
        .with_languagetool(plume_core::languagetool::LanguageToolConfig {
            enabled: cfg.languagetool_enabled,
            url: cfg.languagetool_url.clone(),
            username: cfg.languagetool_username.clone(),
            api_key: cfg.languagetool_api_key.clone(),
        })
        .with_grammalecte(plume_core::grammalecte::GrammalecteConfig {
            enabled: cfg.grammalecte_enabled,
            url: cfg.grammalecte_url.clone(),
            allow_cli: true,
        })
        .with_local_spell(cfg.local_spell_enabled)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn register_all_shortcuts(app: &AppHandle, state: &AppState, cfg: &PlumeConfig) {
    let _ = app.global_shortcut().unregister_all();
    let mut map = state.shortcut_modes.write().expect("shortcut map lock");
    map.clear();

    let bindings = [
        (cfg.shortcut.trim(), "strict"),
        (cfg.shortcut_style.trim(), "style_check"),
        (cfg.shortcut_reformulate.trim(), "reformulate"),
    ];

    for (shortcut_str, mode) in bindings {
        if shortcut_str.is_empty() {
            continue;
        }
        match app.global_shortcut().register(shortcut_str) {
            Ok(()) => {
                map.insert(shortcut_str.to_lowercase(), mode.to_string());
            }
            Err(err) => {
                eprintln!("[Plume] Raccourci global non enregistré ({shortcut_str}) : {err}");
            }
        }
    }
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    app_info()
}

#[tauri::command]
fn get_config(app: AppHandle, state: State<'_, AppState>) -> ConfigSummary {
    let cfg = state.config.read().expect("config lock");
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(cfg.launch_at_startup);
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let autostart_enabled = {
        let _ = &app;
        false
    };
    to_summary(&cfg, autostart_enabled)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_chain: Option<Vec<ProviderId>>,
    provider_order: Option<ProviderOrder>,
    new_api_key: Option<String>,
    model: Option<String>,
    thinking_level: Option<ThinkingLevel>,
    new_mistral_key: Option<String>,
    mistral_model: Option<String>,
    new_groq_key: Option<String>,
    groq_model: Option<String>,
    languagetool_enabled: Option<bool>,
    languagetool_url: Option<String>,
    grammalecte_enabled: Option<bool>,
    grammalecte_url: Option<String>,
    local_spell_enabled: Option<bool>,
    shortcut: Option<String>,
    shortcut_style: Option<String>,
    shortcut_reformulate: Option<String>,
    bridge_enabled: Option<bool>,
    bridge_port: Option<u16>,
    preserve_markup: Option<bool>,
    default_markup: Option<MarkupFormat>,
    start_in_tray: Option<bool>,
    launch_at_startup: Option<bool>,
    auto_check_updates: Option<bool>,
) -> Result<ConfigSummary, String> {
    let mut shortcuts_changed = false;
    let updated_cfg = {
        let mut cfg = state.config.write().expect("config lock");
        if let Some(chain) = provider_chain {
            cfg.provider_chain = plume_core::normalize_provider_chain(&chain);
        } else if let Some(order) = provider_order {
            cfg.provider_order = order;
            cfg.provider_chain = order.sequence();
        }
        if let Some(v) = languagetool_enabled {
            cfg.languagetool_enabled = v;
        }
        if let Some(url) = languagetool_url {
            let trimmed = url.trim();
            if trimmed.is_empty()
                || trimmed.starts_with("https://")
                || trimmed.starts_with("http://127.0.0.1")
                || trimmed.starts_with("http://localhost")
            {
                cfg.languagetool_url = trimmed.to_string();
            } else {
                return Err(
                    "URL LanguageTool invalide (HTTPS ou http://127.0.0.1 / localhost requis)."
                        .to_string(),
                );
            }
        }
        if let Some(v) = grammalecte_enabled {
            cfg.grammalecte_enabled = v;
        }
        if let Some(v) = local_spell_enabled {
            cfg.local_spell_enabled = v;
        }
        if let Some(url) = grammalecte_url {
            let trimmed = url.trim();
            if trimmed.is_empty()
                || trimmed.starts_with("https://")
                || trimmed.starts_with("http://127.0.0.1")
                || trimmed.starts_with("http://localhost")
            {
                cfg.grammalecte_url = trimmed.to_string();
            } else {
                return Err(
                    "URL Grammalecte invalide (http://127.0.0.1 / localhost ou HTTPS requis)."
                        .to_string(),
                );
            }
        }
        if let Some(key) = new_api_key {
            if !key.trim().is_empty() {
                cfg.gemini_api_key = key.trim().to_string();
            }
        }
        if let Some(m) = model {
            if !m.trim().is_empty() {
                cfg.model = plume_core::gemini::normalize_model_name(&m);
            }
        }
        if let Some(level) = thinking_level {
            cfg.thinking_level = level;
        }
        if let Some(key) = new_mistral_key {
            if !key.trim().is_empty() {
                cfg.mistral_api_key = key.trim().to_string();
            }
        }
        if let Some(m) = mistral_model {
            let trimmed = m.trim();
            cfg.mistral_model = if trimmed.is_empty() {
                plume_core::DEFAULT_MISTRAL_MODEL.to_string()
            } else {
                trimmed.to_string()
            };
        }
        if let Some(key) = new_groq_key {
            if !key.trim().is_empty() {
                cfg.groq_api_key = key.trim().to_string();
            }
        }
        if let Some(m) = groq_model {
            let trimmed = m.trim();
            cfg.groq_model = if trimmed.is_empty() {
                plume_core::DEFAULT_GROQ_MODEL.to_string()
            } else {
                trimmed.to_string()
            };
        }
        if let Some(s) = shortcut {
            if !s.trim().is_empty() && cfg.shortcut != s.trim() {
                cfg.shortcut = s.trim().to_string();
                shortcuts_changed = true;
            }
        }
        if let Some(s) = shortcut_style {
            if cfg.shortcut_style != s.trim() {
                cfg.shortcut_style = s.trim().to_string();
                shortcuts_changed = true;
            }
        }
        if let Some(s) = shortcut_reformulate {
            if cfg.shortcut_reformulate != s.trim() {
                cfg.shortcut_reformulate = s.trim().to_string();
                shortcuts_changed = true;
            }
        }
        if let Some(v) = bridge_enabled {
            cfg.bridge_enabled = v;
        }
        if let Some(v) = bridge_port {
            cfg.bridge_port = v;
        }
        if let Some(v) = preserve_markup {
            cfg.preserve_markup = v;
        }
        if let Some(v) = default_markup {
            cfg.default_markup = v;
        }
        if let Some(v) = start_in_tray {
            cfg.start_in_tray = v;
        }
        if let Some(v) = auto_check_updates {
            cfg.auto_check_updates = v;
        }
        if let Some(v) = launch_at_startup {
            cfg.launch_at_startup = v;
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                let autolaunch = app.autolaunch();
                let res = if v {
                    autolaunch.enable()
                } else {
                    autolaunch.disable()
                };
                if let Err(err) = res {
                    eprintln!("[Plume] Impossible de modifier le lancement au démarrage : {err}");
                }
            }
        }
        save_config(&cfg).map_err(|e| e.to_string())?;
        cfg.clone()
    };

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if shortcuts_changed {
        register_all_shortcuts(&app, &state, &updated_cfg);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let _ = shortcuts_changed;

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let autostart_enabled = app
        .autolaunch()
        .is_enabled()
        .unwrap_or(updated_cfg.launch_at_startup);
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let autostart_enabled = false;
    Ok(to_summary(&updated_cfg, autostart_enabled))
}

#[tauri::command]
fn set_model(state: State<'_, AppState>, model: String) -> Result<String, String> {
    let normalized = plume_core::gemini::normalize_model_name(&model);
    let mut cfg = state.config.write().expect("config lock");
    cfg.model = normalized.clone();
    save_config(&cfg).map_err(|e| e.to_string())?;
    Ok(normalized)
}

#[tauri::command]
fn take_pending_service() -> Option<serde_json::Value> {
    #[cfg(target_os = "macos")]
    {
        return macos_services::mark_ready_and_take_pending()
            .and_then(|item| serde_json::to_value(item).ok());
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

#[tauri::command]
async fn process_text(
    app: AppHandle,
    state: State<'_, AppState>,
    request: ProcessRequest,
) -> Result<ProcessResponse, String> {
    let cfg = state.config.read().expect("config lock").clone();
    let client = build_client(&cfg);
    let app_handle = app.clone();
    client
        .process_with_trace(&request, move |attempts| {
            let _ = app_handle.emit(
                "plume://provider-trace",
                serde_json::json!({
                    "scope": "main",
                    "attempts": attempts,
                }),
            );
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lookup_lexicon(
    app: AppHandle,
    state: State<'_, AppState>,
    request: LexiconRequest,
) -> Result<LexiconResponse, String> {
    let cfg = state.config.read().expect("config lock").clone();
    let client = build_client(&cfg);
    let app_handle = app.clone();
    client
        .lookup_lexicon_with_trace(&request, move |attempts| {
            let _ = app_handle.emit(
                "plume://provider-trace",
                serde_json::json!({
                    "scope": "lexicon",
                    "attempts": attempts,
                }),
            );
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn generate_forgotten_word(
    app: AppHandle,
    state: State<'_, AppState>,
    request: ForgottenWordRequest,
) -> Result<ForgottenWordResponse, String> {
    let cfg = state.config.read().expect("config lock").clone();
    let client = build_client(&cfg);
    let app_handle = app.clone();
    client
        .generate_forgotten_word_with_trace(&request, move |attempts| {
            let _ = app_handle.emit(
                "plume://provider-trace",
                serde_json::json!({
                    "scope": "forgotten",
                    "attempts": attempts,
                }),
            );
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn check_local_typography(text: String, markup: MarkupFormat) -> ProcessResponse {
    process_local_typography(&text, markup)
}

#[tauri::command]
fn export_config_json(state: State<'_, AppState>) -> Result<String, String> {
    let cfg = state.config.read().expect("config lock");
    serde_json::to_string_pretty(&*cfg).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_config_json(
    app: AppHandle,
    state: State<'_, AppState>,
    json_text: String,
) -> Result<ConfigSummary, String> {
    let mut parsed: PlumeConfig = serde_json::from_str(json_text.trim())
        .map_err(|e| format!("JSON de configuration invalide : {e}"))?;
    parsed.provider_chain = plume_core::normalize_provider_chain(&parsed.provider_chain);
    parsed.model = plume_core::gemini::normalize_model_name(&parsed.model);
    if parsed.mistral_model.trim().is_empty() {
        parsed.mistral_model = plume_core::DEFAULT_MISTRAL_MODEL.to_string();
    }
    if parsed.groq_model.trim().is_empty() {
        parsed.groq_model = plume_core::DEFAULT_GROQ_MODEL.to_string();
    }
    save_config(&parsed).map_err(|e| e.to_string())?;
    {
        let mut cfg = state.config.write().expect("config lock");
        *cfg = parsed.clone();
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    register_all_shortcuts(&app, &state, &parsed);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let autostart_enabled = app
        .autolaunch()
        .is_enabled()
        .unwrap_or(parsed.launch_at_startup);
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let autostart_enabled = {
        let _ = &app;
        false
    };
    Ok(to_summary(&parsed, autostart_enabled))
}

#[tauri::command]
async fn test_grammalecte(url: Option<String>) -> Result<plume_core::GrammalecteTestResult, String> {
    let cfg = plume_core::GrammalecteConfig {
        enabled: true,
        url: url.unwrap_or_default(),
        allow_cli: true,
    };
    Ok(plume_core::grammalecte::test_grammalecte_default(&cfg).await)
}

#[tauri::command]
async fn check_update() -> Result<UpdateInfo, String> {
    check_for_updates().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn download_update_and_quit(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("URL de mise à jour invalide (HTTPS requis).".to_string());
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let lower = url.to_ascii_lowercase();
        let is_binary_asset = [".dmg", ".msi", ".exe", ".deb", ".appimage", ".zip"]
            .iter()
            .any(|ext| lower.ends_with(ext));
        if is_binary_asset {
            let local_path = download_installer_to_downloads(&url)
                .await
                .map_err(|e| e.to_string())?;
            app.opener()
                .open_path(local_path.to_string_lossy().as_ref(), None::<&str>)
                .map_err(|e| format!("Fichier téléchargé mais ouverture impossible : {e}"))?;
            app.exit(0);
            return Ok(());
        }
    }
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| format!("Impossible d'ouvrir le lien de téléchargement : {e}"))?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("URL invalide (HTTPS requis).".to_string());
    }
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| format!("Impossible d'ouvrir le lien : {e}"))
}

#[tauri::command]
async fn replace_selection_with_text(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard()
        .write_text(text)
        .map_err(|e| format!("Échec de copie dans le presse-papiers : {e}"))?;

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        #[cfg(target_os = "macos")]
        let _ = app.hide();

        #[cfg(not(target_os = "macos"))]
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();
        }

        if let Err(err) = selection::simulate_paste().await {
            tray::show_main_window(&app);
            return Err(err);
        }
        return Ok(());
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(())
    }
}

#[tauri::command]
fn read_clipboard_text(app: AppHandle) -> Result<String, String> {
    app.clipboard()
        .read_text()
        .map_err(|e| format!("Impossible de lire le presse-papiers : {e}"))
}

#[tauri::command]
fn write_clipboard_text(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard()
        .write_text(text)
        .map_err(|e| format!("Impossible d'écrire dans le presse-papiers : {e}"))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn handle_global_shortcut(app: AppHandle, mode: String) {
    tauri::async_runtime::spawn(async move {
        let _ = selection::simulate_copy().await;
        let text = app.clipboard().read_text().unwrap_or_default();
        tray::show_main_window(&app);
        let _ = app.emit(
            "plume://captured-selection",
            serde_json::json!({ "text": text, "mode": mode }),
        );
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_config = load_config();
    let shared_config = Arc::new(RwLock::new(initial_config.clone()));
    let shortcut_modes = Arc::new(RwLock::new(HashMap::new()));

    let bridge_config = shared_config.clone();
    let setup_cfg = initial_config.clone();
    let bridge_enabled = initial_config.bridge_enabled;
    let bridge_port = initial_config.bridge_port;
    let auto_check_updates = initial_config.auto_check_updates;

    let mut builder = tauri::Builder::default()
        .manage(AppState {
            config: shared_config,
            shortcut_modes,
        })
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder
            .plugin(tauri_plugin_autostart::init(
                MacosLauncher::LaunchAgent,
                Some(vec!["--hidden"]),
            ))
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, shortcut, event| {
                        if event.state == ShortcutState::Pressed {
                            let key = shortcut.to_string().to_lowercase();
                            let mode = app
                                .state::<AppState>()
                                .shortcut_modes
                                .read()
                                .expect("shortcut map lock")
                                .get(&key)
                                .cloned()
                                .unwrap_or_else(|| "strict".to_string());
                            handle_global_shortcut(app.clone(), mode);
                        }
                    })
                    .build(),
            );
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    let _ = (&setup_cfg, &bridge_config, bridge_enabled, bridge_port);

    builder
        .setup(move |app| {
            // Sur Android/iOS, utilise le répertoire interne privé de l'app (écriture autorisée).
            #[cfg(any(target_os = "android", target_os = "ios"))]
            if let Ok(dir) = app.path().app_config_dir() {
                plume_core::config::set_config_dir(dir);
                let reloaded = load_config();
                *app.state::<AppState>().config.write().expect("config lock") = reloaded;
            }

            // Sur macOS, Plume apparaît dans le Dock tout en restant accessible depuis la barre des menus.
            #[cfg(target_os = "macos")]
            {
                app.set_activation_policy(tauri::ActivationPolicy::Regular);
                macos_services::register(app.handle().clone());
            }

            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                tray::setup_tray(app.handle())?;

                let state = app.state::<AppState>();
                register_all_shortcuts(app.handle(), &state, &setup_cfg);

                // Démarrage discret dans la barre des menus si lancé avec `--hidden`.
                if std::env::args().any(|a| a == "--hidden") {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.hide();
                    }
                }

                if bridge_enabled {
                    let cfg_clone = bridge_config.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(err) = serve_bridge(bridge_port, cfg_clone).await {
                            eprintln!("[Plume] Pont HTTP local arrêté (127.0.0.1:{bridge_port}) : {err}");
                        }
                    });
                }
            }

            if auto_check_updates {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(info) = check_for_updates().await {
                        if info.update_available {
                            let _ = handle.emit("plume://update-available", info);
                        }
                    }
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            // Fermer la fenêtre la masque simplement dans le Dock / la barre des menus.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            get_config,
            update_config,
            set_model,
            take_pending_service,
            process_text,
            lookup_lexicon,
            generate_forgotten_word,
            check_local_typography,
            test_grammalecte,
            export_config_json,
            import_config_json,
            check_update,
            download_update_and_quit,
            open_external_url,
            replace_selection_with_text,
            read_clipboard_text,
            write_clipboard_text
        ])
        .build(tauri::generate_context!())
        .expect("Erreur lors du démarrage de Plume")
        .run(|app_handle, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                tray::show_main_window(app_handle);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app_handle, event);
        });
}
