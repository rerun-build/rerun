import { AGENT_SHARE_INCLUDE_NONE, type AgentShareInclude, type AgentShareLink, type AgentSharePlan } from '@rerun/contracts'
import { formatBytes, formatList } from '@rerun/i18n/format'
import { useState, type ReactNode } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useLocale, useTranslations } from 'use-intl'

import { ApiError, type Caller } from '@/api/client'
import { createCoworkerCopyLink, planCoworkerCopy } from '@/api/coworker-copy'
import { copyLink, shareByMessages, shareByWhatsApp, shareWithSystem, type SharePayload } from '@/components/share/share-actions'
import { SHARE_ROW_HEIGHT, ShareBar, type ShareTarget } from '@/components/share/ShareBar'
import { ShareToast, toastOf, type ToastSignal } from '@/components/share/ShareToast'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Rows, Section, SectionTitle, SwitchRow } from '@/components/ui/GroupedList'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { useHub } from '@/data/hub-store'
import { hubAssetUrl } from '@/lib/hub-asset'
import { MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

type Bucket = keyof AgentShareInclude

const ALWAYS = ['personality', 'skills', 'routines', 'webhooks'] as const
const BUCKETS: { bucket: Bucket; icon: IconName }[] = [
    { bucket: 'memories', icon: 'brain' },
    { bucket: 'database', icon: 'database' },
    { bucket: 'files', icon: 'folder' },
]

export function CoworkerCopy({ caller, agentId, bottomInset, onRefused }: { caller: Caller; agentId: string; bottomInset: number; onRefused: () => void }) {
    const { value: plan, failed, reload } = useHub<AgentSharePlan>(`coworker-copy:${caller.workspaceId}:${agentId}`, () =>
        planCoworkerCopy(caller, agentId).catch((error: unknown) => {
            if (error instanceof ApiError && error.status === 403) onRefused()
            throw error
        }),
    )
    return <CopyPanel plan={plan} failed={failed} onRetry={() => void reload()} names={[plan?.agentName ?? '']} bottomInset={bottomInset} createLink={include => createCoworkerCopyLink(caller, agentId, include)} />
}

type CopyPanelProps = {
    plan: AgentSharePlan | null
    failed: boolean
    onRetry: () => void
    // The coworkers the link carries.
    names: string[]
    bottomInset: number
    createLink: (include: AgentShareInclude) => Promise<AgentShareLink>
}

// « Send the coworker », as the web's dialog: what always travels, the data the person may add, what
// never leaves, then the link that hands the copy to one person. Sending its data out asks first.
export function CopyPanel({ plan, failed, onRetry, names, bottomInset, createLink }: CopyPanelProps) {
    const t = useTranslations('mobileCoworker.share.copy')
    const ts = useTranslations('mobileHome.share')
    const locale = useLocale()
    const [include, setInclude] = useState<AgentShareInclude>(AGENT_SHARE_INCLUDE_NONE)
    const [busy, setBusy] = useState(false)
    const [url, setUrl] = useState<string | null>(null)
    const [toast, setToast] = useState<ToastSignal>(null)
    const count = names.length

    const create = () => {
        setBusy(true)
        void createLink(include)
            .then(link => setUrl(link.url))
            .catch((error: unknown) => Alert.alert(error instanceof ApiError && error.code ? error.message : t('failed')))
            .finally(() => setBusy(false))
    }

    const carried = plan
        ? [
              include.memories && plan.contents.memories.count > 0 ? t('carried.memories', { count: plan.contents.memories.count }) : null,
              include.database && plan.contents.database.count > 0 ? t('carried.database', { size: formatBytes(plan.contents.database.bytes, locale), count }) : null,
              include.files && plan.contents.files.count > 0 ? t('carried.files', { count: plan.contents.files.count }) : null,
          ].filter((entry): entry is string => entry !== null)
        : []

    const ask = () => {
        if (!plan) return
        if (carried.length === 0) return create()
        Alert.alert(t('confirmTitle', { name: names[0], count }), t('confirmDescription', { items: formatList(carried, locale), count }), [
            { text: t('cancel'), style: 'cancel' },
            { text: t('createLink'), style: 'default', isPreferred: true, onPress: create },
        ])
    }

    if (url) {
        const payload: SharePayload = { text: t('shareMessage', { name: formatList(names, locale), link: url, count }), url }
        const targets: ShareTarget[] = [
            { id: 'more', label: ts('more'), icon: 'share', onPress: () => void shareWithSystem(payload) },
            { id: 'messages', label: ts('messages'), icon: 'message-circle', onPress: () => void shareByMessages(payload) },
            { id: 'whatsapp', label: ts('whatsapp'), logo: { uri: hubAssetUrl('/services/whatsapp.svg') ?? undefined }, onPress: () => void shareByWhatsApp(payload) },
            { id: 'copy', label: ts('copyLink'), icon: 'link', onPress: () => void copyLink(payload).then(() => setToast(toastOf(ts('copied')))) },
        ]
        return (
            <Animated.View entering={FadeIn.duration(MOTION.base)} style={{ flex: 1 }}>
                <View style={{ flex: 1, justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg }}>
                    <SectionTitle>{t('linkTitle', { count })}</SectionTitle>
                    <Section>
                        <AppText variant="callout" numberOfLines={2} selectable style={{ padding: spacing.lg }}>
                            {url}
                        </AppText>
                    </Section>
                </View>
                <ShareBar targets={targets} layout="scroll" bottomInset={bottomInset} />
                <ShareToast signal={toast} bottom={bottomInset + SHARE_ROW_HEIGHT + spacing.md} />
            </Animated.View>
        )
    }

    return (
        <View style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={{ gap: spacing.xl, padding: spacing.lg }}>
                <View style={{ gap: spacing.sm }}>
                    <SectionTitle>{t('alwaysTitle', { count })}</SectionTitle>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg }}>
                        {ALWAYS.map(item => (
                            <Chip key={item} label={t(`always.${item}`, { count })} lead={<GlassStatus size="xs" />} />
                        ))}
                    </View>
                </View>
                {plan ? (
                    <View style={{ gap: spacing.sm }}>
                        <DataSwitches plan={plan} count={count} include={include} disabled={busy} onChange={next => setInclude(current => ({ ...current, ...next }))} />
                        {plan.warnings.map(warning => (
                            <AppText key={warning} variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                                {warning}
                            </AppText>
                        ))}
                    </View>
                ) : failed ? (
                    <View style={{ alignItems: 'flex-start', gap: spacing.md, paddingHorizontal: spacing.lg }}>
                        <AppText variant="callout" tone="muted">
                            {t('loadFailed', { count })}
                        </AppText>
                        <Button label={t('retry')} variant="secondary" size="sm" symbol="rotate-cw" onPress={onRetry} />
                    </View>
                ) : (
                    <Skeleton style={{ height: 3 * 64, borderRadius: 24 }} />
                )}
                <View style={{ gap: spacing.sm }}>
                    <SectionTitle>{t('neverTitle')}</SectionTitle>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg }}>
                        <Chip dashed icon="key" label={t('never.keys', { count: plan?.envKeyCount ?? 0 })} />
                        <Chip dashed icon="puzzle" label={t('never.accounts', { count: plan?.mcpAuthCount ?? 0 })} />
                        <Chip dashed icon="messages-square" label={t('never.conversations')} />
                    </View>
                </View>
            </ScrollView>
            <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: bottomInset + spacing.md }}>
                <Button label={busy ? t('packing', { count }) : t('createLink')} symbol="link" loading={busy} disabled={!plan || busy} onPress={ask} />
            </View>
        </View>
    )
}

// Each switch is priced with what it would carry, so the decision is made on numbers.
function DataSwitches({ plan, count, include, disabled, onChange }: { plan: AgentSharePlan; count: number; include: AgentShareInclude; disabled: boolean; onChange: (next: Partial<AgentShareInclude>) => void }) {
    const t = useTranslations('mobileCoworker.share.copy')
    const locale = useLocale()
    const { memories, database, files } = plan.contents
    const detail: Record<Bucket, string> = {
        memories: memories.count === 0 ? t('memoriesEmpty') : t('memoriesCount', { count: memories.count, size: formatBytes(memories.bytes, locale) }),
        database: database.count === 0 ? t('databaseEmpty') : t('databaseSize', { size: formatBytes(database.bytes, locale) }),
        files: files.count === 0 ? t('filesEmpty') : t('filesCount', { count: files.count, size: formatBytes(files.bytes, locale) }),
    }
    return (
        <Section title={t('dataTitle', { count })}>
            <Rows>
                {BUCKETS.map(({ bucket, icon }) => (
                    <SwitchRow key={bucket} icon={icon} label={t(bucket)} detail={detail[bucket]} value={include[bucket]} disabled={disabled} onValueChange={value => onChange({ [bucket]: value })} />
                ))}
            </Rows>
        </Section>
    )
}

function Chip({ label, lead, icon, dashed = false }: { label: string; lead?: ReactNode; icon?: IconName; dashed?: boolean }) {
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: dashed ? 'transparent' : theme.muted, borderWidth: dashed ? 1 : 0, borderStyle: 'dashed', borderColor: theme.border }}>
            {lead}
            {icon && <Icon name={icon} size={12} color={theme.mutedForeground} />}
            <AppText variant="footnote" medium={!dashed} tone={dashed ? 'muted' : 'default'}>
                {label}
            </AppText>
        </View>
    )
}
