'use client'

import { track } from '@rerun/analytics/client'
import { youtubeEmbedUrl, youtubeThumbnailUrls } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Volume2 } from '@/lib/icons'

import { Buddies } from './Buddies'
import { readPlayerMessage, YOUTUBE_ORIGIN } from './player-message'

const VIDEO = 'https://www.youtube.com/watch?v=7ej7y-Ah6h8'
const MILESTONES = [25, 50, 75, 100] as const

type Watched = { played: boolean; percent: number }

// A browser only starts a video by itself without its sound, which one tap turns on.
function Player({ onWatch }: { onWatch: (watched: Watched) => void }) {
    const t = useTranslations('organization.gettingStarted.video')
    const frame = useRef<HTMLIFrameElement>(null)
    const [loaded, setLoaded] = useState(false)
    const [muted, setMuted] = useState(true)
    const send = (message: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), YOUTUBE_ORIGIN)
    const command = (func: string, args: unknown[] = []) => send({ event: 'command', func, args })
    const turnOnSound = () => {
        command('unMute')
        command('setVolume', [100])
        command('playVideo')
        setMuted(false)
    }

    useEffect(() => {
        const watched = { played: false, percent: 0 }
        const listen = (event: MessageEvent) => {
            if (event.origin !== YOUTUBE_ORIGIN || event.source !== frame.current?.contentWindow) return
            const { playing, percent } = readPlayerMessage(event.data)
            if (playing && !watched.played) {
                watched.played = true
                track('white_label_welcome_video_played', {})
            }
            if (percent > watched.percent) {
                for (const milestone of MILESTONES) if (watched.percent < milestone && percent >= milestone) track('white_label_welcome_video_progress', { percent: milestone })
                watched.percent = percent
            }
            onWatch(watched)
        }
        window.addEventListener('message', listen)
        return () => window.removeEventListener('message', listen)
    }, [onWatch])

    return (
        <div className="relative aspect-video overflow-hidden rounded-2xl bg-black shadow-[0_1px_2px_rgb(0_0_0/0.06),0_24px_48px_-24px_rgb(22_9_78/0.55)] ring-1 ring-black/5 dark:ring-white/10">
            <img src={youtubeThumbnailUrls(VIDEO)?.sharp} alt="" className="absolute inset-0 size-full object-cover" />
            <motion.iframe
                ref={frame}
                initial={false}
                animate={{ opacity: loaded ? 1 : 0 }}
                transition={MOTION.fade.transition}
                onLoad={() => {
                    setLoaded(true)
                    send({ event: 'listening' })
                }}
                src={`${youtubeEmbedUrl(VIDEO, { autoplay: true })}&mute=1&playsinline=1&enablejsapi=1`}
                title={t('play')}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="absolute inset-0 size-full"
            />
            <AnimatePresence>
                {muted && (
                    <motion.button
                        key="sound"
                        {...MOTION.pop}
                        type="button"
                        onClick={turnOnSound}
                        className="absolute start-3 top-3 flex h-9 items-center gap-2 rounded-full bg-black/65 ps-3 pe-3.5 text-sm font-medium text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md transition-colors duration-(--motion-fast) ease-standard hover:bg-black/80"
                    >
                        <Volume2 className="size-4" aria-hidden />
                        {t('sound')}
                    </motion.button>
                )}
            </AnimatePresence>
        </div>
    )
}

// Right after the sign-up, once: what a white label console gives the agency's clients.
export function WelcomeVideo({ name, open, onClose }: { name: string; open: boolean; onClose: () => void }) {
    const t = useTranslations('organization.gettingStarted.video')
    const watched = useRef<Watched>({ played: false, percent: 0 })
    const [remember] = useState(() => (next: Watched) => {
        watched.current = { ...next }
    })
    useEffect(() => {
        if (open) track('white_label_welcome_video_shown', {})
    }, [open])
    const close = (action: 'skip' | 'done' | 'close') => {
        track('white_label_welcome_video_closed', { action, played: watched.current.played, max_percent: Math.round(watched.current.percent) })
        onClose()
    }
    return (
        <Dialog open={open} onOpenChange={next => !next && close('close')}>
            <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-2xl">
                <div className="space-y-1.5 px-5 pt-7 pe-12 sm:px-8">
                    <DialogTitle className="text-2xl leading-tight font-semibold tracking-[-0.03em] text-balance break-words sm:text-[2rem]">{t('title', { name })}</DialogTitle>
                    <DialogDescription className="text-base text-pretty text-muted-foreground">{t('lead')}</DialogDescription>
                </div>
                <div className="relative px-5 pt-14 sm:px-8">
                    <Buddies className="absolute end-9 top-0 sm:end-14" />
                    <Player onWatch={remember} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8 sm:py-5">
                    <Button variant="ghost" className="-ms-3 text-muted-foreground" onClick={() => close('skip')}>
                        {t('skip')}
                    </Button>
                    <Button onClick={() => close('done')}>{t('start')}</Button>
                </div>
            </DialogContent>
        </Dialog>
    )
}
