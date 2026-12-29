// The hands of a coworker on one window of a Linux desktop, for the desktop app's main process: the twin
// of `native/mac/screen-helper.swift` and of the crate `native/win`, speaking the same JSON lines on stdin
// and stdout. A request `{"id":1,"cmd":"windows"}` gets `{"id":1,"ok":true,...}` or
// `{"id":1,"ok":false,"error":"..."}`, and `{"event":"human"}` comes on its own when the person moves the
// mouse, clicks, scrolls or types while it watches. `{"event":"key"}` tells the app about Ctrl while it
// watches for the double Ctrl of Quick ask.
//
// It speaks X11: an X session, or the X11 apps of a Wayland session through XWayland, which are the only
// windows of other apps a Wayland session lets a program see. Every point is a pixel of the X screen, and a
// window's id is its XID in decimal, as Electron's `getMediaSourceId()` writes it. The events it sends come
// from the XTEST devices of the server, which is how the watch tells the coworker's events from the person's.

#[cfg(target_os = "linux")]
mod apps;
#[cfg(target_os = "linux")]
mod capture;
#[cfg(target_os = "linux")]
mod desktop;
#[cfg(target_os = "linux")]
mod input;
mod keys;
#[cfg(target_os = "linux")]
mod watch;
#[cfg(target_os = "linux")]
mod x;

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("rerun-screen-helper runs on Linux only.");
    std::process::exit(1);
}

#[cfg(target_os = "linux")]
fn main() {
    use std::io::BufRead;

    let parent_pid = std::env::args().nth(1).and_then(|arg| arg.parse::<u32>().ok()).unwrap_or(0);
    watch::start();
    send(&serde_json::json!({ "event": "ready" }));
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let Ok(serde_json::Value::Object(request)) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
        let id = request.get("id").cloned().unwrap_or(serde_json::Value::Null);
        trace(&format!("{} {}", id, request.get("cmd").and_then(|cmd| cmd.as_str()).unwrap_or("")));
        let mut answer = match handle(&request, parent_pid) {
            Ok(serde_json::Value::Object(fields)) => fields,
            Ok(_) => serde_json::Map::new(),
            Err(message) => {
                trace(&format!("{id} failed: {message}"));
                send(&serde_json::json!({ "id": id, "ok": false, "error": message }));
                continue;
            }
        };
        trace(&format!("{id} answered"));
        answer.insert("id".into(), id);
        answer.insert("ok".into(), true.into());
        send(&serde_json::Value::Object(answer));
    }
    // Stdin closed: the app is gone.
    std::process::exit(0);
}

// RERUN_SCREEN_TRACE=1 writes each request and each input the watch takes for the person's on stderr, for a
// run on a machine nobody can watch (the smoke test of the CI).
#[cfg(target_os = "linux")]
pub fn tracing() -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ON.get_or_init(|| std::env::var_os("RERUN_SCREEN_TRACE").is_some())
}

#[cfg(target_os = "linux")]
pub fn trace(what: &str) {
    if tracing() {
        eprintln!("[helper] {what}");
    }
}

#[cfg(target_os = "linux")]
static OUTPUT: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(target_os = "linux")]
pub fn send(message: &serde_json::Value) {
    use std::io::Write;
    let _guard = OUTPUT.lock();
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{message}");
    let _ = out.flush();
}

// A Wayland session, where only the windows of X11 apps are within reach.
#[cfg(target_os = "linux")]
pub fn wayland_session() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some_and(|display| !display.is_empty()) || std::env::var("XDG_SESSION_TYPE").is_ok_and(|kind| kind == "wayland")
}

#[cfg(target_os = "linux")]
fn handle(request: &serde_json::Map<String, serde_json::Value>, parent_pid: u32) -> Result<serde_json::Value, String> {
    use serde_json::json;
    let number = |field: &str| request.get(field).and_then(|value| value.as_f64());
    let text = |field: &str| request.get(field).and_then(|value| value.as_str());
    let point = |cmd: &str| match (number("x"), number("y")) {
        (Some(x), Some(y)) => Ok((x, y)),
        _ => Err(format!("{cmd} needs x and y")),
    };
    match text("cmd").unwrap_or("") {
        "windows" => Ok(json!({ "windows": desktop::list(parent_pid)? })),
        "state" => Ok(json!({ "locked": desktop::locked(), "displayAsleep": desktop::display_asleep(), "accessibility": true, "wayland": wayland_session(), "composited": desktop::composited() })),
        "screens" => Ok(json!({ "screens": [] })),
        "raise" => {
            let window = desktop::find(text("windowId"), number("pid").unwrap_or(0.0) as u32, text("title").unwrap_or(""))?;
            desktop::raise(window)?;
            Ok(json!({}))
        }
        "click" => {
            let (x, y) = point("click")?;
            input::click(x, y, text("button").unwrap_or("left"), request.get("double").and_then(|value| value.as_bool()).unwrap_or(false))?;
            Ok(json!({}))
        }
        "move" => {
            let (x, y) = point("move")?;
            input::move_to(x, y)?;
            Ok(json!({}))
        }
        "drag" => {
            let (x, y) = point("drag")?;
            let (Some(to_x), Some(to_y)) = (number("toX"), number("toY")) else { return Err("drag needs x, y, toX and toY".into()) };
            input::drag((x, y), (to_x, to_y))?;
            Ok(json!({}))
        }
        "scroll" => {
            let (x, y) = point("scroll")?;
            input::scroll(x, y, number("dx").unwrap_or(0.0) as i32, number("dy").unwrap_or(0.0) as i32)?;
            Ok(json!({}))
        }
        "type" => {
            input::type_text(text("text").ok_or("type needs text")?)?;
            Ok(json!({}))
        }
        "key" => {
            input::press_combo(text("combo").ok_or("key needs combo")?)?;
            Ok(json!({}))
        }
        "watch" => {
            watch::set(request.get("on").and_then(|value| value.as_bool()).unwrap_or(false))?;
            Ok(json!({}))
        }
        "keys" => {
            watch::set_keys(request.get("on").and_then(|value| value.as_bool()).unwrap_or(false))?;
            Ok(json!({}))
        }
        "windowAt" => {
            let (x, y) = point("windowAt")?;
            let ignore: Vec<String> = request.get("ignore").and_then(|value| value.as_array()).map(|ids| ids.iter().filter_map(|id| id.as_str().map(String::from)).collect()).unwrap_or_default();
            desktop::window_at(x, y, &ignore)
        }
        "cursor" => {
            let (x, y) = input::cursor()?;
            Ok(json!({ "x": x, "y": y }))
        }
        "capture" => {
            let window = desktop::find(text("windowId"), 0, "")?;
            let (width, height) = capture::to_file(window, text("path").ok_or("capture needs path")?)?;
            Ok(json!({ "width": width, "height": height }))
        }
        _ => Err("Unknown command".into()),
    }
}
