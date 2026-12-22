'use client'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useTranslations } from 'next-intl'

// On a phone the invitation opens in the app first, where it is accepted once signed in; the browser
// stays a choice. `onContinue` takes over the browser's link, to go there itself once ready.
export function InviteAppCard({ title, message, appUrl, continueHref, onContinue }: { title: string; message?: string; appUrl: string; continueHref: string; onContinue?: () => void }) {
    const t = useTranslations('auth.invite.phone')
    return (
        <Card className="space-y-4 p-8">
            <div className="space-y-2">
                <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
                {message && <p className="text-sm text-muted-foreground">{message}</p>}
            </div>
            <div className="flex flex-col gap-2">
                <Button className="w-full" asChild>
                    <a href={appUrl}>{t('openApp')}</a>
                </Button>
                <Button className="w-full" variant="ghost" asChild>
                    <a
                        href={continueHref}
                        onClick={
                            onContinue &&
                            (event => {
                                event.preventDefault()
                                onContinue()
                            })
                        }
                    >
                        {t('continueInBrowser')}
                    </a>
                </Button>
            </div>
        </Card>
    )
}
