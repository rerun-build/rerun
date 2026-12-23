'use client'

import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

import { ChoiceCards } from '@/components/ui/choice-cards'
import { PanelSection } from '@/components/ui/panel-list'
import { GlobeIcon, LockKeyholeIcon } from '@/lib/icons'

import { withFolder, withoutFolder, type DriveFolderScope } from '@rerun/contracts'

import type { DriveFolderSource } from './drive-folders'
import { DriveFolderBrowser, type DriveFolderToggle } from './DriveFolderPicker'

type Reach = 'whole' | 'folders'

// Which part of a Google Drive a connection reaches: the whole Drive, or the folders ticked in the
// tree and what is under each. The count of folders sits on the card.
export function VaultFolderScopeGroup({ scope, source, onChange, disabledReason }: { scope: DriveFolderScope; source: DriveFolderSource; onChange: (scope: DriveFolderScope) => void; disabledReason?: string }) {
    const t = useTranslations('vault.folderScope')
    const picks = scope ?? []
    const toggle: DriveFolderToggle = (pick, on) => onChange(on ? withFolder(picks, pick) : withoutFolder(picks, pick.folderId))

    return (
        <PanelSection label={t('title')}>
            <ChoiceCards<Reach>
                label={t('title')}
                value={scope ? 'folders' : 'whole'}
                onChange={reach => onChange(reach === 'whole' ? null : picks)}
                disabled={!!disabledReason}
                options={[
                    { value: 'whole', label: t('wholeDrive'), visual: <GlobeIcon className="mb-2 size-4 text-muted-foreground" /> },
                    { value: 'folders', label: t('someFolders'), summary: picks.length > 0 ? t('folderCount', { count: picks.length }) : undefined, visual: <LockKeyholeIcon className="mb-2 size-4 text-muted-foreground" /> },
                ]}
            />
            <AnimatedSize>
                {scope && !disabledReason && (
                    <div className="pt-1">
                        <DriveFolderBrowser source={source} scope={picks} onToggle={toggle} autoFocus={picks.length === 0} className="max-h-72 overflow-y-auto" />
                    </div>
                )}
            </AnimatedSize>
        </PanelSection>
    )
}
