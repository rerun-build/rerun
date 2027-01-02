import { ADMIN_DURATIONS, expiryOf, pendingComputerAccess, serializeComputerAccessDecision, settledAdmin, type ComputerAdmin } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { getComputerApprovals, setComputerAdmin } from '@/api/computers'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { Skeleton } from '@/components/ui/Skeleton'
import { showActionSheet } from '@/components/ui/system-dialogs'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

import { HitlAction, HitlCard } from './HitlCard'
import type { HitlWidgetProps } from './registry'

const POLL_MS = 10_000

// Null once read: this computer cannot be steered from elsewhere. Undefined until then.
function useComputerAdmin(computerId: string) {
    const caller = useCaller()
    const [admin, setAdmin] = useState<ComputerAdmin | null>()
    const [failed, setFailed] = useState(false)

    const read = useCallback(async () => {
        if (!caller) return undefined
        return getComputerApprovals(caller, computerId).then(
            ({ admin: answer = null }) => {
                setAdmin(answer)
                setFailed(false)
                return answer
            },
            () => {
                setFailed(true)
                return undefined
            }
        )
    }, [caller, computerId])

    useEffect(() => {
        void read()
        const timer = setInterval(() => void read(), POLL_MS)
        return () => clearInterval(timer)
    }, [read])

    return { caller, admin, failed, read }
}

// A command stopped on sudo: the web's card, for the person who linked the computer. The yes goes out only
// once the computer itself said Admin commands are on. `children` is the card of an ordinary command,
// shown where sudo is lent already or cannot be lent from here.
export function ComputerAdminWidget({ pending, coworkerName, onAnswer, computerId, children }: HitlWidgetProps & { computerId: string; children: ReactNode }) {
    const t = useTranslations('mobileHitl.computer')
    const theme = useTheme()
    const request = pendingComputerAccess(pending.input)
    const { caller, admin, failed, read } = useComputerAdmin(computerId)
    const [allowing, setAllowing] = useState(false)
    const [problem, setProblem] = useState<string | null>(null)
    const busy = useRef(false)

    if (admin === null || (admin?.on && !admin.pending && !allowing)) return children

    const answer = (decision: 'approved' | 'declined') => onAnswer(serializeComputerAccessDecision({ computer: request.computer, decision }))

    const turnOn = async (until: string | null): Promise<string | null> => {
        if (!caller) return t('admin.failed')
        try {
            const { on, pending: waiting } = await settledAdmin(await setComputerAdmin(caller, computerId, { on: true, until }), read)
            if (waiting) return t('admin.noAnswer')
            return on ? null : t('admin.refused')
        } catch (err) {
            return (err as Error).message || t('admin.failed')
        }
    }

    const allow = async (until: string | null) => {
        if (busy.current) return
        busy.current = true
        Haptics.selectionAsync()
        setAllowing(true)
        setProblem(null)
        const failure = await turnOn(until)
        if (!failure) return answer('approved')
        busy.current = false
        setAllowing(false)
        setProblem(failure)
    }

    const decline = () => {
        if (busy.current) return
        busy.current = true
        Haptics.selectionAsync()
        answer('declined')
    }

    const chooseDuration = () =>
        showActionSheet({ title: t('admin.longer'), options: [...ADMIN_DURATIONS.map(duration => t(`admin.durations.${duration}`)), t('admin.cancel')], cancelButtonIndex: ADMIN_DURATIONS.length }, index => {
            const duration = ADMIN_DURATIONS[index]
            if (duration) void allow(expiryOf(duration))
        })

    const waitingFor = admin && !admin.mine ? t('admin.ownerOnly', { owner: admin.ownerName || 'none' }) : admin && !admin.ready ? t('admin.needsPassword') : null

    return (
        <HitlCard symbol="shield-alert" beam="orange" label={t('admin.title', { coworker: coworkerName || 'none', computer: request.computer })}>
            {request.reason ? <AppText variant="footnote">{request.reason}</AppText> : null}
            {request.cwd ? (
                <AppText variant="footnote" tone="muted" style={{ fontFamily: fonts.mono }}>
                    {t('inFolder', { folder: request.cwd })}
                </AppText>
            ) : null}
            <ScrollView style={{ maxHeight: 160, borderRadius: radius.md, backgroundColor: theme.muted }} contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}>
                {request.commands.map((line, index) => (
                    <AppText key={index} variant="footnote" style={{ fontFamily: fonts.mono }} selectable>
                        {line}
                    </AppText>
                ))}
            </ScrollView>
            {admin ? (
                <AppText variant="footnote" tone="muted">
                    {waitingFor ?? t('admin.note')}
                </AppText>
            ) : failed ? (
                <AppText variant="footnote" tone="muted">
                    {t('admin.loadFailed')}
                </AppText>
            ) : (
                <Skeleton style={{ width: '70%', height: 14 }} />
            )}
            {problem && (
                <AppText variant="footnote" style={{ color: theme.warning }}>
                    {problem}
                </AppText>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' }}>
                <HitlAction label={t('admin.notNow')} disabled={allowing} onPress={decline} />
                {!admin && failed && <HitlAction label={t('admin.retry')} onPress={() => void read()} />}
                {admin && !waitingFor && (
                    <>
                        <HitlAction label={t('admin.longer')} disabled={allowing} onPress={chooseDuration} />
                        <HitlAction label={t('admin.tonight')} primary loading={allowing} disabled={allowing} onPress={() => void allow(expiryOf('tonight'))} />
                    </>
                )}
            </View>
        </HitlCard>
    )
}
