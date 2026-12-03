'use client'

import type { WorkspaceSettings } from '@rerun/contracts'

import { loadOrganizationDefaultsAction, saveOrganizationDefaultsAction } from '@/ee/actions/organization.actions'

import { AccessView } from './AccessView'
import { useWriteBlock } from './ConsoleProvider'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

export function AccessScreen({ initial }: { initial: { settings: WorkspaceSettings } }) {
    const block = useWriteBlock()
    const { data, reload } = useConsoleData(initial, loadOrganizationDefaultsAction)
    const { submit } = useConsoleChange(reload)
    return <AccessView settings={data.settings} block={block} onSave={settings => submit(() => saveOrganizationDefaultsAction(settings))} />
}
