'use client'

import { isStableLocale, localeNativeName, stableLocales } from '@rerun/i18n'
import { CardAvatar } from '@rerun/ui/chat'
import { useKitTranslations } from '@rerun/ui/locale'
import { Segmented, useClientValue } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { useState } from 'react'

import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ChevronDownIcon, Languages, LogOutIcon, MonitorIcon, MoonIcon, SettingsIcon, SunIcon } from '@/lib/icons'

import { SquareLogo } from '../SquareLogo'
import type { RailViewer } from './RailMenus'

const AUTOMATIC = 'auto'
const THEMES = [
    { value: 'system', icon: MonitorIcon },
    { value: 'light', icon: SunIcon },
    { value: 'dark', icon: MoonIcon },
] as const

// The person at the foot of the rail, with the theme and the language one press away.
export function AccountMenuFull({ viewer, startsOpen = false }: { viewer: RailViewer; startsOpen?: boolean }) {
    const t = useTranslations('organization.menus')
    const tSettings = useTranslations('auth.page.settings')
    const tKit = useKitTranslations()
    const { theme, setTheme } = useTheme()
    const chosenTheme = useClientValue(() => theme ?? 'system', 'system')
    const locale = useLocale()
    const [language, setLanguage] = useState<string>(locale)
    const name = viewer.name ?? viewer.email ?? ''
    return (
        <DropdownMenu modal={false} defaultOpen={startsOpen}>
            <DropdownMenuTrigger aria-label={name} data-lab="account" className="-ms-1 flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-start text-sm transition-colors duration-(--motion-fast) ease-standard hover:bg-accent data-[state=open]:bg-accent">
                <CardAvatar src={viewer.photo} name={name} className="size-6 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-64">
                <DropdownMenuLabel className="flex items-center gap-2.5 font-normal">
                    <CardAvatar src={viewer.photo} name={name} className="size-8 text-xs" />
                    <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{viewer.email}</span>
                    </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="flex h-9 items-center gap-2.5 ps-2 pe-1 text-sm">
                    <SunIcon className="size-4 text-muted-foreground" />
                    <span className="flex-1">{tKit('theme.label')}</span>
                    <Segmented variant="compact" label={tKit('theme.label')} options={THEMES.map(({ value, icon }) => ({ value: value as string, icon, label: tKit(`theme.options.${value}`) }))} value={chosenTheme} onChange={setTheme} />
                </div>
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger className={MENU_ROW}>
                        <Languages className={MENU_ICON} />
                        <span className="flex-1">{tSettings('language')}</span>
                        <span className="truncate text-xs text-muted-foreground">{isStableLocale(language) ? localeNativeName(language) : tSettings('automatic')}</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-h-80 w-48 overflow-y-auto">
                        <DropdownMenuRadioGroup value={language} onValueChange={setLanguage}>
                            <DropdownMenuRadioItem value={AUTOMATIC} className={MENU_ROW}>
                                {tSettings('automatic')}
                            </DropdownMenuRadioItem>
                            {stableLocales().map(item => (
                                <DropdownMenuRadioItem key={item} value={item} lang={item} className={MENU_ROW}>
                                    {localeNativeName(item)}
                                </DropdownMenuRadioItem>
                            ))}
                        </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuItem className={MENU_ROW}>
                    <SettingsIcon className={MENU_ICON} />
                    {t('accountSettings')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className={MENU_ROW}>
                    <SquareLogo name={t('app')} iconUrl={null} className="size-4 rounded-sm text-[8px]" />
                    {t('backToApp')}
                </DropdownMenuItem>
                <DropdownMenuItem className={MENU_ROW}>
                    <LogOutIcon className={MENU_ICON} />
                    {t('signOut')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
