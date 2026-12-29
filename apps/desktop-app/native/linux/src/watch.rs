use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use x11rb::connection::Connection;
use x11rb::protocol::xinput::{ConnectionExt as _, DeviceType, EventMask as XiEventMask, XIEventMask};
use x11rb::protocol::xproto::ConnectionExt as _;
use x11rb::protocol::Event;

use crate::keys::{Keymap, ALT_L, ALT_R, CONTROL_L, CONTROL_R, ISO_LEVEL3_SHIFT, META_L, META_R, SHIFT_L, SHIFT_R, SUPER_L, SUPER_R};
use crate::send;
use crate::x::{fail, open, X};

// The person's own input, from the raw events of XInput 2 on a connection of its own, read on a thread
// that waits for them. The coworker's events come from the XTEST devices of the server, left out: so is the
// input of any other program that injects through XTEST (a remote desktop), the one gap of this watch.

// One "human" event at most this often: the app only needs the first.
const HUMAN_EVERY_MS: u64 = 250;
const ALL_MASTER_DEVICES: u16 = 1;

static WATCH: AtomicBool = AtomicBool::new(false);
static KEYS: AtomicBool = AtomicBool::new(false);
static LAST_HUMAN: AtomicU64 = AtomicU64::new(0);

struct Watcher {
    x: X,
    xtest: Mutex<HashSet<u16>>,
    control: HashSet<u8>,
    other_modifiers: HashSet<u8>,
}

static WATCHER: OnceLock<Result<Watcher, String>> = OnceLock::new();

// Ctrl tapped twice opens Quick ask from any app. Only what the app's detector needs leaves the helper:
// Ctrl going down or up, and `other` once for whatever else was pressed in between, never which key. The
// same kind twice in a row is sent once (a held Ctrl repeats its keydown).
const KEY_DOWN: u8 = 1;
const KEY_UP: u8 = 2;
const KEY_OTHER: u8 = 3;
static LAST_KEY: AtomicU8 = AtomicU8::new(0);
static HELD: Mutex<Option<HashSet<u8>>> = Mutex::new(None);

fn send_key(kind: u8) {
    if LAST_KEY.swap(kind, Ordering::Relaxed) == kind {
        return;
    }
    let name = match kind {
        KEY_DOWN => "down",
        KEY_UP => "up",
        _ => "other",
    };
    send(&serde_json::json!({ "event": "key", "kind": name }));
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|elapsed| elapsed.as_millis() as u64).unwrap_or(0)
}

fn human(kind: &str) {
    let now = now_ms();
    if now.saturating_sub(LAST_HUMAN.load(Ordering::Relaxed)) < HUMAN_EVERY_MS {
        return;
    }
    LAST_HUMAN.store(now, Ordering::Relaxed);
    send(&serde_json::json!({ "event": "human", "kind": kind }));
}

fn xtest_devices(x: &X) -> HashSet<u16> {
    let Ok(reply) = x.conn.xinput_xi_query_device(0u16).map_err(fail).and_then(|cookie| cookie.reply().map_err(fail)) else { return HashSet::new() };
    reply
        .infos
        .iter()
        .filter(|device| matches!(device.type_, DeviceType::SLAVE_POINTER | DeviceType::SLAVE_KEYBOARD) && String::from_utf8_lossy(&device.name).contains("XTEST"))
        .map(|device| device.deviceid)
        .collect()
}

fn keycodes(keymap: &Keymap, keysyms: &[u32]) -> HashSet<u8> {
    keysyms.iter().flat_map(|keysym| keymap.keycodes_of(*keysym)).collect()
}

fn connect() -> Result<Watcher, String> {
    let x = open()?;
    x.conn.xinput_xi_query_version(2, 2).map_err(fail)?.reply().map_err(|_| "The X server has no XInput 2: Rerun cannot see when the person takes the mouse back.".to_string())?;
    let setup = x.conn.setup();
    let (min, max) = (setup.min_keycode, setup.max_keycode);
    let mapping = x.conn.get_keyboard_mapping(min, max - min + 1).map_err(fail)?.reply().map_err(fail)?;
    let keymap = Keymap { min, per: usize::from(mapping.keysyms_per_keycode), syms: mapping.keysyms };
    let control = keycodes(&keymap, &[CONTROL_L, CONTROL_R]);
    let other_modifiers = keycodes(&keymap, &[SHIFT_L, SHIFT_R, ALT_L, ALT_R, META_L, META_R, SUPER_L, SUPER_R, ISO_LEVEL3_SHIFT]);
    // Devices come and go (a mouse plugged in): the XTEST ones are read again when they do.
    x.conn.xinput_xi_select_events(x.root, &[XiEventMask { deviceid: 0, mask: vec![XIEventMask::HIERARCHY] }]).map_err(fail)?;
    x.conn.flush().map_err(fail)?;
    let xtest = Mutex::new(xtest_devices(&x));
    Ok(Watcher { x, xtest, control, other_modifiers })
}

fn on_key(watcher: &Watcher, keycode: u8, pressed: bool) {
    let mut held = HELD.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let held = held.get_or_insert_with(HashSet::new);
    if pressed {
        held.insert(keycode);
    } else {
        held.remove(&keycode);
    }
    if !watcher.control.contains(&keycode) {
        if pressed {
            send_key(KEY_OTHER);
        }
    } else if !pressed {
        send_key(KEY_UP);
    } else if held.iter().any(|key| watcher.other_modifiers.contains(key)) {
        send_key(KEY_OTHER);
    } else {
        send_key(KEY_DOWN);
    }
}

fn listen(watcher: &'static Watcher) {
    loop {
        let Ok(event) = watcher.x.conn.wait_for_event() else { return };
        let ours = |source: u16| watcher.xtest.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).contains(&source);
        match event {
            Event::XinputHierarchy(_) => *watcher.xtest.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = xtest_devices(&watcher.x),
            Event::XinputRawMotion(event) if !ours(event.sourceid) => mouse(event.sourceid),
            Event::XinputRawButtonPress(event) if !ours(event.sourceid) => mouse(event.sourceid),
            Event::XinputRawKeyPress(event) if !ours(event.sourceid) => {
                if WATCH.load(Ordering::Relaxed) {
                    if crate::tracing() {
                        crate::trace(&format!("human keyboard: keycode {} from device {}", event.detail, event.sourceid));
                    }
                    human("keyboard");
                }
                if KEYS.load(Ordering::Relaxed) {
                    on_key(watcher, event.detail as u8, true);
                }
            }
            Event::XinputRawKeyRelease(event) if !ours(event.sourceid) && KEYS.load(Ordering::Relaxed) => on_key(watcher, event.detail as u8, false),
            _ => {}
        }
    }
}

fn mouse(source: u16) {
    if !WATCH.load(Ordering::Relaxed) {
        return;
    }
    if crate::tracing() {
        crate::trace(&format!("human mouse: from device {source}"));
    }
    human("mouse");
}

fn watcher() -> Result<&'static Watcher, String> {
    WATCHER.get_or_init(connect).as_ref().map_err(Clone::clone)
}

// Opened at start, so the first session waits for nothing. Without an X display, `watch` answers why.
pub fn start() {
    if let Ok(watcher) = watcher() {
        std::thread::spawn(move || listen(watcher));
    }
}

// Raw events of the master devices carry the device they came from: only the ones asked for are selected.
fn select() -> Result<(), String> {
    let watcher = watcher()?;
    let mut mask = XIEventMask::from(0u32);
    if WATCH.load(Ordering::Relaxed) {
        mask = mask | XIEventMask::RAW_MOTION | XIEventMask::RAW_BUTTON_PRESS | XIEventMask::RAW_KEY_PRESS;
    }
    if KEYS.load(Ordering::Relaxed) {
        mask = mask | XIEventMask::RAW_KEY_PRESS | XIEventMask::RAW_KEY_RELEASE;
    }
    watcher.x.conn.xinput_xi_select_events(watcher.x.root, &[XiEventMask { deviceid: ALL_MASTER_DEVICES, mask: vec![mask] }]).map_err(fail)?;
    watcher.x.conn.flush().map_err(fail)?;
    watcher.x.sync()
}

pub fn set(on: bool) -> Result<(), String> {
    WATCH.store(on, Ordering::Relaxed);
    select()
}

pub fn set_keys(on: bool) -> Result<(), String> {
    LAST_KEY.store(0, Ordering::Relaxed);
    KEYS.store(on, Ordering::Relaxed);
    select()
}
