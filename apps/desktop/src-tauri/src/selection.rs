use std::time::Duration;

/// Simule la copie du texte sélectionné (`Cmd+C` sur macOS, `Ctrl+C` sur Windows/Linux).
/// Retourne `Ok(())` si la commande a été émise.
pub async fn simulate_copy() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let status = tokio::process::Command::new("osascript")
            .args([
                "-e",
                "tell application \"System Events\" to keystroke \"c\" using {command down}",
            ])
            .status()
            .await
            .map_err(|e| format!("Impossible de lancer osascript : {e}"))?;
        if !status.success() {
            return Err(
                "Autorisez Plume dans Réglages Système → Confidentialité et sécurité → Accessibilité."
                    .to_string(),
            );
        }
    }

    #[cfg(target_os = "windows")]
    {
        send_ctrl_key(b'C')?;
    }

    #[cfg(target_os = "linux")]
    {
        let _ = tokio::process::Command::new("xdotool")
            .args(["key", "--clearmodifiers", "ctrl+c"])
            .status()
            .await;
    }

    // Laisse le temps à l'application cible de placer la sélection dans le presse-papiers.
    tokio::time::sleep(Duration::from_millis(180)).await;
    Ok(())
}

/// Simule le collage (`Cmd+V` sur macOS, `Ctrl+V` sur Windows/Linux) après masquage de Plume.
pub async fn simulate_paste() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let delay_ms = 260;
    #[cfg(not(target_os = "macos"))]
    let delay_ms = 160;
    tokio::time::sleep(Duration::from_millis(delay_ms)).await;

    #[cfg(target_os = "macos")]
    {
        let status = tokio::process::Command::new("osascript")
            .args([
                "-e",
                "tell application \"System Events\" to keystroke \"v\" using {command down}",
            ])
            .status()
            .await
            .map_err(|e| format!("Impossible de lancer osascript : {e}"))?;
        if !status.success() {
            return Err(
                "Le texte corrigé est copié dans le presse-papiers. Pour le collage automatique, autorisez Plume dans Réglages Système → Confidentialité et sécurité → Accessibilité (et Automatisation → System Events), ou collez avec Cmd+V."
                    .to_string(),
            );
        }
    }

    #[cfg(target_os = "windows")]
    {
        send_ctrl_key(b'V')?;
    }

    #[cfg(target_os = "linux")]
    {
        let _ = tokio::process::Command::new("xdotool")
            .args(["key", "--clearmodifiers", "ctrl+v"])
            .status()
            .await;
    }

    Ok(())
}

#[cfg(target_os = "windows")]
fn send_ctrl_key(vk_letter: u8) -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL,
    };

    let make_input = |vk: u16, flags: u32| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };

    let inputs = [
        make_input(VK_CONTROL, 0),
        make_input(vk_letter as u16, 0),
        make_input(vk_letter as u16, KEYEVENTF_KEYUP),
        make_input(VK_CONTROL, KEYEVENTF_KEYUP),
    ];

    let sent = unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_ptr(),
            std::mem::size_of::<INPUT>() as i32,
        )
    };
    if sent != inputs.len() as u32 {
        Err("Échec de l'envoi du raccourci clavier Windows (SendInput).".to_string())
    } else {
        Ok(())
    }
}
