import { HITL_CANCELLED, pendingSecrets, pendingSecretVault, serializeSecretResult } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchAgentKeys, saveAgentKeys } from '@/api/agent-keys'
import { answerForemanSecretRequest } from '@/api/foreman-secret'
import { useCaller } from '@/auth/useCaller'
import { reloadWorkspaceVault } from '@/components/connectors/useConnectors'
import { AppText } from '@/components/ui/AppText'
import { TextField } from '@/components/ui/TextField'
import { hostOf, openExternalUrl } from '@/lib/url'
import { spacing } from '@/theme/tokens'

import { HitlAction, HitlCard } from './HitlCard'
import type { HitlWidgetProps } from './registry'

// The keys a coworker needs, written straight onto the Box as its variables: the hub passes them on
// and the model never sees a value, only that it was provided. A form of the Chief of Staff may send
// them to the Vault instead: the hub reads that off its request, never off the app.
export function SecretWidget({ pending, agentId, conversation, onAnswer, onDismiss }: HitlWidgetProps) {
    const t = useTranslations('mobileHitl')
    const caller = useCaller()
    const secrets = pendingSecrets(pending.input)
    const toVault = pendingSecretVault(pending.input) !== null
    const [values, setValues] = useState<Record<string, string>>({})
    const [saved, setSaved] = useState<string[]>([])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const sent = useRef(false)
    const accessToken = caller?.accessToken
    const workspaceId = caller?.workspaceId

    useEffect(() => {
        if (toVault || !accessToken || !workspaceId) return
        fetchAgentKeys({ accessToken, workspaceId }, agentId)
            .then(list => setSaved(list.keys))
            .catch(() => {})
    }, [toVault, accessToken, workspaceId, agentId])

    const answer = (text: string) => {
        if (sent.current) return
        sent.current = true
        onAnswer(text)
    }

    const filled = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value))

    const save = async () => {
        if (!caller || Object.keys(filled).length === 0) return
        setSaving(true)
        setError(null)
        try {
            if (toVault) {
                if (conversation?.scope !== 'foreman' || !conversation.sessionId) throw new Error(t('secret.saveFailed'))
                const { vaultEntry } = await answerForemanSecretRequest(caller, conversation.sessionId, filled)
                if (vaultEntry) reloadWorkspaceVault(caller)
                answer(serializeSecretResult(secrets, Object.keys(filled), vaultEntry ?? undefined))
            } else {
                await saveAgentKeys(caller, agentId, filled)
                answer(serializeSecretResult(secrets, Object.keys(filled)))
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : t('secret.saveFailed'))
        } finally {
            setSaving(false)
        }
    }

    const reason = typeof pending.input.reason === 'string' ? pending.input.reason : null

    return (
        <HitlCard symbol="lock" label={secrets.length > 1 ? t('secret.labelMany') : t('secret.labelOne')} onClose={onDismiss} closeLabel={t('secret.dismiss')}>
            {reason && <AppText variant="body">{reason}</AppText>}
            {secrets.map(secret => (
                <View key={secret.key} style={{ gap: spacing.xs }}>
                    <TextField id={secret.key} label={secret.label} help={toVault ? secret.help : [secret.help, t('secret.storedAs', { key: secret.key })].filter(Boolean).join(' · ')} value={values[secret.key] ?? ''} onChangeText={text => setValues(current => ({ ...current, [secret.key]: text }))} placeholder={saved.includes(secret.key) ? t('secret.alreadySaved') : t('secret.paste')} secret />
                    {secret.docsUrl && hostOf(secret.docsUrl) && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                            <HitlAction label={t('secret.whereToFind')} onPress={() => openExternalUrl(secret.docsUrl!)} />
                            <AppText variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                                {hostOf(secret.docsUrl)}
                            </AppText>
                        </View>
                    )}
                </View>
            ))}
            {error && (
                <AppText variant="footnote" tone="destructive">
                    {error}
                </AppText>
            )}
            <AppText variant="footnote" tone="muted">
                {toVault ? t('secret.vaultNote') : t('secret.storedNote')}
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm }}>
                <HitlAction label={t('actions.skip')} onPress={() => answer(HITL_CANCELLED.secret)} />
                <HitlAction label={saving ? t('actions.saving') : t('actions.save')} primary disabled={saving || Object.keys(filled).length === 0} onPress={save} />
            </View>
        </HitlCard>
    )
}
