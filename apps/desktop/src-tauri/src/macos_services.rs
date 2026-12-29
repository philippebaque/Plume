use std::ffi::{c_char, CStr};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

extern "C" {
    fn plume_register_macos_services();
}

#[derive(Clone, Serialize)]
pub struct PendingServiceAction {
    pub action: String,
    pub text: String,
}

static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static PENDING_ACTION: OnceLock<Mutex<Option<PendingServiceAction>>> = OnceLock::new();
static FRONTEND_READY: OnceLock<Mutex<bool>> = OnceLock::new();

fn pending_slot() -> &'static Mutex<Option<PendingServiceAction>> {
    PENDING_ACTION.get_or_init(|| Mutex::new(None))
}

fn ready_flag() -> &'static Mutex<bool> {
    FRONTEND_READY.get_or_init(|| Mutex::new(false))
}

pub fn register(app: AppHandle) {
    let _ = APP_HANDLE.set(app);
    unsafe {
        plume_register_macos_services();
    }
}

pub fn mark_ready_and_take_pending() -> Option<PendingServiceAction> {
    if let Ok(mut ready) = ready_flag().lock() {
        *ready = true;
    }
    pending_slot().lock().ok().and_then(|mut g| g.take())
}

fn dispatch_action(action: String, text: String) {
    let Some(app) = APP_HANDLE.get() else {
        return;
    };

    crate::tray::show_main_window(app);

    let is_ready = ready_flag().lock().map(|g| *g).unwrap_or(false);
    if !is_ready {
        if let Ok(mut slot) = pending_slot().lock() {
            *slot = Some(PendingServiceAction { action, text });
        }
        return;
    }

    match action.as_str() {
        "strict" | "style_check" | "reformulate" => {
            let _ = app.emit(
                "plume://captured-selection",
                serde_json::json!({ "text": text, "mode": action }),
            );
        }
        "dictionary" | "conjugation" | "synonyms" | "antonyms" | "etymology" => {
            let _ = app.emit(
                "plume://lexicon-action",
                serde_json::json!({ "word": text, "kind": action }),
            );
        }
        _ => {}
    }
}

#[no_mangle]
pub extern "C" fn plume_macos_service_callback(action: *const c_char, text: *const c_char) {
    if action.is_null() || text.is_null() {
        return;
    }
    let (action_str, text_str) = unsafe {
        let a = CStr::from_ptr(action).to_string_lossy().into_owned();
        let t = CStr::from_ptr(text).to_string_lossy().into_owned();
        (a, t)
    };
    if text_str.trim().is_empty() {
        return;
    }
    dispatch_action(action_str, text_str);
}
