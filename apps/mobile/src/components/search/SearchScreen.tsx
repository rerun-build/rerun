import { parseQuery, searchItems, type Box, type ConversationHit } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View, type TextInput } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { fetchBoard } from '@/api/board'
import { searchConversations } from '@/api/search'
import { useAuth } from '@/auth/AuthProvider'
import { setPendingAsk } from '@/chat/pending-ask'
import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { generalHref, LAST_CONVERSATION } from '@/components/chat/conversation-pages'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { detailOf, minutesSince, moodStatus, coworkerStateOf, toHomeCoworkers, type HomeCoworker } from '@/components/home/board'
import { CoworkerRow } from '@/components/home/CoworkerRow'
import { SectionHeader } from '@/components/home/SectionHeader'
import { useInTab } from '@/components/layout/InTab'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { GlassButton } from '@/components/ui/GlassButton'
import { SearchField } from '@/components/ui/SearchField'
import { useHub } from '@/data/hub-store'
import { useUnseenDone } from '@/data/InboxProvider'
import { cachedBoard } from '@/data/local-cache'
import { boardKey } from '@/data/useBoard'
import { useTimeAgo } from '@/lib/time'
import { spacing } from '@/theme/tokens'
import { useTheme } from '@/theme/theme'
import { foremanNameValues, useChiefOfStaff, useForemanName } from '@/data/useForemanName'

// The web's control center, minus its commands: coworkers by name, conversations by title. Same rules
// as the web: a leading `@` keeps to coworkers, conversations are looked up from two letters on.
const MIN_CONVERSATION_QUERY = 2
const DEBOUNCE_MS = 250

function useConversationHits(text: string, enabled: boolean): ConversationHit[] {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [answer, setAnswer] = useState<{ text: string; hits: ConversationHit[] } | null>(null)

    useEffect(() => {
        if (!enabled || !accessToken || workspaceId === undefined) return
        let stale = false
        const timer = setTimeout(() => {
            searchConversations({ accessToken, workspaceId }, text)
                .then(hits => !stale && setAnswer({ text, hits }))
                .catch(() => !stale && setAnswer({ text, hits: [] }))
        }, DEBOUNCE_MS)
        return () => {
            stale = true
            clearTimeout(timer)
        }
    }, [text, enabled, accessToken, workspaceId])

    return enabled ? (answer?.hits ?? []) : []
}

function ConversationRow({ hit, coworker, onPress }: { hit: ConversationHit; coworker: HomeCoworker | undefined; onPress: () => void }) {
    const theme = useTheme()
    const timeAgo = useTimeAgo()
    const t = useTranslations('mobileHome')
    const minutes = minutesSince(hit.updatedAt)
    const ago = minutes !== null ? timeAgo(minutes) : null
    const detail = coworker?.name && ago ? t('search.hitDetail', { coworker: coworker.name, time: ago }) : (coworker?.name ?? ago)
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.sm + 2, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <AgentBuddy agentId={hit.agentId} size={28} mood="idle" animated={false} facing="right" />
            <View style={{ flex: 1, gap: 1 }}>
                <AppText variant="callout" medium numberOfLines={1}>
                    {hit.title || t('search.newConversation')}
                </AppText>
                <AppText variant="footnote" tone="muted" numberOfLines={1}>
                    {detail}
                </AppText>
            </View>
        </Pressable>
    )
}

type Team = { coworkers: HomeCoworker[]; boxes: Box[] }

// The coworkers and Boxes of the board the Home reads, through its shared slot: the Home stays mounted
// beside this screen (the tab next to it, the sidebar under it) and keeps that board live, so the search
// opens no Realtime channel of its own and follows every read of the Home.
function useTeam(): Team | null {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    const persisted = useMemo(() => (workspaceId === undefined ? undefined : cachedBoard(workspaceId)), [workspaceId])
    const board = useHub(caller ? boardKey(caller.workspaceId) : null, () => fetchBoard(caller!), { persisted, freshFor: Infinity, foreground: false })
    return useMemo(() => (board.value ? { coworkers: toHomeCoworkers(board.value.agents, board.value.overview), boxes: board.value.boxes } : null), [board.value])
}

// Pushed over the Home (an iPad's sidebar) it has a way back; as the tab bar's own search it is a place
// of its own, its field taking the focus each time the tab is chosen.
export function SearchScreen() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets()
    const topBar = usePaneInsets({ clearWindowControls: true })
    const team = useTeam()
    const t = useTranslations('mobileHome')
    const unseen = useUnseenDone()
    const foremanName = useForemanName()
    const chiefOfStaff = useChiefOfStaff()
    const [query, setQuery] = useState('')
    const inTab = useInTab()
    const field = useRef<ComponentRef<typeof TextInput>>(null)
    useFocusEffect(
        useCallback(() => {
            if (!inTab) return
            field.current?.focus()
            return () => field.current?.blur()
        }, [inTab])
    )
    const [collapsed, setCollapsed] = useState<string[]>([])
    const toggle = (key: string) => setCollapsed(current => (current.includes(key) ? current.filter(entry => entry !== key) : [...current, key]))
    const { scope, text } = parseQuery(query)

    const coworkers = useMemo(() => team?.coworkers ?? [], [team])
    const boxNames = useMemo(() => new Map((team?.boxes ?? []).map(box => [box.id, box.name || t('untitledBox')])), [team, t])
    const foundCoworkers = scope === 'commands' ? [] : searchItems(coworkers.map(coworker => ({ coworker, label: coworker.name, keywords: [coworker.handle ?? '', boxNames.get(coworker.spaceId) ?? ''] })), text).map(entry => entry.coworker)
    const hits = useConversationHits(text, scope === 'all' && text.length >= MIN_CONVERSATION_QUERY)
    const byId = new Map(coworkers.map(coworker => [coworker.id, coworker]))
    const asked = query.trim()

    const openCoworker = (coworker: HomeCoworker) => router.push(generalHref(coworker.id, coworker.generalSessionId))
    // Asked from outside its page, the Foreman hears it in General, as on the web.
    const askRerun = (text: string) => {
        setPendingAsk(text)
        router.push({ pathname: '/chat/[id]', params: { id: LAST_CONVERSATION } })
    }

    return (
        <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top + spacing.sm, paddingLeft: pane.left, paddingRight: pane.right }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, marginLeft: topBar.left - pane.left, marginRight: topBar.right - pane.right }}>
                {!inTab && <GlassButton symbol="chevron-left" label={t('search.back')} onPress={() => router.back()} />}
                <SearchField ref={field} value={query} onChangeText={setQuery} placeholder={t('search.placeholder')} autoFocus={!inTab} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
                {asked.length > 0 && scope !== 'agents' && chiefOfStaff && (
                    <Pressable onPress={() => askRerun(asked)} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                        <ForemanOrb size={28} />
                        <View style={{ flex: 1, gap: 1 }}>
                            <AppText variant="callout" medium>
                                {t('search.askRerun', foremanNameValues(foremanName))}
                            </AppText>
                            <AppText variant="footnote" tone="muted" numberOfLines={1}>
                                {t('search.quotedAsk', { query: asked })}
                            </AppText>
                        </View>
                    </Pressable>
                )}
                {foundCoworkers.length > 0 && (
                    <>
                        <SectionHeader label={t('search.coworkers')} count={foundCoworkers.length} collapsed={collapsed.includes('coworkers')} onToggle={() => toggle('coworkers')} />
                        {!collapsed.includes('coworkers') && foundCoworkers.map(coworker => (
                            <CoworkerRow key={coworker.id} coworker={{ id: coworker.id, kind: 'coworker', name: coworker.name, status: moodStatus(coworker) }} state={coworkerStateOf(coworker, unseen.get(coworker.id))} count={unseen.get(coworker.id) ?? 0} line={detailOf(coworker, t, unseen.get(coworker.id))} minutesAgo={minutesSince(coworker.latest?.updatedAt)} onPress={() => openCoworker(coworker)} />
                        ))}
                    </>
                )}
                {hits.length > 0 && (
                    <>
                        <SectionHeader label={t('search.conversations')} count={hits.length} collapsed={collapsed.includes('conversations')} onToggle={() => toggle('conversations')} />
                        {!collapsed.includes('conversations') && hits.map(hit => (
                            <ConversationRow key={hit.id} hit={hit} coworker={byId.get(hit.agentId)} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: hit.id, to: hit.agentId } })} />
                        ))}
                    </>
                )}
                {asked.length > 0 && foundCoworkers.length === 0 && hits.length === 0 && scope === 'agents' && (
                    <AppText variant="callout" tone="muted" style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.lg }}>
                        {t('search.noCoworker')}
                    </AppText>
                )}
            </ScrollView>
        </View>
    )
}
