#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

// Keys as X11 names them, apart from the server: the keysym of a character, of a key the coworker names,
// and where a keyboard mapping puts one.

pub const SHIFT_L: u32 = 0xffe1;
pub const SHIFT_R: u32 = 0xffe2;
pub const CONTROL_L: u32 = 0xffe3;
pub const CONTROL_R: u32 = 0xffe4;
pub const META_L: u32 = 0xffe7;
pub const META_R: u32 = 0xffe8;
pub const ALT_L: u32 = 0xffe9;
pub const ALT_R: u32 = 0xffea;
pub const SUPER_L: u32 = 0xffeb;
pub const SUPER_R: u32 = 0xffec;
pub const ISO_LEVEL3_SHIFT: u32 = 0xfe03;
pub const RETURN: u32 = 0xff0d;
pub const TAB: u32 = 0xff09;

// Latin-1 characters are their own keysym, every other one is 0x01000000 plus its code point.
pub fn keysym_of(character: char) -> u32 {
    let code = character as u32;
    if (0x20..=0x7e).contains(&code) || (0xa0..=0xff).contains(&code) {
        code
    } else {
        0x0100_0000 + code
    }
}

pub fn modifier_keysym(name: &str) -> Option<u32> {
    match name {
        "ctrl" | "control" => Some(CONTROL_L),
        "alt" | "option" | "opt" => Some(ALT_L),
        "shift" => Some(SHIFT_L),
        "win" | "cmd" | "command" | "super" | "meta" => Some(SUPER_L),
        _ => None,
    }
}

pub fn named_keysym(name: &str) -> Option<u32> {
    let keysym = match name {
        "return" | "enter" => RETURN,
        "tab" => TAB,
        "space" => 0x20,
        "backspace" => 0xff08,
        "delete" | "del" | "forwarddelete" => 0xffff,
        "insert" => 0xff63,
        "escape" | "esc" => 0xff1b,
        "left" | "arrowleft" => 0xff51,
        "up" | "arrowup" => 0xff52,
        "right" | "arrowright" => 0xff53,
        "down" | "arrowdown" => 0xff54,
        "home" => 0xff50,
        "end" => 0xff57,
        "pageup" | "page_up" => 0xff55,
        "pagedown" | "page_down" => 0xff56,
        _ => {
            if let Some(number) = name.strip_prefix('f').and_then(|rest| rest.parse::<u32>().ok()).filter(|number| (1..=12).contains(number)) {
                return Some(0xffbe + number - 1);
            }
            let mut characters = name.chars();
            let (Some(character), None) = (characters.next(), characters.next()) else { return None };
            return Some(keysym_of(character.to_lowercase().next().unwrap_or(character)));
        }
    };
    Some(keysym)
}

// The modifiers, in the order they are pressed, and the one key of a combo (`ctrl+shift+t`).
pub fn parse_combo(combo: &str) -> Result<(Vec<u32>, u32), String> {
    let mut modifiers: Vec<u32> = Vec::new();
    let mut key: Option<u32> = None;
    for part in combo.split('+').map(|part| part.trim().to_lowercase()).filter(|part| !part.is_empty()) {
        if let Some(modifier) = modifier_keysym(&part) {
            if !modifiers.contains(&modifier) {
                modifiers.push(modifier);
            }
            continue;
        }
        if key.is_some() {
            return Err(format!("\"{combo}\" names two keys: press one key at a time, with its modifiers (\"ctrl+shift+t\")."));
        }
        key = Some(named_keysym(&part).ok_or_else(|| format!("\"{part}\" is not a key. Name keys like \"Return\", \"Escape\", \"ctrl+a\" or \"shift+Tab\"."))?);
    }
    let key = key.ok_or_else(|| format!("\"{combo}\" names no key, only modifiers."))?;
    Ok((modifiers, key))
}

// The server's keyboard mapping: `per` keysyms for each keycode from `min`, as GetKeyboardMapping gives it.
// Its columns hold the first group (layout) of the keyboard, then the second one: `us,ru` puts `q Q` in
// columns 0 and 1 and `й Й` in columns 2 and 3 of one key.
pub struct Keymap {
    pub min: u8,
    pub per: usize,
    pub syms: Vec<u32>,
}

impl Keymap {
    fn row(&self, index: usize) -> &[u32] {
        &self.syms[index * self.per..(index + 1) * self.per]
    }

    fn rows(&self) -> usize {
        self.syms.len().checked_div(self.per).unwrap_or(0)
    }

    // What a key types in a group, without and with Shift. A key of one group only types it in every group,
    // and a letter listed alone is its lowercase, Shift giving the uppercase.
    fn levels(&self, index: usize, group: usize) -> (u32, Option<u32>) {
        let row = self.row(index);
        let column = |at: usize| row.get(at).copied().unwrap_or(0);
        let start = if group == 1 && (column(2) != 0 || column(3) != 0) { 2 } else { 0 };
        let plain = column(start);
        (plain, Some(column(start + 1)).filter(|sym| *sym != 0).or_else(|| uppercase_of(plain)))
    }

    // The keycode that types a keysym in the active group (0 or 1), and whether it takes Shift. None for a
    // third or fourth group, whose columns the core mapping does not lay out plainly.
    pub fn find(&self, keysym: u32, group: usize) -> Option<(u8, bool)> {
        if keysym == 0 || group > 1 {
            return None;
        }
        for shifted in [false, true] {
            for index in 0..self.rows() {
                let (plain, upper) = self.levels(index, group);
                if (if shifted { upper } else { Some(plain) }) == Some(keysym) {
                    return Some((self.min + index as u8, shifted));
                }
            }
        }
        None
    }

    // A key that carries the keysym in any group: what a shortcut presses, which apps read in every layout
    // (ctrl+c is the key of c, even while the Russian layout is on).
    pub fn keycode_anywhere(&self, keysym: u32) -> Option<u8> {
        if keysym == 0 {
            return None;
        }
        self.find(keysym, 0).or_else(|| self.find(keysym, 1)).map(|(keycode, _)| keycode).or_else(|| self.keycodes_of(keysym).first().copied())
    }

    pub fn keycodes_of(&self, keysym: u32) -> Vec<u8> {
        (0..self.rows()).filter(|index| self.row(*index).contains(&keysym)).map(|index| self.min + index as u8).collect()
    }

    // The keycodes that type nothing, from the highest: a character no key types is put on one of them for
    // the time it is typed.
    pub fn free(&self) -> Vec<u8> {
        (0..self.rows()).rev().filter(|index| self.row(*index).iter().all(|sym| *sym == 0)).map(|index| self.min + index as u8).collect()
    }
}

fn uppercase_of(keysym: u32) -> Option<u32> {
    let character = char::from_u32(if keysym < 0x100 { keysym } else { keysym.checked_sub(0x0100_0000)? })?;
    let mut upper = character.to_uppercase();
    let (Some(single), None) = (upper.next(), upper.next()) else { return None };
    (single != character).then(|| keysym_of(single))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn us_keymap() -> Keymap {
        // keycode 10: 1 !, 24: q Q, 38: a (alone), 36: Return, 50: Shift_L, 200: nothing.
        let min = 8;
        let per = 2;
        let mut syms = vec![0u32; (255 - min as usize + 1) * per];
        let mut put = |keycode: usize, plain: u32, shifted: u32| {
            syms[(keycode - min as usize) * per] = plain;
            syms[(keycode - min as usize) * per + 1] = shifted;
        };
        put(10, '1' as u32, '!' as u32);
        put(24, 'q' as u32, 'Q' as u32);
        put(38, 'a' as u32, 0);
        put(36, RETURN, 0);
        put(50, SHIFT_L, 0);
        Keymap { min, per, syms }
    }

    #[test]
    fn latin1_characters_are_their_own_keysym() {
        assert_eq!(keysym_of('a'), 0x61);
        assert_eq!(keysym_of('é'), 0xe9);
        assert_eq!(keysym_of('€'), 0x0100_20ac);
        assert_eq!(keysym_of('🚀'), 0x0101_f680);
    }

    #[test]
    fn finds_where_the_layout_puts_a_character() {
        let keymap = us_keymap();
        assert_eq!(keymap.find(keysym_of('q'), 0), Some((24, false)));
        assert_eq!(keymap.find(keysym_of('Q'), 0), Some((24, true)));
        assert_eq!(keymap.find(keysym_of('!'), 0), Some((10, true)));
        assert_eq!(keymap.find(keysym_of('A'), 0), Some((38, true)));
        assert_eq!(keymap.find(keysym_of('é'), 0), None);
        assert_eq!(keymap.keycodes_of(SHIFT_L), vec![50]);
        // One group only: the second one types the same.
        assert_eq!(keymap.find(keysym_of('q'), 1), Some((24, false)));
    }

    // `us,ru`: keycode 24 types q Q, then й Й (legacy Cyrillic keysyms); Return is the same in both.
    fn us_ru_keymap() -> Keymap {
        let min = 8;
        let per = 4;
        let mut syms = vec![0u32; (255 - min as usize + 1) * per];
        let mut put = |keycode: usize, row: [u32; 4]| syms[(keycode - min as usize) * per..(keycode - min as usize + 1) * per].copy_from_slice(&row);
        put(24, ['q' as u32, 'Q' as u32, 0x6ca, 0x6ea]);
        put(36, [RETURN, 0, RETURN, 0]);
        Keymap { min, per, syms }
    }

    #[test]
    fn types_in_the_group_that_is_on() {
        let keymap = us_ru_keymap();
        assert_eq!(keymap.find('q' as u32, 0), Some((24, false)));
        assert_eq!(keymap.find(0x6ea, 1), Some((24, true)));
        // The Russian layout on, the key of q types й: q has to go on a spare key.
        assert_eq!(keymap.find('q' as u32, 1), None);
        assert_eq!(keymap.find(RETURN, 1), Some((36, false)));
        assert_eq!(keymap.find('q' as u32, 2), None);
    }

    #[test]
    fn a_shortcut_finds_its_key_in_any_group() {
        let keymap = us_ru_keymap();
        assert_eq!(keymap.keycode_anywhere('q' as u32), Some(24));
        assert_eq!(keymap.keycode_anywhere(0x6ca), Some(24));
        assert_eq!(keymap.keycode_anywhere('z' as u32), None);
    }

    #[test]
    fn free_keycodes_come_from_the_top() {
        let free = us_keymap().free();
        assert_eq!(free.first(), Some(&255));
        assert!(!free.contains(&24) && free.contains(&200));
    }

    #[test]
    fn reads_a_combo() {
        assert_eq!(parse_combo("Command+Shift+t"), Ok((vec![SUPER_L, SHIFT_L], 't' as u32)));
        assert_eq!(parse_combo("ctrl+Return"), Ok((vec![CONTROL_L], RETURN)));
        assert_eq!(parse_combo("f5"), Ok((vec![], 0xffc2)));
        assert_eq!(parse_combo("shift+A"), Ok((vec![SHIFT_L], 'a' as u32)));
        assert!(parse_combo("ctrl+a+b").is_err());
        assert!(parse_combo("ctrl+shift").is_err());
        assert!(parse_combo("ctrl+nothing").is_err());
    }
}
