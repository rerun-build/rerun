'use client'

import { normalizeHex, type ThemeMode } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Field } from '@/components/ui/field'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { PlusIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { LOGO_ACCEPT } from '@/lib/workspace/logo-input'

import type { WriteGuard } from '../frame/WriteGuard'
import { SquareLogo } from '../SquareLogo'
import { colorFate, KEPT_SWATCHES } from './logo-colors'
import type { LogoDraft } from './useLogoDraft'

const PICKER_START = '#888888'

// The logo's tile, its rules said before a file is refused, and the way to take it back out.
export function LogoField({ name, logo, held }: { name: string; logo: LogoDraft; held: WriteGuard }) {
    const t = useTranslations('organization.brand')
    const tStart = useTranslations('organization.start.brand')
    const { url, problem } = logo
    return (
        <Field label={tStart('logo')} error={problem ? t(`iconProblems.${problem.kind}`, { width: problem.width, height: problem.height }) : undefined}>
            <div className="flex items-center gap-4">
                <FileDropzone onFiles={held.allow((files: File[]) => void logo.pick(files[0]!))} accept={LOGO_ACCEPT} overlayLabel="">
                    {({ inputId }) => (
                        <label htmlFor={inputId} onClick={held.guard(() => {})} className="group flex cursor-pointer items-center gap-4 text-sm font-medium">
                            <AnimatePresence mode="popLayout" initial={false}>
                                {url ? (
                                    <motion.span key={url} {...MOTION.pop} className="shrink-0">
                                        <SquareLogo name={name} iconUrl={url} className="size-16 rounded-2xl" />
                                    </motion.span>
                                ) : (
                                    <motion.span key="empty" {...MOTION.fade} className="flex size-16 shrink-0 items-center justify-center rounded-2xl border border-dashed border-muted-foreground/50 text-muted-foreground transition-colors duration-(--motion-fast) ease-standard group-hover:bg-accent/40">
                                        <PlusIcon className="size-5" />
                                    </motion.span>
                                )}
                            </AnimatePresence>
                            <span className="min-w-0">
                                <span className="block underline-offset-4 group-hover:underline">{url ? t('iconReplace') : tStart('logoUpload')}</span>
                                {!url && <span className="block pt-0.5 text-xs font-normal text-pretty text-muted-foreground">{t('logoHint')}</span>}
                            </span>
                        </label>
                    )}
                </FileDropzone>
                {url && (
                    <button type="button" onClick={held.guard(logo.remove)} className="rounded-md text-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
                        {t('logoRemove')}
                    </button>
                )}
            </div>
        </Field>
    )
}

type ColorFieldProps = {
    form: string
    // As typed: a hex in any form, or empty for none.
    value: string
    error?: string
    logo: LogoDraft
    // The theme its preview shows, which decides whether the colour is adjusted.
    theme: ThemeMode
    held: WriteGuard
    onChange: (color: string) => void
}

// The colours read in the logo first, then the ones the app wears as they are, any other, or none.
export function ColorField({ form, value, error, logo, theme, held, onChange }: ColorFieldProps) {
    const t = useTranslations('organization.brand')
    const { colors, url } = logo
    const others = KEPT_SWATCHES.filter(swatch => !colors.includes(swatch))
    const caption = (text: string) => <p className="text-xs text-muted-foreground">{text}</p>
    return (
        <Field label={t('color')} htmlFor="brand-color" error={error}>
            <div className="space-y-4">
                <AnimatedSize className="-mx-1.5 -mt-1.5" innerClassName="p-1.5">
                    <AnimatePresence mode="popLayout" initial={false}>
                        {colors.length > 0 ? (
                            <motion.div key="from-logo" {...MOTION.rise} className="space-y-2">
                                {caption(t('colors.fromLogo'))}
                                <Swatches label={t('colors.fromLogo')}>
                                    {colors.map(hex => (
                                        <Swatch key={hex} hex={hex} value={value} held={held} onChange={onChange} />
                                    ))}
                                </Swatches>
                            </motion.div>
                        ) : (
                            !url && (
                                <motion.div key="suggest" {...MOTION.fade}>
                                    {caption(t('colors.suggest'))}
                                </motion.div>
                            )
                        )}
                    </AnimatePresence>
                </AnimatedSize>
                <div className="space-y-2">
                    {colors.length > 0 && caption(t('colors.others'))}
                    <div className="flex flex-wrap items-center gap-2.5">
                        <Swatches label={t('color')}>
                            {others.map(hex => (
                                <Swatch key={hex} hex={hex} value={value} held={held} onChange={onChange} />
                            ))}
                            <AnyColor value={value} offered={[...colors, ...others]} held={held} onChange={onChange} />
                            <button type="button" role="radio" aria-checked={!value} aria-label={t('colorClear')} onClick={held.guard(() => onChange(''))} className={cn(SWATCH, 'bg-background text-muted-foreground', ring(!value))}>
                                <XIcon className="size-4" />
                            </button>
                        </Swatches>
                        <Input id="brand-color" form={form} autoComplete="off" spellCheck={false} placeholder={t('colorClear')} value={value} aria-invalid={!!error || undefined} onChange={event => onChange(event.target.value.trim())} className="h-8 w-28 font-mono" {...held.field} />
                    </div>
                </div>
            </div>
            {!error && <ColorFateNote color={value} theme={theme} />}
        </Field>
    )
}

const SWATCH = 'relative flex size-8 shrink-0 items-center justify-center rounded-full ring-offset-2 ring-offset-background outline-none transition-shadow duration-(--motion-fast) ease-standard focus-visible:ring-3 focus-visible:ring-ring/50'
const ring = (on: boolean) => (on ? 'ring-2 ring-foreground' : 'ring-1 ring-foreground/10 hover:ring-muted-foreground')

const same = (hex: string, value: string) => hex.toLowerCase() === value.toLowerCase()

type SwatchProps = { value: string; held: WriteGuard; onChange: (color: string) => void }

function Swatches({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-2.5">
            {children}
        </div>
    )
}

function Swatch({ hex, value, held, onChange }: SwatchProps & { hex: string }) {
    return <button type="button" role="radio" aria-checked={same(hex, value)} aria-label={hex} onClick={held.guard(() => onChange(hex))} className={cn(SWATCH, ring(same(hex, value)))} style={{ backgroundColor: hex }} />
}

// The system's own picker, wearing the colour once it is none of the ones offered.
function AnyColor({ value, offered, held, onChange }: SwatchProps & { offered: string[] }) {
    const t = useTranslations('organization.start.brand')
    const custom = !!value && !offered.some(hex => same(hex, value))
    const shown = custom ? (normalizeHex(value) ?? undefined) : undefined
    return (
        <label className={cn(SWATCH, 'cursor-pointer bg-muted text-muted-foreground', ring(custom))} style={{ backgroundColor: shown }}>
            <input type="color" aria-label={t('custom')} value={normalizeHex(value) ?? PICKER_START} onClick={held.guard(() => {})} onChange={event => onChange(event.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
            {!shown && <PlusIcon className="size-4" />}
        </label>
    )
}

// What the clients' app does with the colour, when it does not wear it as it is.
function ColorFateNote({ color, theme }: { color: string; theme: ThemeMode }) {
    const t = useTranslations('organization.brand.fate')
    const fate = colorFate(color, theme)
    const text = fate.kind === 'kept' ? null : fate.kind === 'status' ? t('status', { status: fate.status }) : t(fate.kind)
    return (
        <AnimatedSize>
            <AnimatePresence mode="popLayout" initial={false}>
                {text && (
                    <motion.p key={text} {...MOTION.fade} aria-live="polite" className="pt-1 text-xs text-pretty text-muted-foreground">
                        {text}
                    </motion.p>
                )}
            </AnimatePresence>
        </AnimatedSize>
    )
}
