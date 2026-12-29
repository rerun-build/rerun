import type { VaultAccount } from '@rerun/contracts'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { CheckRow, GROUPED_ROW_HEIGHT, Rows } from '@/components/ui/GroupedList'
import type { VaultLending } from '@/data/useVaultAccounts'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

type FromVaultProps = {
    slug: string
    vault: VaultLending
    disabled?: boolean
    onLent: (account: VaultAccount) => void
}

// The web card's block: "Already in the Vault", the app's accounts as one choice with the first one
// picked, and a single "Use <account>" that lends it. A phone has no tooltip, so the reason the choice
// is off is written under it.
export function FromVault({ slug, vault, disabled, onLent }: FromVaultProps) {
    const t = useTranslations('mobileCommon.vault')
    const theme = useTheme()
    const accounts = vault.accountsFor(slug)
    const [pickedId, setPickedId] = useState(accounts[0]?.id)
    const error = vault.errorFor(slug)
    if (accounts.length === 0) return null

    // A lent account leaves the list: the pick falls back to the first one left.
    const picked = accounts.find(account => account.id === pickedId) ?? accounts[0]
    const off = disabled || !vault.canAttach || vault.lending !== null

    const use = async () => {
        if (await vault.lend(picked)) onLent(picked)
    }

    return (
        <View style={{ gap: 6 }}>
            <AppText variant="footnote" tone="muted">
                {t('fromVault')}
            </AppText>
            {/* Outlined, not filled: the block sits on a card in the Apps screen and the chat's setup card. */}
            <View style={{ borderRadius: radius.xl, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, overflow: 'hidden' }}>
                {accounts.length > 1 ? (
                    <Rows>
                        {accounts.map(account => (
                            <CheckRow key={account.id} label={account.label} checked={account.id === picked.id} disabled={off} onPress={() => setPickedId(account.id)} />
                        ))}
                    </Rows>
                ) : (
                    <View style={{ minHeight: GROUPED_ROW_HEIGHT, justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                        <AppText variant="body">{picked.label}</AppText>
                    </View>
                )}
            </View>
            <View style={{ alignSelf: 'flex-end', maxWidth: '100%' }}>
                <Button size="sm" label={t('useAccount', { label: picked.label })} loading={vault.lending === picked.id} disabled={off && vault.lending !== picked.id} onPress={() => void use()} />
            </View>
            {!vault.canAttach && (
                <AppText variant="footnote" tone="muted">
                    {t('manageBox')}
                </AppText>
            )}
            {error && (
                <AppText variant="footnote" tone="destructive">
                    {error}
                </AppText>
            )}
        </View>
    )
}
