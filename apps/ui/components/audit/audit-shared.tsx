'use client'

import { type AuditActor, type AuditCategory, type AuditEvent, auditCategoryOf } from '@rerun/contracts'
import { CardAvatar } from '@rerun/ui/chat'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { formatDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

import { Icon } from '@/components/ui/icon'
import { csvCell } from '@/lib/csv'
import { downloadBlob } from '@/lib/files/download-blob'
import { GlobeIcon, HeartIcon, KeyIcon, LockKeyholeIcon, ShieldCheckIcon, UserCogIcon } from '@/lib/icons'
import { slugify } from '@/lib/slugify'

export const CATEGORY_ICONS: Record<AuditCategory, React.ComponentType<{ className?: string }>> = {
    access: UserCogIcon,
    approval: ShieldCheckIcon,
    publish: GlobeIcon,
    vault: LockKeyholeIcon,
    soul: HeartIcon,
}

export function AuditActorAvatar({ actor, size = 32 }: { actor: AuditActor; size?: 20 | 24 | 32 }) {
    if (actor.kind === 'coworker') return <AgentBuddy agentId={actor.id} size={size} animated={false} facing="right" className="shrink-0" />
    if (actor.kind === 'member') return <CardAvatar src={actor.photo} name={actor.name} className={size === 32 ? 'size-8' : size === 24 ? 'size-6' : 'size-5 text-[9px]'} />
    return <Icon icon={actor.kind === 'apiKey' ? KeyIcon : ShieldCheckIcon} size={size === 32 ? 'sm' : 'xs'} />
}

export function useAuditText() {
    const t = useTranslations('dialogs.auditLog')
    const locale = useLocale()
    return {
        t,
        sentence: (event: AuditEvent) => t(`actions.${event.action}`, { target: event.target, before: event.before ?? '', after: event.after ?? '' }),
        actorName: (actor: AuditActor) => (actor.kind === 'rerun' ? t('rerun') : actor.name),
        fullDate: (iso: string) => formatDate(iso, locale, { dateStyle: 'full', timeStyle: 'medium' }),
    }
}

export const actorKeyOf = (actor: AuditActor) => (actor.kind === 'rerun' ? 'rerun' : `${actor.kind}:${actor.id}`)

export function distinctActors(events: AuditEvent[]) {
    const seen = new Map<string, AuditActor>()
    for (const event of events) seen.set(actorKeyOf(event.actor), event.actor)
    return [...seen.entries()].map(([key, actor]) => ({ key, actor }))
}

export function useAuditExport() {
    const { t, sentence, actorName } = useAuditText()
    return (events: AuditEvent[], workspaceName: string) => {
        const header = ['date', 'actor', 'actor_type', 'actor_email', 'category', 'action', 'event', 'target', 'before', 'after', 'box', 'source']
        const rows = events.map(event => [
            event.at,
            actorName(event.actor),
            event.actor.kind,
            event.actor.kind === 'member' ? event.actor.email : '',
            auditCategoryOf(event),
            event.action,
            sentence(event),
            event.target,
            event.before ?? '',
            event.after ?? '',
            event.box ?? '',
            t(`sources.${event.source}`),
        ])
        const csv = [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
        downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${slugify(workspaceName) || 'workspace'}-audit-log-${new Date().toISOString().slice(0, 10)}.csv`)
    }
}
