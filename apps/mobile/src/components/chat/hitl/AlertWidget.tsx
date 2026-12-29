import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { ApiError } from '@/api/client'
import { usePaneSize } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { spacing } from '@/theme/tokens'

import { Markdown } from '../Markdown'
import { HitlAction, HitlCard } from './HitlCard'

type AlertWidgetProps = {
    message: string
    onAcknowledge: () => Promise<void>
    // Only for a message held before it ran: it can be run anyway as well as marked as read.
    onRunAnyway?: () => Promise<void>
}

// A notification the coworker raised and the conversation waits on until it is read. Pinned above the
// composer as on the web, so a long one scrolls inside rather than pushing the composer away.
export function AlertWidget({ message, onAcknowledge, onRunAnyway }: AlertWidgetProps) {
    const t = useTranslations('mobileHitl.alert')
    const tErrors = useTranslations('errors')
    const { height } = usePaneSize()
    const [pending, setPending] = useState<'acknowledge' | 'run' | null>(null)
    const [failure, setFailure] = useState<string | null>(null)
    const settle = async (action: 'acknowledge' | 'run', act: () => Promise<void>, failureOf: (error: unknown) => string) => {
        setPending(action)
        setFailure(null)
        try {
            await act()
        } catch (error) {
            setFailure(failureOf(error))
            setPending(null)
        }
    }
    const acknowledge = () => void settle('acknowledge', onAcknowledge, () => t('failed'))
    return (
        <HitlCard symbol={onRunAnyway ? 'shield-alert' : 'bell'} label={onRunAnyway ? t('heldLabel') : t('label')}>
            <ScrollView nestedScrollEnabled style={{ maxHeight: height * 0.22 }}>
                <Markdown text={message} />
            </ScrollView>
            {failure && (
                <AppText variant="footnote" tone="destructive">
                    {failure}
                </AppText>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' }}>
                <HitlAction label={pending === 'acknowledge' ? t('marking') : t('markAsRead')} primary={!onRunAnyway} disabled={pending !== null} onPress={acknowledge} />
                {onRunAnyway && (
                    <HitlAction
                        label={t('runAnyway')}
                        primary
                        loading={pending === 'run'}
                        disabled={pending !== null}
                        // A refusal of the hub says why in the person's language: the coworker is off, or still working.
                        onPress={() => void settle('run', onRunAnyway, error => (error instanceof ApiError && error.code ? error.message : tErrors('heldMessageRunFailed')))}
                    />
                )}
            </View>
        </HitlCard>
    )
}
