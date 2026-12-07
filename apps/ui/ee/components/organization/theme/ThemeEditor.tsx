'use client'

import { THEME_GROUPS, THEME_VARIABLES, type Brand, type OrganizationTheme, type ThemeGroup, type ThemeVariable } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { consolePreviewPath, type PreviewSurface, type PreviewTheme } from '@/ee/lib/organizations/console-routes'
import type { ThemeFontFiles } from '@/ee/services/organization-theme.service'
import { ArrowLeftIcon, ChevronDownIcon } from '@/lib/icons'

import { SaveBar } from '../BrandView'
import { Heading } from '../parts'
import { useUnsavedGuard } from '../useUnsavedGuard'
import { CssPanel, MODE_ICON, Swatch, useVariableLabel, ValueCell, WarningsSummary } from './theme-parts'
import { ThemeFonts } from './ThemeFonts'
import { ThemePreview, type PreviewMode } from './ThemePreview'
import { ThemeTransferMenu } from './ThemeTransferMenu'
import { THEME_MODES, useThemeDraft, type ThemeDraftState } from './useThemeDraft'

type ThemeEditorProps = {
    brand: Brand
    saved: OrganizationTheme
    // Why the theme cannot be written now, or null.
    blockReason: string | null
    onBack: () => void
    // `files` are the fonts the agency picked from its disk, not copied yet.
    onSave: (theme: OrganizationTheme, files: ThemeFontFiles) => Promise<{ ok: true } | { ok: false; error: string }>
    // Where the preview frames load a screen from: the console's own route, or a lab's.
    previewPath?: (surface: PreviewSurface, theme: PreviewTheme) => string
    // Google fonts offered in the picker.
    fontCatalog: readonly string[]
}

const FORM_ID = 'organization-theme'
const COLOR_GROUPS = THEME_GROUPS.filter(group => group !== 'radius' && group !== 'shadows')
const SHAPE_GROUPS: ThemeGroup[] = ['radius', 'shadows']
// The screen where a group shows best, which the preview turns to when the group opens.
const GROUP_SURFACE: Record<ThemeGroup, PreviewSurface> = { backgrounds: 'components', text: 'components', borders: 'components', brand: 'app', status: 'components', chat: 'app', sidebar: 'app', radius: 'dialog', shadows: 'components' }
const variablesOf = (group: ThemeGroup) => THEME_VARIABLES.filter(variable => variable.group === group)

export function ThemeEditor({ brand, saved, blockReason, onBack, onSave, previewPath = consolePreviewPath, fontCatalog }: ThemeEditorProps) {
    const t = useTranslations('organization.theme')
    const tCommon = useTranslations('common')
    const tBrand = useTranslations('organization.brand')
    const state = useThemeDraft(saved)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [surface, setSurface] = useState<PreviewSurface>('app')
    const [mode, setMode] = useState<PreviewMode>('split')
    const invalid = state.invalid.length > 0
    const [leaving, setLeaving] = useState(false)
    useUnsavedGuard(state.dirty)
    const back = () => (state.dirty ? setLeaving(true) : onBack())

    const save = async (event: FormEvent) => {
        event.preventDefault()
        if (!state.dirty || blockReason || saving || invalid) return
        setSaving(true)
        setError(null)
        const result = await onSave(state.draft, state.files)
        setSaving(false)
        if (!result.ok) setError(result.error)
    }

    return (
        <form id={FORM_ID} onSubmit={save} className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:grid lg:grid-cols-[24rem_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] lg:overflow-hidden">
                <div className="shrink-0 border-b border-border px-4 py-3 lg:border-e">
                    <Heading
                        title={
                            <span className="flex items-center gap-2">
                                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('back')} onClick={back} className="-ms-2 text-muted-foreground">
                                    <ArrowLeftIcon />
                                </Button>
                                {t('title')}
                            </span>
                        }
                        meta={blockReason}
                        actions={
                            <>
                                <ThemeTransferMenu state={state} name={brand.name} blockReason={blockReason} />
                                <TooltipDisabledReason reason={blockReason ?? undefined}>
                                    <Button type="submit" form={FORM_ID} loading={saving} disabled={!!blockReason || !state.dirty || invalid}>
                                        {tCommon('save')}
                                    </Button>
                                </TooltipDisabledReason>
                            </>
                        }
                    />
                </div>
                <section aria-label={t('previewTitle')} className="flex shrink-0 flex-col gap-3 border-b border-border bg-muted/40 p-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-0 lg:border-b-0 lg:p-6">
                    <div className="lg:min-h-0 lg:flex-1 lg:overflow-auto">
                        <ThemePreview brand={brand} draft={state.draft} surface={surface} onSurface={setSurface} mode={mode} onMode={setMode} path={previewPath} />
                    </div>
                    <WarningsSummary state={state} className="shrink-0" />
                </section>
                <Tabs defaultValue="colors" className="flex flex-col lg:min-h-0 lg:border-e lg:border-border">
                    <TabsList className="mx-4 mt-3 shrink-0">
                        {(['colors', 'fonts', 'shape', 'css'] as const).map(tab => (
                            <TabsTrigger key={tab} value={tab}>
                                {t(`tabs.${tab}`)}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                    <ScrollFade className="lg:min-h-0 lg:flex-1">
                        {/* A fieldset lays out badly as a grid or a flex item: it only holds the controls back. */}
                        <fieldset disabled={!!blockReason} className="contents">
                            <TabsContent value="colors" className="p-4">
                                <GroupList state={state} groups={COLOR_GROUPS} onOpen={group => setSurface(GROUP_SURFACE[group])} />
                            </TabsContent>
                            <TabsContent value="fonts" className="p-4">
                                <ThemeFonts state={state} catalog={fontCatalog} />
                            </TabsContent>
                            <TabsContent value="shape" className="p-4">
                                <GroupList state={state} groups={SHAPE_GROUPS} onOpen={group => setSurface(GROUP_SURFACE[group])} />
                            </TabsContent>
                            <TabsContent value="css" className="p-4">
                                <CssPanel state={state} />
                            </TabsContent>
                        </fieldset>
                    </ScrollFade>
                </Tabs>
            </div>
            {state.dirty && <SaveBar form={FORM_ID} error={error} saving={saving} invalid={invalid} onDiscard={state.discard} />}
            <ConfirmDialog open={leaving} onOpenChange={setLeaving} title={tBrand('leave.title')} description={tBrand('leave.description')} confirmLabel={tBrand('leave.confirm')} cancelLabel={tBrand('leave.stay')} onConfirm={onBack} />
        </form>
    )
}

function GroupList({ state, groups, onOpen }: { state: ThemeDraftState; groups: readonly ThemeGroup[]; onOpen: (group: ThemeGroup) => void }) {
    const t = useTranslations('organization.theme')
    const label = useVariableLabel()
    return (
        <div className="space-y-1">
            {groups.map((group, index) => {
                const variables = variablesOf(group)
                const changedCount = variables.filter(({ name }) => state.changed('light', name) || state.changed('dark', name)).length
                return (
                    <Collapsible key={group} defaultOpen={index === 0} onOpenChange={open => open && onOpen(group)}>
                        <CollapsibleTrigger className="group/trigger flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start hover:bg-accent">
                            <span className="flex shrink-0 -space-x-1.5">
                                {variables.slice(0, 4).map(({ name }) => (
                                    <Swatch key={name} value={state.resolved.light[name]} className="size-4 rounded-full" />
                                ))}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">{t(`groups.${group}`)}</span>
                                <span className="block truncate text-xs text-muted-foreground">{t(`groupHints.${group}`)}</span>
                            </span>
                            {changedCount > 0 && <span className="text-xs text-muted-foreground tabular-nums">{changedCount}</span>}
                            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/trigger:rotate-180" />
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-1 pb-2 ps-2">
                                <span />
                                {THEME_MODES.map(mode => (
                                    <span key={mode} title={t(mode)} className="flex justify-center text-muted-foreground [&_svg]:size-3.5">
                                        {MODE_ICON[mode]}
                                    </span>
                                ))}
                                {variables.map(variable => (
                                    <VariableRow key={variable.name} state={state} variable={variable} label={label(variable.name)} />
                                ))}
                            </div>
                        </CollapsibleContent>
                    </Collapsible>
                )
            })}
        </div>
    )
}

function VariableRow({ state, variable, label }: { state: ThemeDraftState; variable: ThemeVariable; label: string }) {
    return (
        <>
            <span title={`--${variable.name}`} className="min-w-0 truncate py-1 text-sm text-muted-foreground">
                {label}
            </span>
            {THEME_MODES.map(mode => (
                <ValueCell key={mode} state={state} mode={mode} variable={variable} compact={variable.kind === 'color'} />
            ))}
        </>
    )
}
