'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Trash2Icon } from '@/lib/icons'
import { siteOfInput } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { type FormEvent, useState } from 'react'

type BrowserAllowedSitesProps = {
    sites: string[]
    disabled?: boolean
    onChange: (sites: string[]) => void
}

type Mode = 'any' | 'only'

export function BrowserAllowedSites({ sites, disabled, onChange }: BrowserAllowedSitesProps) {
    const t = useTranslations('agent.agentPanelTools.allowedSites')
    // A saved list always shows, a change of mode that failed to save included; "Only these sites" with no
    // site yet is saved as no list, so it only lives here until the first site is added.
    const [chosenMode, setMode] = useState<Mode>(sites.length > 0 ? 'only' : 'any')
    const mode: Mode = sites.length > 0 ? 'only' : chosenMode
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
        <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t('title')}</span>
            <Segmented<Mode>
                label={t('title')}
                value={mode}
                disabled={disabled}
                onChange={choose}
                options={[
                    { value: 'any', label: t('modeAny') },
                    { value: 'only', label: t('modeOnly') },
                ]}
            />
            {mode === 'only' && (
                <div className="flex flex-col gap-1.5">
                    {sites.map(site => (
                        <div key={site} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5">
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
                    <span className={invalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{invalid ? t('invalid') : t('subdomains')}</span>
                </div>
            )}
        </div>
    )
}
