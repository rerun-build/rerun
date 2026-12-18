'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'

const CODE_LENGTH = 6

// The code sends itself at its sixth digit, and people still press Enter or click Open: a second post
// cancels the first navigation, and the cookie it brought with it (RER-1416). A page restored from the
// back-forward cache may send again.
function useSubmitOnce(ref: RefObject<HTMLDivElement | null>) {
    useEffect(() => {
        const form = ref.current?.closest('form')
        if (!form) return
        let sent = false
        const onSubmit = (event: SubmitEvent) => {
            if (sent) event.preventDefault()
            sent = true
        }
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted) sent = false
        }
        form.addEventListener('submit', onSubmit)
        window.addEventListener('pageshow', onPageShow)
        return () => {
            form.removeEventListener('submit', onSubmit)
            window.removeEventListener('pageshow', onPageShow)
        }
    }, [ref])
}

// A native form field: the gate works without a script, and with one the code sends itself once its
// sixth digit is typed.
export function GateCodeField({ invalid }: { invalid?: boolean }) {
    const t = useTranslations('published.gate')
    const [value, setValue] = useState('')
    const ref = useRef<HTMLDivElement>(null)
    useSubmitOnce(ref)
    return (
        <div ref={ref} className="flex justify-center">
            <InputOTP
                name="code"
                maxLength={CODE_LENGTH}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={value}
                onChange={setValue}
                onComplete={() => ref.current?.closest('form')?.requestSubmit()}
                aria-invalid={invalid || undefined}
                aria-label={t('code')}
            >
                <InputOTPGroup>
                    {Array.from({ length: CODE_LENGTH }, (_, index) => (
                        <InputOTPSlot key={index} index={index} aria-invalid={invalid || undefined} />
                    ))}
                </InputOTPGroup>
            </InputOTP>
        </div>
    )
}
