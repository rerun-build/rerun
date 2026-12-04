use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Power::{RegisterPowerSettingNotification, POWERBROADCAST_SETTING};
use windows_sys::Win32::System::SystemServices::GUID_CONSOLE_DISPLAY_STATE;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, PostThreadMessageW, RegisterClassW, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, DEVICE_NOTIFY_WINDOW_HANDLE, HHOOK, KBDLLHOOKSTRUCT, LLKHF_INJECTED, LLMHF_INJECTED, MSG, MSLLHOOKSTRUCT, PBT_POWERSETTINGCHANGE, WH_KEYBOARD_LL,
    WH_MOUSE_LL, WM_APP, WM_POWERBROADCAST, WNDCLASSW,
};

use crate::input::TAG;
use crate::send;

// The person's own input, seen through low-level hooks, and whether the display is off. Both live on a
// thread of their own whose message loop Windows calls the hooks from.

const WM_WATCH: u32 = WM_APP + 1;
// One "human" event at most this often: the app only needs the first.
const HUMAN_EVERY_MS: u64 = 250;

static THREAD: AtomicU32 = AtomicU32::new(0);
static DISPLAY_OFF: AtomicBool = AtomicBool::new(false);
static LAST_HUMAN: AtomicU64 = AtomicU64::new(0);
static REPLY: Mutex<Option<Sender<Result<(), String>>>> = Mutex::new(None);

struct Hooks {
    mouse: HHOOK,
    keyboard: HHOOK,
}
// Only the watch thread touches them.
static mut HOOKS: Option<Hooks> = None;

pub fn display_asleep() -> bool {
    DISPLAY_OFF.load(Ordering::Relaxed)
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|elapsed| elapsed.as_millis() as u64).unwrap_or(0)
}

fn human(kind: &str) {
    let now = now_ms();
    if now.saturating_sub(LAST_HUMAN.load(Ordering::Relaxed)) < HUMAN_EVERY_MS {
        return;
    }
    LAST_HUMAN.store(now, Ordering::Relaxed);
    send(&serde_json::json!({ "event": "human", "kind": kind }));
}

// An event is the coworker's only when it was injected and carries the tag: another program's input
// (a remote desktop, the on-screen keyboard) is the person's.
unsafe extern "system" fn mouse_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let event = &*(lparam as *const MSLLHOOKSTRUCT);
        if !(event.flags & LLMHF_INJECTED != 0 && event.dwExtraInfo == TAG) {
            if crate::tracing() {
                crate::trace(&format!("human mouse: message {wparam:#x} flags {:#x} extra {:#x} at {},{}", event.flags, event.dwExtraInfo, event.pt.x, event.pt.y));
            }
            human("mouse");
        }
    }
    CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
}

unsafe extern "system" fn keyboard_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let event = &*(lparam as *const KBDLLHOOKSTRUCT);
        if !(event.flags & LLKHF_INJECTED != 0 && event.dwExtraInfo == TAG) {
            if crate::tracing() {
                crate::trace(&format!("human keyboard: vk {:#x} flags {:#x} extra {:#x}", event.vkCode, event.flags, event.dwExtraInfo));
            }
            human("keyboard");
        }
    }
    CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
}

unsafe fn switch(on: bool) -> Result<(), String> {
    #[allow(static_mut_refs)]
    let hooks = &mut HOOKS;
    if !on {
        if let Some(current) = hooks.take() {
            UnhookWindowsHookEx(current.mouse);
            UnhookWindowsHookEx(current.keyboard);
        }
        return Ok(());
    }
    if hooks.is_some() {
        return Ok(());
    }
    let module = GetModuleHandleW(std::ptr::null());
    let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), module, 0);
    let keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), module, 0);
    if mouse.is_null() || keyboard.is_null() {
        if !mouse.is_null() {
            UnhookWindowsHookEx(mouse);
        }
        if !keyboard.is_null() {
            UnhookWindowsHookEx(keyboard);
        }
        return Err("Windows did not let Rerun watch the mouse and keyboard.".into());
    }
    *hooks = Some(Hooks { mouse, keyboard });
    Ok(())
}

unsafe extern "system" fn window_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if message == WM_POWERBROADCAST && wparam as u32 == PBT_POWERSETTINGCHANGE {
        let setting = &*(lparam as *const POWERBROADCAST_SETTING);
        let (got, wanted) = (setting.PowerSetting, GUID_CONSOLE_DISPLAY_STATE);
        let display = got.data1 == wanted.data1 && got.data2 == wanted.data2 && got.data3 == wanted.data3 && got.data4 == wanted.data4;
        if display && setting.DataLength >= 1 {
            // 0 off, 1 on, 2 dimmed.
            DISPLAY_OFF.store(setting.Data[0] == 0, Ordering::Relaxed);
        }
        return 1;
    }
    DefWindowProcW(hwnd, message, wparam, lparam)
}

pub fn start() {
    let (ready, started) = channel();
    std::thread::spawn(move || unsafe {
        let module = GetModuleHandleW(std::ptr::null());
        let class: Vec<u16> = "RerunScreenHelper\0".encode_utf16().collect();
        let mut window_class: WNDCLASSW = std::mem::zeroed();
        window_class.lpfnWndProc = Some(window_proc);
        window_class.hInstance = module;
        window_class.lpszClassName = class.as_ptr();
        RegisterClassW(&window_class);
        // A hidden top-level window: the display's power notifications are not sent to message-only ones.
        let hwnd = CreateWindowExW(0, class.as_ptr(), class.as_ptr(), 0, 0, 0, 0, 0, std::ptr::null_mut(), std::ptr::null_mut(), module, std::ptr::null());
        if !hwnd.is_null() {
            RegisterPowerSettingNotification(hwnd, &GUID_CONSOLE_DISPLAY_STATE, DEVICE_NOTIFY_WINDOW_HANDLE);
        }
        let mut message: MSG = std::mem::zeroed();
        // Gives the thread its message queue before anyone posts to it.
        windows_sys::Win32::UI::WindowsAndMessaging::PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, 0);
        THREAD.store(windows_sys::Win32::System::Threading::GetCurrentThreadId(), Ordering::SeqCst);
        let _ = ready.send(());
        while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {
            if message.hwnd.is_null() && message.message == WM_WATCH {
                let result = switch(message.wParam != 0);
                if let Some(reply) = REPLY.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take() {
                    let _ = reply.send(result);
                }
                continue;
            }
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    });
    let _ = started.recv_timeout(Duration::from_secs(5));
}

pub fn set(on: bool) -> Result<(), String> {
    let thread = THREAD.load(Ordering::SeqCst);
    if thread == 0 {
        return Err("The watch of the mouse and keyboard did not start.".into());
    }
    let (reply, answer) = channel();
    *REPLY.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(reply);
    if unsafe { PostThreadMessageW(thread, WM_WATCH, on as usize, 0) } == 0 {
        return Err("The watch of the mouse and keyboard is gone.".into());
    }
    answer.recv_timeout(Duration::from_secs(5)).map_err(|_| "The watch of the mouse and keyboard did not answer.".to_string())?
}
