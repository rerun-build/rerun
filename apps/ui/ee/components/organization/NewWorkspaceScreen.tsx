'use client'

import { isStableLocale } from '@rerun/i18n'
import { useLocale } from 'next-intl'

import { quoteOrganizationSeatsAction } from '@/ee/actions/organization-billing.actions'
import { createOrganizationWorkspaceAction } from '@/ee/actions/organization.actions'
import { runOrganizationSeatsChange } from '@/ee/lib/billing/plan-payment'

import { useCanAddPlace, useConsole, useWriteBlock } from './ConsoleProvider'
import { NewWorkspaceView, type NewWorkspace } from './NewWorkspaceView'
import type { PickableTemplate } from './TemplatePicker'
import { useConsoleChange } from './useConsoleChange'

export function NewWorkspaceScreen({ email, templates }: { email: string; templates: PickableTemplate[] }) {
    const locale = useLocale()
    const { brand, placesTaken, maxWorkspaces, reserveMicros, billingNotice, reload } = useConsole()
    const block = useWriteBlock()
    const canAddPlace = useCanAddPlace()
    const { submit } = useConsoleChange(reload)

    const create = ({ name, adminEmail, logo, starting, templateIds }: NewWorkspace) => {
        const form = new FormData()
        form.append('name', name)
        form.append('adminEmail', adminEmail)
        if (isStableLocale(locale)) form.append('locale', locale)
        if (logo) form.append('logoFile', logo)
        return submit(() => createOrganizationWorkspaceAction(form, starting ?? undefined, templateIds))
    }

    return (
        <NewWorkspaceView
            brand={brand}
            email={email}
            reserveMicros={reserveMicros}
            limitReached={placesTaken >= maxWorkspaces ? maxWorkspaces : null}
            trialing={billingNotice?.status === 'trialing'}
            addPlace={canAddPlace ? { seats: maxWorkspaces, floor: placesTaken, onQuote: quoteOrganizationSeatsAction, onChange: seats => submit(() => runOrganizationSeatsChange(seats)) } : null}
            block={block}
            templates={templates}
            onCreate={create}
        />
    )
}
