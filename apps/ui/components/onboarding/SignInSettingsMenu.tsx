'use client'

import { updateVisitorLocaleAction } from '@/app/api/_actions/visitor-locale.actions'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { Button } from '@/components/ui/button'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuIcon,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ChevronDownIcon, Languages, MonitorIcon, MoonIcon, SunIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { isStableLocale, localeNativeName, stableLocales, type Locale } from '@rerun/i18n'
import { useKitTranslations } from '@rerun/ui/locale'
import { MOTION } from '@rerun/ui/motion'
import { useClientValue, useIsMobile } from '@rerun/ui/primitives'
import type { ThemePreference } from '@rerun/ui/theme'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'

const AUTOMATIC = 'auto'

const THEMES = [
    { value: 'system', icon: MonitorIcon },
    { value: 'light', icon: SunIcon },
    { value: 'dark', icon: MoonIcon },
] as const satisfies readonly { value: ThemePreference; icon: unknown }[]

// The sign-in page's own settings, for someone who has no account yet: the theme of this device and
// the language of the page, both shown on the button. `language` is the one this device picked,
// `null` while it follows the browser.
export function SignInSettingsMenu({ language, className }: { language: Locale | null; className?: string }) {
    const t = useTranslations('auth.page.settings')
    const tKit = useKitTranslations()
    const isMobile = useIsMobile()
    const router = useRouter()
    const [pending, setPending] = useState<string | null>(null)
    const choice = pending ?? language ?? AUTOMATIC

    const pick = async (next: string) => {
        if (next === choice) return
        const locale = isStableLocale(next) ? next : null
        setPending(next)
        const result = await updateVisitorLocaleAction({ locale }).catch(() => null)
        if (!result?.ok) {
            setPending(null)
            toast.error(t('languageFailed'))
            return
        }
        router.refresh()
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="lg" className={cn('rounded-full px-3', className)}>
                    <span className="sr-only">{t('label')}</span>
                    <ThemeGlyph />
                    <span aria-hidden className="h-4 w-px bg-border" />
                    <CurrentLanguage pending={pending} />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent sheet={isMobile} aria-label={t('label')} align="end" sideOffset={6} collisionPadding={12} className={isMobile ? undefined : 'w-56'}>
                <DropdownMenuLabel>{tKit('theme.label')}</DropdownMenuLabel>
                <ThemeOptions />
                <DropdownMenuSeparator />
                {isMobile ? (
                    <>
                        <DropdownMenuLabel>{t('language')}</DropdownMenuLabel>
                        <LanguageOptions choice={choice} onPick={pick} />
                    </>
                ) : (
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger className={MENU_ROW}>
                            <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                                <Languages />
                            </DropdownMenuIcon>
                            <span className="flex-1">{t('language')}</span>
                            <span className="truncate text-xs text-muted-foreground">{isStableLocale(choice) ? localeNativeName(choice) : t('automatic')}</span>
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="max-h-80 w-48 overflow-y-auto">
                            <LanguageOptions choice={choice} onPick={pick} />
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// The server does not know the theme: until hydration the stylesheet picks the icon. After it, each
// copy holds its own, so the one that leaves is still the icon of the previous theme.
function ThemeGlyph() {
    const { resolvedTheme } = useTheme()
    const theme = useClientValue(() => resolvedTheme, undefined)
    return (
        <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={resolvedTheme} {...MOTION.pop} className="grid place-items-center">
                {theme !== 'dark' && <SunIcon className={theme ? undefined : 'dark:hidden'} />}
                {theme !== 'light' && <MoonIcon className={theme ? undefined : 'hidden dark:block'} />}
            </motion.span>
        </AnimatePresence>
    )
}

function CurrentLanguage({ pending }: { pending: string | null }) {
    const pageLocale = useLocale()
    const locale = isStableLocale(pending) ? pending : pageLocale
    return (
        <>
            <Languages />
            <span className="max-w-32 truncate">{isStableLocale(locale) ? localeNativeName(locale) : locale}</span>
            <ChevronDownIcon className="size-3.5 text-muted-foreground" />
        </>
    )
}

function ThemeOptions() {
    const tKit = useKitTranslations()
    const { theme, setTheme } = useTheme()
    // No option is checked before hydration: the server does not know the device's theme.
    const themeChoice = useClientValue(() => theme ?? 'system', '')
    return (
        <DropdownMenuRadioGroup value={themeChoice} onValueChange={setTheme}>
            {THEMES.map(({ value, icon: Icon }) => (
                <DropdownMenuRadioItem key={value} value={value} onSelect={event => event.preventDefault()} className={MENU_ROW}>
                    <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                        <Icon />
                    </DropdownMenuIcon>
                    {tKit(`theme.options.${value}`)}
                </DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
    )
}

function LanguageOptions({ choice, onPick }: { choice: string; onPick: (next: string) => void }) {
    const t = useTranslations('auth.page.settings')
    return (
        <DropdownMenuRadioGroup value={choice} onValueChange={onPick}>
            <DropdownMenuRadioItem value={AUTOMATIC} className={MENU_ROW}>
                {t('automatic')}
            </DropdownMenuRadioItem>
            {stableLocales().map(locale => (
                <DropdownMenuRadioItem key={locale} value={locale} lang={locale} className={MENU_ROW}>
                    {localeNativeName(locale)}
                </DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
    )
}
