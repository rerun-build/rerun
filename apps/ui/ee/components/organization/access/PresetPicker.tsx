'use client'

import type { WorkspaceAccessPreset, WorkspaceFeatures } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { Badge, PANEL_CARD, RadioDot } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

import { bandOf, CREW } from './crew'
import { PRESET_SCALE, presetOf, withPreset } from './features'

type Get = 'chat' | 'build' | 'apps' | 'routines' | 'ownAi' | 'billing' | 'api'
const GETS: Record<WorkspaceAccessPreset, Get[]> = { useOnly: ['chat'], standard: ['chat', 'build', 'apps', 'routines'], full: ['build', 'ownAi', 'billing', 'api'] }

type PresetPickerProps = { value: WorkspaceFeatures; onChange: (value: WorkspaceFeatures) => void }

// Where a profile starts. The mix of its own is not one to pick: it lights up once the switches match none of the others.
export function PresetPicker({ value, onChange }: PresetPickerProps) {
    const t = useTranslations('organization.access')
    const picked = presetOf(value)
    return (
        <div role="radiogroup" aria-label={t('start.title')} className="flex flex-col gap-2">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
                {PRESET_SCALE.map(preset => (
                    <PresetCard key={preset} preset={preset} selected={picked === preset} onPick={() => onChange(withPreset(preset, value))} />
                ))}
            </div>
            <div role="radio" aria-checked={!picked} aria-disabled aria-label={t('mix.label')} className={cn('flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl px-3.5 py-2.5 ring-2 transition-shadow duration-(--motion-fast) ease-standard', picked ? 'ring-transparent' : 'bg-muted/60 ring-foreground')}>
                <RadioDot on={!picked} />
                <span className="text-sm font-medium">{t('mix.label')}</span>
                <span className="text-xs text-pretty text-muted-foreground">{t('mix.line')}</span>
            </div>
        </div>
    )
}

function PresetCard({ preset, selected, onPick }: { preset: WorkspaceAccessPreset; selected: boolean; onPick: () => void }) {
    const t = useTranslations('organization.access')
    return (
        <button
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={t(`presets.${preset}`)}
            onClick={onPick}
            className={cn(PANEL_CARD, 'relative flex flex-col overflow-hidden text-start ring-2 transition-shadow duration-(--motion-fast) ease-standard outline-none focus-visible:ring-ring', selected ? 'ring-foreground' : 'ring-transparent hover:ring-border')}
        >
            <span aria-hidden className="relative flex h-28 w-full items-end justify-center gap-1 overflow-hidden max-sm:h-20" style={bandOf(preset)}>
                {CREW[preset].map(({ id }) => (
                    <span key={id} className="translate-y-2">
                        <CoworkerFace agentId={id} size={56} />
                    </span>
                ))}
            </span>
            <span className="flex flex-1 flex-col gap-2 p-3.5">
                <span className="space-y-0.5">
                    <span className="flex items-center gap-2 text-sm font-medium">
                        <RadioDot on={selected} />
                        {t(`presets.${preset}`)}
                    </span>
                    <span className="block text-xs text-pretty text-muted-foreground">{t(`starts.${preset}`)}</span>
                </span>
                <span className="mt-auto flex flex-wrap gap-1">
                    {GETS[preset].map(part => (
                        <Badge key={part} size="sm" tone="neutral" glow={false}>
                            {t(`gets.${part}`)}
                        </Badge>
                    ))}
                </span>
            </span>
        </button>
    )
}
