use std::ffi::c_void;

use windows_sys::Win32::Foundation::{HWND, RECT};
use windows_sys::Win32::Graphics::Gdi::{CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS};
use windows_sys::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetWindowRect, SetWindowPos, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER};

use crate::desktop::{bounds_of, owned_by, Window};

// Asks the window to draw itself, including what the GPU renders (Chrome, Edge): it shows the window
// alone, even under another one, as `screencapture -l` does on the Mac.
const PW_RENDERFULLCONTENT: PRINT_WINDOW_FLAGS = 2;

// BGRA rows, top first, and where the top-left pixel sits on the screen.
struct Picture {
    pixels: Vec<u8>,
    width: i32,
    height: i32,
    left: i32,
    top: i32,
}

// The window, cut to the frame the screen shows, with the dialogs it opened (a file picker) drawn over
// it where they are, written to `path` as raw BGRA rows, top first: the app reads them with
// `nativeImage.createFromBitmap`.
pub fn to_file(window: Window, path: &str) -> Result<(i32, i32), String> {
    let mut picture = draw(window.0)?;
    let frame = bounds_of(window.0);
    for dialog in owned_by(window.0) {
        keep_inside(dialog, &frame);
        // A dialog closed between the list and its drawing leaves the window as it is.
        if let Ok(over) = draw(dialog) {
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

// A dialog that reaches past the window (a small window, a picker reopened where it was last) is moved
// into it, as the person would drag it: what falls outside the capture can be neither seen nor clicked.
fn keep_inside(dialog: HWND, frame: &RECT) {
    let shown = bounds_of(dialog);
    let dx = shift_into(shown.left, shown.right, frame.left, frame.right);
    let dy = shift_into(shown.top, shown.bottom, frame.top, frame.bottom);
    if dx == 0 && dy == 0 {
        return;
    }
    let mut outer = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    if unsafe { GetWindowRect(dialog, &mut outer) } != 0 {
        unsafe { SetWindowPos(dialog, std::ptr::null_mut(), outer.left + dx, outer.top + dy, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE) };
    }
}

// What still falls outside the window, a dialog larger than it, is cut: the coworker may only act inside it.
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

fn draw(hwnd: HWND) -> Result<Picture, String> {
    let mut outer = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    if unsafe { GetWindowRect(hwnd, &mut outer) } == 0 {
        return Err("That window is not open any more.".into());
    }
    let visible = bounds_of(hwnd);
    let (width, height) = (outer.right - outer.left, outer.bottom - outer.top);
    if width <= 0 || height <= 0 {
        return Err("That window has no size.".into());
    }
    let left = (visible.left - outer.left).clamp(0, width - 1);
    let top = (visible.top - outer.top).clamp(0, height - 1);
    let cut_width = (visible.right - visible.left).clamp(1, width - left);
    let cut_height = (visible.bottom - visible.top).clamp(1, height - top);

    let mut pixels = Vec::with_capacity((cut_width * cut_height * 4) as usize);
    unsafe {
        let screen = GetDC(std::ptr::null_mut());
        let memory = CreateCompatibleDC(screen);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB, ..std::mem::zeroed() };
        let mut bits: *mut c_void = std::ptr::null_mut();
        let bitmap = CreateDIBSection(memory, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
        if bitmap.is_null() || bits.is_null() {
            DeleteDC(memory);
            ReleaseDC(std::ptr::null_mut(), screen);
            return Err("Could not capture that window.".into());
        }
        let previous = SelectObject(memory, bitmap);
        let drawn = PrintWindow(hwnd, memory, PW_RENDERFULLCONTENT) != 0;
        if drawn {
            let all = std::slice::from_raw_parts(bits as *const u8, (width * height * 4) as usize);
            for row in top..top + cut_height {
                let start = ((row * width + left) * 4) as usize;
                pixels.extend_from_slice(&all[start..start + (cut_width * 4) as usize]);
            }
        }
        SelectObject(memory, previous);
        DeleteObject(bitmap);
        DeleteDC(memory);
        ReleaseDC(std::ptr::null_mut(), screen);
        if !drawn {
            return Err("Could not capture that window.".into());
        }
    }
    // PrintWindow leaves the alpha at zero: the picture is opaque.
    for alpha in pixels.iter_mut().skip(3).step_by(4) {
        *alpha = 255;
    }
    Ok(Picture { pixels, width: cut_width, height: cut_height, left: outer.left + left, top: outer.top + top })
}
