'use client'

import type { AgentShareInclude, ShareBucket } from '@rerun/contracts'
import { GlassStatus } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import type { ComponentType } from 'react'

import { PanelGrid, PanelSection } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import type { AgentSharePlan } from '@/lib/agents/share-create'
import { formatBytes } from '@/lib/files/format'
import { BrainIcon, DatabaseIcon, FolderIcon, KeyIcon, MessagesSquare, Plug } from '@/lib/icons'

import { ShareAgentLink } from './ShareAgentLink'
import type { ShareFlow } from './useShareAgentFlow'

type Glyph = ComponentType<{ className?: string }>
type Bucket = keyof AgentShareInclude

const ALWAYS = ['personality', 'skills', 'routines', 'webhooks'] as const
const BUCKET_ICONS: Record<Bucket, Glyph> = { memories: BrainIcon, database: DatabaseIcon, files: FolderIcon }

// What travels whatever is picked, what the person may add, and what never leaves: the copy's whole
// contract, read before the link exists.
export function ShareAgentSend({ flow, count = 1 }: { flow: ShareFlow; count?: number }) {
    const t = useTranslations('agent.shareAgentSend')
    if (flow.step === 'link' && flow.url) {
        return (
            <div className="px-4 pt-6 pb-4">
                <ShareAgentLink url={flow.url} reused={flow.reused} count={count} />
            </div>
        )
    }
    const never: { icon: Glyph; label: string }[] = [
        { icon: KeyIcon, label: t('never.keys', { count: flow.plan?.envKeyCount ?? 0 }) },
        { icon: Plug, label: t('never.accounts', { count: flow.plan?.mcpAuthCount ?? 0 }) },
        { icon: MessagesSquare, label: t('never.conversations') },
    ]
    return (
        <div className="flex flex-col gap-7 px-4 pt-6 pb-4">
            <PanelSection label={t('alwaysTitle', { count })}>
                <div className="flex flex-wrap gap-1.5">
                    {ALWAYS.map(item => (
                        <span key={item} className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                            <GlassStatus size="xs" />
                            {t(`always.${item}`, { count })}
                        </span>
                    ))}
                </div>
            </PanelSection>
            {(flow.plan || flow.loading) && (
                <PanelSection label={t('dataTitle', { count })}>
                    {flow.plan ? <DataToggles flow={flow} plan={flow.plan} /> : <DataSkeleton />}
                    {flow.plan && flow.plan.warnings.length > 0 && (
                        <ul className="space-y-1.5">
                            {flow.plan.warnings.map(warning => (
                                <li key={warning} className="text-xs text-muted-foreground">
                                    {warning}
                                </li>
                            ))}
                        </ul>
                    )}
                </PanelSection>
            )}
            <PanelSection label={t('neverTitle')}>
                <div className="flex flex-wrap gap-1.5">
                    {never.map(({ icon: Icon, label }) => (
                        <span key={label} className="flex items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground">
                            <Icon className="size-3" />
                            {label}
                        </span>
                    ))}
                </div>
            </PanelSection>
            {flow.error && <p className="text-xs text-destructive">{flow.error}</p>}
        </div>
    )
}

// Each switch is priced with what it would actually carry, so the decision is made on numbers rather
// than on a word. A bucket that holds nothing says so.
function DataToggles({ flow, plan }: { flow: ShareFlow; plan: AgentSharePlan }) {
    const locale = useLocale()
    const t = useTranslations('agent.shareAgentSend')
    const { memories, database, files } = plan.contents
    const sized = (bucket: ShareBucket) => ({ count: bucket.count, size: formatBytes(bucket.bytes, locale) })
    const lines: Record<Bucket, string> = {
        memories: memories.count === 0 ? t('memoriesEmpty') : t('memoriesCount', sized(memories)),
        // The one bucket nothing scanned: it is binary, so the secret patterns never ran on it.
        database: database.count === 0 ? t('databaseEmpty') : t('databaseSize', { size: formatBytes(database.bytes, locale) }),
        files: files.count === 0 ? t('filesEmpty') : t('filesCount', sized(files)),
    }
    return (
        <PanelGrid className="@lg:grid-cols-3">
            {(Object.keys(BUCKET_ICONS) as Bucket[]).map(bucket => (
                <PanelToggle key={bucket} icon={BUCKET_ICONS[bucket]} title={t(bucket)} description={lines[bucket]} checked={flow.include[bucket]} disabled={flow.busy} onCheckedChange={checked => flow.setInclude({ [bucket]: checked })} />
            ))}
        </PanelGrid>
    )
}

function DataSkeleton() {
    return (
        <PanelGrid className="@lg:grid-cols-3">
            {Object.keys(BUCKET_ICONS).map(bucket => (
                <Skeleton key={bucket} className="h-[72px] rounded-xl" />
            ))}
        </PanelGrid>
    )
}
