use std::ffi::c_void;

use windows_sys::Win32::Foundation::RECT;
use windows_sys::Win32::Graphics::Gdi::{CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS};
use windows_sys::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowRect;

use crate::desktop::{bounds_of, Window};

// Asks the window to draw itself, including what the GPU renders (Chrome, Edge): it shows the window
// alone, even under another one, as `screencapture -l` does on the Mac.
const PW_RENDERFULLCONTENT: PRINT_WINDOW_FLAGS = 2;

// The window, cut to the frame the screen shows, written to `path` as raw BGRA rows, top first: the
// app reads them with `nativeImage.createFromBitmap`.
pub fn to_file(window: Window, path: &str) -> Result<(i32, i32), String> {
    let hwnd = window.0;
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
    std::fs::write(path, &pixels).map_err(|err| format!("Could not write the capture: {err}"))?;
    Ok((cut_width, cut_height))
}
