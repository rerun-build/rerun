import { DEFAULT_CONNECTION_MODELS, modelLabel, type Provider } from '@rerun/contracts'
import { Modal, Platform, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Section, Separator } from '@/components/ui/GroupedList'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { currentBrandName } from '@/i18n/translator'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

const SHOWN_MODELS = 3

type ModelRowSpec = { provider: Provider; logo?: Provider; name: string | null; line?: 'openrouter' | 'custom' }

// The products' own names, which no language translates. Null: the row's name is a sentence.
const SUBSCRIPTIONS: ModelRowSpec[] = [
    { provider: 'claude', name: 'Claude' },
    { provider: 'codex', logo: 'openai', name: 'ChatGPT' },
    { provider: 'grok', name: 'Grok' },
    { provider: 'opencode', name: 'OpenCode' },
]
const API_KEYS: ModelRowSpec[] = [
    { provider: 'anthropic', name: 'Anthropic' },
    { provider: 'openai', name: 'OpenAI' },
    { provider: 'google', name: 'Google Gemini' },
    { provider: 'openrouter', name: 'OpenRouter', line: 'openrouter' },
    { provider: 'custom', name: null, line: 'custom' },
]
const INCLUDED: ModelRowSpec[] = [{ provider: 'rerun', name: null }]

// The first models of a provider and how many more, read from the catalogue the connections start
// with: the sheet follows it, never a list of its own.
export function modelsLine(provider: Provider, brandName: string): { models: string; more: number } {
    const ids = DEFAULT_CONNECTION_MODELS[provider] ?? []
    const names = [...new Set(ids.map(id => modelLabel(id, brandName)))]
    return { models: names.slice(0, SHOWN_MODELS).join(', '), more: Math.max(0, names.length - SHOWN_MODELS) }
}

function Row({ spec }: { spec: ModelRowSpec }) {
    const t = useTranslations('mobileBilling.models')
    const theme = useTheme()
    const brand = currentBrandName()
    const { models, more } = modelsLine(spec.provider, brand)
    const name = spec.provider === 'rerun' ? brand : (spec.name ?? t('custom.name'))
    const line = spec.line === 'openrouter' ? t('openrouter') : spec.line === 'custom' ? t('custom.line') : more ? t('line', { models, count: more }) : models
    return (
        <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
            <View style={{ width: 32, height: 32, borderRadius: 10, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' }}>
                <ProviderLogo provider={spec.logo ?? spec.provider} size={16} color="#0a0a0a" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <AppText style={{ fontSize: 16, lineHeight: 21, fontFamily: fonts.medium }}>{name}</AppText>
                <AppText variant="footnote" tone="muted" numberOfLines={2}>
                    {line}
                </AppText>
            </View>
        </View>
    )
}

function Group({ title, rows }: { title: string; rows: ModelRowSpec[] }) {
    return (
        <Section title={title}>
            {rows.map((spec, index) => (
                <View key={spec.provider}>
                    {index > 0 && <Separator inset={spacing.lg + 32 + spacing.md} />}
                    <Row spec={spec} />
                </View>
            ))}
        </Section>
    )
}

// The ⓘ of the paywall's first perk: the AI a coworker can run on, by subscription or by key, and
// Rerun's own models that come with Pro. Shown over the paywall wherever it is, the onboarding's included.
export function ModelsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
    const t = useTranslations('mobileBilling.models')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    return (
        <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={{ flex: 1, backgroundColor: theme.scheme === 'dark' ? theme.background : theme.muted }}>
                <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl + (Platform.OS === 'android' ? insets.top : 0), gap: spacing.xl }}>
                    <View style={{ gap: spacing.xs }}>
                        <AppText variant="title" accessibilityRole="header">
                            {t('title')}
                        </AppText>
                        <AppText variant="callout" tone="muted">
                            {t('subtitle')}
                        </AppText>
                    </View>
                    <Group title={t('subscriptions')} rows={SUBSCRIPTIONS} />
                    <Group title={t('apiKeys')} rows={API_KEYS} />
                    <Group title={t('included')} rows={INCLUDED} />
                </ScrollView>
                <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: insets.bottom + spacing.md }}>
                    <Button label={t('ok')} size="lg" onPress={onClose} />
                </View>
            </View>
        </Modal>
    )
}
