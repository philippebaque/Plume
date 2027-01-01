use std::time::Duration;

use reqwest::Client;
use serde::Deserialize;

use crate::types::{AppInfo, UpdateInfo};
use crate::PlumeError;

pub const APP_NAME: &str = "Plume";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const APP_RELEASE_DATE: &str = "2026-12-31";
pub const APP_AUTHOR: &str = "Philippe BAQUÉ - philippe@baque.fr";
pub const GITHUB_REPO: &str = "philippebaque/Plume";
pub const GITHUB_REPO_URL: &str = "https://github.com/philippebaque/Plume";
pub const GITHUB_RELEASES_URL: &str = "https://github.com/philippebaque/Plume/releases";

pub fn app_info() -> AppInfo {
    AppInfo {
        name: APP_NAME.to_string(),
        version: APP_VERSION.to_string(),
        release_date: APP_RELEASE_DATE.to_string(),
        author: APP_AUTHOR.to_string(),
        repository_url: GITHUB_REPO_URL.to_string(),
    }
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    published_at: String,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
pub struct GithubAsset {
    pub name: String,
    pub browser_download_url: String,
}

/// Analyse une version sémantique simple (`v0.2.0` -> `(0, 2, 0)`).
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let main_part = cleaned.split(['-', '+']).next()?;
    let mut parts = main_part.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

/// Retourne `true` si `candidate` est strictement plus récente que `current`.
pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    match (parse_semver(current), parse_semver(candidate)) {
        (Some(cur), Some(cand)) => cand > cur,
        _ => false,
    }
}

pub fn pick_asset_for_platform(assets: &[GithubAsset], os: &str) -> Option<String> {
    let preferred_exts: &[&str] = match os {
        "macos" => &[".dmg", ".app.tar.gz", ".zip"],
        "windows" => &[".msi", ".exe", ".zip"],
        "android" => &[".apk", ".zip"],
        _ => &[".deb", ".AppImage", ".zip"],
    };

    for ext in preferred_exts {
        if let Some(asset) = assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(&ext.to_lowercase()))
        {
            return Some(asset.browser_download_url.clone());
        }
    }
    assets.first().map(|a| a.browser_download_url.clone())
}

/// Vérifie sur GitHub Releases si une version plus récente de Plume est disponible.
pub async fn check_for_updates() -> Result<UpdateInfo, PlumeError> {
    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent(format!("Plume/{APP_VERSION} ({GITHUB_REPO_URL})"))
        .build()
        .map_err(|e| PlumeError::Network(e.to_string()))?;

    let api_url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let resp = client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| PlumeError::Network(format!("Impossible de vérifier les mises à jour : {e}")))?;

    if resp.status().as_u16() == 404 {
        return Ok(UpdateInfo {
            current_version: APP_VERSION.to_string(),
            current_date: APP_RELEASE_DATE.to_string(),
            latest_version: Some(APP_VERSION.to_string()),
            release_date: Some(APP_RELEASE_DATE.to_string()),
            release_notes: None,
            download_url: None,
            release_url: GITHUB_RELEASES_URL.to_string(),
            update_available: false,
            message: format!("Vous utilisez la version {APP_VERSION} (aucune publication plus récente détectée sur GitHub)."),
        });
    }

    if !resp.status().is_success() {
        return Err(PlumeError::Network(format!(
            "Réponse GitHub inattendue ({}) lors de la vérification des mises à jour.",
            resp.status()
        )));
    }

    let release: GithubRelease = resp
        .json()
        .await
        .map_err(|e| PlumeError::InvalidResponse(format!("Réponse release GitHub invalide : {e}")))?;

    let latest_clean = release.tag_name.trim_start_matches(['v', 'V']).to_string();
    let release_date = if release.published_at.len() >= 10 {
        Some(release.published_at[..10].to_string())
    } else {
        None
    };
    let update_available = is_newer_version(APP_VERSION, &release.tag_name);
    let download_url = pick_asset_for_platform(&release.assets, std::env::consts::OS)
        .or_else(|| (!release.html_url.is_empty()).then(|| release.html_url.clone()));

    let release_url = if release.html_url.is_empty() {
        GITHUB_RELEASES_URL.to_string()
    } else {
        release.html_url
    };

    let message = if update_available {
        format!("Nouvelle version disponible : v{latest_clean} (vous utilisez v{APP_VERSION}).")
    } else {
        format!("Plume est à jour (v{APP_VERSION}).")
    };

    Ok(UpdateInfo {
        current_version: APP_VERSION.to_string(),
        current_date: APP_RELEASE_DATE.to_string(),
        latest_version: Some(latest_clean),
        release_date,
        release_notes: (!release.body.trim().is_empty()).then(|| release.body),
        download_url,
        release_url,
        update_available,
        message,
    })
}

/// Télécharge l'installeur depuis GitHub Releases dans le dossier Téléchargements et retourne son chemin local.
pub async fn download_installer_to_downloads(url: &str) -> Result<std::path::PathBuf, PlumeError> {
    if !url.starts_with("https://") {
        return Err(PlumeError::Network("URL de mise à jour invalide (HTTPS requis).".to_string()));
    }
    let raw_name = url
        .split('?')
        .next()
        .unwrap_or(url)
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("Plume-update");
    let safe_name: String = raw_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();
    let filename = if safe_name.is_empty() {
        "Plume-update".to_string()
    } else {
        safe_name
    };

    let client = Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent(format!("Plume/{APP_VERSION} ({GITHUB_REPO_URL})"))
        .build()
        .map_err(|e| PlumeError::Network(e.to_string()))?;

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| PlumeError::Network(format!("Échec du téléchargement : {e}")))?;

    if !resp.status().is_success() {
        return Err(PlumeError::Network(format!(
            "Téléchargement impossible (HTTP {})",
            resp.status()
        )));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| PlumeError::Network(format!("Lecture du fichier téléchargé impossible : {e}")))?;

    let dir = dirs::download_dir().unwrap_or_else(std::env::temp_dir);
    std::fs::create_dir_all(&dir).map_err(|e| PlumeError::Config(e.to_string()))?;
    let dest = dir.join(filename);
    std::fs::write(&dest, &bytes).map_err(|e| PlumeError::Config(e.to_string()))?;
    Ok(dest)
}
