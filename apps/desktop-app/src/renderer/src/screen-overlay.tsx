import { setBatteryReducesMotion } from '@rerun/ui/motion'
import { ScreenControlBanner, ScreenControlStage } from '@rerun/ui/screen-control'
import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'
import type { ScreenOverlayMessage } from '../../shared/ipc-channels'
import { mount } from './mount'
import { shellLocal } from './shell-local'

// What a person sees on their computer while a coworker drives one of its windows. Two windows of the
// shell show this page: the banner hanging from the top edge, the only one that takes clicks (Stop),
// and the stage over the whole screen, which lets every click through and draws the glowing edges, the
// outline of the window, the coworker's cursor and how to take the screen back.

// Below this width the hint at the bottom of the screen would sit on the work itself.
const HINT_MIN_WIDTH = 900

// The shortcut that stops the coworker (Control+Alt+Escape), as each system writes its keys.
const STOP_KEYS = (shellLocal()?.platform ?? 'mac') === 'mac' ? '⌃⌥⎋' : 'Ctrl+Alt+Esc'

function useOverlay(): ScreenOverlayMessage | null {
    const [view, setView] = useState<ScreenOverlayMessage | null>(null)
    useEffect(() => {
        const shell = shellLocal()
        let heard = false
        const show = (next: ScreenOverlayMessage | null) => {
            if (next) setBatteryReducesMotion(next.reduceMotion)
            setView(next)
        }
        const stop = shell?.onScreenOverlay(next => {
            heard = true
            show(next)
        })
        // The view sent while this page was still loading, unless a newer one came in meanwhile.
        void shell?.screenOverlay().then(next => {
            if (!heard) show(next)
        })
        return stop
    }, [])
    return view
}

function Banner({ view }: { view: ScreenOverlayMessage }) {
    const t = useTranslations('desktopApp.screen')
    const coworker = view.coworker.name
    const label =
        view.phase === 'driving'
            ? t.rich('using', { coworker, app: view.app, name: chunks => <span className="font-medium">{chunks}</span> })
            : view.phase === 'done'
              ? t('done', { coworker })
              : t('takenBack', { coworker })
    return <ScreenControlBanner phase={view.phase} coworker={view.coworker} label={label} stopLabel={t('stop')} onStop={() => shellLocal()?.stopScreen()} notch={view.notch} />
}

function Stage({ view }: { view: ScreenOverlayMessage }) {
    const t = useTranslations('desktopApp.screen')
    const box = { left: view.bounds.x - view.origin.x, top: view.bounds.y - view.origin.y, width: view.bounds.width, height: view.bounds.height }
    const cursor = view.cursor && { x: view.cursor.x - view.origin.x, y: view.cursor.y - view.origin.y }
    const hint = window.innerWidth < HINT_MIN_WIDTH ? undefined : t.rich('hint', { keys: () => <kbd className="rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-sans text-[11px] text-white">{STOP_KEYS}</kbd> })
    // `pointer`: the coworker holds the real mouse, the only way it drives a window so far.
    return <ScreenControlStage mode="pointer" phase={view.phase} coworker={view.coworker} window={box} windowVisible={view.windowVisible} cursor={cursor} hint={hint} className="fixed" />
}

function ScreenOverlay() {
    const view = useOverlay()
    const part = new URLSearchParams(location.search).get('part')
    if (!view) return null
    if (part === 'banner') {
        return (
            <div className="flex h-full items-start justify-center">
                <Banner view={view} />
            </div>
        )
    }
    return <Stage view={view} />
}

mount(<ScreenOverlay />)
