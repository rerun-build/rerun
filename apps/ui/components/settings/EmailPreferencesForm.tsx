'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { updateNotificationPrefsAction, updateNotificationPrefsByTokenAction } from '@/app/api/_actions/notifications.actions'
import { RerunOnly } from '@/components/brand/RerunOnly'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { EMAIL_CATEGORIES, type EmailCategory, type EmailPrefs, type NotificationPrefsPatch } from '@/lib/notifications/prefs'
import { GlassStatus } from '@rerun/ui/primitives'
import { CreditCard, Loader2, MailIcon, Package, type LucideIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

const CATEGORY_ICONS: Record<EmailCategory, LucideIcon> = {
    billing: CreditCard,
    product: Package,
}

type SaveState = 'idle' | 'saving' | 'saved'

export function EmailPreferencesForm({ initialPrefs, token }: { initialPrefs: EmailPrefs; token?: string }) {
    const t = useTranslations('notifications.emailPreferences')
    const tCategories = useTranslations('notifications.settings.accountEmails')
    const errorText = useErrorText()
    const form = useForm<EmailPrefs>({ defaultValues: initialPrefs })
    const prefs = form.watch()
    const [saveState, setSaveState] = useState<SaveState>('idle')
    const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

    const persist = async (patch: NotificationPrefsPatch) => {
        setSaveState('saving')
        const res = token ? await updateNotificationPrefsByTokenAction(token, patch) : await updateNotificationPrefsAction(patch)
        if (res.ok) {
            setSaveState('saved')
            clearTimeout(savedTimer.current)
            savedTimer.current = setTimeout(() => setSaveState('idle'), 2000)
        } else {
            setSaveState('idle')
            toast.error(t('saveFailed'), { description: errorText(res) })
        }
    }

    const toggleRunEmails = (value: boolean) => {
        form.setValue('email', value)
        void persist({ email: value })
    }

    const toggleCategory = (category: EmailCategory, value: boolean) => {
        form.setValue(`categories.${category}`, value)
        void persist({ categories: { [category]: value } })
    }

    return (
        <div className="flex flex-col gap-6">
            <PanelSection label={t('coworkerTitle')}>
                <PanelList>
                    <PanelToggle icon={MailIcon} title={t('email.label')} description={t('email.description')} checked={prefs.email} onCheckedChange={toggleRunEmails} />
                </PanelList>
            </PanelSection>

            <RerunOnly>
                <PanelSection label={tCategories('title')}>
                    <PanelList>
                        {EMAIL_CATEGORIES.map(category => (
                            <PanelToggle key={category} icon={CATEGORY_ICONS[category]} title={tCategories(`${category}.label`)} description={tCategories(`${category}.description`)} checked={prefs.categories[category]} onCheckedChange={v => toggleCategory(category, v)} />
                        ))}
                    </PanelList>
                </PanelSection>
            </RerunOnly>

            <div className="flex h-5 items-center gap-1.5 text-xs text-muted-foreground">
                {saveState === 'saving' && (
                    <>
                        <Loader2 className="size-3.5 animate-spin" />
                        <span>{t('saving')}</span>
                    </>
                )}
                {saveState === 'saved' && (
                    <>
                        <GlassStatus animated />
                        <span>{t('saved')}</span>
                    </>
                )}
            </div>
        </div>
    )
}
