'use client'

import { longDate, timeAgo } from '@rerun/i18n/format'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { Badge, PanelList, PanelRow } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import type { OrganizationApiKeyEntry } from '@/ee/services/organization-api-keys.service'
import { KeyIcon, PlusIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { LISTED } from '../page/listed'
import { Section } from '../parts'
import { daysLeft } from '../team/people'
import type { WriteBlock } from '../types'
import { APP_NAMES, appOfClient } from './console-apps'
import { ConsoleAppMark } from './ConsoleAppMark'

const ACCESS_TONE = { read: 'green', write: 'orange' } as const
const SOON_DAYS = 14

type KeysSectionProps = {
    keys: OrganizationApiKeyEntry[]
    maxKeys: number
    adminName: string | null
    block: WriteBlock | null
    // Revoking stays open to an Admin of a suspended organization, whose keys still read.
    revokeBlock: WriteBlock | null
    onCreate: () => void
    onRevoke: (key: OrganizationApiKeyEntry) => void
}

export function KeysSection({ keys, maxKeys, adminName, block, revokeBlock, onCreate, onRevoke }: KeysSectionProps) {
    const t = useTranslations('organization')
    const { guard } = useHeldBy(block)
    const askAdmin = adminName ? t('held.askAdmin', { name: adminName }) : t('held.askAnAdmin')
    return (
        <Section
            title={t('api.keys.title')}
            description={block === 'ownerOnly' ? <>{t('api.runFrom.memberTitle')} {askAdmin}</> : t('api.keys.line')}
            actions={
                <>
                    <span className="text-xs text-muted-foreground tabular-nums">{t('api.keys.count', { count: keys.length, max: maxKeys })}</span>
                    <Button variant="outline" size="sm" onClick={guard(onCreate)}>
                        <PlusIcon />
                        {t('api.dialog.submit')}
                    </Button>
                </>
            }
        >
            <PanelList>
                {keys.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t('api.keys.empty')}</p>}
                <AnimatedList appearOnMount={false}>
                    {keys.map(apiKey => (
                        <AnimatedListItem key={apiKey.id} className={LISTED}>
                            <KeyRow apiKey={apiKey} block={revokeBlock} onRevoke={() => onRevoke(apiKey)} />
                        </AnimatedListItem>
                    ))}
                </AnimatedList>
            </PanelList>
        </Section>
    )
}

function KeyRow({ apiKey, block, onRevoke }: { apiKey: OrganizationApiKeyEntry; block: WriteBlock | null; onRevoke: () => void }) {
    const t = useTranslations('organization.api.keys')
    const { guard } = useHeldBy(block)
    const [revoking, setRevoking] = useState(false)
    const { name, access, origin, clientName } = apiKey
    const app = origin === 'mcp' ? appOfClient(clientName ?? name) : null
    return (
        <>
            <PanelRow
                leading={<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background ring-1 ring-border">{app ? <ConsoleAppMark app={app} className="size-4" /> : <KeyIcon className="size-4 text-muted-foreground" />}</span>}
                title={
                    <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{name}</span>
                        <Badge size="xs" tone={ACCESS_TONE[access]} glow={false} className="shrink-0">
                            {t(`access.${access}`)}
                        </Badge>
                    </span>
                }
                description={<KeyFacts apiKey={apiKey} from={origin === 'mcp' ? t('from.mcp', { app: app ? APP_NAMES[app] : (clientName ?? name) }) : origin && t(`from.${origin}`)} />}
                actions={
                    <Button variant="ghost" size="sm" aria-label={t('revokeNamed', { name })} className="text-muted-foreground" onClick={guard(() => setRevoking(true))}>
                        {t('revoke')}
                    </Button>
                }
            />
            <ConfirmDialog open={revoking} onOpenChange={setRevoking} title={t('revokeConfirm.title', { name })} description={t('revokeConfirm.description')} confirmLabel={t('revokeConfirm.confirm')} onConfirm={onRevoke} />
        </>
    )
}

// Read on the visitor's own clock, which the server rendering this row cannot know.
function KeyFacts({ apiKey: { prefix, lastUsedAt, createdBy, expiresAt }, from }: { apiKey: OrganizationApiKeyEntry; from: string | null }) {
    const t = useTranslations('organization.api.keys')
    const locale = useLocale()
    const author = createdBy?.name ?? createdBy?.email
    const days = expiresAt ? daysLeft(expiresAt) : Infinity
    const soon = days <= SOON_DAYS
    return (
        <span suppressHydrationWarning>
            {from && `${from} · `}
            <span dir="ltr" className="font-mono">
                {prefix}…
            </span>
            {' · '}
            {lastUsedAt ? t('used', { when: timeAgo(lastUsedAt, locale) }) : t('neverUsed')}
            {author && <span className="max-sm:hidden"> · {t('by', { name: author })}</span>}
            {expiresAt && <span suppressHydrationWarning className={soon ? 'text-warning' : 'max-sm:hidden'}> · {soon ? t('expiresSoon', { days }) : t('expires', { date: longDate(expiresAt, locale) })}</span>}
        </span>
    )
}
