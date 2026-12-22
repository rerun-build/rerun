import type { NotchIslandNotch } from '@rerun/contracts'

export type ScreenControlPhase = 'driving' | 'taken-back' | 'done'

// `background`: the coworker clicks and types into its window without the mouse (macOS, RER-1522),
// the person keeps working beside it. `pointer`: it holds the real mouse, the person has lost it.
export type ScreenControlMode = 'background' | 'pointer'

export type ScreenControlBox = { left: number; top: number; width: number; height: number }

export type ScreenControlCoworker = { id: string; name: string }

// The camera notch of a MacBook's screen, as the desktop app measures it.
export type ScreenControlNotch = NotchIslandNotch
