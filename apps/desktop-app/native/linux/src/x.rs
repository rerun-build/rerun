use std::sync::OnceLock;

use x11rb::connection::Connection;
use x11rb::protocol::xproto::{Atom, AtomEnum, ConnectionExt, Window};
use x11rb::rust_connection::RustConnection;

x11rb::atom_manager! {
    pub Atoms: AtomsCookie {
        UTF8_STRING,
        _NET_SUPPORTED,
        _NET_CLIENT_LIST,
        _NET_CLIENT_LIST_STACKING,
        _NET_ACTIVE_WINDOW,
        _NET_WM_NAME,
        _NET_WM_PID,
        _NET_WM_STATE,
        _NET_WM_STATE_HIDDEN,
        _NET_WM_WINDOW_TYPE,
        _NET_WM_WINDOW_TYPE_NORMAL,
        _NET_WM_WINDOW_TYPE_DIALOG,
        _GTK_FRAME_EXTENTS,
    }
}

// The connection the requests go through. The watch keeps one of its own, which blocks waiting for events.
pub struct X {
    pub conn: RustConnection,
    pub root: Window,
    pub screen: usize,
    pub atoms: Atoms,
}

static DISPLAY: OnceLock<Result<X, String>> = OnceLock::new();

pub fn fail<E: std::fmt::Display>(err: E) -> String {
    format!("The X server refused: {err}")
}

pub fn open() -> Result<X, String> {
    let (conn, screen) = x11rb::connect(None).map_err(|err| format!("No X display to reach ({err}). Screen control needs an X11 session, or XWayland in a Wayland one."))?;
    let root = conn.setup().roots.get(screen).map(|screen| screen.root).ok_or("The X display has no screen.")?;
    let atoms = Atoms::new(&conn).map_err(fail)?.reply().map_err(fail)?;
    Ok(X { conn, root, screen, atoms })
}

pub fn x() -> Result<&'static X, String> {
    DISPLAY.get_or_init(open).as_ref().map_err(Clone::clone)
}

impl X {
    pub fn property32(&self, window: Window, property: Atom) -> Vec<u32> {
        let Ok(cookie) = self.conn.get_property(false, window, property, AtomEnum::ANY, 0, 4096) else { return Vec::new() };
        cookie.reply().ok().and_then(|reply| reply.value32().map(|values| values.collect())).unwrap_or_default()
    }

    pub fn property_bytes(&self, window: Window, property: impl Into<Atom>) -> Vec<u8> {
        let Ok(cookie) = self.conn.get_property(false, window, property, AtomEnum::ANY, 0, 4096) else { return Vec::new() };
        cookie.reply().ok().filter(|reply| reply.format == 8).map(|reply| reply.value).unwrap_or_default()
    }

    pub fn window_property(&self, window: Window, property: impl Into<Atom>) -> Option<Window> {
        self.property32(window, property.into()).first().copied().filter(|id| *id != 0)
    }

    // A round trip: what was sent before is done once it returns.
    pub fn sync(&self) -> Result<(), String> {
        self.conn.get_input_focus().map_err(fail)?.reply().map_err(fail)?;
        Ok(())
    }
}
