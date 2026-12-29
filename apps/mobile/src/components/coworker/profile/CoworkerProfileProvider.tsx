import { FOREMAN_AGENT_ID, type AgentView, type Box, type CoworkerEmailView } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchBoxes } from '@/api/board'
import { fetchAgentView } from '@/api/chat'
import { clearCoworkerErrors, deleteCoworker, fetchCoworkerEmail, renameCoworker } from '@/api/coworker'
import { coworkerManageLock, knownCoworkerAccess } from '@/auth/access'
import { useAuth, useWorkspacePermissions } from '@/auth/AuthProvider'
import { generalHref, LAST_CONVERSATION } from '@/components/chat/conversation-pages'
import { promptText } from '@/components/ui/system-dialogs'
import { cachedBoard, loadCoworkerDetail, readCoworkerDetails } from '@/data/local-cache'
import { foremanLabel, setForemanName, useForemanName } from '@/data/useForemanName'
import { setPendingDesktopOpen } from '@/desktop/pending-open'

import { ProfileContext, type CoworkerProfile } from './profile-context'
import { ProfileScreen } from './ProfileScreen'

type ProfileProviderProps = { agentId: string; nameParam?: string; from?: 'chat'; onBack: () => void; children: ReactNode }

// The coworker shared by the tabs of its card: read once for all of them, again when the card comes
// back on screen, so a name changed or an error cleared one level down shows at once.
export function CoworkerProfileProvider({ agentId, nameParam, from, onBack, children }: ProfileProviderProps) {
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.details')
    const tCommon = useTranslations('mobileCommon')
    const errorText = (err: unknown) => (err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
    // Opens on what the last visit read, every value is replaced as the hub answers.
    const [kept] = useState(() => (me ? readCoworkerDetails(me.workspace.id, agentId) : {}))
    const [view, setView] = useState<AgentView | null>(kept.view ?? null)
    const [boxes, setBoxes] = useState<Box[]>(kept.boxes ?? [])
    // The board the chat came from knows its name while the hub, or a machine that is down, does not answer.
    const [name, setName] = useState(() => kept.view?.agent.name || nameParam || (me ? (cachedBoard(me.workspace.id).read()?.agents.find(agent => agent.id === agentId)?.name ?? '') : ''))
    const [email, setEmail] = useState<CoworkerEmailView | null>(null)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    // The Chief of Staff sits in no Box and is named by the workspace: its card reads both from there.
    const isForeman = agentId === FOREMAN_AGENT_ID
    const foremanName = useForemanName()
    const permissions = useWorkspacePermissions()
    // A read of the coworker sent before its error was cleared would bring the card back.
    const clears = useRef(0)
    const tabScrollRef = useRef({ tab: '', offset: 0, tabsY: 0 })

    useFocusEffect(
        useCallback(() => {
            if (!accessToken || !workspaceId) return
            const who = { accessToken, workspaceId }
            fetchCoworkerEmail(who, agentId).then(setEmail, () => {})
            if (isForeman) return
            const clearsBefore = clears.current
            loadCoworkerDetail(workspaceId, agentId, 'view', () => fetchAgentView(who, agentId))
                .then(next => {
                    if (clears.current !== clearsBefore) return
                    setView(next)
                    setName(next.agent.name)
                })
                .catch(() => {})
            loadCoworkerDetail(workspaceId, agentId, 'boxes', () => fetchBoxes(who)).then(setBoxes, () => {})
        }, [accessToken, workspaceId, agentId, isForeman])
    )

    const agent = view?.agent
    // The level comes with the coworker's copy: until one is read, the board the chat came from answers.
    const access = agent ? { access: agent.access, known: true } : knownCoworkerAccess(agentId, { agents: workspaceId ? cachedBoard(workspaceId).read()?.agents : null })
    const lock = coworkerManageLock(agentId, access, permissions)
    // Deleting is a permission of its own on the hub.
    const deleteLock = coworkerManageLock(agentId, access, permissions, 'coworkers.delete')
    const shownName = isForeman ? foremanLabel(foremanName) : name

    const rename = () => {
        if (!caller || lock.locked) return
        promptText({
            title: t('renameTitle'),
            defaultValue: shownName,
            cancelLabel: tCommon('actions.cancel'),
            submitLabel: t('save'),
            onSubmit: value => {
                const next = value.trim()
                if (!next || next === shownName) return
                if (isForeman) {
                    const previous = foremanName
                    setForemanName(caller.workspaceId, next)
                    renameCoworker(caller, agentId, next).catch(err => {
                        setForemanName(caller.workspaceId, previous)
                        Alert.alert(t('renameFailed'), errorText(err))
                    })
                    return
                }
                const previous = name
                setName(next)
                renameCoworker(caller, agentId, next).catch(err => {
                    setName(previous)
                    Alert.alert(t('renameFailed'), errorText(err))
                })
            },
        })
    }

    const remove = () => {
        if (!caller || deleteLock.locked || isForeman) return
        Alert.alert(t('deleteTitle', { name }), t('deleteMessage'), [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            {
                text: t('deleteConfirm'),
                style: 'destructive',
                onPress: () =>
                    deleteCoworker(caller, agentId)
                        .then(() => router.dismissTo('/'))
                        .catch(err => Alert.alert(t('deleteFailed'), errorText(err))),
            },
        ])
    }

    // The mark goes away at once, then the coworker is read again, the copy the phone keeps with it: its
    // status may still be waiting on someone. A refusal puts the card back as it was.
    const clearError = () => {
        const shownError = view?.lastError
        const shownStatus = view?.agent.status
        if (!caller || !shownError || !shownStatus) return
        clears.current++
        setView(current => (current ? { ...current, lastError: null, agent: current.agent.status === 'error' ? { ...current.agent, status: 'idle' } : current.agent } : current))
        clearCoworkerErrors(caller, agentId).then(
            () => loadCoworkerDetail(caller.workspaceId, agentId, 'view', () => fetchAgentView(caller, agentId)).then(setView, () => {}),
            err => {
                setView(current => (current && !current.lastError ? { ...current, lastError: shownError, agent: { ...current.agent, status: shownStatus } } : current))
                Alert.alert(t('clearErrorFailed'), errorText(err))
            }
        )
    }

    const profile: CoworkerProfile = {
        agentId,
        isForeman,
        name: shownName,
        view,
        switchedOff: !!agent?.disabledAt,
        boxName: boxes.find(box => box.id === agent?.spaceId)?.name ?? null,
        email,
        lock,
        deleteLock,
        back: onBack,
        chat: () => {
            if (from === 'chat') return onBack()
            router.push(isForeman ? { pathname: '/chat/[id]', params: { id: LAST_CONVERSATION } } : generalHref(agentId, null))
        },
        call: isForeman ? null : () => router.push({ pathname: '/call/[id]', params: { id: agentId, name: shownName } }),
        rename,
        remove,
        clearError,
        openScreen: () => {
            setPendingDesktopOpen({ agentId, name: shownName })
            router.push({ pathname: '/desktop', params: { agent: agentId } })
        },
        openLook: () => router.push({ pathname: '/coworker/[id]/look', params: { id: agentId } }),
        tabScrollRef,
        page: content => <ProfileScreen profile={profile}>{content}</ProfileScreen>,
    }

    return <ProfileContext.Provider value={profile}>{children}</ProfileContext.Provider>
}
