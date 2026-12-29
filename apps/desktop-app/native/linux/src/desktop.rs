use std::collections::HashMap;
use std::process::Command;
use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use x11rb::connection::Connection;
use x11rb::protocol::dpms::{ConnectionExt as _, DPMSMode};
use x11rb::protocol::xproto::{AtomEnum, ClientMessageEvent, ConfigureWindowAux, ConnectionExt as _, EventMask, InputFocus, MapState, StackMode, Window as Xid, WindowClass};
use x11rb::CURRENT_TIME;

use crate::apps::app_name;
use crate::x::{fail, x, X};

// The smallest window worth listing, as on the Mac and Windows.
const MIN_WIDTH: i32 = 80;
const MIN_HEIGHT: i32 = 60;
// The source of a _NET_ACTIVE_WINDOW request: a pager, which window managers obey as a person's choice.
const SOURCE_PAGER: u32 = 2;
const LOCK_READ_EVERY: Duration = Duration::from_millis(500);

#[derive(Clone, Copy)]
pub struct Window(pub Xid);

// A window where the screen shows it: its area without the shadow a client-side decorated app (GTK,
// Chrome) draws around itself, in pixels of the X screen.
#[derive(Clone, Copy)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Bounds {
    fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && x < self.x + self.width && y >= self.y && y < self.y + self.height
    }
}

pub fn id_of(window: Xid) -> String {
    window.to_string()
}

pub fn parse_id(id: &str) -> Option<Xid> {
    id.parse::<u32>().ok().filter(|value| *value != 0)
}

// The windows the window manager manages, front to back. Without one, the top-level windows the X server
// stacks, as they are.
fn clients(x: &X) -> Vec<Xid> {
    let mut stacked = x.property32(x.root, x.atoms._NET_CLIENT_LIST_STACKING);
    if stacked.is_empty() {
        stacked = x.property32(x.root, x.atoms._NET_CLIENT_LIST);
    }
    if stacked.is_empty() {
        stacked = x.conn.query_tree(x.root).ok().and_then(|cookie| cookie.reply().ok()).map(|tree| tree.children).unwrap_or_default();
    }
    stacked.reverse();
    stacked
}

fn viewable(x: &X, window: Xid) -> bool {
    x.conn.get_window_attributes(window).ok().and_then(|cookie| cookie.reply().ok()).is_some_and(|attributes| attributes.map_state == MapState::VIEWABLE)
}

fn title_of(x: &X, window: Xid) -> String {
    let utf8 = x.property_bytes(window, x.atoms._NET_WM_NAME);
    let bytes = if utf8.is_empty() { x.property_bytes(window, AtomEnum::WM_NAME) } else { utf8 };
    String::from_utf8_lossy(&bytes).trim().to_string()
}

pub fn pid_of(x: &X, window: Xid) -> u32 {
    x.property32(window, x.atoms._NET_WM_PID).first().copied().unwrap_or(0)
}

// The window a dialog belongs to: a file picker, which a portal opens in another process.
fn owner_of(x: &X, window: Xid) -> Option<Xid> {
    x.window_property(window, AtomEnum::WM_TRANSIENT_FOR).filter(|owner| *owner != window && *owner != x.root)
}

fn hidden(x: &X, window: Xid) -> bool {
    x.property32(window, x.atoms._NET_WM_STATE).contains(&x.atoms._NET_WM_STATE_HIDDEN)
}

// A window as a person sees one: an app's window or a dialog, never a dock, a menu or a notification.
fn ordinary(x: &X, window: Xid) -> bool {
    let types = x.property32(window, x.atoms._NET_WM_WINDOW_TYPE);
    types.is_empty() || types.contains(&x.atoms._NET_WM_WINDOW_TYPE_NORMAL) || types.contains(&x.atoms._NET_WM_WINDOW_TYPE_DIALOG)
}

pub fn bounds_of(x: &X, window: Xid) -> Option<Bounds> {
    let geometry = x.conn.get_geometry(window).ok()?.reply().ok()?;
    let origin = x.conn.translate_coordinates(window, x.root, 0, 0).ok()?.reply().ok()?;
    let shadow = x.property32(window, x.atoms._GTK_FRAME_EXTENTS);
    let [left, right, top, bottom] = match shadow.as_slice() {
        [left, right, top, bottom, ..] => [*left as i32, *right as i32, *top as i32, *bottom as i32],
        _ => [0; 4],
    };
    let width = i32::from(geometry.width) - left - right;
    let height = i32::from(geometry.height) - top - bottom;
    (width > 0 && height > 0).then_some(Bounds { x: i32::from(origin.dst_x) + left, y: i32::from(origin.dst_y) + top, width, height })
}

// The window and its frame are one for the person: the frame the window manager draws around it is a
// window of the X server, the child of the root that holds it.
pub fn top_level_of(x: &X, window: Xid) -> Xid {
    let mut current = window;
    for _ in 0..16 {
        let Some(tree) = x.conn.query_tree(current).ok().and_then(|cookie| cookie.reply().ok()) else { break };
        if tree.parent == x.root || tree.parent == 0 {
            break;
        }
        current = tree.parent;
    }
    current
}

fn listed(x: &X, window: Xid, parent_pid: u32) -> Option<Value> {
    if !viewable(x, window) || hidden(x, window) || !ordinary(x, window) {
        return None;
    }
    let title = title_of(x, window);
    if title.is_empty() {
        return None;
    }
    let pid = pid_of(x, window);
    if pid != 0 && (pid == parent_pid || pid == std::process::id()) {
        return None;
    }
    let bounds = bounds_of(x, window)?;
    if bounds.width < MIN_WIDTH || bounds.height < MIN_HEIGHT {
        return None;
    }
    let app = app_name(&x.property_bytes(window, AtomEnum::WM_CLASS));
    let mut listed = json!({ "id": id_of(window), "pid": pid, "app": app, "title": title, "x": bounds.x, "y": bounds.y, "width": bounds.width, "height": bounds.height });
    if let Some(owner) = owner_of(x, window) {
        listed["owner"] = id_of(owner).into();
    }
    Some(listed)
}

pub fn list(parent_pid: u32) -> Result<Vec<Value>, String> {
    let x = match x() {
        Ok(x) => x,
        // A Wayland session without XWayland: no window of another app is within reach.
        Err(_) if crate::wayland_session() => return Ok(Vec::new()),
        Err(message) => return Err(message),
    };
    Ok(clients(x).into_iter().filter_map(|window| listed(x, window, parent_pid)).collect())
}

// The dialogs a window opened and shows, back to front, to be drawn over it.
pub fn owned_by(x: &X, window: Xid) -> Vec<Xid> {
    let mut dialogs: Vec<Xid> = clients(x).into_iter().filter(|other| *other != window && owner_of(x, *other) == Some(window) && viewable(x, *other)).collect();
    dialogs.reverse();
    dialogs
}

fn exists(x: &X, window: Xid) -> bool {
    x.conn.get_window_attributes(window).ok().and_then(|cookie| cookie.reply().ok()).is_some()
}

// The window of a request, by its id; by its process and title for a caller that only has those.
pub fn find(id: Option<&str>, pid: u32, title: &str) -> Result<Window, String> {
    let x = x()?;
    if let Some(window) = id.and_then(parse_id) {
        if exists(x, window) {
            return Ok(Window(window));
        }
        return Err("That window is not open any more.".into());
    }
    clients(x)
        .into_iter()
        .find(|window| pid != 0 && pid_of(x, *window) == pid && (title.is_empty() || title_of(x, *window) == title) && viewable(x, *window))
        .map(Window)
        .ok_or_else(|| "That window is not open any more.".into())
}

// What a top-level window of the server covers on the screen, its border included: a frame of the window
// manager, with its title bar, or a window it does not manage.
fn area_of(x: &X, window: Xid) -> Option<Bounds> {
    let geometry = x.conn.get_geometry(window).ok()?.reply().ok()?;
    let origin = x.conn.translate_coordinates(window, x.root, 0, 0).ok()?.reply().ok()?;
    let border = i32::from(geometry.border_width);
    Some(Bounds { x: i32::from(origin.dst_x) - border, y: i32::from(origin.dst_y) - border, width: i32::from(geometry.width) + 2 * border, height: i32::from(geometry.height) + 2 * border })
}

fn drawn(x: &X, window: Xid) -> bool {
    x.conn.get_window_attributes(window).ok().and_then(|cookie| cookie.reply().ok()).is_some_and(|attributes| attributes.map_state == MapState::VIEWABLE && attributes.class == WindowClass::INPUT_OUTPUT)
}

// What a click at that point lands on: the top-level window in front there in the server's stacking, a
// frame and its title bar taken for the window it holds, skipping the ones in `ignore` (the overlay, which
// lets every click through), with the window that opened it when it is a dialog. A window nobody manages (a
// notification, a menu, a tooltip) counts by the process that names itself on it; one that names none is
// taken for a menu of the window under it, of the same app.
pub fn window_at(x_point: f64, y_point: f64, ignore: &[String]) -> Result<Value, String> {
    let x = x()?;
    let (px, py) = (x_point.round() as i32, y_point.round() as i32);
    let client_of: HashMap<Xid, Xid> = clients(x).into_iter().map(|client| (top_level_of(x, client), client)).collect();
    let stacked = x.conn.query_tree(x.root).map_err(fail)?.reply().map_err(fail)?.children;
    for top in stacked.into_iter().rev() {
        if !drawn(x, top) {
            continue;
        }
        let client = client_of.get(&top).copied();
        // A client-side decorated window (GTK, Chrome) draws a shadow around itself, which is no part of it.
        let area = match client {
            Some(client) if top == client || !x.property32(client, x.atoms._GTK_FRAME_EXTENTS).is_empty() => bounds_of(x, client),
            _ => area_of(x, top),
        };
        if !area.is_some_and(|area| area.contains(px, py)) {
            continue;
        }
        let window = client.unwrap_or(top);
        let pid = pid_of(x, window);
        if ignore.contains(&id_of(window)) || hidden(x, window) || (client.is_none() && pid == 0) {
            continue;
        }
        let mut found = json!({ "windowId": id_of(window), "pid": pid });
        if let Some(owner) = owner_of(x, window) {
            found["owner"] = id_of(owner).into();
        }
        return Ok(found);
    }
    Ok(json!({}))
}

// A compositing manager draws the screen (GNOME, KDE, picom): without one, a transparent window is drawn
// black. XWayland's windows are always composited, by the Wayland compositor.
pub fn composited() -> bool {
    if crate::wayland_session() {
        return true;
    }
    let Ok(x) = x() else { return false };
    let name = format!("_NET_WM_CM_S{}", x.screen);
    let Some(atom) = x.conn.intern_atom(true, name.as_bytes()).ok().and_then(|cookie| cookie.reply().ok()).map(|reply| reply.atom).filter(|atom| *atom != 0) else { return false };
    x.conn.get_selection_owner(atom).ok().and_then(|cookie| cookie.reply().ok()).is_some_and(|reply| reply.owner != 0)
}

fn active(x: &X) -> Option<Xid> {
    x.window_property(x.root, x.atoms._NET_ACTIVE_WINDOW)
}

// The window in front is the chosen one, or a dialog it opened: keys go where the coworker means them.
fn in_front(x: &X, window: Xid) -> bool {
    let mut current = active(x);
    for _ in 0..16 {
        match current {
            Some(front) if front == window => return true,
            Some(front) => current = owner_of(x, front),
            None => return false,
        }
    }
    false
}

fn supports_active_window(x: &X) -> bool {
    x.property32(x.root, x.atoms._NET_SUPPORTED).contains(&x.atoms._NET_ACTIVE_WINDOW)
}

// Brings the window to the front, as the window list of the desktop does: a request to the window manager,
// which restores a minimized window too. Without a window manager that takes it, the X server raises it.
pub fn raise(window: Window) -> Result<(), String> {
    let x = x()?;
    let target = window.0;
    let raised = bring_forward(x, target);
    if raised.is_ok() {
        crate::capture::keep_drawn(x, top_level_of(x, target));
    }
    raised
}

fn bring_forward(x: &X, target: Xid) -> Result<(), String> {
    if in_front(x, target) {
        return Ok(());
    }
    if supports_active_window(x) {
        let current = active(x).unwrap_or(0);
        let message = ClientMessageEvent::new(32, target, x.atoms._NET_ACTIVE_WINDOW, [SOURCE_PAGER, CURRENT_TIME, current, 0, 0]);
        x.conn.send_event(false, x.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, message).map_err(fail)?;
    } else {
        x.conn.configure_window(top_level_of(x, target), &ConfigureWindowAux::new().stack_mode(StackMode::ABOVE)).map_err(fail)?;
        x.conn.set_input_focus(InputFocus::PARENT, target, CURRENT_TIME).map_err(fail)?;
    }
    x.conn.flush().map_err(fail)?;
    if !supports_active_window(x) {
        return x.sync();
    }
    for _ in 0..15 {
        sleep(Duration::from_millis(20));
        if in_front(x, target) {
            return Ok(());
        }
    }
    Err(format!("The window manager kept another window in front of the {} window.", app_name(&x.property_bytes(target, AtomEnum::WM_CLASS))))
}

static LOCK: Mutex<Option<(Instant, bool)>> = Mutex::new(None);

// The lock screen, as systemd-logind knows it from the desktop (GNOME, KDE and most lockers tell it).
fn read_locked() -> bool {
    let session = std::env::var("XDG_SESSION_ID").ok().filter(|id| !id.is_empty()).unwrap_or_else(|| "auto".into());
    Command::new("loginctl").args(["show-session", &session, "--property=LockedHint", "--value"]).output().ok().filter(|output| output.status.success()).is_some_and(|output| String::from_utf8_lossy(&output.stdout).trim() == "yes")
}

pub fn locked() -> bool {
    let mut cached = LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some((at, value)) = *cached {
        if at.elapsed() < LOCK_READ_EVERY {
            return value;
        }
    }
    let value = read_locked();
    *cached = Some((Instant::now(), value));
    value
}

// The display is off once DPMS put it in standby, suspend or off.
pub fn display_asleep() -> bool {
    let Ok(x) = x() else { return false };
    x.conn.dpms_info().ok().and_then(|cookie| cookie.reply().ok()).is_some_and(|info| info.state && info.power_level != DPMSMode::ON)
}
