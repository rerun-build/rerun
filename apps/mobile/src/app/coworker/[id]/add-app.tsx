import type { ResolvedService } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { readService } from '@/api/services'
import { useAuth } from '@/auth/AuthProvider'
import { CoworkerPage, LoadFailed } from '@/components/coworker/CoworkerPage'
import { methodOf, missingInputs, ServiceHeader, ServiceSetupFields } from '@/components/services/ServiceSetupFields'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { webHost } from '@/config/environment'
import { useCoworkerManageLock } from '@/data/useCoworkerAccess'
import { useVaultAccounts } from '@/data/useVaultAccounts'
import { addService } from '@/lib/add-service'
import { spacing } from '@/theme/tokens'

// An app of the catalog that asks for something before it is added: a key, or an account of the Vault.
export default function AddAppScreen() {
    const { id: agentId, slug, name = '' } = useLocalSearchParams<{ id: string; slug: string; name?: string }>()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.catalog')
    const tCommon = useTranslations('mobileCommon')
    const lock = useCoworkerManageLock(agentId)
    const vault = useVaultAccounts(agentId)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [service, setService] = useState<ResolvedService | null>(null)
    const [failed, setFailed] = useState(false)
    const [values, setValues] = useState<Record<string, string>>({})
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        readService({ accessToken, workspaceId }, agentId, slug).then(setService, () => setFailed(true))
    }, [accessToken, workspaceId, agentId, slug])

    const method = service ? methodOf(service) : undefined

    const add = async () => {
        if (!accessToken || !workspaceId || !service || !method || lock.locked) return
        setBusy(true)
        setError(null)
        try {
            const outcome = await addService({ accessToken, workspaceId }, agentId, service.slug, values, method.id)
            if (outcome.status === 'added') return router.back()
            if (outcome.status === 'web_only') setError(t('webOnly', { host: webHost }))
            else if (outcome.status === 'needs_config' || outcome.status === 'error') setError(outcome.message)
        } catch (err) {
            setError(err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        } finally {
            setBusy(false)
        }
    }

    return (
        <CoworkerPage title={service?.name ?? name} onBack={() => router.back()}>
            {!service ? (
                failed ? (
                    <LoadFailed />
                ) : (
                    <Card>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg }}>
                            <Skeleton style={{ width: 40, height: 40 }} />
                            <View style={{ gap: 6 }}>
                                <Skeleton style={{ width: 110, height: 14 }} />
                                <Skeleton style={{ width: 180, height: 12 }} />
                            </View>
                        </View>
                    </Card>
                )
            ) : (
                <Card>
                    <View style={{ gap: spacing.md, padding: spacing.lg }}>
                        <ServiceHeader service={service} />
                        <ServiceSetupFields service={service} values={values} vault={vault} disabled={busy || lock.locked} onLent={() => router.back()} onChange={(key, text) => setValues(current => ({ ...current, [key]: text }))} />
                        {error ? (
                            <AppText variant="footnote" tone="destructive">
                                {error}
                            </AppText>
                        ) : null}
                        <Button label={t('add')} stretch loading={busy} disabled={lock.locked || vault.lending !== null || !method || missingInputs(method, values)} onPress={add} />
                    </View>
                </Card>
            )}
        </CoworkerPage>
    )
}
