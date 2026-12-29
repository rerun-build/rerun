import { VAULT_ACCOUNT_LABEL_MAX, vaultAccountNameIdeas, vaultAccountNameTaken } from '@rerun/contracts'
import { useState } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { PillButton } from '@/components/ui/PillButton'
import { TextField } from '@/components/ui/TextField'
import { spacing } from '@/theme/tokens'

import type { AccountNaming } from './connectors-model'

type Props = {
    app: string
    naming: AccountNaming
    saving: boolean
    error: string | null
    onSave: (name: string) => void
    gutter: number
}

// The account just added to the Vault is named before anything else, so two accounts of one app never
// look alike. Closing the sheet keeps the name its sign-in reported. The field opens without the keyboard:
// the name is filled in already, and Save is often the only tap left.
export function NameAccount({ app, naming, saving, error, onSave, gutter }: Props) {
    const t = useTranslations('mobileConnectors.naming')
    const [name, setName] = useState(naming.suggestion)
    const trimmed = name.trim()
    const refusal = !trimmed ? t('required') : vaultAccountNameTaken(trimmed, naming.others) ? t('taken', { app }) : null
    const ideas = vaultAccountNameIdeas([naming.reported, t('work'), t('personal')], trimmed, naming.others)
    const save = () => {
        if (!refusal && !saving) onSave(trimmed)
    }

    return (
        <View style={{ gap: spacing.md, paddingHorizontal: gutter, marginTop: spacing.xl }}>
            <TextField id="vault-account-name" label={t('label')} value={name} onChangeText={setName} maxLength={VAULT_ACCOUNT_LABEL_MAX} onSubmit={save} />
            {ideas.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                    {ideas.map(idea => (
                        <Button key={idea} label={idea} size="sm" variant="outline" onPress={() => setName(idea)} />
                    ))}
                </View>
            )}
            {(error ?? (trimmed && refusal)) ? (
                <AppText variant="footnote" tone="destructive" style={{ paddingHorizontal: spacing.xs }}>
                    {error ?? refusal}
                </AppText>
            ) : null}
            <View style={{ marginTop: spacing.md }}>
                <PillButton label={t('save')} onPress={save} loading={saving} disabled={!!refusal || saving} />
            </View>
        </View>
    )
}
