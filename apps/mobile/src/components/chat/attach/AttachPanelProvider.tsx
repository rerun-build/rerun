import { useFocusEffect } from 'expo-router'
import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Keyboard, Platform, TextInput } from 'react-native'
import { useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'

import { useKeyboardHeight } from '@/lib/keyboard-height'
import { PANEL_TRAVEL } from '@/theme/motion'

import type { ComposerAttachment } from '../attachments'
import { useKeyboardShown } from '../useKeyboardShown'
import type { AttachAction } from './AttachRows'

// The + opens a short tray, recent photos over the other actions, that grows into the gallery or the camera.
export type AttachView = 'photos' | 'camera' | 'tray'

// Where what is picked goes. `room`: how many more files it takes. The pickers of the system say whether
// something was picked. `before`: what goes to the message ahead of the files, read once some were picked.
export type AttachTarget = { room: number; add: (added: ComposerAttachment[]) => void; pickPhotos: () => Promise<boolean>; pickFiles: (before?: () => ComposerAttachment[]) => Promise<boolean>; focus?: () => void; actions: AttachAction[] }

const DEFAULT_HEIGHT = Platform.OS === 'ios' ? 336 : 300
// Under it, what is up is the bar of a hardware keyboard.
const KEYBOARD_LEAST = 200
// Past it, no keyboard comes: a hardware one is plugged in, or the field is gone.
const KEYBOARD_PATIENCE_MS = 700
// Android puts the keyboard away as the window takes the focus back from the system's gallery: asked for in
// that same moment, it never comes.
const KEYBOARD_ASKED_AFTER_MS = Platform.OS === 'android' ? 150 : 0

type AttachPanel = {
    view: AttachView | null
    room: number
    height: SharedValue<number>
    // The height the keyboard or the panel takes at the bottom, whichever is taller: one replaces the other.
    covered: SharedValue<number>
    base: number
    show: (view: AttachView) => void
    open: (target: RefObject<AttachTarget>) => void
    close: (options?: { toKeyboard?: boolean }) => void
    target: () => AttachTarget | null
    sync: (target: RefObject<AttachTarget>, room: number) => void
    // The composer or the card that opened the panel is gone.
    detach: (target: RefObject<AttachTarget>) => void
}

const AttachPanelContext = createContext<AttachPanel | null>(null)

// Only inside an AttachPanelScope or an AttachSheetScope.
export function useAttachPanel(): AttachPanel {
    const panel = use(AttachPanelContext)
    if (!panel) throw new Error('Drawn outside the scope of an attach panel')
    return panel
}

export function AttachPanelProvider({ children }: { children: ReactNode }) {
    const [view, setView] = useState<AttachView | null>(null)
    const [room, setRoom] = useState(0)
    const [base, setBase] = useState(DEFAULT_HEIGHT)
    const { height: keyboard } = useKeyboardHeight()
    const height = useSharedValue(0)
    const covered = useDerivedValue(() => Math.max(keyboard.get(), height.get()))
    const target = useRef<RefObject<AttachTarget> | null>(null)
    const field = useRef<{ focus: () => void } | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

    const collapse = useCallback(() => {
        clearTimeout(timer.current)
        height.set(withTiming(0, PANEL_TRAVEL))
        timer.current = setTimeout(() => setView(null), PANEL_TRAVEL.duration)
    }, [height])

    // The keyboard is up over the panel, asked for or not: nothing left to see it go.
    useKeyboardShown(
        useCallback(() => {
            if (keyboard.get() < KEYBOARD_LEAST) return
            clearTimeout(timer.current)
            height.set(0)
            setView(null)
        }, [keyboard, height])
    )

    useFocusEffect(useCallback(() => () => collapse(), [collapse]))

    const panel = useMemo<AttachPanel>(
        () => ({
            view,
            room,
            height,
            covered,
            base,
            show: next => {
                // Asked for after a question of the system: the panel may have closed meanwhile.
                setView(current => (current === null ? null : next))
                if (next === 'tray') height.set(withTiming(base, PANEL_TRAVEL))
            },
            open: opener => {
                clearTimeout(timer.current)
                target.current = opener
                field.current = TextInput.State.currentlyFocusedInput() ?? null
                setRoom(opener.current.room)
                setView('tray')
                const up = keyboard.get()
                // Over a keyboard that is up, the panel is laid under it: the composer never moves.
                if (up >= KEYBOARD_LEAST) {
                    setBase(up)
                    height.set(up)
                } else height.set(withTiming(base, PANEL_TRAVEL))
                Keyboard.dismiss()
            },
            close: ({ toKeyboard = field.current !== null } = {}) => {
                const input = toKeyboard ? (field.current ?? (target.current?.current.focus ? { focus: target.current.current.focus } : null)) : null
                if (!input) return collapse()
                clearTimeout(timer.current)
                height.set(withTiming(base, PANEL_TRAVEL))
                const giveBack = () => {
                    input.focus()
                    timer.current = setTimeout(collapse, KEYBOARD_PATIENCE_MS)
                }
                if (KEYBOARD_ASKED_AFTER_MS === 0) giveBack()
                else timer.current = setTimeout(giveBack, KEYBOARD_ASKED_AFTER_MS)
            },
            target: () => target.current?.current ?? null,
            sync: (opener, next) => {
                if (target.current === opener) setRoom(next)
            },
            detach: opener => {
                if (target.current !== opener) return
                target.current = null
                field.current = null
                collapse()
            },
        }),
        [view, room, base, height, covered, keyboard, collapse]
    )
    return <AttachPanelContext value={panel}>{children}</AttachPanelContext>
}
