'use client'

import { track } from '@rerun/analytics/client'
import { isWhiteLabel } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'

import { dismissPhonePromptAction, sendPhoneChangeCodeAction, verifyPhoneChangeCodeAction } from '@/app/api/_actions/phone.actions'
import { PhoneCodeForm, type PhoneCodeRequest } from '@/components/auth/PhoneCodeForm'
import { sendPhoneCode } from '@/components/auth/phone-send'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { useErrorText } from '@/hooks/useErrorText'
import { useFirstCoworker } from '@/hooks/useFirstCoworker'
import { shouldAskForPhone } from '@/lib/phone/prompt'
import { useBrand } from '@/components/brand/BrandProvider'
import { Smartphone } from '@/lib/icons'
import { useSession } from '@/supabase/session/SessionProvider'

// Long enough for the first coworker to land on the board before the dialog asks anything.
const PROMPT_DELAY_MS = 2500

/**
 * Asks a trial owner for their number once, with a code, right after their first coworker exists:
 * it is the only way the trial WhatsApp messages reach them. "Later" (or closing) keeps it from
 * asking again; the getting-started list still offers it.
 */
export function PhoneVerifyPrompt({ blocked }: { blocked: boolean }) {
    const t = useTranslations('dialogs.phonePrompt')
    const errorText = useErrorText()
    const { workspace, phoneStatus, phoneNumber, phonePromptDismissed, refreshPhoneStatus } = useSession()
    const whiteLabel = isWhiteLabel(useBrand())
    const firstCoworker = useFirstCoworker(workspace?.id)
    const [open, setOpen] = useState(false)

    const eligible = shouldAskForPhone({
        blocked,
        whiteLabel,
        firstCoworker,
        subscriptionStatus: workspace?.subscription_status,
        onboarded: !!workspace?.onboarded_at,
        phoneStatus,
        dismissed: phonePromptDismissed,
    })

    useEffect(() => {
        if (!eligible) return
        const timer = setTimeout(() => setOpen(true), PROMPT_DELAY_MS)
        return () => clearTimeout(timer)
    }, [eligible])

    const visible = open && phoneStatus !== 'verified' && !phonePromptDismissed

    const viewed = useRef(false)
    useEffect(() => {
        if (!visible || viewed.current) return
        viewed.current = true
        track('phone_prompt_viewed', {})
    }, [visible])

    const later = () => {
        setOpen(false)
        track('phone_prompt_dismissed', {})
        void dismissPhonePromptAction().then(() => refreshPhoneStatus())
    }

    const sendCode = (request: PhoneCodeRequest) => sendPhoneCode('prompt', request, () => sendPhoneChangeCodeAction({ ...request, context: 'prompt' }))
    const verifyCode = async (code: string, request: PhoneCodeRequest) => {
        const result = await verifyPhoneChangeCodeAction({ ...request, code })
        if (!result.ok) throw new Error(errorText(result))
        track('phone_verification_completed', { channel: request.channel, context: 'prompt' })
        setOpen(false)
        await refreshPhoneStatus()
    }

    return (
        <Dialog open={visible} onOpenChange={next => !next && later()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeaderBar icon={Smartphone} title={t('title')} description={t('description')} />
                <PhoneCodeForm persistKey="phone-prompt" initialPhone={phoneNumber ?? undefined} sendCode={sendCode} verifyCode={verifyCode} />
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={later}>
                        {t('later')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
