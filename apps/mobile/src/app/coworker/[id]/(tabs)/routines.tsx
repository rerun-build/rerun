import { FOREMAN_AGENT_ID, type RoutineView } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { ApiError } from '@/api/client'
import { fetchRoutines, runRoutine, updateRoutine } from '@/api/coworker'
import { useAuth } from '@/auth/AuthProvider'
import { CoworkerRoutines, routineKey } from '@/components/coworker/CoworkerRoutines'
import { loadCoworkerDetail, readCoworkerDetails } from '@/data/local-cache'
import { useProfileOfTab } from '@/components/coworker/profile/profile-context'
import { useCoworkerManageLock } from '@/data/useCoworkerAccess'

export default function CoworkerRoutinesScreen() {
    const { agentId, name } = useProfileOfTab()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.routines')
    const tCommon = useTranslations('mobileCommon')
    const [routines, setRoutines] = useState<RoutineView[] | null>(() => (me ? (readCoworkerDetails(me.workspace.id, agentId).routines ?? null) : null))
    // A switch flips what the hub holds: it waits for the hub's copy, never the one kept from the last visit.
    const [fresh, setFresh] = useState(false)
    const [failed, setFailed] = useState(false)
    // The hub's own sentence when it refuses the list, rather than a failure to try again.
    const [refusal, setRefusal] = useState<string | null>(null)
    const [savingKeys, setSavingKeys] = useState<string[]>([])
    const [runningKeys, setRunningKeys] = useState<string[]>([])
    const lock = useCoworkerManageLock(agentId)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id

    // Read again when the tab comes back on screen: a routine changed or deleted in its sheet shows at once.
    useFocusEffect(
        useCallback(() => {
            if (!accessToken || !workspaceId) return
            loadCoworkerDetail(workspaceId, agentId, 'routines', () => fetchRoutines({ accessToken, workspaceId }, agentId)).then(
                list => {
                    setRoutines(list)
                    setFresh(true)
                    setFailed(false)
                    setRefusal(null)
                },
                err => (err instanceof ApiError && err.status === 403 ? setRefusal(err.message) : setFailed(true))
            )
        }, [accessToken, workspaceId, agentId])
    )

    const withEnabled = (key: string, enabled: boolean) => (list: RoutineView[] | null) => list?.map(entry => (routineKey(entry) === key ? { ...entry, enabled } : entry)) ?? null

    const toggle = (routine: RoutineView, enabled: boolean) => {
        if (!accessToken || !workspaceId || lock.locked) return
        const key = routineKey(routine)
        setRoutines(withEnabled(key, enabled))
        setSavingKeys(keys => [...keys, key])
        updateRoutine({ accessToken, workspaceId }, agentId, routine.kind, routine.slug, { enabled })
            .catch(err => {
                setRoutines(withEnabled(key, !enabled))
                Alert.alert(enabled ? t('turnOnFailed', { name: routine.name }) : t('turnOffFailed', { name: routine.name }), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
            })
            .finally(() => setSavingKeys(keys => keys.filter(saving => saving !== key)))
    }

    // The run opens in its own conversation, the way a push of the routine would open it. A run with
    // none for the caller (a script, a thread of another member) only says it started.
    const runNow = (routine: RoutineView) => {
        if (!accessToken || !workspaceId) return
        const key = routineKey(routine)
        setRunningKeys(keys => [...keys, key])
        runRoutine({ accessToken, workspaceId }, agentId, routine.slug)
            .then(({ sessionId }) => {
                if (!sessionId) return Alert.alert(t('runStarted', { name: routine.name }))
                router.push({ pathname: '/chat/[id]', params: agentId === FOREMAN_AGENT_ID ? { id: sessionId } : { id: sessionId, to: agentId } })
            })
            .catch(err => Alert.alert(t('runFailed', { name: routine.name }), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly')))
            .finally(() => setRunningKeys(keys => keys.filter(running => running !== key)))
    }

    return (
        <CoworkerRoutines
            name={name}
            routines={routines}
            failed={failed}
            refusal={refusal}
            lock={lock}
            savingKeys={fresh ? savingKeys : (routines?.map(routineKey) ?? [])}
            runningKeys={runningKeys}
            onToggle={toggle}
            onRunNow={runNow}
            onEdit={routine => router.push({ pathname: '/coworker/[id]/routine/[kind]/[slug]', params: { id: agentId, kind: routine.kind, slug: routine.slug } })}
            onBack={() => router.back()}
        />
    )
}
