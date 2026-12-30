import type { AuthMethodSummary, VaultAccount } from '@rerun/contracts'
import { useRef, type ReactNode } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { useKeyboardUp } from '@/components/layout/useKeyboardUp'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { Card, Separator } from '@/components/ui/GroupedList'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Icon, type IconName } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { TextField } from '@/components/ui/TextField'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import type { AccountNaming, Connector } from './connectors-model'
import type { ConnectorsCoworker } from './ConnectorsScreen'
import { ConnectorLogo } from './ConnectorLogo'
import { NameAccount } from './NameAccount'
import { useUsagePriceText } from './UsagePrice'

export type ConnectPhase = 'intro' | 'key' | 'connecting' | 'name' | 'success' | 'failed'

const SHEET_GUTTER = 20

export function SheetHead({ connector, title, body, badge, coworker }: { connector: Connector; title: string; body?: string; badge?: 'success' | 'failed'; coworker?: ConnectorsCoworker | null }) {
    return (
        <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <ConnectorLogo app={connector} size={64} badge={coworker ? undefined : badge} />
                {coworker && (
                    <View>
                        <CoworkerAvatar coworker={coworker} size={52} animated={false} facing="right" />
                        {badge === 'success' && (
                            <View style={{ position: 'absolute', right: -4, bottom: -4 }}>
                                <GlassStatus size="xs" />
                            </View>
                        )}
                    </View>
                )}
            </View>
            <AppText accessibilityRole="header" style={{ marginTop: spacing.md, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, textAlign: 'center' }} medium>
                {title}
            </AppText>
            {body ? (
                <AppText variant="body" tone="muted" style={{ textAlign: 'center' }}>
                    {body}
                </AppText>
            ) : null}
        </View>
    )
}

function Point({ icon, title, children }: { icon: IconName; title: string; children: string }) {
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', gap: spacing.lg }}>
            <Icon name={icon} size={22} color={theme.foreground} style={{ marginTop: 2 }} />
            <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="headline">{title}</AppText>
                <AppText variant="callout" tone="muted">
                    {children}
                </AppText>
            </View>
        </View>
    )
}

// Without a privacy page (an organization that set none), the sentence alone.
function FinePrint({ name, onPrivacy }: { name: string; onPrivacy: (() => void) | null }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.sheet')
    return (
        <View style={{ marginTop: spacing.xl, paddingTop: spacing.lg, paddingHorizontal: SHEET_GUTTER, borderTopWidth: 1, borderTopColor: theme.border }}>
            <AppText variant="callout" tone="muted">
                {onPrivacy ? t.rich('finePrint', {
                    name,
                    link: chunks => (
                        <AppText variant="callout" style={{ color: theme.brandText }} onPress={onPrivacy} suppressHighlighting>
                            {chunks}
                        </AppText>
                    ),
                }) : t('finePrintPlain', { name })}
            </AppText>
        </View>
    )
}

// Which account, from a coworker: one the Vault already holds, or a new sign-in.
function AccountChoice({ connector, accounts, value, onChange }: { connector: Connector; accounts: VaultAccount[]; value: string; onChange: (id: string) => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.sheet')
    const options = [...accounts.map(account => ({ id: account.id, title: account.label, detail: t('inVault') })), { id: 'new', title: t('otherAccount'), detail: t('otherAccountDetail', { name: connector.name }) }]
    return (
        <View style={{ gap: spacing.sm, paddingHorizontal: SHEET_GUTTER, marginTop: spacing.xl }}>
            <AppText variant="footnote" tone="muted" medium style={{ paddingHorizontal: spacing.xs }}>
                {t('account')}
            </AppText>
            <Card>
                {options.map((option, index) => (
                    <View key={option.id}>
                        {index > 0 && <Separator />}
                        <Pressable onPress={() => onChange(option.id)} accessibilityRole="radio" accessibilityState={{ selected: value === option.id }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <AppText variant="body" numberOfLines={1}>
                                    {option.title}
                                </AppText>
                                <AppText variant="footnote" tone="muted" numberOfLines={1}>
                                    {option.detail}
                                </AppText>
                            </View>
                            <View style={{ width: 20 }}>{value === option.id && <Icon name="check" size={16} bold color={theme.brandText} />}</View>
                        </Pressable>
                    </View>
                ))}
            </Card>
        </View>
    )
}

export type ConnectSheetProps = {
    connector: Connector
    coworker: ConnectorsCoworker | null
    phase: ConnectPhase
    // The method a key app is keyed with, null while it is read.
    method: AuthMethodSummary | null
    values: Record<string, string>
    onValue: (key: string, text: string) => void
    accounts: VaultAccount[]
    account: string
    onAccount: (id: string) => void
    connectedAs: string | null
    failure: string | null
    // "Name this account", from the Vault, once the account is in.
    naming?: { value: AccountNaming; saving: boolean; failure: string | null; onSave: (name: string) => void } | null
    // Under "is connected", from the Vault: who may use the account.
    access?: ReactNode
    onStart: () => void
    onRetry: () => void
    onClose: () => void
    onPrivacy: (() => void) | null
    // For an app only the team turns on. Null where nobody answers.
    onSupport: (() => void) | null
}

// The "Connect" sheet: what the app is, what the coworkers will do with it, the fine print, the button.
// Then the key or the sign-in, and what follows it: who may use the account, or the coworker that has it.
export function ConnectSheet({ connector, coworker, phase, method, values, onValue, accounts, account, onAccount, connectedAs, failure, naming, access, onStart, onRetry, onClose, onPrivacy, onSupport }: ConnectSheetProps) {
    const insets = useSafeAreaInsets()
    const scroll = useRef<ScrollViewInstance>(null)
    const { androidRoom } = useKeyboardUp(scroll)
    const t = useTranslations('mobileConnectors.sheet')
    const tActivation = useTranslations('mobileConnectors.activation')
    const price = useUsagePriceText()(connector.usagePrice)
    const lending = coworker !== null && account !== 'new'
    const keyed = connector.requiresSecrets && !lending
    const connecting = phase === 'connecting'

    let body: ReactNode
    let footer: ReactNode
    if (phase === 'name' && naming) {
        body = (
            <View>
                <SheetHead connector={connector} badge="success" title={t('nameTitle')} body={connector.name} />
                <NameAccount app={connector.name} naming={naming.value} saving={naming.saving} error={naming.failure} onSave={naming.onSave} gutter={SHEET_GUTTER} />
            </View>
        )
        footer = null
    } else if (phase === 'success') {
        body = coworker ? (
            <SheetHead connector={connector} coworker={coworker} badge="success" title={t('coworkerConnectedTitle', { coworker: coworker.name, name: connector.name })} body={connectedAs ? t('coworkerConnectedBody', { account: connectedAs }) : undefined} />
        ) : (
            <View style={{ gap: spacing.xl }}>
                <SheetHead connector={connector} badge="success" title={t('connectedTitle', { name: connector.name })} body={connectedAs ?? undefined} />
                {access && <View style={{ paddingHorizontal: SHEET_GUTTER }}>{access}</View>}
            </View>
        )
        footer = <PillButton label={t('done')} onPress={onClose} />
    } else if (phase === 'failed') {
        body = <SheetHead connector={connector} badge="failed" title={t('failedTitle', { name: connector.name })} body={failure ?? (keyed ? t('failedKey', { name: connector.name }) : t('failedSignIn', { name: connector.name }))} />
        footer = (
            <>
                <PillButton label={t('retry')} onPress={onRetry} />
                <PillButton label={t('cancel')} variant="secondary" onPress={onClose} />
            </>
        )
    } else if (phase === 'key' || (connecting && keyed)) {
        body = (
            <View>
                <SheetHead connector={connector} title={connector.name} body={t('keyBody', { name: connector.name })} />
                <View style={{ gap: spacing.sm, paddingHorizontal: SHEET_GUTTER, marginTop: spacing.xl }}>
                    {(method?.inputs ?? []).map(input => (
                        <TextField key={input.key} id={input.key} verbatim label={input.label || t('keyLabel')} help={input.help} placeholder={input.placeholder || t('keyPlaceholder')} secret={!input.multiline && (input.secret || input.type === 'password')} multiline={input.multiline} value={values[input.key] ?? ''} onChangeText={text => onValue(input.key, text)} />
                    ))}
                    <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.xs }}>
                        {t('keyHelp')}
                    </AppText>
                </View>
            </View>
        )
        footer = (
            <>
                <PillButton label={connecting ? t('testingKey') : t('connect')} loading={connecting} disabled={connecting || !method || method.inputs.some(input => input.required && !values[input.key]?.trim())} onPress={onStart} />
                <PillButton label={t('cancel')} variant="secondary" onPress={onClose} />
            </>
        )
    } else if (connector.needsTeamActivation && !lending) {
        body = (
            <View>
                <SheetHead connector={connector} title={connector.name} body={connector.summary} />
                <View style={{ gap: 22, paddingHorizontal: 22, marginTop: 28 }}>
                    <Point icon="life-buoy" title={tActivation('title')}>
                        {tActivation('body', { name: connector.name })}
                    </Point>
                    {connector.can ? <Point icon="zap" title={t('canTitle', { name: connector.name })}>{connector.can}</Point> : null}
                </View>
                {accounts.length > 0 && <AccountChoice connector={connector} accounts={accounts} value={account} onChange={onAccount} />}
            </View>
        )
        footer = (
            <>
                {onSupport && <PillButton label={tActivation('contact')} onPress={onSupport} />}
                <PillButton label={t('cancel')} variant="secondary" onPress={onClose} />
            </>
        )
    } else {
        body = (
            <View>
                <SheetHead connector={connector} title={connector.name} body={connector.summary} />
                <View style={{ gap: 22, paddingHorizontal: 22, marginTop: 28 }}>
                    {price ? (
                        <Point icon="credit-card" title={t('priceTitle')}>
                            {price}
                        </Point>
                    ) : null}
                    {connector.can ? <Point icon="zap" title={t('canTitle', { name: connector.name })}>{connector.can}</Point> : null}
                    {coworker ? <Point icon="users" title={t('onlyCoworkerTitle', { coworker: coworker.name })}>{t('onlyCoworkerBody')}</Point> : <Point icon="users" title={t('chooseTitle')}>{t('chooseBody')}</Point>}
                    <Point icon="lock-keyhole" title={t('safeTitle')}>
                        {t('safeBody')}
                    </Point>
                </View>
                {accounts.length > 0 && <AccountChoice connector={connector} accounts={accounts} value={account} onChange={onAccount} />}
                <FinePrint name={connector.name} onPrivacy={onPrivacy} />
            </View>
        )
        const action = lending ? t('addTo', { coworker: coworker?.name ?? '' }) : keyed ? t('continue') : t('connect')
        footer = (
            <>
                {connecting && !lending && (
                    <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
                        {t('finishIn', { name: connector.name })}
                    </AppText>
                )}
                <PillButton label={connecting ? t('connecting') : action} loading={connecting} disabled={connecting} onPress={onStart} />
                <PillButton label={t('cancel')} variant="secondary" onPress={onClose} />
            </>
        )
    }

    return (
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + androidRoom }}>
            <View style={{ width: '100%', maxWidth: 540, alignSelf: 'center' }}>
                {body}
                {footer ? <View style={{ gap: spacing.sm, paddingHorizontal: SHEET_GUTTER, marginTop: spacing.xl }}>{footer}</View> : null}
            </View>
        </ScrollView>
    )
}
