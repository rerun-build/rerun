'use client'

import { COWORKER_MAIL_LEVELS, type CoworkerMailLevel } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Icon } from '@/components/ui/icon'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { UsersIcon } from '@/lib/icons'
import { useAddonsStore } from '@/stores/addons.store'

import { mailLevelOf, rowKey, sharedMailLevel, withMailLevel, withMailLevelForAll, withMailLevelsBack, type AddonBlockProps, type AddonCoworker } from './addon'
import { useAddonActions } from './addon-actions'
import { RowChevron } from './AddonConnection'
import { useAddonText } from './useAddonText'
import { useWakeLock } from './WakeBlocks'

const FOR_ALL_TOAST = 'mail-level-for-all'

// One level for everyone. It writes over the levels set by hand, so the toast gives them back, onto what the
// page shows by then.
function useLevelForAll({ addon, onChange }: AddonBlockProps) {
    const { t } = useAddonText()
    return async (level: CoworkerMailLevel) => {
        const reached = addon.coworkers.filter(coworker => !coworker.locked)
        if (reached.every(coworker => mailLevelOf(coworker) === level)) return
        const kept = await onChange(withMailLevelForAll(addon, level))
        if (kept === false) return
        const undo = () => {
            const shown = useAddonsStore.getState().addons?.find(({ slug }) => slug === addon.slug)
            if (shown) void onChange(withMailLevelsBack(shown, addon, level))
        }
        const name = t(`rules.mail.${level}`)
        const everyone = reached.length === addon.coworkers.length
        toast(everyone ? t('rules.allSetTo', { level: name }) : t('rules.someSetTo', { count: reached.length, level: name }), { id: FOR_ALL_TOAST, action: { label: t('rules.undo'), onClick: undo } })
    }
}

type LevelSegmentedProps = { value: CoworkerMailLevel | null; label: string; levels?: readonly CoworkerMailLevel[]; reason?: string; disabled?: boolean; onChange: (level: CoworkerMailLevel) => void }

export function LevelSegmented({ value, label, levels = COWORKER_MAIL_LEVELS, reason, disabled = !!reason, onChange }: LevelSegmentedProps) {
    const { t } = useAddonText()
    return (
        <span className="flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
            <TooltipDisabledReason reason={reason}>
                <Segmented variant="compact" label={label} disabled={disabled} value={value} onChange={onChange} options={levels.map(level => ({ value: level, label: t(`rules.mail.${level}`) }))} />
            </TooltipDisabledReason>
        </span>
    )
}

function CoworkerLevelRow({ addon, coworker, onChange }: AddonBlockProps & { coworker: AddonCoworker }) {
    const { openCoworker } = useAddonActions()
    const reason = useWakeLock()(addon, coworker)
    return (
        <PanelRow
            leading={<CoworkerFace agentId={coworker.id} size={32} />}
            title={coworker.name}
            description={coworker.detail && <span className="block truncate">{coworker.detail}</span>}
            onClick={openCoworker && (() => openCoworker(coworker.id))}
            actions={
                <>
                    <LevelSegmented value={mailLevelOf(coworker)} label={coworker.name} reason={reason} onChange={level => void onChange(withMailLevel(addon, coworker, level))} />
                    {openCoworker && <RowChevron />}
                </>
            }
        />
    )
}

// Every coworker on its level, under one row that sets them all.
export function MailLevelList(props: AddonBlockProps) {
    const { addon } = props
    const { t } = useAddonText()
    const tLevel = useTranslations('agent.coworkerEmail')
    const setAll = useLevelForAll(props)
    const shared = sharedMailLevel(addon)
    const reason = useWakeLock()(addon, { locked: addon.coworkers.every(coworker => coworker.locked) })
    if (addon.coworkers.length === 0) return null
    return (
        <PanelSection label={t('rules.whoCanWrite')}>
            <PanelList>
                <PanelRow
                    leading={<Icon icon={UsersIcon} size="sm" />}
                    title={t('rules.allCoworkers')}
                    description={shared ? tLevel(`level.${shared}.description`) : t('rules.mixed')}
                    actions={<LevelSegmented value={shared} label={t('rules.allCoworkers')} reason={reason} onChange={level => void setAll(level)} />}
                />
            </PanelList>
            <PanelList>
                {addon.coworkers.map(coworker => (
                    <CoworkerLevelRow key={rowKey(coworker)} {...props} coworker={coworker} />
                ))}
            </PanelList>
        </PanelSection>
    )
}
