import { RERUN_CONNECTION_ID, chatErrorTitle, classifyChatError, friendlyError, type AgentModels } from '@rerun/contracts'
import { router } from 'expo-router'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { connectHref } from '@/components/providers/routes'
import { AppText } from '@/components/ui/AppText'
import { PillButton } from '@/components/ui/PillButton'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { useAuth } from '@/auth/AuthProvider'
import { useChatErrorCopy, useCreditsOpen } from '@/data/useCreditsOpen'
import { track } from '@/lib/analytics'
import { usePurchaseSheet } from '@/store/useStoreBilling'
import { useTheme } from '@/theme/theme'
import { radius, spacing, withAlpha } from '@/theme/tokens'

export type ErrorCardActions = {
    onRetry: () => void
    // Sign in again on the connection the coworker runs on.
    onReconnect?: () => void
    onSwitchModel?: () => void
    onConnect?: (provider: 'claude' | 'codex') => void
    // Used-up credit bought through the store, where it sells the credit here.
    onAddCredit?: () => void
}

// The web's chat notices: a dead sign-in opens the connection the coworker runs on, used-up credits open
// the two plans, or the credit where the store sells it. Rerun itself has no sign-in, so it opens the list.
export function useErrorCardActions(agentId: string, models: AgentModels | null, from: 'chat' | 'profile'): Omit<ErrorCardActions, 'onRetry'> {
    const addCredit = usePurchaseSheet('credit')
    const credits = useCreditsOpen()
    const connectsAi = useAuth().me?.workspace.features?.aiProviders !== false
    const runsOn = models?.resolved?.connectionId ?? models?.boxDefault?.connectionId
    return {
        onAddCredit: (credits && addCredit) || undefined,
        onReconnect: () => {
            track('connection_cta_clicked', { source: from === 'chat' ? 'ios_chat_error' : 'ios_profile_error' })
            router.push(runsOn && runsOn !== RERUN_CONNECTION_ID ? { pathname: '/providers/[id]', params: { id: runsOn } } : '/providers')
        },
        onSwitchModel: () => router.push({ pathname: '/model', params: { agent: agentId } }),
        onConnect:
            credits || connectsAi
                ? provider => {
                      track('connection_cta_clicked', { source: from === 'chat' ? `ios_budget_notice_${provider}` : `ios_profile_budget_notice_${provider}` })
                      router.push(connectHref(provider))
                  }
                : undefined,
    }
}

// The web's ProviderErrorNotice and BudgetExhaustedNotice, with the credit only where the store sells it: a
// refusal that repeats on every send is offered its fix instead of a retry. A fix the screen does not
// offer falls back to Try again, or to `retryLabel` where the card sits outside the conversation that failed.
// `onClear`: where the card sits outside the conversation that failed, the coworker's error mark can be put away (RER-1328).
export function ErrorCard({ message, retryLabel, onRetry, onReconnect, onSwitchModel, onConnect, onAddCredit, onClear }: { message: string; retryLabel?: string; onClear?: () => void } & ErrorCardActions) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.error')
    const tBilling = useTranslations('mobileBilling.sheet.credit')
    const tErrors = useChatErrorCopy()
    const credits = useCreditsOpen()
    const kind = classifyChatError(message)
    const budget = kind === 'budget' && onConnect
    const reconnect = kind === 'unauthorized' && onReconnect
    const switchable = (kind === 'usage_limit' || kind === 'provider_error' || kind === 'context_window' || kind === 'overloaded' || kind === 'tool_loop' || kind === 'generic') && onSwitchModel
    // A conversation the coworker cannot reach answers every resend the same way.
    const retry = !budget && !reconnect && kind !== 'session_gone' && (kind === 'overloaded' || kind === 'generic' || kind === 'interrupted' || kind === 'run_in_flight' || kind === 'thinking_replay' || kind === 'tool_loop' || !switchable)

    return (
        <View style={{ gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: withAlpha(theme.destructive, 0.35), backgroundColor: withAlpha(theme.destructive, theme.scheme === 'dark' ? 0.1 : 0.05) }}>
            <AppText variant="headline">{budget && credits ? t('creditsTitle') : (chatErrorTitle(kind, message, tErrors) ?? t('fallbackTitle'))}</AppText>
            <AppText variant="callout" tone="muted">
                {budget && credits ? t('creditsBody') : friendlyError(message, tErrors)}
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {budget && (
                    <>
                        <PillButton label={t('connectClaude')} icon={<ProviderLogo provider="claude" size={14} />} onPress={() => onConnect('claude')} />
                        <PillButton label={t('connectChatGpt')} icon={<ProviderLogo provider="openai" size={14} color={theme.primaryForeground} />} onPress={() => onConnect('codex')} />
                    </>
                )}
                {kind === 'budget' && credits && onAddCredit && <PillButton label={tBilling('title')} variant="secondary" onPress={onAddCredit} />}
                {reconnect && <PillButton label={t('reconnect')} onPress={onReconnect} />}
                {retry && <PillButton label={retryLabel ?? t('tryAgain')} variant="secondary" onPress={onRetry} />}
                {switchable && <PillButton label={t('switchModel')} variant={retry ? 'secondary' : 'primary'} onPress={onSwitchModel} />}
                {onClear && <PillButton label={t('clearError')} variant="secondary" onPress={onClear} />}
            </View>
        </View>
    )
}
