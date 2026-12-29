use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

// The name people know an app by ("Google Chrome"), as the Mac's window list and the program's description
// on Windows give it: the `Name` of its desktop entry, found by the window's WM_CLASS.

const REREAD_AFTER: Duration = Duration::from_secs(60);

struct Index {
    names: HashMap<String, String>,
    read_at: Instant,
}

static INDEX: Mutex<Option<Index>> = Mutex::new(None);

// `Name` and `StartupWMClass` of the [Desktop Entry] group, the untranslated ones.
pub fn parse_entry(text: &str) -> (Option<String>, Option<String>) {
    let (mut name, mut class) = (None, None);
    let mut in_entry = false;
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            in_entry = line == "[Desktop Entry]";
            continue;
        }
        if !in_entry {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else { continue };
        let value = value.trim();
        match key.trim() {
            "Name" if name.is_none() && !value.is_empty() => name = Some(value.to_string()),
            "StartupWMClass" if class.is_none() && !value.is_empty() => class = Some(value.to_string()),
            _ => {}
        }
    }
    (name, class)
}

// The keys an entry answers to: its StartupWMClass, its file name, and the last part of a reverse-DNS
// file name (`org.gnome.Nautilus` for a window of class `nautilus`).
pub fn keys_of(stem: &str, class: Option<&str>) -> Vec<String> {
    let mut keys = Vec::new();
    if let Some(class) = class {
        keys.push(class.to_lowercase());
    }
    keys.push(stem.to_lowercase());
    if let Some(last) = stem.rsplit('.').next().filter(|last| *last != stem) {
        keys.push(last.to_lowercase());
    }
    keys
}

fn data_dirs() -> Vec<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let data_home = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).or_else(|| home.map(|home| home.join(".local/share")));
    let shared = std::env::var("XDG_DATA_DIRS").ok().filter(|dirs| !dirs.is_empty()).unwrap_or_else(|| "/usr/local/share:/usr/share".into());
    let mut dirs: Vec<PathBuf> = data_home.into_iter().collect();
    dirs.extend(shared.split(':').filter(|dir| !dir.is_empty()).map(PathBuf::from));
    // Snaps and flatpaks, in case the session's XDG_DATA_DIRS leaves them out.
    dirs.extend(["/var/lib/snapd/desktop", "/var/lib/flatpak/exports/share"].map(PathBuf::from));
    dirs
}

fn read_index() -> HashMap<String, String> {
    let mut names = HashMap::new();
    // The first directory wins, as for the desktop itself: the person's own entries before the system's.
    for dir in data_dirs() {
        let Ok(entries) = std::fs::read_dir(dir.join("applications")) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().is_none_or(|extension| extension != "desktop") {
                continue;
            }
            let Some(stem) = path.file_stem().map(|stem| stem.to_string_lossy().into_owned()) else { continue };
            let Ok(text) = std::fs::read_to_string(&path) else { continue };
            let (Some(name), class) = parse_entry(&text) else { continue };
            for key in keys_of(&stem, class.as_deref()) {
                names.entry(key).or_insert_with(|| name.clone());
            }
        }
    }
    names
}

fn lookup(keys: &[String]) -> Option<String> {
    let mut index = INDEX.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let stale = index.as_ref().is_none_or(|index| index.read_at.elapsed() > REREAD_AFTER);
    let found = |index: &Index| keys.iter().find_map(|key| index.names.get(key).cloned());
    if let Some(name) = index.as_ref().and_then(found) {
        return Some(name);
    }
    // An app installed since the last read: read the entries again, once a minute at most.
    if stale {
        *index = Some(Index { names: read_index(), read_at: Instant::now() });
    }
    index.as_ref().and_then(found)
}

// WM_CLASS holds the instance then the class, each ended by a zero byte.
pub fn app_name(wm_class: &[u8]) -> String {
    let parts: Vec<String> = wm_class.split(|byte| *byte == 0).filter(|part| !part.is_empty()).map(|part| String::from_utf8_lossy(part).into_owned()).collect();
    let (instance, class) = match parts.as_slice() {
        [instance, class, ..] => (instance.clone(), class.clone()),
        [only] => (only.clone(), only.clone()),
        [] => return String::new(),
    };
    let keys = [class.to_lowercase(), instance.to_lowercase()];
    lookup(&keys).unwrap_or(class)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_name_of_the_desktop_entry_only() {
        let text = "[Desktop Entry]\nName=Google Chrome\nName[fr]=Google Chrome FR\nStartupWMClass=Google-chrome\n\n[Desktop Action new-window]\nName=New Window\n";
        assert_eq!(parse_entry(text), (Some("Google Chrome".into()), Some("Google-chrome".into())));
    }

    #[test]
    fn an_entry_without_a_class_answers_to_its_file_name() {
        assert_eq!(keys_of("google-chrome", None), vec!["google-chrome"]);
        assert_eq!(keys_of("org.gnome.Nautilus", Some("org.gnome.Nautilus")), vec!["org.gnome.nautilus", "org.gnome.nautilus", "nautilus"]);
    }

    #[test]
    fn an_unknown_class_is_its_own_name() {
        assert_eq!(app_name(b"rerun-smoke-zz\0Rerun-smoke-zz\0"), "Rerun-smoke-zz");
        assert_eq!(app_name(b""), "");
    }
}
