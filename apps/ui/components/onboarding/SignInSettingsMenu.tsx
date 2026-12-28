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
import { Languages, MonitorIcon, MoonIcon, SettingsIcon, SunIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { isStableLocale, localeNativeName, stableLocales, type Locale } from '@rerun/i18n'
import { useKitTranslations } from '@rerun/ui/locale'
import { useClientValue, useIsMobile } from '@rerun/ui/primitives'
import type { ThemePreference } from '@rerun/ui/theme'
import { useTranslations } from 'next-intl'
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
// the language of the page. `language` is the one this device picked, `null` while it follows the
// browser.
export function SignInSettingsMenu({ language, className }: { language: Locale | null; className?: string }) {
    const t = useTranslations('auth.page.settings')
    const tKit = useKitTranslations()
    const router = useRouter()
    const isMobile = useIsMobile()
    const { theme, setTheme } = useTheme()
    // No option is checked before hydration: the server does not know the device's theme.
    const themeChoice = useClientValue(() => theme ?? 'system', '')
    const [pendingLanguage, setPendingLanguage] = useState<string | null>(null)
    const languageChoice = pendingLanguage ?? language ?? AUTOMATIC

    const pickLanguage = async (next: string) => {
        if (next === languageChoice) return
        const locale = isStableLocale(next) ? next : null
        setPendingLanguage(next)
        const result = await updateVisitorLocaleAction({ locale })
        if (!result.ok) {
            setPendingLanguage(null)
            toast.error(t('languageFailed'))
            return
        }
        router.refresh()
    }

    const languages = (
        <DropdownMenuRadioGroup value={languageChoice} onValueChange={pickLanguage}>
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

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t('label')} className={cn('rounded-full text-muted-foreground', className)}>
                    <SettingsIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent sheet={isMobile} aria-label={t('label')} align="end" sideOffset={6} collisionPadding={12} className={isMobile ? undefined : 'w-56'}>
                <DropdownMenuLabel>{tKit('theme.label')}</DropdownMenuLabel>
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
                <DropdownMenuSeparator />
                {isMobile ? (
                    <>
                        <DropdownMenuLabel>{t('language')}</DropdownMenuLabel>
                        {languages}
                    </>
                ) : (
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger className={MENU_ROW}>
                            <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                                <Languages />
                            </DropdownMenuIcon>
                            <span className="flex-1">{t('language')}</span>
                            <span className="truncate text-xs text-muted-foreground">{languageChoice === AUTOMATIC ? t('automatic') : localeNativeName(languageChoice as Locale)}</span>
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="max-h-80 w-48 overflow-y-auto">{languages}</DropdownMenuSubContent>
                    </DropdownMenuSub>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
