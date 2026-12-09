import type { AuthMethodSummary, ResolvedService } from '@rerun/contracts'
import { Image } from 'expo-image'
import { View } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { TextField } from '@/components/ui/TextField'
import { FromVault } from '@/components/vault/FromVault'
import type { VaultLending } from '@/data/useVaultAccounts'
import { hubAssetUrl } from '@/lib/hub-asset'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

export function methodOf(service: ResolvedService): AuthMethodSummary | undefined {
    return service.authMethods.find(method => method.id === service.installedMethodId) ?? service.authMethods.find(method => method.recommended) ?? service.authMethods[0]
}

export const missingInputs = (method: AuthMethodSummary | undefined, values: Record<string, string>) => (method?.inputs ?? []).some(input => input.required && !values[input.key]?.trim())

export function ServiceHeader({ service }: { service: ResolvedService }) {
    const theme = useTheme()
    const uri = hubAssetUrl(service.icon)
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ width: 40, height: 40, borderRadius: radius.md, overflow: 'hidden', backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}>
                {uri ? (
                    <Image source={{ uri }} contentFit="contain" style={{ width: 28, height: 28 }} />
                ) : (
                    <AppText variant="headline" tone="muted">
                        {service.name.charAt(0)}
                    </AppText>
                )}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="body" medium numberOfLines={1}>
                    {service.name}
                </AppText>
                <AppText variant="footnote" tone="muted" numberOfLines={3}>
                    {service.reason || service.summary}
                </AppText>
            </View>
        </View>
    )
}

type ServiceSetupFieldsProps = {
    service: ResolvedService
    values: Record<string, string>
    onChange: (key: string, text: string) => void
    vault: VaultLending
    disabled: boolean
    onLent: () => void
}

// What an app asks before it is added: an account of the Vault to lend, or the keys of its method.
export function ServiceSetupFields({ service, values, onChange, vault, disabled, onLent }: ServiceSetupFieldsProps) {
    return (
        <>
            <FromVault slug={service.slug} vault={vault} disabled={disabled} onLent={onLent} />
            {(methodOf(service)?.inputs ?? []).map(input => (
                <TextField key={input.key} id={input.key} verbatim label={input.label} help={input.help} placeholder={input.placeholder} secret={!input.multiline && (input.secret || input.type === 'password')} multiline={input.multiline} value={values[input.key] ?? ''} onChangeText={text => onChange(input.key, text)} />
            ))}
        </>
    )
}
