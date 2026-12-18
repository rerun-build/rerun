import { FIRST_SECTORS, looksLikeEmail, looksLikeSite, onboardingAppsFor, searchSectors, SECTORS, type SectorId } from '@rerun/contracts'
import { Fragment, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { connectorSections, searchConnectors, SECTION_PREVIEW, type Connector, type RowState } from '@/components/connectors/connectors-model'
import { ConnectorList } from '@/components/connectors/ConnectorRow'
import { SectionHeading } from '@/components/connectors/ConnectorsScreen'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { Card, CheckRow, Separator } from '@/components/ui/GroupedList'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { SearchField } from '@/components/ui/SearchField'
import { useTheme } from '@/theme/theme'
import { brand, fonts, spacing } from '@/theme/tokens'

import type { InviteRefusal, SectorAnswer } from './useQuestions'

export function NameAnswer({ value, onChange, onSubmit }: { value: string; onChange: (text: string) => void; onSubmit: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileOnboarding.questions.name')
    return (
        <Card>
            <TextInput value={value} onChangeText={onChange} onSubmitEditing={onSubmit} autoFocus autoComplete="given-name" textContentType="givenName" returnKeyType="next" placeholder={t('placeholder')} placeholderTextColor={theme.mutedForeground} accessibilityLabel={t('title')} style={{ height: 56, paddingHorizontal: spacing.lg, fontFamily: fonts.regular, fontSize: 17, color: theme.foreground }} />
        </Card>
    )
}

// The line of work: the six most people give, all eighteen behind "See all", a search over their
// words, and what was typed kept as the answer (a site is read to tell the line of work), first so the
// keyboard never hides it.
export function SectorAnswers({ answer, more, onMore, onChange }: { answer: SectorAnswer; more: boolean; onMore: () => void; onChange: (answer: SectorAnswer) => void }) {
    const t = useTranslations('mobileOnboarding.questions')
    const typed = answer.query.trim()
    const wordsOf = (id: SectorId) => `${t(`sectors.${id}.label`)} ${t(`sectors.${id}.keywords`)}`
    const listed = typed ? searchSectors(typed, wordsOf) : more ? SECTORS : SECTORS.filter(sector => FIRST_SECTORS.includes(sector.id))
    const pick = (sector: SectorId) => onChange({ ...answer, sector, own: null })
    return (
        <View style={{ gap: spacing.md }}>
            <SearchField value={answer.query} onChangeText={query => onChange({ ...answer, query, own: answer.own === query ? answer.own : null })} placeholder={t('sector.placeholder')} />
            <Card>
                {typed ? (
                    <>
                        <CheckRow icon="pencil" label={t('sector.use', { words: typed })} checked={answer.own === typed} onPress={() => onChange({ ...answer, sector: null, own: typed })} />
                        {listed.length > 0 && <Separator />}
                    </>
                ) : null}
                {listed.map((sector, index) => (
                    <Fragment key={sector.id}>
                        {index > 0 && <Separator />}
                        <CheckRow label={t(`sectors.${sector.id}.label`)} checked={!answer.own && answer.sector === sector.id} onPress={() => pick(sector.id)} />
                    </Fragment>
                ))}
                {!typed && !more ? (
                    <>
                        <Separator />
                        <CheckRow icon="chevron-down" label={t('sector.more', { count: SECTORS.length })} checked={false} onPress={onMore} />
                    </>
                ) : null}
            </Card>
            {answer.own && looksLikeSite(answer.own) && (
                <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.xs }}>
                    {t('sector.siteHint', { site: answer.own })}
                </AppText>
            )}
        </View>
    )
}

// A notification of iOS, as the lock screen shows it: a coworker's face, its name, the line.
function NotificationPreview({ seed, name, text, time, faded }: { seed: string; name: string; text: string; time: string; faded?: boolean }) {
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: 24, backgroundColor: theme.card, opacity: faded ? 0.6 : 1, transform: faded ? [{ scale: 0.94 }] : undefined }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                <CoworkerAvatar coworker={{ id: seed, kind: 'coworker', status: 'idle' }} size={36} animated={false} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
                    <AppText variant="callout" medium numberOfLines={1} style={{ flex: 1 }}>
                        {name}
                    </AppText>
                    <AppText variant="footnote" tone="muted">
                        {time}
                    </AppText>
                </View>
                <AppText variant="callout" numberOfLines={2}>
                    {text}
                </AppText>
            </View>
        </View>
    )
}

export function NotificationsAnswer() {
    const t = useTranslations('mobileOnboarding.questions.notifications')
    return (
        <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ paddingTop: spacing.sm }}>
            <NotificationPreview seed="onboarding-atlas" name="Atlas" text={t('exampleQuote')} time={t('now')} />
            <View style={{ marginTop: -spacing.md, paddingHorizontal: spacing.md }}>
                <NotificationPreview seed="onboarding-iris" name="Iris" text={t('exampleReport')} time="9:02" faded />
            </View>
        </View>
    )
}

// The team: the address row holds "Invite", the people invited line up under it.
export function TeamAnswers({ typed, invites, inviting, refusal, onType, onInvite }: { typed: string; invites: string[]; inviting: boolean; refusal: InviteRefusal | null; onType: (text: string) => void; onInvite: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileOnboarding.questions.team')
    const brandText = theme.scheme === 'dark' ? brand.soft : brand.base
    const ready = looksLikeEmail(typed)
    return (
        <View style={{ gap: spacing.sm }}>
            <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg }}>
                    <TextInput value={typed} onChangeText={onType} onSubmitEditing={onInvite} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" returnKeyType="send" placeholder={t('placeholder')} placeholderTextColor={theme.mutedForeground} accessibilityLabel={t('placeholder')} style={{ flex: 1, height: 56, fontFamily: fonts.regular, fontSize: 17, color: theme.foreground }} />
                    {inviting ? (
                        <ActivityIndicator color={theme.mutedForeground} />
                    ) : (
                        <Pressable onPress={onInvite} disabled={!ready} accessibilityRole="button" hitSlop={8} style={({ pressed }) => ({ opacity: !ready ? 0.4 : pressed ? 0.6 : 1 })}>
                            <AppText variant="body" medium style={{ color: brandText }}>
                                {t('invite')}
                            </AppText>
                        </Pressable>
                    )}
                </View>
                {invites.map(email => (
                    <Fragment key={email}>
                        <Separator />
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg }}>
                            <AppText variant="body" numberOfLines={1} style={{ flex: 1 }}>
                                {email}
                            </AppText>
                            <GlassStatus size="sm" label={t('invited')} />
                        </View>
                    </Fragment>
                ))}
            </Card>
            {refusal && (
                <AppText variant="footnote" tone="destructive" style={{ paddingHorizontal: spacing.xs }}>
                    {t(refusal.reason, { email: refusal.email })}
                </AppText>
            )}
        </View>
    )
}

const PICKED: RowState = { action: 'added', detail: null }
const TO_PICK: RowState = { action: 'add', detail: null }

// The apps they already use, from the Vault's catalog: picked, never connected here.
export function AppsAnswers({ sector, catalog, picked, onToggle }: { sector: SectorId | null; catalog: Connector[] | null; picked: string[]; onToggle: (slug: string) => void }) {
    const t = useTranslations('mobileOnboarding.questions.apps')
    const tCategory = useTranslations('mobileConnectors.categories')
    const [query, setQuery] = useState('')
    const [open, setOpen] = useState<string[]>([])
    const stateOf = (connector: Connector) => (picked.includes(connector.slug) ? PICKED : TO_PICK)
    const toggle = (connector: Connector) => onToggle(connector.slug)
    const forYou = useMemo(() => {
        const bySlug = new Map((catalog ?? []).map(connector => [connector.slug, connector]))
        return onboardingAppsFor(sector).flatMap(slug => bySlug.get(slug) ?? [])
    }, [catalog, sector])
    const typed = query.trim()
    if (!catalog) return <SearchField value={query} onChangeText={setQuery} placeholder={t('search')} />
    const results = typed ? searchConnectors(catalog, typed) : []
    return (
        <View style={{ gap: spacing.xl }}>
            <SearchField value={query} onChangeText={setQuery} placeholder={t('search')} />
            {typed ? (
                results.length ? (
                    <ConnectorList connectors={results} stateOf={stateOf} onOpen={toggle} />
                ) : (
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center', paddingTop: spacing.xl }}>
                        {t('none')}
                    </AppText>
                )
            ) : (
                <>
                    {forYou.length > 0 && (
                        <View>
                            <SectionHeading title={t('forYou')} />
                            <ConnectorList connectors={forYou} stateOf={stateOf} onOpen={toggle} />
                        </View>
                    )}
                    {connectorSections(catalog).map(section => {
                        const expanded = open.includes(section.category)
                        return (
                            <View key={section.category}>
                                <SectionHeading title={tCategory(section.category)} onSeeAll={!expanded && section.connectors.length > SECTION_PREVIEW ? () => setOpen(current => [...current, section.category]) : undefined} />
                                <ConnectorList connectors={expanded ? section.connectors : section.connectors.slice(0, SECTION_PREVIEW)} stateOf={stateOf} onOpen={toggle} />
                            </View>
                        )
                    })}
                </>
            )}
        </View>
    )
}
