'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { Trash2Icon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { siteOfInput } from '@rerun/contracts'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { type FormEvent, useState } from 'react'

type BrowserAllowedSitesProps = {
    sites: string[]
    disabledReason?: string
    onChange: (sites: string[]) => void
}

type Mode = 'any' | 'only'

export function BrowserAllowedSites({ sites, disabledReason, onChange }: BrowserAllowedSitesProps) {
    const t = useTranslations('agent.agentPanelTools.allowedSites')
    // A saved list always shows, a change of mode that failed to save included; "Only these sites" with no
    // site yet is saved as no list, so it only lives here until the first site is added.
    const [chosenMode, setMode] = useState<Mode>(sites.length > 0 ? 'only' : 'any')
    const mode: Mode = sites.length > 0 ? 'only' : chosenMode
    const disabled = !!disabledReason
    const [draft, setDraft] = useState('')
    const [invalid, setInvalid] = useState(false)

    const choose = (next: Mode) => {
        setMode(next)
        if (next === 'any' && sites.length > 0) onChange([])
    }
    const add = (event: FormEvent) => {
        event.preventDefault()
        if (!draft.trim()) return
        const site = siteOfInput(draft)
        if (!site) {
            setInvalid(true)
            return
        }
        if (!sites.includes(site)) onChange([...sites, site])
        setDraft('')
        setInvalid(false)
    }

    return (
        <div className="group/row flex w-full ps-4">
            <div className={cn('min-w-0 flex-1 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <span className="text-sm font-medium">{t('title')}</span>
                    <TooltipDisabledReason reason={disabledReason}>
                        <Segmented<Mode>
                            label={t('title')}
                            variant="compact"
                            value={mode}
                            disabled={disabled}
                            onChange={choose}
                            options={[
                                { value: 'any', label: t('modeAny') },
                                { value: 'only', label: t('modeOnly') },
                            ]}
                        />
                    </TooltipDisabledReason>
                </div>
                <AnimatedSize>
                    {mode === 'only' && (
                        <div className="flex flex-col gap-1.5 pt-3">
                            {sites.map(site => (
                                <div key={site} className="flex items-center gap-2">
                                    <span className="min-w-0 flex-1 truncate text-sm">{site}</span>
                                    <Button type="button" variant="ghost" size="icon-xs" disabled={disabled} aria-label={t('remove', { site })} onClick={() => onChange(sites.filter(s => s !== site))}>
                                        <Trash2Icon />
                                    </Button>
                                </div>
                            ))}
                            <form onSubmit={add}>
                                <Input
                                    value={draft}
                                    disabled={disabled}
                                    aria-invalid={invalid}
                                    aria-label={t('inputLabel')}
                                    placeholder={t('placeholderEnter')}
                                    onChange={event => {
                                        setDraft(event.target.value)
                                        setInvalid(false)
                                    }}
                                    className="h-8"
                                />
                            </form>
                            {invalid && <span className="text-xs text-destructive">{t('invalid')}</span>}
                        </div>
                    )}
                </AnimatedSize>
            </div>
        </div>
    )
}
