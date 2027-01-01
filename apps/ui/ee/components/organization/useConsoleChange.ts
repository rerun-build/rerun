'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { useErrorText, type Refusal } from '@/hooks/useErrorText'

import { attempt, isStale } from './attempt'
import type { ConsoleResult } from './types'
import { markConsoleChanged } from './useConsoleData'

type Refused = { ok: false } & Refusal

// What every change of the console goes through. The page reads again whatever the answer: a refusal
// often means it changed elsewhere.
export function useConsoleChange<Name extends string = never>(reload: () => Promise<unknown>) {
    const router = useRouter()
    const errorText = useErrorText()
    const running = useRef(false)
    const [pending, setPending] = useState<Name | null>(null)

    // A change that leaves the page stays pending for good. Back from where it led, the browser may
    // give the page as it was left: nothing is under way any more.
    useEffect(() => {
        const comeBack = (event: PageTransitionEvent) => {
            if (!event.persisted) return
            running.current = false
            setPending(null)
        }
        window.addEventListener('pageshow', comeBack)
        return () => window.removeEventListener('pageshow', comeBack)
    }, [])

    // For a dialog, which waits for the answer and shows the refusal itself.
    async function submit<Result extends ConsoleResult>(action: () => Promise<Result>, undo?: () => void): Promise<Result | Refused> {
        const result = await attempt(action)
        if (result.ok) markConsoleChanged()
        else {
            undo?.()
            if (isStale(result)) router.refresh()
        }
        await reload()
        return result
    }

    // `undo` takes back what the page showed ahead of the answer.
    async function change(action: () => Promise<ConsoleResult>, undo?: () => void): Promise<ConsoleResult> {
        const result = await submit(action, undo)
        if (!result.ok) toast.error(errorText(result))
        return result
    }

    // One at a time: a second click while one is under way does nothing. Left pending once it went
    // through for a change that leaves the page.
    // `refused` answers true for a refusal the page says in its own place.
    async function run(name: Name, action: () => Promise<ConsoleResult>, { leave, done, refused }: { leave?: () => void; done?: () => void; refused?: (refusal: Refused) => boolean } = {}): Promise<void> {
        if (running.current) return
        running.current = true
        setPending(name)
        const result = await attempt(action)
        if (result.ok && leave) {
            markConsoleChanged()
            return leave()
        }
        const answer = await submit(async () => result)
        if (answer.ok) done?.()
        else if (!refused?.(answer)) toast.error(errorText(answer))
        running.current = false
        setPending(null)
    }

    // Another page takes over, Stripe's: its button stays busy until this one is gone.
    async function leaveFor(name: Name, send: () => Promise<ConsoleResult<{ url: string }>>): Promise<void> {
        let url = ''
        const ask = async () => {
            const result = await send()
            if (result.ok) url = result.url
            return result
        }
        await run(name, ask, { leave: () => window.location.assign(url) })
    }

    return { pending, run, leaveFor, submit, change }
}
