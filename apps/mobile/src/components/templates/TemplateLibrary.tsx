import { bestEffort, installProblems, type Box, type LibraryTemplateSummary } from '@rerun/contracts'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { ApiError } from '@/api/client'
import { fetchBoard, fetchBoxes, fetchTemplates, installTemplate } from '@/api/board'
import { boxForNewCoworker, manageableBoxes, newCoworkerBlocker } from '@/auth/access'
import { useAuth, useWorkspacePermissions } from '@/auth/AuthProvider'
import { generalHref } from '@/components/chat/conversation-pages'
import { BoxPills } from '@/components/coworker/BoxPills'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { Skeleton } from '@/components/ui/Skeleton'
import { webHost } from '@/config/environment'
import { loadHub } from '@/data/hub-store'
import { boardKey } from '@/data/useBoard'
import * as Haptics from '@/lib/haptics'
import { useUpgrade } from '@/store/useStoreBilling'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

// The codes of an install the plan stands in the way of: the paywall answers them where the store sells.
const NEEDS_A_PLAN = new Set(['noActivePlan'])

// The web's template library on one page: the templates this workspace is offered, the Box among the
// ones the caller manages, Install. The chat of its first coworker then opens, and what did not land
// whole is said, as the web's toast says it.
export function TemplateLibrary() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { session, me } = useAuth()
    const t = useTranslations('mobileHome.templates')
    const tHome = useTranslations('mobileHome')
    const tCommon = useTranslations('mobileCommon')
    const tAccess = useTranslations('mobileCoworker.access')
    const upgrade = useUpgrade()
    const permissions = useWorkspacePermissions()
    const [templates, setTemplates] = useState<LibraryTemplateSummary[] | null>(null)
    const [boxes, setBoxes] = useState<Box[] | null>(null)
    const [failed, setFailed] = useState(false)
    const [boxesFailed, setBoxesFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const [slug, setSlug] = useState<string | null>(null)
    const [boxId, setBoxId] = useState<string | null>(null)
    const [installing, setInstalling] = useState(false)
    const [footHeight, setFootHeight] = useState(0)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        const reached = { accessToken, workspaceId }
        fetchTemplates(reached)
            .then(offered => setTemplates(offered.filter(template => template.agentNames.length > 0)))
            .catch(() => setFailed(true))
        fetchBoxes(reached)
            .then(list => {
                const manageable = manageableBoxes(list)
                setBoxes(manageable)
                setBoxId(current => boxForNewCoworker(manageable, current))
            })
            .catch(() => setBoxesFailed(true))
    }, [accessToken, workspaceId, attempt])

    const retry = () => {
        setFailed(false)
        setBoxesFailed(false)
        setAttempt(count => count + 1)
    }
    const blocked = newCoworkerBlocker({ failed: boxesFailed, manageable: boxes, permissions })

    const picked = templates?.find(template => template.slug === slug) ?? null

    const install = async () => {
        if (!caller || !picked || !boxId || installing) return
        setInstalling(true)
        try {
            const outcome = await installTemplate(caller, picked.slug, boxId)
            bestEffort(loadHub(boardKey(caller.workspaceId), () => fetchBoard(caller), undefined, { again: true }), 'mobile.templates.reloadBoard')
            const first = outcome.agentIds[0]
            const openFirst = () => (first ? router.replace(generalHref(first, null)) : router.back())
            // Already there, wherever its Box: nothing was created, its coworkers are offered as they are.
            if (outcome.alreadyInstalled) {
                setInstalling(false)
                // The sentence goes in the body: Android cuts a title after two lines.
                Alert.alert(picked.title, t('alreadyInstalled', { title: picked.title }), [
                    { text: tCommon('actions.cancel'), style: 'cancel' },
                    { text: t('open'), onPress: openFirst },
                ])
                return
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            const problems = installProblems(outcome, (key, values) => t(key, values))
            openFirst()
            if (problems.length > 0) Alert.alert(picked.title, [t('landed', { count: outcome.imported, title: picked.title }), ...problems].join(' '))
        } catch (err) {
            setInstalling(false)
            if (err instanceof ApiError && err.code && NEEDS_A_PLAN.has(err.code) && upgrade) return upgrade()
            Alert.alert(t('failed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        }
    }

    const choosing = !blocked && !failed && templates && templates.length > 0

    // The ScrollView stays the screen's first child, or an iOS form sheet gives it no height.
    return (
        <>
            <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: (choosing ? footHeight : insets.bottom) + spacing.xl, gap: spacing.lg }}>
                <SheetHeader title={t('title')} onClose={() => router.back()} />
                {blocked ? (
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center', paddingTop: spacing.xl, paddingHorizontal: spacing.lg }}>
                        {tAccess(blocked, { host: webHost })}
                    </AppText>
                ) : failed ? (
                    <View style={{ alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl }}>
                        <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                            {t('loadFailed')}
                        </AppText>
                        <PillButton label={tHome('retry')} onPress={retry} />
                    </View>
                ) : !templates ? (
                    <View style={{ gap: spacing.sm }}>
                        {[0, 1, 2].map(index => (
                            <Skeleton key={index} style={{ height: 64, borderRadius: radius.lg }} />
                        ))}
                    </View>
                ) : templates.length === 0 ? (
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center', paddingTop: spacing.xl }}>
                        {t('empty')}
                    </AppText>
                ) : (
                    <Animated.View entering={FADE_IN} accessibilityRole="radiogroup" accessibilityLabel={t('title')} style={{ gap: spacing.sm }}>
                        {templates.map(template => (
                            <TemplateRow key={template.slug} template={template} selected={template.slug === slug} disabled={installing} onPress={() => setSlug(template.slug)} />
                        ))}
                    </Animated.View>
                )}
            </ScrollView>
            {/* Held under the list, which can run past thirty templates: the Box and Install stay in reach. */}
            {choosing && (
                <View onLayout={event => setFootHeight(event.nativeEvent.layout.height)} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: insets.bottom + spacing.lg, gap: spacing.md, backgroundColor: theme.background }}>
                    {picked && boxes && boxes.length > 1 && <BoxPills boxes={boxes} value={boxId} onChange={setBoxId} disabled={installing} />}
                    <PillButton label={installing ? t('installing') : picked ? t('installNamed', { title: picked.title }) : t('install')} onPress={() => void install()} loading={installing} disabled={!picked || !boxId} />
                </View>
            )}
            <SheetChrome />
        </>
    )
}

function TemplateRow({ template, selected, disabled, onPress }: { template: LibraryTemplateSummary; selected: boolean; disabled: boolean; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityLabel={template.title}
            accessibilityHint={template.tagline || undefined}
            accessibilityState={{ checked: selected, disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, opacity: pressed ? 0.7 : 1 })}
        >
            <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.4}>
                    {template.title}
                </AppText>
                {template.tagline ? (
                    <AppText variant="callout" tone="muted" numberOfLines={2} maxFontSizeMultiplier={1.4}>
                        {template.tagline}
                    </AppText>
                ) : null}
            </View>
            <Icon name={selected ? 'check' : 'square-dashed'} size={16} bold={selected} color={selected ? theme.foreground : theme.mutedForeground} />
        </Pressable>
    )
}
