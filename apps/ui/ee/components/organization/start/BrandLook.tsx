'use client'

import { brandPalette, normalizeHex, RERUN_BRAND, type Brand } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'

import { BrandProvider } from '@/components/brand/BrandProvider'
import { PanelStage } from '@/components/onboarding/panels/PanelStage'
import { PhoneFrame } from '@/components/ui/device-frames'
import { Field } from '@/components/ui/field'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Segmented } from '@/components/ui/segmented'
import type { PreviewSurface, PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { brandSideStyle } from '@/lib/brand/css'
import { MoonIcon, PlusIcon, SunIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { LOGO_ACCEPT } from '@/lib/workspace/logo-input'

import { Browser } from '../Browser'
import { readIcon, type IconProblem } from '../input'
import { AppPreview } from '../preview/AppPreview'
import { AuthPreview } from '../preview/AuthPreview'
import { PhonePreview } from '../preview/PhonePreview'
import { SquareLogo } from '../SquareLogo'

// A first pick, so the preview wears a colour from the first second.
const BRAND_SWATCHES = ['#3B6BF6', '#7C3AED', '#E5484D', '#F76B15', '#2F6B4F', '#111111'] as const
export const DEFAULT_BRAND_COLOR = BRAND_SWATCHES[0]

export type BrandSurface = Extract<PreviewSurface, 'auth' | 'app' | 'phone'>

export type BrandLook = ReturnType<typeof useBrandLook>

// The logo and colour the agency gives its app before its organization exists: kept in the page until
// the payment. `name` and `address` are the ones its details give.
export function useBrandLook(name: string, address: string) {
    const [icon, setIcon] = useState<{ file: File; url: string } | null>(null)
    const [iconProblem, setIconProblem] = useState<IconProblem | null>(null)
    const [color, setColor] = useState<string | null>(DEFAULT_BRAND_COLOR)

    const iconUrl = icon?.url ?? null
    useEffect(() => () => void (iconUrl && URL.revokeObjectURL(iconUrl)), [iconUrl])

    const pickIcon = async (file: File) => {
        const problem = await readIcon(file)
        setIconProblem(problem)
        if (!problem) setIcon({ file, url: URL.createObjectURL(file) })
    }

    const brand: Brand = { ...RERUN_BRAND, organizationId: 'start-draft', name, iconUrl, color: normalizeHex(color ?? ''), appUrl: `https://${address}` }
    return { icon, iconProblem, pickIcon, color, setColor, brand, address }
}

export function BrandLogoField({ look }: { look: BrandLook }) {
    const t = useTranslations('organization.start.brand')
    const tBrand = useTranslations('organization.brand')
    const problem = look.iconProblem
    return (
        <Field label={t('logo')} error={problem ? tBrand(`iconProblems.${problem.kind}`, { width: problem.width, height: problem.height }) : undefined}>
            <FileDropzone onFiles={files => void look.pickIcon(files[0])} accept={LOGO_ACCEPT} overlayLabel="">
                {({ inputId }) => (
                    <label htmlFor={inputId} className="group flex w-fit cursor-pointer items-center gap-4 text-sm font-medium">
                        {look.icon ? (
                            <SquareLogo name={look.brand.name} iconUrl={look.brand.iconUrl} className="size-16 rounded-2xl" />
                        ) : (
                            <span className="flex size-16 items-center justify-center rounded-2xl border border-dashed border-muted-foreground/50 text-muted-foreground transition-colors group-hover:bg-accent/40">
                                <PlusIcon className="size-5" />
                            </span>
                        )}
                        <span className="underline-offset-4 group-hover:underline">{look.icon ? tBrand('iconReplace') : t('logoUpload')}</span>
                    </label>
                )}
            </FileDropzone>
        </Field>
    )
}

// The agency's tile wherever the sign-up names it: its logo, or its initial on its colour, both sides of
// the palette set so the dark one is read under any `.dark`, the payment's panel included. Without a
// look (a showcase), the initial wears the page's own brand.
export function BrandMark({ name, look, className }: { name: string; look?: BrandLook; className?: string }) {
    const shape = cn('flex shrink-0 items-center justify-center font-semibold', className)
    const initial = name.charAt(0).toUpperCase()
    if (!look) return <span aria-hidden className={cn(shape, 'bg-brand text-brand-ink')}>{initial}</span>
    if (look.brand.iconUrl) return <SquareLogo name={name} iconUrl={look.brand.iconUrl} className={className} />
    const { light, dark } = brandPalette(look.color)
    const sides = { '--mark-fill': light.brand, '--mark-ink': light.brandInk, '--mark-fill-dark': dark.brand, '--mark-ink-dark': dark.brandInk } as CSSProperties
    return (
        <span aria-hidden style={sides} className={cn(shape, 'bg-(--mark-fill) text-(--mark-ink) dark:bg-(--mark-fill-dark) dark:text-(--mark-ink-dark)')}>
            {initial}
        </span>
    )
}

// The swatches, then the system's own picker for any other colour, then none.
export function BrandColorField({ look }: { look: BrandLook }) {
    const t = useTranslations('organization.start.brand')
    const tBrand = useTranslations('organization.brand')
    const custom = !!look.color && !BRAND_SWATCHES.some(swatch => swatch === look.color)
    const swatch = 'relative flex size-8 shrink-0 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-shadow'
    const ring = (on: boolean) => (on ? 'ring-2 ring-foreground' : 'ring-1 ring-foreground/10 hover:ring-muted-foreground')
    return (
        <Field label={tBrand('color')}>
            <div role="radiogroup" aria-label={tBrand('color')} className="flex flex-wrap items-center gap-2.5">
                {BRAND_SWATCHES.map(hex => (
                    <button key={hex} type="button" role="radio" aria-checked={look.color === hex} aria-label={hex} onClick={() => look.setColor(hex)} className={cn(swatch, ring(look.color === hex))} style={{ backgroundColor: hex }} />
                ))}
                <label className={cn(swatch, 'cursor-pointer bg-muted text-muted-foreground', ring(custom))} style={custom ? { backgroundColor: look.color ?? undefined } : undefined}>
                    <input type="color" aria-label={t('custom')} value={look.color ?? '#888888'} onChange={event => look.setColor(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
                    {!custom && <PlusIcon className="size-4" />}
                </label>
                <button type="button" role="radio" aria-checked={look.color === null} aria-label={tBrand('colorClear')} onClick={() => look.setColor(null)} className={cn(swatch, 'bg-background text-muted-foreground', ring(look.color === null))}>
                    <XIcon className="size-4" />
                </button>
            </div>
        </Field>
    )
}

// Which screen of the app the preview shows, and in which theme.
export function PreviewPickers({ surface, theme, onSurface, onTheme }: { surface: BrandSurface; theme: PreviewTheme; onSurface: (surface: BrandSurface) => void; onTheme: (theme: PreviewTheme) => void }) {
    const t = useTranslations('organization.start.brand')
    const tSurface = useTranslations('organization.theme.surfaces')
    const tCompare = useTranslations('organization.brand.compare')
    return (
        <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented variant="floating" label={t('surface')} options={(['auth', 'app', 'phone'] as const).map(value => ({ value, label: tSurface(value) }))} value={surface} onChange={onSurface} />
            <Segmented
                variant="floating"
                options={[
                    { value: 'light', label: tCompare('light'), icon: SunIcon },
                    { value: 'dark', label: tCompare('dark'), icon: MoonIcon },
                ]}
                value={theme}
                onChange={onTheme}
            />
        </div>
    )
}

// The app of the agency's clients, in its theme and colour. `.light` and `.dark` reset the tokens of the
// page around it, the panel's dark ground included.
function Themed({ brand, theme, className, children }: { brand: Brand; theme: PreviewTheme; className?: string; children: ReactNode }) {
    return (
        <BrandProvider brand={brand}>
            <div className={cn(theme, 'bg-background text-foreground [&_main]:h-full!', className)} style={brandSideStyle(brand.color, theme)}>
                {children}
            </div>
        </BrandProvider>
    )
}

const WINDOW = { width: 1200, height: 760 }
const BROWSER_BAR = 32

// One screen of the app, laid out at its real size and scaled to the room it is given.
export function BrandLookScreen({ look, surface, theme, className }: { look: BrandLook; surface: BrandSurface; theme: PreviewTheme; className?: string }) {
    const { brand } = look
    return (
        <div className={cn('h-full', className)}>
            {surface === 'phone' ? (
                <PanelStage width={232} height={480} maxScale={1.4} float={false}>
                    <PhoneFrame>
                        <Themed brand={brand} theme={theme} className="size-full">
                            <PhonePreview brand={brand} coworkerImageUrls={[]} />
                        </Themed>
                    </PhoneFrame>
                </PanelStage>
            ) : (
                <PanelStage width={WINDOW.width} height={WINDOW.height + BROWSER_BAR} float={false}>
                    <Themed brand={brand} theme={theme} className="h-full rounded-xl">
                        <Browser address={look.address} className="h-full shadow-2xl shadow-black/30">
                            <div className="min-h-0 flex-1">{surface === 'app' ? <AppPreview brand={brand} coworkerImageUrls={[]} /> : <AuthPreview brand={brand} />}</div>
                        </Browser>
                    </Themed>
                </PanelStage>
            )}
        </div>
    )
}
