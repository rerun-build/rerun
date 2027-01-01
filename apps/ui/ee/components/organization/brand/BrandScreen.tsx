'use client'

import { track } from '@rerun/analytics/client'
import { brandPalette } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { setOrganizationPasswordSignInAction } from '@/ee/actions/organization-password.actions'
import { loadOrganizationBrandAction, updateOrganizationBrandAction } from '@/ee/actions/organization.actions'
import { CONSOLE_GETTING_STARTED } from '@/ee/lib/organizations/console-routes'
import type { OrganizationBrandSettings } from '@/ee/services/organization-settings.service'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { BrandView } from './BrandView'
import { formOf, hostImages, hostPictures } from './host-pictures'
import { colorFate } from './logo-colors'
import type { SaveBrand } from './useBrandDraft'

function colorStatusOf(color: string) {
    const { guarded } = brandPalette(color)
    if (guarded) return `guarded_${guarded}` as const
    const { kind } = colorFate(color, 'light')
    return kind === 'none' ? 'no_color' : kind === 'adjusted' ? 'adjusted' : 'ok'
}

export function BrandScreen({ initial }: { initial: OrganizationBrandSettings }) {
    const router = useRouter()
    const { brand, setup, reload: reloadConsole } = useConsole()
    const block = useWriteBlock('owner')
    const { data, reload } = useConsoleData(initial, loadOrganizationBrandAction)
    const { submit, change } = useConsoleChange(reload)
    const { passwordSignIn, ...settings } = data
    const t = useTranslations('organization.brand')
    // What the switch shows while its change is under way.
    const [passwordShown, setPasswordShown] = useState<boolean | null>(null)
    const [confirmingOff, setConfirmingOff] = useState(false)

    const hadIcon = !!initial.iconUrl
    useEffect(() => track('brand_page_viewed', { has_icon: hadIcon }), [hadIcon])

    const setPasswordSignIn = async (on: boolean) => {
        setPasswordShown(on)
        await change(() => setOrganizationPasswordSignInAction(on))
        setPasswordShown(null)
    }

    const save: SaveBrand = async (fields, icon, images, pictures, changed) => {
        const result = await submit(async () => {
            const hosted = images && (await hostImages(images))
            if (hosted && !hosted.ok) return hosted
            const hostedPictures = pictures && (await hostPictures(pictures))
            if (hostedPictures && !hostedPictures.ok) return hostedPictures
            return updateOrganizationBrandAction(formOf(fields, icon, hosted, hostedPictures && hostedPictures.hosted))
        })
        if (!result.ok) {
            track('brand_save_failed', { error: 'failed' })
            return result
        }
        const hasIcon = icon ? icon !== 'removed' : !!data.iconUrl
        track('brand_saved', { fields_changed: changed, has_icon: hasIcon, color_hex: fields.color || null, color_status: colorStatusOf(fields.color) })
        toast.success(t(hasIcon ? 'saved' : 'savedNoLogo'))
        // The console wears the brand too.
        router.refresh()
        // Its step of Getting started is done: back to the next one.
        if (setup && !setup.brand && hasIcon) {
            await reloadConsole()
            router.push(CONSOLE_GETTING_STARTED)
        }
        return result
    }

    return (
        <>
            <BrandView {...settings} brand={brand} block={block} passwordSignIn={{ on: passwordShown ?? passwordSignIn, onChange: on => (on ? void setPasswordSignIn(true) : setConfirmingOff(true)) }} onSave={save} />
            <ConfirmDialog
                open={confirmingOff}
                onOpenChange={setConfirmingOff}
                title={t('signIn.password.off.title')}
                description={t('signIn.password.off.description')}
                confirmLabel={t('signIn.password.off.confirm')}
                onConfirm={() => {
                    setConfirmingOff(false)
                    void setPasswordSignIn(false)
                }}
            />
        </>
    )
}
