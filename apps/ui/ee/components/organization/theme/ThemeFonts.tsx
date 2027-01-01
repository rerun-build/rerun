'use client'

import { THEME_FONT_ROLES, type OrganizationTheme, type ThemeFont, type ThemeFontRole } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { CheckIcon, ChevronDownIcon, SearchIcon, UploadIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { ThemeDraftState } from './useThemeDraft'

const DEFAULT_FAMILY: Record<ThemeFontRole, string> = { text: 'Inter', heading: 'Inter', code: 'Geist Mono' }
const FALLBACK: Record<ThemeFontRole, string> = { text: 'var(--font-sans)', heading: 'var(--font-sans)', code: 'ui-monospace, monospace' }
const familyOf = (font: ThemeFont | undefined, role: ThemeFontRole) => font?.family ?? DEFAULT_FAMILY[role]
const faceOf = (family: string, role: ThemeFontRole) => ({ fontFamily: `"${family}", ${FALLBACK[role]}` })
const LISTED_MAX = 200
const SAMPLED_MAX = 40
const SAMPLES_PER_SHEET = 20

// A family name the theme accepts, out of a file name: `Acme-Grotesk_Bold.woff2` is "Acme Grotesk Bold".
function familyOfFile(fileName: string): string {
    return fileName.replace(/\.woff2$/i, '').replace(/[^\p{L}\p{N} _-]/gu, ' ').trim().slice(0, 64) || 'Custom'
}

// Each name of the list in its own face, only the letters of the names: this is the agency's browser,
// never one of its clients'.
function GoogleSamples({ families }: { families: readonly string[] }) {
    const sheets: string[] = []
    for (let start = 0; start < families.length; start += SAMPLES_PER_SHEET) {
        const chunk = families.slice(start, start + SAMPLES_PER_SHEET)
        const text = [...new Set(chunk.join('') + 'Aa')].join('')
        sheets.push(`https://fonts.googleapis.com/css2?${chunk.map(family => `family=${encodeURIComponent(family).replace(/%20/g, '+')}`).join('&')}&text=${encodeURIComponent(text)}&display=swap`)
    }
    return sheets.map(href => <link key={href} rel="stylesheet" href={href} />)
}

// The faces the rows show: the ones already copied to Rerun's storage or picked from a file, else Google's.
function ChosenFaces({ fonts }: { fonts: OrganizationTheme['fonts'] }) {
    const chosen = THEME_FONT_ROLES.map(role => fonts[role]).filter(font => !!font)
    const copied = chosen.filter(font => font.faces?.length)
    const css = copied.flatMap(font => font.faces!.map(face => `@font-face{font-family:"${font.family}";src:url("${face.url}") format("woff2");font-weight:${face.weight};font-style:${face.style};font-display:swap}`)).join('')
    return (
        <>
            {css && <style>{css}</style>}
            <GoogleSamples families={chosen.filter(font => font.source === 'google' && !font.faces?.length).map(font => font.family)} />
        </>
    )
}

type FontsProps = { state: ThemeDraftState; catalog: readonly string[] }

export function ThemeFonts(props: FontsProps) {
    const t = useTranslations('organization.theme.fonts')
    return (
        <div className="space-y-4">
            <ChosenFaces fonts={props.state.draft.fonts} />
            <PickerRows {...props} />
            <p className="text-xs leading-relaxed text-muted-foreground">
                {t('googleHint')} {t('fallback')}
            </p>
        </div>
    )
}

function useRole() {
    const t = useTranslations('organization.theme.fonts')
    return (role: ThemeFontRole) => t(role)
}

// The fonts to pick from, each written in its own face, and a file of one's own at the bottom.
function FontList({ role, current, catalog, onPick, className }: { role: ThemeFontRole; current: string; catalog: readonly string[]; onPick: (font: ThemeFont, file?: File) => void; className?: string }) {
    const t = useTranslations('organization.theme.fonts')
    const [query, setQuery] = useState('')
    const shown = catalog.filter(family => family.toLowerCase().includes(query.trim().toLowerCase())).slice(0, LISTED_MAX)
    return (
        <div className={cn('flex min-h-0 flex-col', className)}>
            <div className="relative shrink-0 p-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input type="search" aria-label={t('googlePlaceholder')} placeholder={t('googlePlaceholder')} value={query} onChange={event => setQuery(event.target.value)} className="ps-9" />
            </div>
            <GoogleSamples families={shown.slice(0, SAMPLED_MAX)} />
            <ScrollFade className="min-h-0 flex-1">
                <ul className="p-1">
                    {shown.map(family => (
                        <li key={family}>
                            <button type="button" onClick={() => onPick({ source: 'google', family })} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-start hover:bg-accent">
                                <span className="min-w-0 flex-1 truncate text-base" style={faceOf(family, role)}>
                                    {family}
                                </span>
                                {family === current && <CheckIcon className="size-4 shrink-0" />}
                            </button>
                        </li>
                    ))}
                    {shown.length === 0 && <li className="px-2.5 py-6 text-center text-sm text-muted-foreground">{t('noResults')}</li>}
                </ul>
            </ScrollFade>
            <div className="shrink-0 border-t border-border p-1">
                <UploadFont onFont={onPick} />
            </div>
        </div>
    )
}

function UploadFont({ onFont }: { onFont: (font: ThemeFont, file: File) => void }) {
    const t = useTranslations('organization.theme.fonts')
    return (
        <FileDropzone onFiles={([file]) => onFont({ source: 'file', family: familyOfFile(file.name), fileName: file.name }, file)} accept=".woff2,font/woff2" overlayLabel="">
            {({ inputId }) => (
                <label htmlFor={inputId} className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm hover:bg-accent [&_svg]:size-4 [&_svg]:text-muted-foreground">
                    <UploadIcon />
                    <span className="font-medium">{t('file')}</span>
                    <span className="ms-auto text-xs text-muted-foreground">{t('fileHint')}</span>
                </label>
            )}
        </FileDropzone>
    )
}

function FontPopover({ role, state, catalog, children }: FontsProps & { role: ThemeFontRole; children: ReactNode }) {
    const [open, setOpen] = useState(false)
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>{children}</PopoverTrigger>
            <PopoverContent align="start" className="flex h-96 w-80 flex-col p-0">
                <FontList
                    role={role}
                    current={familyOf(state.draft.fonts[role], role)}
                    catalog={catalog}
                    onPick={(font, file) => {
                        state.setFont(role, font, file)
                        setOpen(false)
                    }}
                    className="flex-1"
                />
            </PopoverContent>
        </Popover>
    )
}

// One row per role, its sample in the chosen face; a click opens the list of fonts.
function PickerRows({ state, catalog }: FontsProps) {
    const role = useRole()
    return (
        <div className="divide-y divide-border rounded-xl ring-1 ring-border">
            {THEME_FONT_ROLES.map(value => {
                const family = familyOf(state.draft.fonts[value], value)
                return (
                    <FontPopover key={value} role={value} state={state} catalog={catalog}>
                        <button type="button" onClick={state.held.guard(() => {})} className="flex w-full items-center gap-3 px-3 py-3 text-start first:rounded-t-xl last:rounded-b-xl hover:bg-accent">
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-lg" style={faceOf(family, value)}>
                                Aa
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-xs text-muted-foreground">{role(value)}</span>
                                <span className="block truncate text-sm font-medium" style={faceOf(family, value)}>
                                    {family}
                                </span>
                            </span>
                            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                        </button>
                    </FontPopover>
                )
            })}
        </div>
    )
}
