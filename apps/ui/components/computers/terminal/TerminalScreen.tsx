'use client'

import '@xterm/xterm/css/xterm.css'

import { detectMobileOs, type TerminalKind } from '@rerun/contracts'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useTranslations } from 'next-intl'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'

import { isApplePlatform } from '@/lib/platform'
import { cn } from '@/lib/utils'

import { readAndroidKeyboard } from './android-keyboard'
import { TerminalLink } from './terminal-link'
import { readTerminalTheme } from './terminal-theme'
import type { ConnectTerminal, TerminalStatus } from './types'

const SCROLLBACK_LINES = 10_000
const FONT_PX = 12

export type ArrowKey = 'up' | 'down' | 'left' | 'right'
const ARROW_CODE: Record<ArrowKey, string> = { up: 'A', down: 'B', right: 'C', left: 'D' }

// Enter, Tab, Escape, an arrow, Ctrl and a letter.
const CONTROL_KEY = /[\x00-\x1f]/

export type TerminalScreenHandle = {
    // As if typed on the keyboard.
    type: (data: string) => void
    arrow: (key: ArrowKey) => void
    focus: () => void
    reconnect: () => void
}

export type TerminalScreenProps = {
    kind: TerminalKind
    connect: ConnectTerminal
    onStatus: (status: TerminalStatus) => void
    // What the keyboard sends, changed on its way: Ctrl held on the key bar.
    onKeys?: (data: string) => string
    ref?: Ref<TerminalScreenHandle>
    className?: string
}

// Ctrl+C copies what is selected and Ctrl+V pastes, as everywhere else on Windows and Linux. A Mac has
// ⌘ for both and never takes Ctrl from the shell.
function isClipboardShortcut(event: KeyboardEvent, selected: boolean): boolean {
    if (isApplePlatform() || !event.ctrlKey || event.altKey || event.metaKey) return false
    const key = event.key.toLowerCase()
    return key === 'v' || (key === 'c' && selected)
}

// The terminal itself, drawn by xterm and fed by its own socket for as long as it is mounted.
export default function TerminalScreen({ kind, connect, onStatus, onKeys, ref, className }: TerminalScreenProps) {
    const t = useTranslations('computers.terminal')
    const label = t('command')
    const host = useRef<HTMLDivElement>(null)
    const live = useRef<{ term: Terminal; link: TerminalLink; keyboard?: ReturnType<typeof readAndroidKeyboard> } | null>(null)
    const wantsFocus = useRef(false)
    const latest = useRef({ connect, onStatus, onKeys })
    useEffect(() => {
        latest.current = { connect, onStatus, onKeys }
    })

    useImperativeHandle(
        ref,
        () => ({
            type: data => live.current?.term.input(data),
            arrow: key => {
                const term = live.current?.term
                term?.input(`\x1b${term.modes.applicationCursorKeysMode ? 'O' : '['}${ARROW_CODE[key]}`)
            },
            focus: () => {
                wantsFocus.current = true
                live.current?.term.focus()
            },
            reconnect: () => {
                live.current?.keyboard?.forget()
                live.current?.link.reconnect()
            },
        }),
        [],
    )

    useEffect(() => {
        const element = host.current
        if (!element) return
        const watched = kind === 'job'
        const fontFamily = getComputedStyle(element).fontFamily
        let stop: (() => void) | undefined
        let left = false

        const start = () => {
            if (left) return
            // A job's log is a file: its lines end without the return a terminal needs.
            const term = new Terminal({ convertEol: watched, disableStdin: watched, cursorBlink: !watched, cursorInactiveStyle: watched ? 'none' : 'outline', fontFamily, fontSize: FONT_PX, lineHeight: 1.25, scrollback: SCROLLBACK_LINES, minimumContrastRatio: 4.5, theme: readTerminalTheme(element) })
            const fit = new FitAddon()
            // Folded, the window has no size: the shell keeps the one it had.
            const fitNow = () => void (element.offsetWidth > 0 && element.offsetHeight > 0 && fit.fit())
            const link = new TerminalLink({
                kind,
                connect: () => latest.current.connect(),
                onStatus: status => latest.current.onStatus(status),
                size: () => ({ cols: term.cols, rows: term.rows }),
                write: (data, read) => term.write(data, read),
                clear: () => term.reset(),
            })
            term.loadAddon(fit)
            term.open(element)
            term.textarea?.setAttribute('aria-label', label)
            term.attachCustomKeyEventHandler(event => !watched && !isClipboardShortcut(event, term.hasSelection()))
            const android = !watched && detectMobileOs(navigator.userAgent) === 'android'
            const keyboard = android && term.textarea ? readAndroidKeyboard(element, term.textarea, data => term.input(data)) : undefined
            term.onData(data => {
                const keys = latest.current.onKeys?.(data) ?? data
                link.input(keys)
                if (CONTROL_KEY.test(keys)) keyboard?.forget()
            })
            term.onResize(size => link.resize(size))
            fitNow()

            const resized = new ResizeObserver(fitNow)
            resized.observe(element)
            const recolored = new MutationObserver(() => (term.options.theme = readTerminalTheme(element)))
            recolored.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })

            live.current = { term, link, keyboard }
            if (wantsFocus.current) term.focus()
            void link.open()
            stop = () => {
                live.current = null
                resized.disconnect()
                recolored.disconnect()
                keyboard?.stop()
                link.close()
                term.dispose()
            }
        }

        // xterm measures its letters once: the font must be there first.
        void document.fonts.load(`${FONT_PX}px ${fontFamily}`).then(start, start)
        return () => {
            left = true
            stop?.()
        }
    }, [kind, label])

    return <div ref={host} className={cn('font-mono [&_.xterm]:h-full [&_.xterm-viewport]:bg-transparent! [&_.xterm-helper-textarea]:text-base!', className)} />
}
