import { FOREMAN_AGENT_ID, type ComputerApprovals as Approvals, type ComputerApprovalsPatch, type RemoteAdminChange } from '@rerun/contracts'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Fragment, useCallback, useMemo, useState } from 'react'
import { Alert, Platform, Share, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { getComputerApprovals, readComputers, setComputerAdmin, updateComputerApprovals, type ComputerSummary } from '@/api/computers'
import { useCaller } from '@/auth/useCaller'
import { ComputerAdmin } from '@/components/computers/ComputerAdmin'
import { ComputerApprovals } from '@/components/computers/ComputerApprovals'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { AppText } from '@/components/ui/AppText'
import { Card, GROUPED_ROW_HEIGHT, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { foremanLabel, useChiefOfStaff, useForemanName } from '@/data/useForemanName'
import { useTerminalComputer } from '@/data/useMentionComputers'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'
import { useBrandName } from '@/data/useBrand'
import { openTerminal } from '@/terminal/open-terminal'
import { spacing } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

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

// A computer links itself from the desktop app: the phone hands its download page to the computer
// (AirDrop, a message to oneself), as the web's Computers panel links to it.
const DESKTOP_DOWNLOAD_URL = 'https://rerun.build/download'

function shareDesktopDownload() {
    void Share.share(Platform.OS === 'ios' ? { url: DESKTOP_DOWNLOAD_URL } : { message: DESKTOP_DOWNLOAD_URL }).catch(() => undefined)
}

function LinkComputer() {
    const t = useTranslations('mobileSettings.computers')
    const brand = useBrandName()
    return (
        <View style={{ gap: spacing.sm }}>
            <Card>
                <SettingsRow testID="link-computer" icon="monitor" label={t('link')} accessory="external" onPress={shareDesktopDownload} />
            </Card>
            <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                {t('linkHint', { brand })}
            </AppText>
        </View>
    )
}

// The machine of the workspace, opening a terminal there, the computers linked to it, each opening its
// coworkers' modes, and how to link another.
export function ComputersScreen() {
    const t = useTranslations('mobileSettings.computers')
    const caller = useCaller()
    const [computers, setComputers] = useState<ComputerSummary[] | null>(null)
    const [failed, setFailed] = useState(false)
    const [canLink, setCanLink] = useState(false)
    const [machineTerminal, setMachineTerminal] = useState(false)

    useFocusEffect(
        useCallback(() => {
            if (!caller) return
            readComputers(caller, { machine: true }).then(
                read => {
                    setComputers(read.computers)
                    setCanLink(read.canLink)
                    setMachineTerminal(read.machineTerminal)
                    setFailed(false)
                },
                () => setFailed(true)
            )
        }, [caller])
    )

    return (
        <SettingsSheet title={t('title')}>
            {machineTerminal && (
                <Card>
                    <SettingsRow testID="machine-terminal" icon="server" label={t('machine')} value={t('terminal')} accessory="chevron" onPress={() => openTerminal({ target: { kind: 'machine' }, title: t('machine') })} />
                </Card>
            )}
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
            {canLink && <LinkComputer />}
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
    const terminal = useTerminalComputer(id)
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

    const changeAdmin = (next: RemoteAdminChange) => {
        if (!caller || !computer?.admin) return
        setComputer({ ...computer, admin: { ...computer.admin, ...next } })
        setComputerAdmin(caller, id, next).then(
            admin => {
                setComputer(current => current && { ...current, admin })
                if (next.on && !admin.on && !admin.pending) Alert.alert(t('admin.refused', { name: computer.name }))
            },
            (err: Error) => {
                Alert.alert(err.message)
                load()
            },
        )
    }

    const lockedReason = !computer ? null : !computer.canManage ? t('managersOnly') : null
    return (
        <SettingsSheet title={computer?.name ?? name}>
            {terminal && (
                <Card>
                    <SettingsRow testID="computer-terminal" icon="terminal" label={t('terminal')} accessory="chevron" onPress={() => openTerminal({ target: { kind: 'computer', computerId: terminal.id }, title: terminal.name })} />
                </Card>
            )}
            {computer === null ? (
                failed ? <Failed text={t('loadFailed')} /> : <Loading rows={3} />
            ) : computer.settings === null ? (
                <Failed text={t('needsEngine')} />
            ) : (
                <>
                    {computer.admin && <ComputerAdmin computerName={computer.name} admin={computer.admin} fullAccess={computer.settings.mode === 'full'} onChange={changeAdmin} />}
                    <ComputerApprovals settings={computer.settings} coworkers={coworkers} lockedReason={lockedReason} onChange={change} />
                </>
            )}
        </SettingsSheet>
    )
}
