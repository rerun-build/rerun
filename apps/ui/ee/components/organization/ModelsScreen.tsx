'use client'

import type { OrganizationModels, RerunTier } from '@rerun/contracts'

import { loadOrganizationModelsAction, saveOrganizationModelsAction } from '@/ee/actions/organization.actions'

import { useWriteBlock } from './ConsoleProvider'
import { ModelsView } from './ModelsView'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

export function ModelsScreen({ initial, rerunModels }: { initial: { models: OrganizationModels }; rerunModels: Record<RerunTier, string> }) {
    const block = useWriteBlock('owner')
    const { data, reload } = useConsoleData(initial, loadOrganizationModelsAction)
    const { submit } = useConsoleChange(reload)
    return <ModelsView models={data.models} rerunModels={rerunModels} block={block} onSave={change => submit(() => saveOrganizationModelsAction(change))} />
}
