'use client'

import type { WorkspaceRegion } from '@rerun/cloud/engines'
import type { AiDataSettings, WhiteLabelStripeTier } from '@rerun/contracts'
import { isStableLocale } from '@rerun/i18n'
import { useLocale } from 'next-intl'
import { useEffect, useState } from 'react'

import { loadOrganizationBillingAction, quoteOrganizationSeatsAction } from '@/ee/actions/organization-billing.actions'
import { createOrganizationWorkspaceAction } from '@/ee/actions/organization.actions'
import { runOrganizationSeatsChange } from '@/ee/lib/billing/plan-payment'

import { useCanAddPlace, useConsole, useWriteBlock } from './ConsoleProvider'
import { NewWorkspaceView, type NewWorkspace } from './NewWorkspaceView'
import type { PickableTemplate } from './TemplatePicker'
import { useConsoleChange } from './useConsoleChange'

export function NewWorkspaceScreen({ email, templates, regions, aiData }: { email: string; templates: PickableTemplate[]; regions: WorkspaceRegion[]; aiData: AiDataSettings }) {
    const locale = useLocale()
    const { brand, placesTaken, maxWorkspaces, reserveMicros, billingNotice, reload } = useConsole()
    const block = useWriteBlock()
    const canAddPlace = useCanAddPlace()
    const { submit } = useConsoleChange(reload)
    const limitReached = placesTaken >= maxWorkspaces
    const price = usePriceTiers(canAddPlace && limitReached)

    const create = ({ name, adminEmail, logo, starting, templateIds, keepOff, region, aiRegion }: NewWorkspace) => {
        const form = new FormData()
        form.append('name', name)
        form.append('adminEmail', adminEmail)
        if (isStableLocale(locale)) form.append('locale', locale)
        if (logo) form.append('logoFile', logo)
        if (region) form.append('region', region)
        // Only a route other than the organization's: otherwise the workspace follows its default.
        if (aiRegion !== aiData.region) form.append('aiData', JSON.stringify({ ...aiData, region: aiRegion }))
        return submit(() => createOrganizationWorkspaceAction(form, starting ?? undefined, templateIds, keepOff))
    }

    return (
        <NewWorkspaceView
            brand={brand}
            email={email}
            reserveMicros={reserveMicros}
            limitReached={limitReached ? maxWorkspaces : null}
            trialing={billingNotice?.status === 'trialing'}
            addPlace={canAddPlace && price.settled ? { seats: maxWorkspaces, floor: placesTaken, tiers: price.tiers, onQuote: quoteOrganizationSeatsAction, onChange: seats => submit(() => runOrganizationSeatsChange(seats)) } : null}
            block={block}
            templates={templates}
            regions={regions}
            aiData={aiData}
            onCreate={create}
        />
    )
}

// The grid of the price the organization subscribed on, read only once one more place is offered.
// Settled once the read answered: without the grid, one more place is still offered, priced by its quote.
function usePriceTiers(needed: boolean): { tiers: WhiteLabelStripeTier[] | null; settled: boolean } {
    const [price, setPrice] = useState<{ tiers: WhiteLabelStripeTier[] | null; settled: boolean }>({ tiers: null, settled: false })
    useEffect(() => {
        if (!needed || price.settled) return
        let left = false
        void loadOrganizationBillingAction().then(result => {
            if (left) return
            if (!result.ok) console.error('[organizations] could not read the price of the organization', result)
            setPrice({ tiers: result.ok && result.billing.mode === 'stripe' ? result.billing.priceTiers : null, settled: true })
        })
        return () => {
            left = true
        }
    }, [needed, price.settled])
    return price
}
