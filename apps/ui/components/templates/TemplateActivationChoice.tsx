'use client'

import type { TemplateKeepOff } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { CalendarClock, WebhookIcon } from '@/lib/icons'

// Whether an install switches on its routines and webhooks once the setup ends, for whoever installs
// beside a system still running: the library's install and the agency console ask it the same way. On
// by default, as installs always were; a kind the template does not carry is not offered.
export function TemplateActivationChoice({
    value,
    onChange,
    routines = true,
    webhooks = true,
    className,
}: {
    value: TemplateKeepOff
    onChange: (value: TemplateKeepOff) => void
    routines?: boolean
    webhooks?: boolean
    className?: string
}) {
    const t = useTranslations('templates.activate')
    if (!routines && !webhooks) return null
    return (
        <PanelList className={className}>
            {routines && <PanelToggle icon={CalendarClock} title={t('routines')} checked={value.keepRoutinesOff !== true} onCheckedChange={on => onChange({ ...value, keepRoutinesOff: !on })} />}
            {webhooks && <PanelToggle icon={WebhookIcon} title={t('webhooks')} checked={value.keepWebhooksOff !== true} onCheckedChange={on => onChange({ ...value, keepWebhooksOff: !on })} />}
        </PanelList>
    )
}
