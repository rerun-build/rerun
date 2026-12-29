use std::collections::HashMap;
use std::thread::sleep;
use std::time::Duration;

use x11rb::connection::Connection;
use x11rb::protocol::xkb::{ConnectionExt as _, ID as XkbId};
use x11rb::protocol::xproto::{ConnectionExt as _, KeyButMask, BUTTON_PRESS_EVENT, BUTTON_RELEASE_EVENT, KEY_PRESS_EVENT, KEY_RELEASE_EVENT, MOTION_NOTIFY_EVENT};
use x11rb::protocol::xtest::ConnectionExt as _;
use x11rb::CURRENT_TIME;

use crate::keys::{keysym_of, parse_combo, Keymap, RETURN, SHIFT_L, TAB};
use crate::x::{fail, x, X};

// The coworker's mouse and keyboard, through the XTEST extension: the server takes these events for a
// device's, and sends them through its XTEST devices, which the watch leaves out.

// After a key of the mapping changed, the time the apps take to read the new mapping before its key comes,
// and, after that key, the time they take to read it before the mapping changes again.
const REMAP_SETTLE: Duration = Duration::from_millis(30);
// Between two keys of a text, as xdotool does. An input method (ibus, the default of Ubuntu) reads the keys
// of an app after the fact: sent in one burst, they came out of order or with a spare key's next character.
const KEY_GAP: Duration = Duration::from_millis(12);

fn fake(x: &X, kind: u8, detail: u8, point: (i16, i16)) -> Result<(), String> {
    x.conn.xtest_fake_input(kind, detail, CURRENT_TIME, x.root, point.0, point.1, 0).map_err(fail)?;
    Ok(())
}

fn screen_point(px: f64, py: f64) -> (i16, i16) {
    (px.round().clamp(i16::MIN as f64, i16::MAX as f64) as i16, py.round().clamp(i16::MIN as f64, i16::MAX as f64) as i16)
}

fn motion(x: &X, px: f64, py: f64) -> Result<(), String> {
    fake(x, MOTION_NOTIFY_EVENT, 0, screen_point(px, py))
}

fn button(x: &X, number: u8) -> Result<(), String> {
    fake(x, BUTTON_PRESS_EVENT, number, (0, 0))?;
    fake(x, BUTTON_RELEASE_EVENT, number, (0, 0))
}

fn done(x: &X) -> Result<(), String> {
    x.conn.flush().map_err(fail)?;
    x.sync()
}

pub fn move_to(px: f64, py: f64) -> Result<(), String> {
    let x = x()?;
    motion(x, px, py)?;
    done(x)
}

pub fn click(px: f64, py: f64, which: &str, double: bool) -> Result<(), String> {
    let x = x()?;
    let number = match which {
        "right" => 3,
        "middle" => 2,
        _ => 1,
    };
    motion(x, px, py)?;
    done(x)?;
    sleep(Duration::from_millis(30));
    button(x, number)?;
    if double {
        done(x)?;
        sleep(Duration::from_millis(60));
        button(x, number)?;
    }
    done(x)
}

pub fn drag(from: (f64, f64), to: (f64, f64)) -> Result<(), String> {
    let x = x()?;
    motion(x, from.0, from.1)?;
    done(x)?;
    sleep(Duration::from_millis(30));
    fake(x, BUTTON_PRESS_EVENT, 1, (0, 0))?;
    let steps = 12;
    for step in 1..=steps {
        let t = f64::from(step) / f64::from(steps);
        motion(x, from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t)?;
        done(x)?;
        sleep(Duration::from_millis(12));
    }
    fake(x, BUTTON_RELEASE_EVENT, 1, (0, 0))?;
    done(x)
}

// Lines, signed as on the Mac: dy > 0 scrolls up, dx > 0 scrolls left. X11 scrolls with buttons 4 to 7.
pub fn scroll(px: f64, py: f64, dx: i32, dy: i32) -> Result<(), String> {
    let x = x()?;
    motion(x, px, py)?;
    done(x)?;
    sleep(Duration::from_millis(20));
    let (vertical, horizontal) = (if dy > 0 { 4 } else { 5 }, if dx > 0 { 6 } else { 7 });
    for _ in 0..dy.unsigned_abs().min(50) {
        button(x, vertical)?;
    }
    for _ in 0..dx.unsigned_abs().min(50) {
        button(x, horizontal)?;
    }
    done(x)
}

pub fn cursor() -> Result<(i32, i32), String> {
    let x = x()?;
    let pointer = x.conn.query_pointer(x.root).map_err(fail)?.reply().map_err(fail)?;
    Ok((i32::from(pointer.root_x), i32::from(pointer.root_y)))
}

fn keymap(x: &X) -> Result<Keymap, String> {
    let setup = x.conn.setup();
    let (min, max) = (setup.min_keycode, setup.max_keycode);
    let mapping = x.conn.get_keyboard_mapping(min, max - min + 1).map_err(fail)?.reply().map_err(fail)?;
    Ok(Keymap { min, per: usize::from(mapping.keysyms_per_keycode), syms: mapping.keysyms })
}

fn key(x: &X, keycode: u8, down: bool) -> Result<(), String> {
    fake(x, if down { KEY_PRESS_EVENT } else { KEY_RELEASE_EVENT }, keycode, (0, 0))
}

// One key of a text, each event on the server before the next one, paced like a fast typist.
fn tap(x: &X, keycode: u8, shift: Option<u8>) -> Result<(), String> {
    if let Some(shift) = shift {
        key(x, shift, true)?;
    }
    key(x, keycode, true)?;
    done(x)?;
    sleep(KEY_GAP / 2);
    key(x, keycode, false)?;
    if let Some(shift) = shift {
        key(x, shift, false)?;
    }
    done(x)?;
    sleep(KEY_GAP / 2);
    Ok(())
}

fn caps_lock_on(x: &X) -> bool {
    x.conn.query_pointer(x.root).ok().and_then(|cookie| cookie.reply().ok()).is_some_and(|pointer| u16::from(pointer.mask) & u16::from(KeyButMask::LOCK) != 0)
}

// The keyboard layout that is on (its XKB group): the first one when the server has no XKB.
fn active_group(x: &X) -> usize {
    static XKB: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    let xkb = *XKB.get_or_init(|| x.conn.xkb_use_extension(1, 0).ok().and_then(|cookie| cookie.reply().ok()).is_some_and(|reply| reply.supported));
    if !xkb {
        return 0;
    }
    x.conn.xkb_get_state(XkbId::USE_CORE_KBD.into()).ok().and_then(|cookie| cookie.reply().ok()).map(|state| usize::from(u8::from(state.group))).unwrap_or(0)
}

// A character no key of the layout types (an emoji, a letter of another alphabet) goes on a keycode that
// types nothing, for the time of this text: the mapping is put back as it was before returning.
struct Spare {
    free: Vec<u8>,
    used: HashMap<u32, u8>,
    order: Vec<u8>,
}

impl Spare {
    fn of(keymap: &Keymap) -> Spare {
        Spare { free: keymap.free(), used: HashMap::new(), order: Vec::new() }
    }

    fn keycode_for(&mut self, x: &X, keymap: &Keymap, keysym: u32) -> Result<u8, String> {
        if let Some(keycode) = self.used.get(&keysym) {
            return Ok(*keycode);
        }
        let keycode = match self.free.pop() {
            Some(keycode) => keycode,
            None => {
                let oldest = *self.order.first().ok_or("This keyboard layout leaves no key free to type that character.")?;
                self.order.remove(0);
                self.used.retain(|_, keycode| *keycode != oldest);
                oldest
            }
        };
        let row = vec![keysym; keymap.per.max(1)];
        x.conn.change_keyboard_mapping(1, keycode, row.len() as u8, &row).map_err(fail)?;
        x.sync()?;
        sleep(REMAP_SETTLE);
        self.used.insert(keysym, keycode);
        self.order.push(keycode);
        Ok(keycode)
    }

    fn restore(&self, x: &X, keymap: &Keymap) {
        let blank = vec![0u32; keymap.per.max(1)];
        for keycode in &self.order {
            let _ = x.conn.change_keyboard_mapping(1, *keycode, blank.len() as u8, &blank);
        }
        let _ = x.sync();
    }
}

// Text as characters, whatever the keyboard layout. A line break and a tab are their keys.
pub fn type_text(text: &str) -> Result<(), String> {
    let x = x()?;
    let keymap = keymap(x)?;
    let shift = keymap.keycodes_of(SHIFT_L).first().copied();
    let caps = caps_lock_on(x);
    let group = active_group(x);
    let mut spare = Spare::of(&keymap);
    let mut result = Ok(());
    for character in text.chars() {
        let keysym = match character {
            '\r' => continue,
            '\n' => RETURN,
            '\t' => TAB,
            _ => keysym_of(character),
        };
        let step = match keymap.find(keysym, group) {
            Some((keycode, shifted)) => {
                // Caps Lock turns the case of a letter round: Shift turns it back.
                let shifted = shifted != (caps && character.is_alphabetic() && character.is_lowercase() != character.is_uppercase());
                tap(x, keycode, if shifted { shift } else { None })
            }
            None => spare.keycode_for(x, &keymap, keysym).and_then(|keycode| tap(x, keycode, None)).map(|_| sleep(REMAP_SETTLE)),
        };
        if let Err(message) = step {
            result = Err(message);
            break;
        }
    }
    spare.restore(x, &keymap);
    result
}

// A shortcut presses the key that carries its letter in any layout, as a person does with the Russian
// layout on. A letter no layout has (ctrl+c on a Russian keyboard alone) goes on a spare key for the press.
pub fn press_combo(combo: &str) -> Result<(), String> {
    let (modifiers, keysym) = parse_combo(combo)?;
    let x = x()?;
    let keymap = keymap(x)?;
    let modifiers: Vec<u8> = modifiers.iter().map(|modifier| keymap.keycode_anywhere(*modifier).ok_or_else(|| format!("This keyboard has no key for a modifier of \"{combo}\"."))).collect::<Result<_, _>>()?;
    let mut spare = Spare::of(&keymap);
    let pressed = match keymap.keycode_anywhere(keysym) {
        Some(keycode) => Ok(keycode),
        None => spare.keycode_for(x, &keymap, keysym),
    }
    .and_then(|keycode| {
        for modifier in &modifiers {
            key(x, *modifier, true)?;
        }
        key(x, keycode, true)?;
        key(x, keycode, false)?;
        for modifier in modifiers.iter().rev() {
            key(x, *modifier, false)?;
        }
        done(x)
    });
    spare.restore(x, &keymap);
    pressed?;
    sleep(Duration::from_millis(20));
    Ok(())
}
