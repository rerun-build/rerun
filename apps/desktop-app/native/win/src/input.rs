use std::thread::sleep;
use std::time::Duration;

use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, VkKeyScanW, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
    MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY, VK_BACK, VK_CONTROL, VK_DELETE, VK_DOWN, VK_END, VK_ESCAPE, VK_F1, VK_HOME, VK_INSERT, VK_LEFT, VK_LWIN,
    VK_MENU, VK_NEXT, VK_PRIOR, VK_RETURN, VK_RIGHT, VK_SHIFT, VK_SPACE, VK_TAB, VK_UP,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, WHEEL_DELTA};

// "RERU", in the extra info of every event this helper sends. 32 bits: the mouse hook sees only the
// low half of an event's extra info.
pub const TAG: usize = 0x5245_5255;

fn send(inputs: &[INPUT]) {
    unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
}

fn mouse_input(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, data: i32) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: TAG } } }
}

fn key_input(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: TAG } } }
}

// A point of the virtual screen as SendInput's absolute coordinates, 0 to 65535 across every display.
fn absolute(x: f64, y: f64) -> (i32, i32) {
    let (left, top, width, height) = unsafe { (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN)) };
    let scale = |value: f64, origin: i32, size: i32| (((value - origin as f64) * 65535.0) / (size.max(2) - 1) as f64).round() as i32;
    (scale(x, left, width), scale(y, top, height))
}

fn pointer(flags: MOUSE_EVENT_FLAGS, x: f64, y: f64, data: i32) -> INPUT {
    let (dx, dy) = absolute(x, y);
    mouse_input(flags | MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, dx, dy, data)
}

pub fn move_to(x: f64, y: f64) {
    send(&[pointer(0, x, y, 0)]);
}

pub fn click(x: f64, y: f64, button: &str, double: bool) {
    let (down, up) = match button {
        "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
        "middle" => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
        _ => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
    };
    move_to(x, y);
    sleep(Duration::from_millis(30));
    send(&[pointer(down, x, y, 0), pointer(up, x, y, 0)]);
    if double {
        sleep(Duration::from_millis(60));
        send(&[pointer(down, x, y, 0), pointer(up, x, y, 0)]);
    }
}

pub fn drag(from: (f64, f64), to: (f64, f64)) {
    move_to(from.0, from.1);
    sleep(Duration::from_millis(30));
    send(&[pointer(MOUSEEVENTF_LEFTDOWN, from.0, from.1, 0)]);
    let steps = 12;
    for step in 1..=steps {
        let t = step as f64 / steps as f64;
        move_to(from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t);
        sleep(Duration::from_millis(12));
    }
    send(&[pointer(MOUSEEVENTF_LEFTUP, to.0, to.1, 0)]);
}

// Lines, signed as on the Mac: dy > 0 scrolls up, dx > 0 scrolls left.
pub fn scroll(x: f64, y: f64, dx: i32, dy: i32) {
    move_to(x, y);
    sleep(Duration::from_millis(20));
    let notch = WHEEL_DELTA as i32;
    if dy != 0 {
        send(&[mouse_input(MOUSEEVENTF_WHEEL, 0, 0, dy * notch)]);
    }
    if dx != 0 {
        send(&[mouse_input(MOUSEEVENTF_HWHEEL, 0, 0, -dx * notch)]);
    }
}

pub fn cursor() -> (i32, i32) {
    let mut point = POINT { x: 0, y: 0 };
    unsafe { GetCursorPos(&mut point) };
    (point.x, point.y)
}

fn extended(vk: VIRTUAL_KEY) -> bool {
    [VK_LEFT, VK_RIGHT, VK_UP, VK_DOWN, VK_HOME, VK_END, VK_PRIOR, VK_NEXT, VK_INSERT, VK_DELETE, VK_LWIN].contains(&vk)
}

fn key_event(vk: VIRTUAL_KEY, up: bool) -> INPUT {
    let scan = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) } as u16;
    let mut flags = if up { KEYEVENTF_KEYUP } else { 0 };
    if extended(vk) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    key_input(vk, scan, flags)
}

pub fn tap(vk: VIRTUAL_KEY) {
    send(&[key_event(vk, false), key_event(vk, true)]);
}

// Text as characters, whatever the keyboard layout. A line break and a tab are their keys: some
// fields take a typed "\n" for nothing.
pub fn type_text(text: &str) {
    let mut sent = 0;
    for character in text.chars() {
        match character {
            '\r' => continue,
            '\n' => tap(VK_RETURN),
            '\t' => tap(VK_TAB),
            _ => {
                let mut units = [0u16; 2];
                let mut inputs = Vec::new();
                for unit in character.encode_utf16(&mut units).iter() {
                    inputs.push(key_input(0, *unit, KEYEVENTF_UNICODE));
                    inputs.push(key_input(0, *unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
                }
                send(&inputs);
            }
        }
        sent += 1;
        if sent % 16 == 0 {
            sleep(Duration::from_millis(8));
        }
    }
}

fn named_key(name: &str) -> Option<VIRTUAL_KEY> {
    let vk = match name {
        "return" | "enter" => VK_RETURN,
        "tab" => VK_TAB,
        "space" => VK_SPACE,
        "backspace" => VK_BACK,
        "delete" | "del" | "forwarddelete" => VK_DELETE,
        "insert" => VK_INSERT,
        "escape" | "esc" => VK_ESCAPE,
        "left" | "arrowleft" => VK_LEFT,
        "right" | "arrowright" => VK_RIGHT,
        "up" | "arrowup" => VK_UP,
        "down" | "arrowdown" => VK_DOWN,
        "home" => VK_HOME,
        "end" => VK_END,
        "pageup" | "page_up" => VK_PRIOR,
        "pagedown" | "page_down" => VK_NEXT,
        _ => {
            if let Some(number) = name.strip_prefix('f').and_then(|rest| rest.parse::<u16>().ok()).filter(|number| (1..=12).contains(number)) {
                return Some(VK_F1 + number - 1);
            }
            let mut characters = name.chars();
            let (Some(character), None) = (characters.next(), characters.next()) else { return None };
            if character.is_ascii_alphanumeric() {
                return Some(character.to_ascii_uppercase() as u16);
            }
            // Punctuation, where the person's layout puts it.
            let mut units = [0u16; 2];
            if character.encode_utf16(&mut units).len() != 1 {
                return None;
            }
            let scan = unsafe { VkKeyScanW(units[0]) };
            if scan == -1 {
                return None;
            }
            return Some((scan as u16) & 0xff);
        }
    };
    Some(vk)
}

pub fn press_combo(combo: &str) -> Result<(), String> {
    let mut modifiers: Vec<VIRTUAL_KEY> = Vec::new();
    let mut key: Option<VIRTUAL_KEY> = None;
    for part in combo.split('+').map(|part| part.trim().to_lowercase()).filter(|part| !part.is_empty()) {
        let modifier = match part.as_str() {
            "ctrl" | "control" => Some(VK_CONTROL),
            "alt" | "option" | "opt" => Some(VK_MENU),
            "shift" => Some(VK_SHIFT),
            "win" | "cmd" | "command" | "super" | "meta" => Some(VK_LWIN),
            _ => None,
        };
        if let Some(modifier) = modifier {
            if !modifiers.contains(&modifier) {
                modifiers.push(modifier);
            }
            continue;
        }
        if key.is_some() {
            return Err(format!("\"{combo}\" names two keys: press one key at a time, with its modifiers (\"ctrl+shift+t\")."));
        }
        key = Some(named_key(&part).ok_or_else(|| format!("\"{part}\" is not a key. Name keys like \"Return\", \"Escape\", \"ctrl+a\" or \"shift+Tab\"."))?);
    }
    let key = key.ok_or_else(|| format!("\"{combo}\" names no key, only modifiers."))?;
    let mut inputs: Vec<INPUT> = modifiers.iter().map(|modifier| key_event(*modifier, false)).collect();
    inputs.push(key_event(key, false));
    inputs.push(key_event(key, true));
    inputs.extend(modifiers.iter().rev().map(|modifier| key_event(*modifier, true)));
    send(&inputs);
    sleep(Duration::from_millis(20));
    Ok(())
}
