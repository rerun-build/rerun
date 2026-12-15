'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { dismissAccessRequestAction, getPublishedAction, openPublishedFrameAction, updatePublishedAccessAction } from '@/app/api/_actions/publish.actions'
import { Button } from '@/components/ui/button'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import { useAwaitedThumbnail } from '@/hooks/useAwaitedThumbnail'
import { openPublishedHref } from '@/lib/published/links'
import { publishedHostOf, publishedShowsLive, type PublishCard } from '@rerun/contracts'
import type { PublishedFile } from '@/lib/services/types'
import { ChevronDownIcon, ExternalLinkIcon, GlobeIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'

import { AccessIcon, useAccessCopy, useWorkspaceName } from './access'
import { PublishedPageEmbed } from './PublishedPageEmbed'
import { PublishedThumb } from './PublishedThumb'
import { CopyLinkButton, ShareDialog } from './ShareDialog'

type Answer = 'public' | 'kept'

// What a coworker published or showed, drawn where it said so: a page or a site live, any other file
// as a card. The tool output only tells what the link was at that moment: the card reads it again, so
// a change made since (here or anywhere else) shows.
export function PublishedChatCard({ agentId, card }: { agentId?: string; card: PublishCard }) {
    const t = useTranslations('published.chat')
    const errorText = useErrorText()
    const accessCopy = useAccessCopy()
    const coworkerName = useBoardStore(s => s.agents.find(agent => agent.id === agentId)?.name) ?? t('fallbackCoworker')
    const [live, setLive] = useState<PublishedFile | null | undefined>(undefined)
    const [answer, setAnswer] = useState<Answer | null>(null)
    const [answering, setAnswering] = useState<Answer | null>(null)
    const [shareOpen, setShareOpen] = useState(false)
    const slug = card.slug

    useEffect(() => {
        let cancelled = false
        void getPublishedAction(slug).then(file => {
            if (!cancelled) setLive(file)
        })
        return () => {
            cancelled = true
        }
    }, [slug])
    useAwaitedThumbnail(live, setLive)

    // A page published again is a new call in the conversation, so a new card: it tells the window
    // that keeps the page in view, which loads the new version.
    const liveUpdatedAt = live?.updatedAt
    useEffect(() => {
        if (liveUpdatedAt) useBrowserWindowsStore.getState().markUpdated(slug, liveUpdatedAt)
    }, [slug, liveUpdatedAt])

    // A ticket lasts a minute: each load of the frame asks for a fresh one. Null (no host of its own, a
    // link out of reach, a failure) draws the card instead of a window that could not open.
    const showsLive = publishedShowsLive(card, live)
    const [frameSrc, setFrameSrc] = useState<string | null | undefined>(undefined)
    const loadFrame = useCallback(() => void openPublishedFrameAction(slug).then(setFrameSrc), [slug])
    useEffect(() => {
        if (!showsLive) return
        let cancelled = false
        void openPublishedFrameAction(slug).then(src => {
            if (!cancelled) setFrameSrc(src)
        })
        return () => {
            cancelled = true
        }
    }, [showsLive, slug])

    if (live === null) {
        return (
            <div className={cn(PANEL_CARD, 'flex w-full max-w-sm flex-col gap-0.5 p-3')}>
                <span className="truncate text-sm font-medium">{card.title}</span>
                <span className="text-xs text-muted-foreground">{t('unpublished')}</span>
            </div>
        )
    }

    const access = live?.access ?? card.access
    const asked = card.requestedAccess === 'public'
    const pending = answer === null && (live ? live.requestedAccess === 'public' : asked)
    const settled: Answer | null = answer ?? (asked && live && live.requestedAccess === null ? (live.access === 'public' ? 'public' : 'kept') : null)

    const respond = async (choice: Answer) => {
        setAnswering(choice)
        if (choice === 'public') {
            const outcome = await updatePublishedAccessAction(slug, { access: 'public' })
            setAnswering(null)
            if (!outcome.ok) return toast.error(t('updateFailed'), { description: errorText(outcome) })
            setLive(outcome.file)
        } else {
            const outcome = await dismissAccessRequestAction(slug)
            setAnswering(null)
            if (!outcome.ok) return toast.error(t('updateFailed'), { description: errorText(outcome) })
        }
        setAnswer(choice)
    }

    const request = pending ? (
        <AccessRequestBar coworkerName={coworkerName} answering={answering} onRespond={choice => void respond(choice)} />
    ) : settled ? (
        <AccessSettledNote settled={settled} byYou={answer !== null} />
    ) : null

    if (showsLive && frameSrc !== null) {
        return (
            <div className="flex w-full max-w-2xl flex-col gap-2">
                <PublishedPageEmbed
                    title={live?.title ?? card.title}
                    url={live?.url ?? card.url}
                    src={frameSrc ?? null}
                    tabHref={openPublishedHref(slug)}
                    access={access}
                    onReload={loadFrame}
                    onKeepInView={() => useBrowserWindowsStore.getState().openPublished({ slug, url: live?.url ?? card.url, title: live?.title ?? card.title, access, updatedAt: live?.updatedAt })}
                />
                {request && <div className={cn(PANEL_CARD, '@container overflow-hidden p-0 [&>*]:border-t-0')}>{request}</div>}
            </div>
        )
    }

    return (
        <div className={cn(PANEL_CARD, '@container flex w-full max-w-sm flex-col overflow-hidden p-0')}>
            <div className="bg-muted/40 p-3 pb-0">
                {live ? <PublishedThumb file={live} className="rounded-b-none" /> : <Skeleton className="aspect-[16/10] w-full rounded-b-none" />}
            </div>
            <div className="flex flex-col gap-2.5 p-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium">{live?.title ?? card.title}</span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground">{publishedHostOf(live?.url ?? card.url)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => setShareOpen(true)} disabled={!live}>
                        <AccessIcon access={access} />
                        {accessCopy.short(access)}
                        {access === 'invited' && live && <span className="text-muted-foreground">· {live.invited.length}</span>}
                        <ChevronDownIcon className="text-muted-foreground" />
                    </Button>
                    <div className="ms-auto flex items-center gap-1">
                        <CopyLinkButton url={live?.url ?? card.url} label={t('copy')} variant="ghost" size="sm" />
                        <Button variant="outline" size="sm" asChild>
                            <a href={openPublishedHref(slug)} target="_blank" rel="noopener noreferrer">
                                <ExternalLinkIcon />
                                {t('open')}
                            </a>
                        </Button>
                    </div>
                </div>
            </div>
            {request}
            <ShareDialog open={shareOpen} onOpenChange={setShareOpen} slug={slug} initial={live ?? null} onChanged={setLive} onUnpublished={() => setLive(null)} />
        </div>
    )
}

function AccessRequestBar({ coworkerName, answering, onRespond }: { coworkerName: string; answering: Answer | null; onRespond: (choice: Answer) => void }) {
    const t = useTranslations('published.chat')
    return (
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/50 px-3 py-2.5">
            <GlobeIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 text-xs">{t('asksPublic', { coworker: coworkerName })}</span>
            <div className="flex gap-1.5 @max-sm:w-full @max-sm:justify-end">
                <Button variant="ghost" size="sm" loading={answering === 'kept'} disabled={answering !== null} onClick={() => onRespond('kept')}>
                    {t('keepPrivate')}
                </Button>
                <Button size="sm" loading={answering === 'public'} disabled={answering !== null} onClick={() => onRespond('public')}>
                    {t('makePublic')}
                </Button>
            </div>
        </div>
    )
}

function AccessSettledNote({ settled, byYou }: { settled: Answer; byYou: boolean }) {
    const t = useTranslations('published.chat')
    const workspaceName = useWorkspaceName()
    return <div className="border-t px-3 py-2.5 text-xs text-muted-foreground">{settled === 'public' ? (byYou ? t('madePublicByYou') : t('madePublic')) : t('keptFor', { workspace: workspaceName })}</div>
}
