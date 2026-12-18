'use client'

import type { OpenRouterModel, OrganizationModels, RerunTier } from '@rerun/contracts'

import { loadOrganizationModelsAction, saveOrganizationModelsAction } from '@/ee/actions/organization.actions'

import { useWriteBlock } from './ConsoleProvider'
import { OrganizationAiDataSection } from './ConsoleAiData'
import { ModelsCatalogView } from './ModelsCatalogView'
import { useBlockReason } from './useBlockReason'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

type ModelsScreenProps = { initial: { models: OrganizationModels }; rerunModels: Record<RerunTier, string>; openRouterModels: OpenRouterModel[] }

export function ModelsScreen({ initial, rerunModels, openRouterModels }: ModelsScreenProps) {
    const blockReason = useBlockReason(useWriteBlock('owner'))
    const { data, reload } = useConsoleData(initial, loadOrganizationModelsAction)
    const { submit } = useConsoleChange(reload)
    return <ModelsCatalogView models={data.models} rerunModels={rerunModels} openRouterModels={openRouterModels} blockReason={blockReason} onSave={change => submit(() => saveOrganizationModelsAction(change))} after={<OrganizationAiDataSection blockReason={blockReason} />} />
}
