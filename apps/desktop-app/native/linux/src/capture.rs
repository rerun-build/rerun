use std::sync::Mutex;
use std::thread::sleep;
use std::time::Duration;

use x11rb::connection::{Connection, RequestConnection};
use x11rb::protocol::composite::{self, ConnectionExt as _, Redirect};
use x11rb::protocol::xproto::{ConfigureWindowAux, ConnectionExt as _, ImageFormat, Window as Xid};

use crate::desktop::{bounds_of, owned_by, top_level_of, Bounds, Window};
use crate::x::{fail, x, X};

// BGRA rows, top first, and where the top-left pixel sits on the screen.
struct Picture {
    pixels: Vec<u8>,
    width: i32,
    height: i32,
    left: i32,
    top: i32,
}

// The window, without its shadow, with the dialogs it opened (a file picker) drawn over it where they are,
// written to `path` as raw BGRA rows, top first: the app reads them with `nativeImage.createFromBitmap`.
pub fn to_file(window: Window, path: &str) -> Result<(i32, i32), String> {
    let x = x()?;
    let mut picture = draw(x, window.0)?;
    let frame = Bounds { x: picture.left, y: picture.top, width: picture.width, height: picture.height };
    for dialog in owned_by(x, window.0) {
        keep_inside(x, dialog, &frame);
        // A dialog closed between the list and its drawing leaves the window as it is.
        if let Ok(over) = draw(x, dialog) {
            paste(&mut picture, &over);
        }
    }
    std::fs::write(path, &picture.pixels).map_err(|err| format!("Could not write the capture: {err}"))?;
    Ok((picture.width, picture.height))
}

// How far to move [start, end) so that it lies in [low, high): its start wins when it is the longer one.
fn shift_into(start: i32, end: i32, low: i32, high: i32) -> i32 {
    let back = if end > high { high - end } else { 0 };
    if start + back < low {
        low - start
    } else {
        back
    }
}

// A dialog that reaches past the window (a window manager that put it beside the window, a small window)
// is moved into it, as the person would drag it: what falls outside the capture can be neither seen nor
// clicked. The window manager takes the move, for the frame of the dialog.
fn keep_inside(x: &X, dialog: Xid, frame: &Bounds) {
    let Some(shown) = bounds_of(x, dialog) else { return };
    let dx = shift_into(shown.x, shown.x + shown.width, frame.x, frame.x + frame.width);
    let dy = shift_into(shown.y, shown.y + shown.height, frame.y, frame.y + frame.height);
    if dx == 0 && dy == 0 {
        return;
    }
    let (left, top) = window_origin(x, top_level_of(x, dialog));
    if x.conn.configure_window(dialog, &ConfigureWindowAux::new().x(left + dx).y(top + dy)).is_err() || x.sync().is_err() {
        return;
    }
    // The window manager moves the frame once it read the request.
    for _ in 0..10 {
        sleep(Duration::from_millis(20));
        if bounds_of(x, dialog).is_some_and(|moved| moved.x != shown.x || moved.y != shown.y) {
            return;
        }
    }
}

// What falls outside the window, a dialog larger than it, is cut: the coworker may only act inside it.
fn paste(base: &mut Picture, over: &Picture) {
    let left = over.left.max(base.left);
    let right = (over.left + over.width).min(base.left + base.width);
    let top = over.top.max(base.top);
    let bottom = (over.top + over.height).min(base.top + base.height);
    if left >= right || top >= bottom {
        return;
    }
    let length = ((right - left) * 4) as usize;
    for row in top..bottom {
        let from = (((row - over.top) * over.width + (left - over.left)) * 4) as usize;
        let to = (((row - base.top) * base.width + (left - base.left)) * 4) as usize;
        base.pixels[to..to + length].copy_from_slice(&over.pixels[from..from + length]);
    }
}

// Without a compositing manager the server draws a window straight to the screen, under whatever covers it,
// the overlay of the session among them: redirected, the window keeps a picture of its own, which `read`
// takes. Done once the window is in front, so the picture it starts from is the window's, and kept for as
// long as the helper runs. Under a compositing manager the window is already redirected, and this changes
// nothing.
pub fn keep_drawn(x: &X, frame: Xid) {
    static KEPT: Mutex<Vec<Xid>> = Mutex::new(Vec::new());
    if !composite_ready(x) {
        return;
    }
    let mut kept = KEPT.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if kept.contains(&frame) {
        return;
    }
    if x.conn.composite_redirect_window(frame, Redirect::AUTOMATIC).is_ok_and(|cookie| cookie.check().is_ok()) {
        kept.push(frame);
    }
}

fn composite_ready(x: &X) -> bool {
    static READY: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *READY.get_or_init(|| {
        let present = x.conn.extension_information(composite::X11_EXTENSION_NAME).ok().flatten().is_some();
        present && x.conn.composite_query_version(0, 4).ok().and_then(|cookie| cookie.reply().ok()).is_some()
    })
}

// The pixels of a window as it drew itself: under a compositing window manager (GNOME, KDE), from the
// pixmap the server keeps of its frame, so a window under another one still shows whole. Without one, from
// the one `keep_drawn` asked for, and as the screen shows the window when even that failed.
fn read(x: &X, window: Xid, area: &Bounds) -> Result<Vec<u8>, String> {
    let (width, height) = (area.width as u16, area.height as u16);
    if composite_ready(x) {
        let frame = top_level_of(x, window);
        let origin = window_origin(x, frame);
        // The frame's pixmap holds its border too, around what its origin starts.
        let border = x.conn.get_geometry(frame).ok().and_then(|cookie| cookie.reply().ok()).map(|geometry| i32::from(geometry.border_width)).unwrap_or(0);
        let pixmap = x.conn.generate_id().map_err(fail)?;
        if x.conn.composite_name_window_pixmap(frame, pixmap).map_err(fail)?.check().is_ok() {
            let image = x.conn.get_image(ImageFormat::Z_PIXMAP, pixmap, (area.x - origin.0 + border) as i16, (area.y - origin.1 + border) as i16, width, height, !0).map_err(fail).and_then(|cookie| cookie.reply().map_err(fail));
            let _ = x.conn.free_pixmap(pixmap);
            let _ = x.conn.flush();
            if let Ok(image) = image {
                return Ok(image.data);
            }
        }
    }
    let origin = window_origin(x, window);
    let image = x.conn.get_image(ImageFormat::Z_PIXMAP, window, (area.x - origin.0) as i16, (area.y - origin.1) as i16, width, height, !0).map_err(fail)?.reply().map_err(|_| "Could not capture that window.".to_string())?;
    Ok(image.data)
}

fn window_origin(x: &X, window: Xid) -> (i32, i32) {
    x.conn.translate_coordinates(window, x.root, 0, 0).ok().and_then(|cookie| cookie.reply().ok()).map(|origin| (i32::from(origin.dst_x), i32::from(origin.dst_y))).unwrap_or((0, 0))
}

fn draw(x: &X, window: Xid) -> Result<Picture, String> {
    let area = bounds_of(x, window).ok_or("That window is not open any more.")?;
    let mut pixels = read(x, window, &area)?;
    let expected = (area.width * area.height * 4) as usize;
    // 32 bits a pixel is what every depth-24 and depth-32 visual takes; anything else is no picture to read.
    if pixels.len() < expected {
        return Err("Could not capture that window: its pixels are not 32 bits each.".into());
    }
    pixels.truncate(expected);
    // A window with an alpha channel (a client-side shadow) or none at all: the picture is opaque.
    for alpha in pixels.iter_mut().skip(3).step_by(4) {
        *alpha = 255;
    }
    Ok(Picture { pixels, width: area.width, height: area.height, left: area.x, top: area.y })
}
