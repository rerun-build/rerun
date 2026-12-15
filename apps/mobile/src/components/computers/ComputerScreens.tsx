import { FOREMAN_AGENT_ID, type ComputerApprovals as Approvals, type ComputerApprovalsPatch } from '@rerun/contracts'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Fragment, useCallback, useMemo, useState } from 'react'
import { Alert, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { getComputerApprovals, listComputers, updateComputerApprovals, type ComputerSummary } from '@/api/computers'
import { useAuth } from '@/auth/AuthProvider'
import { ComputerApprovals } from '@/components/computers/ComputerApprovals'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { AppText } from '@/components/ui/AppText'
import { Card, GROUPED_ROW_HEIGHT, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { foremanLabel, useChiefOfStaff, useForemanName } from '@/data/useForemanName'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'
import { spacing } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

function useCaller() {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    return useMemo(() => (accessToken && workspaceId !== undefined ? { accessToken, workspaceId } : null), [accessToken, workspaceId])
}

function Loading({ rows }: { rows: number }) {
    return (
        <Card>
            {Array.from({ length: rows }, (_, index) => (
                <View key={index} style={{ height: GROUPED_ROW_HEIGHT, justifyContent: 'center', paddingHorizontal: spacing.lg }}>
                    <Skeleton style={{ width: index % 2 ? '35%' : '50%', height: 14 }} />
                </View>
            ))}
        </Card>
    )
}

function Failed({ text }: { text: string }) {
    return (
        <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.sm }}>
            {text}
        </AppText>
    )
}

// The computers linked to the workspace, each opening its coworkers' modes.
export function ComputersScreen() {
    const t = useTranslations('mobileSettings.computers')
    const caller = useCaller()
    const [computers, setComputers] = useState<ComputerSummary[] | null>(null)
    const [failed, setFailed] = useState(false)

    useFocusEffect(
        useCallback(() => {
            if (!caller) return
            listComputers(caller).then(
                list => {
                    setComputers(list)
                    setFailed(false)
                },
                () => setFailed(true)
            )
        }, [caller])
    )

    return (
        <SettingsSheet title={t('title')}>
            {computers === null ? (
                failed ? <Failed text={t('loadFailed')} /> : <Loading rows={2} />
            ) : computers.length === 0 ? (
                <Failed text={t('empty')} />
            ) : (
                <Card>
                    {computers.map((computer, index) => (
                        <Fragment key={computer.id}>
                            {index > 0 && <Separator />}
                            <SettingsRow testID={`computer-${computer.handle}`} label={computer.name} value={`#${computer.handle}`} accessory="chevron" onPress={() => router.push({ pathname: '/settings/computers/[id]', params: { id: computer.id, name: computer.name } })} />
                        </Fragment>
                    ))}
                </Card>
            )}
        </SettingsSheet>
    )
}

// The Chief of Staff first, then the coworkers of the board, as the web lists them.
function useCoworkers(): Coworker[] {
    const agents = useWorkspaceAgents()
    const foremanName = useForemanName()
    const chiefOfStaff = useChiefOfStaff()
    return useMemo(
        () => [...(chiefOfStaff ? [{ id: FOREMAN_AGENT_ID, kind: 'foreman' as const, name: foremanLabel(foremanName), status: 'idle' as const }] : []), ...(agents ?? []).map(agent => ({ id: agent.id, kind: 'coworker' as const, name: agent.name, status: agent.status }))],
        [agents, foremanName, chiefOfStaff]
    )
}

export function ComputerApprovalsScreen() {
    const { id, name = '' } = useLocalSearchParams<{ id: string; name?: string }>()
    const t = useTranslations('mobileSettings.computers')
    const caller = useCaller()
    const coworkers = useCoworkers()
    const [computer, setComputer] = useState<Approvals | null>(null)
    const [failed, setFailed] = useState(false)

    const load = useCallback(() => {
        if (!caller) return
        getComputerApprovals(caller, id).then(
            answer => {
                setComputer(answer)
                setFailed(false)
            },
            () => setFailed(true)
        )
    }, [caller, id])
    useFocusEffect(load)

    const change = (patch: ComputerApprovalsPatch) => {
        if (!caller || !computer?.settings) return
        setComputer({ ...computer, settings: { ...computer.settings, ...patch } })
        updateComputerApprovals(caller, id, patch).then(setComputer, (err: Error) => {
            Alert.alert(err.message)
            load()
        })
    }

    const lockedReason = !computer ? null : !computer.canManage ? t('managersOnly') : null
    return (
        <SettingsSheet title={computer?.name ?? name}>
            {computer === null ? (
                failed ? <Failed text={t('loadFailed')} /> : <Loading rows={3} />
            ) : computer.settings === null ? (
                <Failed text={t('needsEngine')} />
            ) : (
                <ComputerApprovals settings={computer.settings} coworkers={coworkers} lockedReason={lockedReason} onChange={change} />
            )}
        </SettingsSheet>
    )
}
