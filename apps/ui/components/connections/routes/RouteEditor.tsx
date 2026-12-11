'use client'

import { Button } from '@/components/ui/button'
import { EditableName } from '@/components/ui/editable-name'
import { Textarea } from '@/components/ui/textarea'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { CornerDownRightIcon, MessageCirclePlusIcon, Trash2Icon, XIcon } from '@/lib/icons'
import { MAX_ROUTE_EXAMPLE_CHARS, MAX_ROUTE_EXAMPLES } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { RouteModelPicker, RouteNotReady, uniqueRouteName, useRouteModel, type RouteItemProps } from './RouteFields'

// The body of a route's popover: its name, the sentence Jev reads, the model it runs on, a few
// optional examples, and a footer to delete it.
export function RouteEditor({ onDone, ...item }: RouteItemProps & { onDone: () => void }) {
    const t = useTranslations('connections.panel.routes')
    const { route, onChange, onRemove, readOnlyReason } = item
    const model = useRouteModel(route, item.connections, item.current, item.credit)
    return (
        <div className="flex flex-col">
            <div className="flex flex-col gap-2.5 p-3">
                <EditableName name={route.name} label={t('name')} maxLength={40} onRename={name => onChange({ ...route, name: uniqueRouteName(name, item.takenNames) })} className="min-w-0 text-sm font-medium" />
                <Textarea
                    label={t('when')}
                    placeholder={t('whenPlaceholder')}
                    value={route.description}
                    disabled={!!readOnlyReason}
                    rows={2}
                    maxLength={240}
                    onChange={event => onChange({ ...route, description: event.target.value })}
                    className="min-h-14 resize-none text-sm"
                />
                <ExampleChips {...item} />
                <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                    <CornerDownRightIcon className="size-3.5 shrink-0" />
                    <span className="shrink-0">{t('thenRun')}</span>
                    <RouteModelPicker {...item} className="w-auto min-w-0 flex-1" />
                </div>
                <RouteNotReady model={model} />
            </div>
            <div className="flex items-center justify-between gap-2 border-t px-2 py-1.5">
                <TooltipDisabledReason reason={readOnlyReason}>
                    <Button size="icon-xs" variant="ghost" aria-label={t('remove')} disabled={!!readOnlyReason} onClick={onRemove} className="text-muted-foreground hover:text-destructive">
                        <Trash2Icon className="size-3.5" />
                    </Button>
                </TooltipDisabledReason>
                <Button size="xs" variant="outline" onClick={onDone}>
                    {t('done')}
                </Button>
            </div>
        </div>
    )
}

// The examples as small pills that wrap, the last one a field to type the next.
function ExampleChips({ route, onChange, readOnlyReason }: RouteItemProps) {
    const t = useTranslations('connections.panel.routes')
    const [draft, setDraft] = useState('')
    const write = (examples: string[]) => onChange({ ...route, examples })
    const fullReason = route.examples.length >= MAX_ROUTE_EXAMPLES ? t('examplesFull', { max: MAX_ROUTE_EXAMPLES }) : undefined
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {route.examples.map((example, index) => (
                <span key={`${example}-${index}`} className="flex max-w-full items-center gap-0.5 rounded-full border bg-muted/40 py-0.5 ps-2.5 pe-0.5 text-xs">
                    <span className="truncate">“{example}”</span>
                    <Button size="icon-xs" variant="ghost" aria-label={t('removeExample', { example })} disabled={!!readOnlyReason} onClick={() => write(route.examples.filter((_, at) => at !== index))} className="size-5 rounded-full">
                        <XIcon className="size-3" />
                    </Button>
                </span>
            ))}
            <TooltipDisabledReason reason={fullReason} className="flex min-w-36 flex-1">
                <label className="flex h-7 min-w-36 flex-1 items-center gap-1.5 rounded-full border border-dashed px-2.5 text-xs text-muted-foreground focus-within:border-muted-foreground">
                    <MessageCirclePlusIcon className="size-3.5 shrink-0" />
                    <input
                        value={draft}
                        disabled={!!readOnlyReason || !!fullReason}
                        maxLength={MAX_ROUTE_EXAMPLE_CHARS}
                        placeholder={t('exampleAdd')}
                        onChange={event => setDraft(event.target.value)}
                        onKeyDown={event => {
                            if (event.key !== 'Enter' || !draft.trim()) return
                            event.preventDefault()
                            write([...route.examples, draft.trim()])
                            setDraft('')
                        }}
                        className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
                    />
                </label>
            </TooltipDisabledReason>
        </div>
    )
}
