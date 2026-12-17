import { FOREMAN_AGENT_ID, type AgentView, type Box, type CoworkerFiles, type InstalledServiceView, type RoutineView } from '@rerun/contracts'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchBoxes } from '@/api/board'
import { fetchAgentView } from '@/api/chat'
import { clearCoworkerErrors, deleteCoworker, fetchCoworkerEmail, fetchCoworkerFiles, fetchInstalledServices, fetchRoutines, renameCoworker } from '@/api/coworker'
import { coworkerManageLock, knownCoworkerAccess } from '@/auth/access'
import { useAuth, useWorkspacePermissions } from '@/auth/AuthProvider'
import { generalHref, LAST_CONVERSATION } from '@/components/chat/conversation-pages'
import { CoworkerDetails } from '@/components/coworker/CoworkerDetails'
import { ruleValue } from '@/components/notifications/NotificationCenter'
import { promptText } from '@/components/ui/system-dialogs'
import { cachedBoard, loadCoworkerDetail, readCoworkerDetails, type CoworkerDetailsRead } from '@/data/local-cache'
import { useAgentModels } from '@/data/useAgentModels'
import { foremanLabel, setForemanName, useForemanName } from '@/data/useForemanName'
import { useNotificationPrefs } from '@/data/useNotificationPrefs'
import { setPendingDesktopOpen } from '@/desktop/pending-open'

type Unavailable = Partial<Record<'files' | 'apps' | 'routines', boolean>>

// The coworker's details, opened from its conversation. Every value is read again when the page comes
// back on screen, so a routine switched off or an app connected one level down shows at once.
export default function CoworkerDetailsScreen() {
    // `from=chat`: the details were opened from the coworker's own chat, which Chat goes back to.
    const { id: agentId, name: nameParam, from } = useLocalSearchParams<{ id: string; name?: string; from?: 'chat' }>()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.details')
    const tCommon = useTranslations('mobileCommon')
    const { models, shown: model } = useAgentModels(agentId)
    const errorText = (err: unknown) => (err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
    const rule = useNotificationPrefs().ruleOf(agentId)
    // Opens on what the last visit read, every value is replaced as the hub answers.
    const [kept] = useState(() => (me ? readCoworkerDetails(me.workspace.id, agentId) : {}))
    const [view, setView] = useState<AgentView | null>(kept.view ?? null)
    const [boxes, setBoxes] = useState<Box[]>(kept.boxes ?? [])
    const [files, setFiles] = useState<CoworkerFiles | null>(kept.files ?? null)
    const [apps, setApps] = useState<InstalledServiceView[] | null>(kept.apps ?? null)
    const [routines, setRoutines] = useState<RoutineView[] | null>(kept.routines ?? null)
    const [unavailable, setUnavailable] = useState<Unavailable>({})
    const [name, setName] = useState(kept.view?.agent.name ?? nameParam ?? '')
    const [email, setEmail] = useState<string | null>(null)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    // The Chief of Staff sits in no Box and is named by the workspace: its card reads both from there.
    const isForeman = agentId === FOREMAN_AGENT_ID
    const foremanName = useForemanName()
    const permissions = useWorkspacePermissions()
    // A read of the coworker sent before its error was cleared would bring the card back.
    const clears = useRef(0)

    useFocusEffect(
        useCallback(() => {
            if (!accessToken || !workspaceId) return
            const who = { accessToken, workspaceId }
            const failed = (key: keyof Unavailable) => () => setUnavailable(current => ({ ...current, [key]: true }))
            const read = <T,>(key: keyof Unavailable, load: Promise<T>, set: (value: T) => void) =>
                load.then(value => {
                    set(value)
                    setUnavailable(current => ({ ...current, [key]: false }))
                }, failed(key))
            const detail = <K extends keyof CoworkerDetailsRead>(part: K, fetch: () => Promise<NonNullable<CoworkerDetailsRead[K]>>) => loadCoworkerDetail(workspaceId, agentId, part, fetch)
            if (!isForeman) {
                const clearsBefore = clears.current
                detail('view', () => fetchAgentView(who, agentId))
                    .then(next => {
                        if (clears.current !== clearsBefore) return
                        setView(next)
                        setName(next.agent.name)
                    })
                    .catch(() => {})
                detail('boxes', () => fetchBoxes(who)).then(setBoxes, () => {})
            }
            fetchCoworkerEmail(who, agentId).then(setEmail, () => {})
            read('files', detail('files', () => fetchCoworkerFiles(who, agentId)), setFiles)
            read('apps', detail('apps', () => fetchInstalledServices(who, agentId)), setApps)
            read('routines', detail('routines', () => fetchRoutines(who, agentId)), setRoutines)
        }, [accessToken, workspaceId, agentId, isForeman])
    )

    const agent = view?.agent
    const switchedOff = !!agent?.disabledAt
    const boxName = boxes.find(box => box.id === agent?.spaceId)?.name ?? null
    // The level comes with the coworker's copy: until one is read, the board the chat came from answers.
    const access = agent ? { access: agent.access, known: true } : knownCoworkerAccess(agentId, { agents: workspaceId ? cachedBoard(workspaceId).read()?.agents : null })
    const lock = coworkerManageLock(agentId, access, permissions)
    // Deleting and connecting an app are permissions of their own on the hub.
    const deleteLock = coworkerManageLock(agentId, access, permissions, 'coworkers.delete')
    const appsLock = coworkerManageLock(agentId, access, permissions, 'apps.connect')
    const shownName = isForeman ? foremanLabel(foremanName) : name

    const openScreen = () => {
        setPendingDesktopOpen({ agentId, name: shownName })
        router.push({ pathname: '/desktop', params: { agent: agentId } })
    }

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
        if (!caller || deleteLock.locked) return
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

    const openChat = () => {
        if (from === 'chat') return router.back()
        router.push(isForeman ? { pathname: '/chat/[id]', params: { id: LAST_CONVERSATION } } : generalHref(agentId, null))
    }

    const page = (screen: 'files' | 'apps' | 'catalog' | 'routines' | 'notifications') => router.push({ pathname: `/coworker/[id]/${screen}`, params: { id: agentId, name: shownName } })

    return (
        <CoworkerDetails
            coworker={{ id: agentId, kind: isForeman ? 'foreman' : 'coworker', name: shownName, status: switchedOff ? 'offline' : (agent?.status ?? 'idle'), boxName, email }}
            model={model}
            models={models}
            lastError={switchedOff ? null : (view?.lastError ?? null)}
            files={files}
            apps={apps}
            routines={routines}
            notifications={rule ? ruleValue(rule) : null}
            unavailable={unavailable}
            computerUnavailable={switchedOff ? t('off') : null}
            canDelete={!!caller && !isForeman}
            lock={lock}
            deleteLock={deleteLock}
            appsLock={appsLock}
            onBack={() => router.back()}
            onOpenConversation={conversationId => router.push({ pathname: '/chat/[id]', params: { id: conversationId, to: agentId } })}
            onClearError={clearError}
            onModel={() => router.push({ pathname: '/model', params: { agent: agentId } })}
            onChat={openChat}
            onAddApp={() => page('catalog')}
            onRename={rename}
            onLook={() => router.push({ pathname: '/coworker/[id]/look', params: { id: agentId } })}
            onDelete={remove}
            onFiles={() => page('files')}
            onApps={() => page('apps')}
            onRoutines={() => page('routines')}
            onComputer={openScreen}
            onNotifications={() => page('notifications')}
        />
    )
}
