// @vitest-environment happy-dom
import { TooltipProvider } from '@/components/ui/tooltip'
import messages from '@rerun/i18n/messages/en/auth.json'
import errors from '@rerun/i18n/messages/en/errors.json'
import { AuthApiError } from '@supabase/supabase-js'
import { NextIntlClientProvider } from 'next-intl'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@rerun/ui/steps', () => ({ StepTransition: ({ children }: { children: ReactNode }) => children }))

const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (message: string) => toastError(message), success: vi.fn() } }))

const { EmailCodeForm } = await import('./EmailCodeForm')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    toastError.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

const renderCodeStep = (verifyCode: (email: string, code: string) => Promise<void>, sendCode: () => Promise<void> = async () => {}) =>
    act(async () =>
        root.render(
            <NextIntlClientProvider locale="en" messages={{ auth: messages, errors }}>
                <TooltipProvider>
                    <EmailCodeForm initialSentTo="ada@example.com" sendCode={sendCode} verifyCode={verifyCode} />
                </TooltipProvider>
            </NextIntlClientProvider>
        )
    )

const codeInput = () => container.querySelector('input')!

const resendButton = () => [...container.querySelectorAll('button')].find(button => button.textContent === messages.email.code.resend)

const typeCode = (code: string) =>
    act(async () => {
        const input = codeInput()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, code)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })

const continueButton = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!

// Supabase spends a code on its first use, then refuses it.
function oneTimeCode(good: string) {
    let spent = false
    return vi.fn(async (_email: string, code: string) => {
        if (code !== good || spent) throw new Error('Token has expired or is invalid')
        spent = true
    })
}

describe('EmailCodeForm', () => {
    it('sends an accepted code once, even when Continue is clicked before the page changes', async () => {
        const verifyCode = oneTimeCode('123456')
        await renderCodeStep(verifyCode)
        await typeCode('123456')
        await act(async () => continueButton().click())

        expect(verifyCode).toHaveBeenCalledTimes(1)
        expect(container.textContent).not.toContain('This code is wrong or has expired.')
        expect(continueButton().disabled).toBe(true)
        expect(codeInput().disabled).toBe(true)
    })

    it('takes a code again once a new one is sent', async () => {
        await renderCodeStep(oneTimeCode('123456'))
        await typeCode('123456')
        await act(async () => resendButton()?.click())

        expect(codeInput().disabled).toBe(false)
        expect(codeInput().value).toBe('')
        expect(continueButton().disabled).toBe(false)
    })

    it('says a wrong code is wrong, and takes the next one', async () => {
        const verifyCode = oneTimeCode('123456')
        await renderCodeStep(verifyCode)
        await typeCode('654321')
        expect(container.textContent).toContain('This code is wrong or has expired.')

        await typeCode('')
        await typeCode('123456')
        expect(verifyCode).toHaveBeenCalledTimes(2)
        expect(verifyCode).toHaveBeenLastCalledWith('ada@example.com', '123456')
    })

    it.each(['hook_timeout', 'hook_timeout_after_retry'])('says the code could not be sent when Supabase gave up on it (%s)', async code => {
        await renderCodeStep(async () => {}, async () => {
            throw new AuthApiError('Failed to reach hook within maximum time of 5.000000 seconds', 422, code)
        })
        await act(async () => resendButton()?.click())

        expect(toastError).toHaveBeenCalledExactlyOnceWith(errors.sendCodeFailed)
    })
})
