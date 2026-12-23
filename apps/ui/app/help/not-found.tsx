import { getTranslations } from 'next-intl/server'
import Link from 'next/link'

import { HostNotice } from '@/components/brand/HostNotice'
import { Button } from '@/components/ui/button'
import { routes } from '@/lib/routes'

// An article the help center does not have (moved, or not shown to this organization's clients).
export default async function HelpNotFound() {
    const t = await getTranslations('publicPages.helpCenter')
    return (
        <HostNotice title={t('notFound')}>
            <Button asChild>
                <Link href={routes.helpCenter}>{t('title')}</Link>
            </Button>
        </HostNotice>
    )
}
