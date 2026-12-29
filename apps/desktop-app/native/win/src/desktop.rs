use std::collections::{HashMap, HashSet};
use std::ffi::c_void;
use std::sync::Mutex;
use std::thread::sleep;
use std::time::Duration;

use serde_json::{json, Value};
use windows_sys::Win32::Foundation::{CloseHandle, BOOL, FILETIME, HANDLE, HWND, LPARAM, POINT, RECT};
use windows_sys::core::{GUID, HRESULT};
use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DWM_CLOAKED_SHELL};
use windows_sys::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows_sys::Win32::Security::{GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenIntegrityLevel, TOKEN_MANDATORY_LABEL, TOKEN_QUERY};
use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows_sys::Win32::System::StationsAndDesktops::{CloseDesktop, GetUserObjectInformationW, OpenInputDesktop, DESKTOP_READOBJECTS, UOI_NAME};
use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentProcess, GetCurrentProcessId, GetCurrentThreadId, GetProcessTimes, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::VK_MENU;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumChildWindows, EnumWindows, GetAncestor, GetClassNameW, GetForegroundWindow, GetLastActivePopup, GetWindow, GetWindowLongW, GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, SetForegroundWindow, ShowWindow, WindowFromPoint, GA_ROOT, GA_ROOTOWNER, GWL_EXSTYLE, GW_OWNER, SW_RESTORE,
    WS_EX_TOOLWINDOW,
};

use crate::input;

// The smallest window worth listing, as on the Mac.
const MIN_WIDTH: i32 = 80;
const MIN_HEIGHT: i32 = 60;

#[derive(Clone, Copy)]
pub struct Window(pub HWND);

pub fn id_of(hwnd: HWND) -> String {
    (hwnd as usize).to_string()
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn from_wide(buffer: &[u16]) -> String {
    let end = buffer.iter().position(|unit| *unit == 0).unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..end])
}

fn title_of(hwnd: HWND) -> String {
    let length = unsafe { GetWindowTextLengthW(hwnd) };
    if length <= 0 {
        return String::new();
    }
    let mut buffer = vec![0u16; length as usize + 1];
    let copied = unsafe { GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
    String::from_utf16_lossy(&buffer[..copied.max(0) as usize])
}

fn class_of(hwnd: HWND) -> String {
    let mut buffer = [0u16; 256];
    let copied = unsafe { GetClassNameW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
    String::from_utf16_lossy(&buffer[..copied.max(0) as usize])
}

fn cloaking(hwnd: HWND) -> u32 {
    let mut value: u32 = 0;
    let result = unsafe { DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, &mut value as *mut u32 as *mut c_void, std::mem::size_of::<u32>() as u32) };
    if result == 0 {
        value
    } else {
        0
    }
}

fn cloaked(hwnd: HWND) -> bool {
    cloaking(hwnd) != 0
}

// IVirtualDesktopManager, the documented part of virtual desktops (shobjidl_core.h), which windows-sys
// declares no vtable for.
#[repr(C)]
struct VirtualDesktopManagerVtbl {
    _query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    _add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    _release: unsafe extern "system" fn(*mut c_void) -> u32,
    is_window_on_current_virtual_desktop: unsafe extern "system" fn(*mut c_void, HWND, *mut BOOL) -> HRESULT,
}

const CLSID_VIRTUAL_DESKTOP_MANAGER: GUID = GUID::from_u128(0xaa509086_5ca9_4c25_8f95_589d3c07b48a);
const IID_IVIRTUAL_DESKTOP_MANAGER: GUID = GUID::from_u128(0xa5cd92ff_29be_454c_8d04_d82879fb3f1b);

// The manager lives as long as the helper, on the thread that answers requests.
thread_local! {
    static DESKTOPS: Option<usize> = virtual_desktop_manager();
}

fn virtual_desktop_manager() -> Option<usize> {
    unsafe { CoInitializeEx(std::ptr::null(), COINIT_MULTITHREADED as u32) };
    let mut manager: *mut c_void = std::ptr::null_mut();
    let result = unsafe { CoCreateInstance(&CLSID_VIRTUAL_DESKTOP_MANAGER, std::ptr::null_mut(), CLSCTX_ALL, &IID_IVIRTUAL_DESKTOP_MANAGER, &mut manager) };
    (result >= 0 && !manager.is_null()).then_some(manager as usize)
}

// Windows cloaks the windows of the other virtual desktops: they stay open, with their place on the
// screen, and come back when the person switches to their desktop. A Store app it keeps suspended is
// cloaked by the shell too, on this desktop: that one is no window a person sees.
fn on_other_desktop(hwnd: HWND) -> bool {
    if cloaking(hwnd) & DWM_CLOAKED_SHELL == 0 {
        return false;
    }
    DESKTOPS.with(|manager| {
        let Some(manager) = *manager else { return false };
        let manager = manager as *mut c_void;
        let vtable = unsafe { &**(manager as *mut *const VirtualDesktopManagerVtbl) };
        let mut on_current: BOOL = 1;
        let result = unsafe { (vtable.is_window_on_current_virtual_desktop)(manager, hwnd, &mut on_current) };
        result >= 0 && on_current == 0
    })
}

// The frame as the screen shows it, without the invisible borders Windows keeps for resizing.
pub fn bounds_of(hwnd: HWND) -> RECT {
    let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    let result = unsafe { DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut rect as *mut RECT as *mut c_void, std::mem::size_of::<RECT>() as u32) };
    if result != 0 {
        unsafe { GetWindowRect(hwnd, &mut rect) };
    }
    rect
}

unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let windows = &mut *(lparam as *mut Vec<HWND>);
    windows.push(hwnd);
    1
}

fn top_level_windows() -> Vec<HWND> {
    let mut windows: Vec<HWND> = Vec::new();
    unsafe { EnumWindows(Some(collect), &mut windows as *mut Vec<HWND> as LPARAM) };
    windows
}

// The window a dialog belongs to: a file picker is a window of its own, owned by the one that opened it,
// and Chromium runs it in another process, so its pid says nothing.
fn owner_of(hwnd: HWND) -> Option<HWND> {
    let owner = unsafe { GetAncestor(hwnd, GA_ROOTOWNER) };
    (!owner.is_null() && owner != hwnd).then_some(owner)
}

// A window as a person sees one: shown, with a title, and no tool window (a menu, a tooltip, a list
// dropped from a field), on this virtual desktop or another one. Those are the ones listed, and the
// dialogs drawn over the window they belong to.
fn shown_as_window(hwnd: HWND) -> bool {
    if unsafe { IsWindowVisible(hwnd) } == 0 || unsafe { IsIconic(hwnd) } != 0 || (cloaked(hwnd) && !on_other_desktop(hwnd)) {
        return false;
    }
    if unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_TOOLWINDOW != 0 {
        return false;
    }
    !title_of(hwnd).trim().is_empty()
}

// The dialogs a window opened and shows, back to front, to be drawn over it: the ones the list leaves to
// that window.
pub fn owned_by(hwnd: HWND) -> Vec<HWND> {
    top_level_windows().into_iter().rev().filter(|window| *window != hwnd && owner_of(*window) == Some(hwnd) && shown_as_window(*window)).collect()
}

// A Store app draws inside a frame window of ApplicationFrameHost: its own process owns the CoreWindow
// child, and that is the app the person sees.
fn pid_of(hwnd: HWND) -> u32 {
    let mut pid: u32 = 0;
    unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
    if class_of(hwnd) == "ApplicationFrameWindow" {
        let mut children: Vec<HWND> = Vec::new();
        unsafe { EnumChildWindows(hwnd, Some(collect), &mut children as *mut Vec<HWND> as LPARAM) };
        for child in children {
            if class_of(child) == "Windows.UI.Core.CoreWindow" {
                let mut child_pid: u32 = 0;
                unsafe { GetWindowThreadProcessId(child, &mut child_pid) };
                if child_pid != 0 {
                    return child_pid;
                }
            }
        }
    }
    pid
}

struct Process {
    app: String,
    elevated: bool,
}

// By pid and creation time: Windows hands a pid to a new process soon after the old one quits.
type ProcessCache = HashMap<(u32, u64), (String, bool)>;
static PROCESSES: Mutex<Option<ProcessCache>> = Mutex::new(None);

fn created_at(process: HANDLE) -> Option<u64> {
    let blank = || FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let (mut created, mut exited, mut kernel, mut user) = (blank(), blank(), blank(), blank());
    let ok = unsafe { GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user) };
    (ok != 0).then(|| (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime))
}

fn image_path(process: HANDLE) -> Option<String> {
    let mut buffer = vec![0u16; 32_768];
    let mut size = buffer.len() as u32;
    let ok = unsafe { QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buffer.as_mut_ptr(), &mut size) };
    (ok != 0).then(|| String::from_utf16_lossy(&buffer[..size as usize]))
}

// The name people know an app by: "Google Chrome", from the FileDescription of its program, which is
// what the Mac's window list calls the owner.
fn description_of(path: &str) -> Option<String> {
    let path = wide(path);
    let size = unsafe { GetFileVersionInfoSizeW(path.as_ptr(), std::ptr::null_mut()) };
    if size == 0 {
        return None;
    }
    let mut data = vec![0u8; size as usize];
    if unsafe { GetFileVersionInfoW(path.as_ptr(), 0, size, data.as_mut_ptr() as *mut c_void) } == 0 {
        return None;
    }
    let mut translation: *mut c_void = std::ptr::null_mut();
    let mut length: u32 = 0;
    let query = wide("\\VarFileInfo\\Translation");
    let languages: Vec<(u16, u16)> = if unsafe { VerQueryValueW(data.as_ptr() as *const c_void, query.as_ptr(), &mut translation, &mut length) } != 0 && length >= 4 {
        let pairs = unsafe { std::slice::from_raw_parts(translation as *const u16, length as usize / 2) };
        pairs.chunks(2).map(|pair| (pair[0], pair[1])).collect()
    } else {
        vec![(0x0409, 0x04b0)]
    };
    for (language, codepage) in languages {
        let query = wide(&format!("\\StringFileInfo\\{language:04x}{codepage:04x}\\FileDescription"));
        let mut value: *mut c_void = std::ptr::null_mut();
        let mut units: u32 = 0;
        if unsafe { VerQueryValueW(data.as_ptr() as *const c_void, query.as_ptr(), &mut value, &mut units) } != 0 && units > 0 {
            let text = from_wide(unsafe { std::slice::from_raw_parts(value as *const u16, units as usize) }).trim().to_string();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }
    None
}

fn integrity_of(process: HANDLE) -> Option<u32> {
    let mut token: HANDLE = std::ptr::null_mut();
    if unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) } == 0 {
        return None;
    }
    let mut size: u32 = 0;
    unsafe { GetTokenInformation(token, TokenIntegrityLevel, std::ptr::null_mut(), 0, &mut size) };
    let mut buffer = vec![0u8; size.max(1) as usize];
    let ok = unsafe { GetTokenInformation(token, TokenIntegrityLevel, buffer.as_mut_ptr() as *mut c_void, size, &mut size) };
    unsafe { CloseHandle(token) };
    if ok == 0 {
        return None;
    }
    let label = unsafe { &*(buffer.as_ptr() as *const TOKEN_MANDATORY_LABEL) };
    let sid = label.Label.Sid;
    let count = unsafe { *GetSidSubAuthorityCount(sid) };
    if count == 0 {
        return None;
    }
    Some(unsafe { *GetSidSubAuthority(sid, count as u32 - 1) })
}

fn own_integrity() -> u32 {
    integrity_of(unsafe { GetCurrentProcess() }).unwrap_or(0x2000)
}

// Windows lets no app click or type in a process of a higher integrity than its own (UIPI): an app run
// as administrator, when Rerun is not. A process this one cannot even look into counts as one.
fn process(pid: u32) -> Process {
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        return Process { app: String::new(), elevated: true };
    }
    let key = created_at(handle).map(|created| (pid, created));
    let mut cache = PROCESSES.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let cache = cache.get_or_insert_with(HashMap::new);
    let known = key.and_then(|key| cache.get(&key).cloned());
    let (app, elevated) = match known {
        Some(found) => found,
        None => {
            let path = image_path(handle);
            let app = path.as_deref().and_then(description_of).or_else(|| path.as_deref().and_then(|path| std::path::Path::new(path).file_stem()).map(|stem| stem.to_string_lossy().into_owned())).unwrap_or_default();
            let elevated = integrity_of(handle).is_none_or(|level| level > own_integrity());
            if let Some(key) = key {
                cache.insert(key, (app.clone(), elevated));
            }
            (app, elevated)
        }
    };
    unsafe { CloseHandle(handle) };
    Process { app, elevated }
}

fn app_name(owner: &Process) -> &str {
    if owner.app.is_empty() {
        "chosen"
    } else {
        &owner.app
    }
}

fn listed(hwnd: HWND, parent_pid: u32) -> Option<Value> {
    if !shown_as_window(hwnd) {
        return None;
    }
    let title = title_of(hwnd);
    let pid = pid_of(hwnd);
    if pid == 0 || pid == parent_pid || pid == unsafe { GetCurrentProcessId() } {
        return None;
    }
    let rect = bounds_of(hwnd);
    let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
    if width < MIN_WIDTH || height < MIN_HEIGHT {
        return None;
    }
    let owner = process(pid);
    let mut window = json!({ "id": id_of(hwnd), "pid": pid, "app": owner.app, "title": title, "x": rect.left, "y": rect.top, "width": width, "height": height });
    if owner.elevated {
        window["elevated"] = true.into();
    }
    if on_other_desktop(hwnd) {
        window["otherDesktop"] = true.into();
    }
    if let Some(opener) = owner_of(hwnd) {
        window["owner"] = id_of(opener).into();
    }
    Some(window)
}

// Front to back, the order EnumWindows walks them in.
pub fn list(parent_pid: u32) -> Vec<Value> {
    let windows: Vec<Value> = top_level_windows().into_iter().filter_map(|hwnd| listed(hwnd, parent_pid)).collect();
    let alive: HashSet<u64> = windows.iter().filter_map(|window| window["pid"].as_u64()).collect();
    if let Some(cache) = PROCESSES.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).as_mut() {
        cache.retain(|(pid, _), _| alive.contains(&u64::from(*pid)));
    }
    windows
}

pub fn parse_id(id: &str) -> Option<HWND> {
    id.parse::<usize>().ok().filter(|value| *value != 0).map(|value| value as HWND)
}

// The window of a request, by its id; by its process and title for a caller that only has those.
pub fn find(id: Option<&str>, pid: u32, title: &str) -> Result<Window, String> {
    if let Some(hwnd) = id.and_then(parse_id) {
        if unsafe { IsWindow(hwnd) } != 0 {
            return Ok(Window(hwnd));
        }
        return Err("That window is not open any more.".into());
    }
    top_level_windows()
        .into_iter()
        .find(|hwnd| pid != 0 && pid_of(*hwnd) == pid && (title.is_empty() || title_of(*hwnd) == title) && unsafe { IsWindowVisible(*hwnd) } != 0)
        .map(Window)
        .ok_or_else(|| "That window is not open any more.".into())
}

fn contains(rect: &RECT, x: i32, y: i32) -> bool {
    x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom
}

fn hit(hwnd: HWND) -> Value {
    let mut found = json!({ "windowId": id_of(hwnd), "pid": pid_of(hwnd) });
    if let Some(opener) = owner_of(hwnd) {
        found["owner"] = id_of(opener).into();
    }
    found
}

// What a click at that point lands on: the top-level window under it, skipping the ones in `ignore`
// (the overlay, which lets every click through), with the window that opened it when it is a dialog.
pub fn window_at(x: f64, y: f64, ignore: &[String]) -> Value {
    let (x, y) = (x.round() as i32, y.round() as i32);
    let under = unsafe { WindowFromPoint(POINT { x, y }) };
    if !under.is_null() {
        let root = unsafe { GetAncestor(under, GA_ROOT) };
        let root = if root.is_null() { under } else { root };
        if !ignore.contains(&id_of(root)) {
            return hit(root);
        }
    }
    for hwnd in top_level_windows() {
        if ignore.contains(&id_of(hwnd)) || unsafe { IsWindowVisible(hwnd) } == 0 || cloaked(hwnd) {
            continue;
        }
        if contains(&bounds_of(hwnd), x, y) {
            return hit(hwnd);
        }
    }
    json!({})
}

pub fn elevated_message(hwnd: HWND) -> Option<String> {
    let owner = process(pid_of(hwnd));
    owner.elevated.then(|| format!("The {} window runs as administrator: Windows lets no other app click or type in it.", app_name(&owner)))
}

// The window in front is the chosen one, or a window it owns (its Find box, a file picker it opened):
// keys go where the coworker means them either way.
fn in_front(hwnd: HWND) -> bool {
    let mut window = unsafe { GetForegroundWindow() };
    for _ in 0..16 {
        if window.is_null() {
            return false;
        }
        if window == hwnd {
            return true;
        }
        window = unsafe { GetWindow(window, GW_OWNER) };
    }
    false
}

// Brings the window to the front, or the dialog it last opened, as Alt+Tab does. Windows lets a
// background process do it only while it shares the input of the window in front, or right after it
// sent the last input: the first try attaches to the front window's thread, the second taps Alt
// (tagged, so the watch ignores it) and tries again.
pub fn raise(window: Window) -> Result<(), String> {
    let hwnd = window.0;
    if let Some(message) = elevated_message(hwnd) {
        return Err(message);
    }
    // Brought to the front, it would switch the person's screen to its desktop.
    if on_other_desktop(hwnd) {
        return Err(format!("The {} window is on another desktop of this PC.", app_name(&process(pid_of(hwnd)))));
    }
    if unsafe { IsIconic(hwnd) } != 0 {
        unsafe { ShowWindow(hwnd, SW_RESTORE) };
    }
    if in_front(hwnd) {
        return Ok(());
    }
    let popup = unsafe { GetLastActivePopup(hwnd) };
    let target = if popup.is_null() { hwnd } else { popup };
    let front = unsafe { GetForegroundWindow() };
    let own_thread = unsafe { GetCurrentThreadId() };
    let front_thread = if front.is_null() { 0 } else { unsafe { GetWindowThreadProcessId(front, std::ptr::null_mut()) } };
    let attached = front_thread != 0 && front_thread != own_thread && unsafe { AttachThreadInput(own_thread, front_thread, 1) } != 0;
    unsafe {
        BringWindowToTop(target);
        SetForegroundWindow(target);
    }
    if attached {
        unsafe { AttachThreadInput(own_thread, front_thread, 0) };
    }
    if !in_front(hwnd) {
        input::tap(VK_MENU);
        unsafe { SetForegroundWindow(target) };
    }
    for _ in 0..5 {
        if in_front(hwnd) {
            return Ok(());
        }
        sleep(Duration::from_millis(20));
    }
    Err(format!("Windows kept another window in front of the {} window.", app_name(&process(pid_of(hwnd)))))
}

// The input desktop is "Default" while the person's session is open: the lock screen, and the secure
// desktop of a UAC prompt, are other desktops this process cannot open.
pub fn locked() -> bool {
    let desktop = unsafe { OpenInputDesktop(0, 0, DESKTOP_READOBJECTS) };
    if desktop.is_null() {
        return true;
    }
    let mut buffer = [0u16; 64];
    let mut needed: u32 = 0;
    let ok = unsafe { GetUserObjectInformationW(desktop as HANDLE, UOI_NAME, buffer.as_mut_ptr() as *mut c_void, (buffer.len() * 2) as u32, &mut needed) };
    unsafe { CloseDesktop(desktop) };
    ok == 0 || !from_wide(&buffer).eq_ignore_ascii_case("Default")
}
