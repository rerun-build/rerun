'use client'

import type { CoworkerShareFormat } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { brandIconFilter } from '@rerun/ui/brand-icon'
import { Appear } from '@rerun/ui/motion'
import { GlassStatus, Segmented } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { useBrand } from '@/components/brand/BrandProvider'
import { CoworkerShareCard } from '@/components/coworker-share/CoworkerShareCard'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { CoworkerShareCardId } from '@/lib/coworker-share/stats'
import { downloadBlob } from '@/lib/files/download-blob'
import { CopyIcon, DownloadIcon, GlobeIcon } from '@/lib/icons'
import { networkShareUrl, SHARE_NETWORKS, type ShareNetwork } from '@/lib/share-links'
import { useCopy } from '@/lib/use-copy'
import { cn } from '@/lib/utils'

import type { CoworkerShareCards } from './useCoworkerShareCards'

export type StatsPick = { format: CoworkerShareFormat; setFormat: (format: CoworkerShareFormat) => void; card: CoworkerShareCardId | null; setCard: (card: CoworkerShareCardId) => void }

const NETWORK_NAMES: Record<ShareNetwork, string> = { linkedin: 'LinkedIn', x: 'X', whatsapp: 'WhatsApp' }
const PLACEHOLDERS = 4

// The strip of its cards, the picked one beamed: the one large thing of the dialog.
export function ShareAgentStats({ cards, pick }: { cards: CoworkerShareCards; pick: StatsPick }) {
    const t = useTranslations('agent.shareAgentStats')
    const stats = cards.draft?.stats
    const cardWidth = pick.format === 'story' ? 'w-40 sm:w-48' : 'w-48 sm:w-60'

    if (cards.failed) {
        return (
            <div className="flex flex-col items-start gap-3 px-4 pt-6 pb-4">
                <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
                <Button type="button" variant="outline" size="sm" onClick={cards.retry}>
                    {t('retry')}
                </Button>
            </div>
        )
    }

    return (
        <div className="flex flex-col gap-4 px-4 pt-6 pb-4">
            <div className="flex items-center justify-between gap-3">
                <span className="truncate text-sm font-medium">{pick.card ? t(`card.${pick.card}`) : null}</span>
                <div className="w-40 shrink-0">
                    <Segmented
                        options={[
                            { value: 'story', label: t('story') },
                            { value: 'square', label: t('square') },
                        ]}
                        value={pick.format}
                        onChange={pick.setFormat}
                        label={t('format')}
                    />
                </div>
            </div>
            <div className="-mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 py-1.5">
                {stats
                    ? cards.cards.map((card, index) => (
                          <button
                              key={card}
                              type="button"
                              aria-label={t('cardLabel', { label: t(`card.${card}`), index: index + 1, count: cards.cards.length })}
                              aria-pressed={card === pick.card}
                              onClick={() => pick.setCard(card)}
                              className={cn(
                                  'relative shrink-0 snap-start overflow-hidden rounded-xl transition-opacity duration-(--motion-fast) ease-standard',
                                  cardWidth,
                                  card !== pick.card && 'opacity-75 hover:opacity-100',
                              )}
                          >
                              <CoworkerShareCard card={card} stats={stats} format={pick.format} />
                              {card === pick.card && <BorderBeam animated pattern="arcs" tone="white" glow width={2} />}
                          </button>
                      ))
                    : Array.from({ length: PLACEHOLDERS }, (_, index) => <Skeleton key={index} className={cn('shrink-0 rounded-xl', cardWidth, pick.format === 'story' ? 'aspect-[9/16]' : 'aspect-square')} />)}
            </div>
            <Appear preset="collapse" show={!!cards.draft?.shared} initial={false}>
                <PublicPageLine cards={cards} />
            </Appear>
        </div>
    )
}

// Shown while the coworker's page is public: the way to take it down.
function PublicPageLine({ cards }: { cards: CoworkerShareCards }) {
    const t = useTranslations('agent.shareAgentStats')
    const [asking, setAsking] = useState(false)
    const [stopping, setStopping] = useState(false)
    const name = cards.draft?.stats.name ?? ''

    const stop = async () => {
        setStopping(true)
        try {
            await cards.unpublish()
            setAsking(false)
            toast.success(t('stopped'))
        } catch {
            toast.error(t('failed'))
        } finally {
            setStopping(false)
        }
    }

    return (
        <div className="flex">
            <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setAsking(true)}>
                <GlobeIcon className="size-4" />
                {t('stopSharing')}
            </Button>
            <ConfirmDialog open={asking} onOpenChange={setAsking} title={t('stopTitle', { name })} description={t('stopBody')} confirmLabel={t('stopSharing')} pending={stopping} onConfirm={() => void stop()} />
        </div>
    )
}

type Pass = 'copy' | ShareNetwork

// The card goes out first: a network says where; downloading it or copying its link stays at hand,
// smaller. A link goes out only once its page is public, which is asked the first time.
export function ShareStatsActions({ agentId, cards, pick }: { agentId: string; cards: CoworkerShareCards; pick: StatsPick }) {
    const t = useTranslations('agent.shareAgentStats')
    const brand = useBrand()
    const [asking, setAsking] = useState<Pass | null>(null)
    const [publishing, setPublishing] = useState(false)
    const [downloading, setDownloading] = useState(false)
    const { copied, copy } = useCopy()
    // A copy that did not go through says so: the link is public by then, a second click copies it at once.
    const sayIfNotCopied = (copying: Promise<boolean>) => copying.then(ok => ok || toast.error(t('failed')))
    const name = cards.draft?.stats.name ?? ''
    const ready = cards.draft !== null && pick.card !== null

    const passOn = (how: Pass, url: string, popup: Window | null = null) => {
        if (how === 'copy') {
            void sayIfNotCopied(copy(url))
            return
        }
        const target = networkShareUrl(how, { url, text: t('shareText', { name, brand: brand.name }) })
        if (popup) popup.location.href = target
        else window.open(target, '_blank', 'noopener,noreferrer')
    }

    const start = (how: Pass) => (cards.draft?.shared ? passOn(how, cards.draft.link) : setAsking(how))

    // The network's window is opened on the click itself, before the page is published: opened after
    // the wait, the browser would take it for a popup nobody asked for.
    const publish = async () => {
        if (!asking) return
        const how = asking
        const popup = how === 'copy' ? null : window.open('', '_blank')
        if (popup) popup.opener = null
        setPublishing(true)
        const published = cards.publish()
        const copying = how === 'copy' ? copy(published) : null
        try {
            const url = await published
            if (copying) void sayIfNotCopied(copying)
            else passOn(how, url, popup)
            setAsking(null)
        } catch {
            popup?.close()
            toast.error(t('failed'))
        } finally {
            setPublishing(false)
        }
    }

    const download = async () => {
        if (!pick.card) return
        setDownloading(true)
        try {
            const res = await fetch(`/api/v1/agents/${agentId}/share/card?card=${pick.card}&format=${pick.format}`)
            if (!res.ok) throw new Error(`the card answered ${res.status}`)
            downloadBlob(await res.blob(), `${pick.card}-${pick.format}.png`)
        } catch {
            toast.error(t('downloadFailed'))
        } finally {
            setDownloading(false)
        }
    }

    return (
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <div className="grid grid-cols-2 gap-2 sm:flex">
                <Button type="button" variant="ghost" size="lg" disabled={!ready || downloading} onClick={() => void download()}>
                    <DownloadIcon className="size-4" />
                    {t('download')}
                </Button>
                <Button type="button" variant="ghost" size="lg" disabled={!ready} onClick={() => start('copy')}>
                    {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-4" />}
                    {t('copyLink')}
                </Button>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:ms-auto sm:flex">
                {SHARE_NETWORKS.map(network => {
                    const logo = `/services/${network}.svg`
                    return (
                        <Button key={network} type="button" variant="outline" size="lg" className="px-3" disabled={!ready} onClick={() => start(network)}>
                            <img src={logo} alt="" className="size-4 shrink-0 object-contain" style={{ filter: brandIconFilter(logo) }} />
                            <span className="hidden lg:inline">{t('shareOn', { network: NETWORK_NAMES[network] })}</span>
                            <span className="lg:hidden">{NETWORK_NAMES[network]}</span>
                        </Button>
                    )
                })}
            </div>
            <ConfirmDialog
                open={asking !== null}
                onOpenChange={open => {
                    if (!open) setAsking(null)
                }}
                title={t('publishTitle', { name })}
                description={t('publishBody')}
                confirmVariant="default"
                confirmLabel={t('publish')}
                pending={publishing}
                onConfirm={() => void publish()}
            />
        </div>
    )
}
