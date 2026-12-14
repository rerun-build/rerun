'use client'

import { cn } from '@/lib/utils'
import { WORK_TOOLS, type WorkToolSlug } from '@/lib/onboarding/work-tools'
import { PANEL_CARD, PANEL_CARD_INTERACTIVE } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

// "Which tools do you use?", under the line of work: logos to tick, optional. A ticked logo reads on
// its frame and its full colour; the others stay greyed until they are picked.
export function WorkToolsPicker({ tools, onChange }: { tools: readonly WorkToolSlug[]; onChange: (tools: WorkToolSlug[]) => void }) {
    const t = useTranslations('onboarding.tools')
    const picked = new Set(tools)
    const toggle = (slug: WorkToolSlug) => onChange(WORK_TOOLS.filter(tool => (tool.slug === slug ? !picked.has(slug) : picked.has(tool.slug))).map(tool => tool.slug))

    return (
        <fieldset className="space-y-2">
            <legend className="flex w-full flex-wrap items-baseline justify-between gap-x-2 text-sm font-medium text-foreground">
                {t('title')}
                <span className="text-xs font-normal text-muted-foreground">{t('optional')}</span>
            </legend>
            <div className="flex flex-wrap gap-1.5">
                {WORK_TOOLS.map(tool => {
                    const selected = picked.has(tool.slug)
                    return (
                        <button
                            key={tool.slug}
                            type="button"
                            aria-pressed={selected}
                            aria-label={tool.name}
                            title={tool.name}
                            data-selected={selected}
                            onClick={() => toggle(tool.slug)}
                            className={cn(
                                'flex size-11 items-center justify-center',
                                PANEL_CARD,
                                PANEL_CARD_INTERACTIVE,
                                'focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none data-[selected=true]:border-foreground/40 data-[selected=true]:bg-accent'
                            )}
                        >
                            <img src={`/services/${tool.file}`} alt="" className={cn('size-5 object-contain transition', !selected && 'opacity-60 grayscale')} />
                        </button>
                    )
                })}
            </div>
        </fieldset>
    )
}
