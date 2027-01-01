'use client'

import { AI_HELPERS, aiHelperRuns, type AiDataSettings } from '@rerun/contracts'
import { clippedWhileMoving, MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { AiDataSections } from '@/components/settings/ai-data/AiDataPanel'
import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { saveWorkspaceAiDataAction } from '@/ee/actions/organization-ai-data.actions'
import { useActionRead } from '@/hooks/useActionRead'
import { readFromHub } from '@/lib/reads/read-from-hub'

import { useWriteGuard } from '../frame/WriteGuard'
import { Section } from '../parts'
import { PendingSection } from './PendingSection'
import { useSettingChange } from './useSettingChange'

const UNFOLD = clippedWhileMoving(MOTION.collapse)

export function ClientPrivacy({ workspaceId }: { workspaceId: number }) {
    const t = useTranslations('organization.client.privacy')
    const held = useWriteGuard()
    const read = useActionRead(String(workspaceId), () => readFromHub('clientAiData', workspaceId))
    const change = useSettingChange('ai_data', read)
    if (!read.data) return <PendingSection title={t('title')} description={t('line')} rows={1} read={read} />

    const { followsDefaults, settings } = read.data
    const running = AI_HELPERS.filter(helper => aiHelperRuns(settings, helper)).length
    const save = async (next: AiDataSettings | null) => {
        const result = await change({ next: current => ({ followsDefaults: next === null, settings: next ?? current.settings }), save: () => saveWorkspaceAiDataAction(workspaceId, next), custom: next !== null })
        // Back on the defaults, only the hub knows what they are.
        if (result.ok && next === null) read.update(() => result.aiData)
    }

    return (
        <Section title={t('title')} description={t('line')}>
            <div className="flex flex-col">
                <PanelList>
                    <PanelToggle
                        title={t('useDefaults')}
                        description={running === AI_HELPERS.length ? t('summaryAll', { region: settings.region }) : t('summary', { region: settings.region, on: running, total: AI_HELPERS.length })}
                        checked={followsDefaults}
                        onCheckedChange={held.allow((on: boolean) => void save(on ? null : settings))}
                    />
                </PanelList>
                <AnimatePresence initial={false}>
                    {!followsDefaults && (
                        <motion.div key="own" {...UNFOLD}>
                            <div className="pt-6">
                                <AiDataSections value={settings} onChange={held.allow((next: AiDataSettings) => void save(next))} />
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </Section>
    )
}
