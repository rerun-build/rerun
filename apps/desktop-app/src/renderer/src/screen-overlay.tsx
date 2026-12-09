import { SquareIcon } from '@rerun/cloud/ui-icons'
import { BorderBeam } from '@rerun/ui'
import { CursorMark } from '@rerun/ui/cursors'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { Button, GlassStatus } from '@rerun/ui/primitives'
import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'
import type { ScreenOverlayMessage } from '../../shared/ipc-channels'
import { mount } from './mount'
import { shellLocal } from './shell-local'

// What a person sees on their computer while a coworker drives one of its windows. Two windows of the
// shell show this page: the banner at the top, the only one that takes clicks (Stop), and the stage
// over the whole screen, which lets every click through and draws the outline of the window, the
// coworker's cursor and how to take the screen back.

// Below this width the hint at the bottom of the screen would sit on the work itself.
const HINT_MIN_WIDTH = 900

// The shortcut that stops the coworker (Control+Alt+Escape), as each system writes its keys.
const STOP_KEYS = (shellLocal()?.platform ?? 'mac') === 'mac' ? '⌃⌥⎋' : 'Ctrl+Alt+Esc'

function useOverlay(): ScreenOverlayMessage | null {
    const [view, setView] = useState<ScreenOverlayMessage | null>(null)
    useEffect(() => shellLocal()?.onScreenOverlay(setView), [])
    return view
}

function Banner({ view }: { view: ScreenOverlayMessage }) {
    const t = useTranslations('desktopApp.screen')
    if (view.phase !== 'driving') {
        return (
            <div className="flex max-w-full items-center gap-2 rounded-full bg-zinc-900/90 py-1.5 pr-3.5 pl-1.5 text-sm whitespace-nowrap text-white shadow-xl backdrop-blur">
                <span className="dark contents">
                    <GlassStatus size="md" />
                </span>
                <span className="min-w-0 truncate">{view.phase === 'done' ? t('done', { coworker: view.coworker.name }) : t('takenBack', { coworker: view.coworker.name })}</span>
            </div>
        )
    }
    return (
        <div className="relative flex max-w-full items-center gap-2 overflow-hidden rounded-full bg-zinc-900/90 py-1 pr-1 pl-2 text-sm whitespace-nowrap text-white shadow-xl backdrop-blur">
            <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={5} />
            <AgentBuddy agentId={view.coworker.id} size={22} animated facing="right" />
            <span className="min-w-0 truncate">{t.rich('using', { coworker: view.coworker.name, app: view.app, name: chunks => <span className="font-medium">{chunks}</span> })}</span>
            <Button size="xs" variant="secondary" className="h-7 rounded-full" onClick={() => shellLocal()?.stopScreen()}>
                <SquareIcon className="size-3" />
                {t('stop')}
            </Button>
        </div>
    )
}

function Stage({ view }: { view: ScreenOverlayMessage }) {
    const t = useTranslations('desktopApp.screen')
    if (view.phase !== 'driving') return null
    const box = { left: view.bounds.x - view.origin.x, top: view.bounds.y - view.origin.y, width: view.bounds.width, height: view.bounds.height }
    const showHint = window.innerWidth >= HINT_MIN_WIDTH
    return (
        <div className="fixed inset-0">
            <div className="absolute rounded-[10px]" style={box}>
                <BorderBeam animated pattern="arcs" tone="brand" glow width={2} duration={6} />
            </div>
            {view.cursor && (
                <div className="absolute transition-[left,top] duration-300 ease-out" style={{ left: view.cursor.x - view.origin.x, top: view.cursor.y - view.origin.y }}>
                    <CursorMark name={view.coworker.name} color="var(--brand)" />
                </div>
            )}
            {showHint && (
                <p className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-zinc-900/80 px-3 py-1.5 text-xs whitespace-nowrap text-white/80 backdrop-blur">
                    {t.rich('hint', { keys: () => <kbd className="rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-sans text-[11px] text-white">{STOP_KEYS}</kbd> })}
                </p>
            )}
        </div>
    )
}

function ScreenOverlay() {
    const view = useOverlay()
    const part = new URLSearchParams(location.search).get('part')
    if (!view) return null
    if (part === 'banner') {
        return (
            <div className="flex h-full items-start justify-center pt-1">
                <Banner view={view} />
            </div>
        )
    }
    return <Stage view={view} />
}

mount(<ScreenOverlay />)
