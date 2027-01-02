use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

pub const MENU_OPEN: &str = "open";
pub const MENU_STRICT: &str = "strict";
pub const MENU_STYLE: &str = "style_check";
pub const MENU_REFORMULATE: &str = "reformulate";
pub const MENU_SETTINGS: &str = "settings";
pub const MENU_HELP: &str = "help";
pub const MENU_CHECK_UPDATES: &str = "check_updates";
pub const MENU_QUIT: &str = "quit";

pub fn show_main_window(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.show();

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, MENU_OPEN, "Ouvrir Plume", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let strict = MenuItem::with_id(
        app,
        MENU_STRICT,
        "Correction stricte (presse-papiers)",
        true,
        None::<&str>,
    )?;
    let style = MenuItem::with_id(
        app,
        MENU_STYLE,
        "Vérifier le style / lourdeurs",
        true,
        None::<&str>,
    )?;
    let reformulate = MenuItem::with_id(
        app,
        MENU_REFORMULATE,
        "Reformuler (6 tons)",
        true,
        None::<&str>,
    )?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let settings = MenuItem::with_id(app, MENU_SETTINGS, "Réglages…", true, None::<&str>)?;
    let updates = MenuItem::with_id(
        app,
        MENU_CHECK_UPDATES,
        "Vérifier les mises à jour…",
        true,
        None::<&str>,
    )?;
    let help = MenuItem::with_id(app, MENU_HELP, "Aide & À propos", true, None::<&str>)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, "Quitter Plume", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open,
            &sep1,
            &strict,
            &style,
            &reformulate,
            &sep2,
            &settings,
            &updates,
            &help,
            &sep3,
            &quit,
        ],
    )?;

    #[cfg(target_os = "macos")]
    let (icon_bytes, is_template) = (
        include_bytes!("../icons/tray-template@2x.png").as_slice(),
        true,
    );

    #[cfg(not(target_os = "macos"))]
    let (icon_bytes, is_template) = (
        include_bytes!("../icons/tray-icon.png").as_slice(),
        false,
    );

    let icon = Image::from_bytes(icon_bytes)?;
    let tooltip = format!("Plume v{} — Philippe BAQUÉ", plume_core::APP_VERSION);

    TrayIconBuilder::with_id("plume-tray")
        .icon(icon)
        .icon_as_template(is_template)
        .tooltip(&tooltip)
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => show_main_window(app),
            MENU_STRICT => {
                show_main_window(app);
                let _ = app.emit("plume://quick-action", "strict");
            }
            MENU_STYLE => {
                show_main_window(app);
                let _ = app.emit("plume://quick-action", "style_check");
            }
            MENU_REFORMULATE => {
                show_main_window(app);
                let _ = app.emit("plume://quick-action", "reformulate");
            }
            MENU_SETTINGS => {
                show_main_window(app);
                let _ = app.emit("plume://open-settings", true);
            }
            MENU_CHECK_UPDATES => {
                show_main_window(app);
                let _ = app.emit("plume://check-updates", true);
            }
            MENU_HELP => {
                show_main_window(app);
                let _ = app.emit("plume://open-help", true);
            }
            MENU_QUIT => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    show_main_window(tray.app_handle());
                }
            }
        })
        .build(app)?;

    Ok(())
}
