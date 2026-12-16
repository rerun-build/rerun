'use client'

import { useRef, useState, type ClipboardEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ClipboardPasteIcon } from '@/lib/icons'

import { StepError } from './step-bits'

// A sign-in that ends on a code the person copies from the provider's page: Claude's, Google's.
export type CodeFlow = { phase: 'idle' | 'waiting' | 'checking' | 'connected'; error: string | null; submit: (text: string) => Promise<boolean> }

export type CodeInputCopy = { placeholder: string; checking: string; accepted: string; paste: string; pasteHint: string }

// A code pasted straight in goes out at once; one typed waits for Enter or a blur. `keepsPaste` names
// what a paste must leave in the field instead (a Claude token, checked before it goes). `lockedReason`
// holds the field while a code would have nowhere to go (no link open yet, or one that ran out).
export function CodeInput({ flow, copy, keepsPaste, lockedReason }: { flow: CodeFlow; copy: CodeInputCopy; keepsPaste?: (text: string) => boolean; lockedReason?: string }) {
    const [value, setValue] = useState('')
    const [pasteRefused, setPasteRefused] = useState(false)
    const field = useRef<HTMLInputElement>(null)
    const busy = flow.phase === 'checking'
    const linked = flow.phase === 'connected'
    const held = busy || linked || lockedReason !== undefined

    // Emptied whatever the answer: a refused code left in the field would go out again on the next blur.
    const submit = async (text: string) => {
        if (!text.trim()) return
        await flow.submit(text)
        setValue('')
    }

    const pasteIntoField = (event: ClipboardEvent<HTMLInputElement>) => {
        const text = event.clipboardData.getData('text').trim()
        if (!text || keepsPaste?.(text)) return
        event.preventDefault()
        void submit(text)
    }

    // The browser may ask for permission, or not offer the clipboard at all: the field is the way
    // back in.
    const pasteFromClipboard = async () => {
        const text = await navigator.clipboard?.readText?.().catch(() => '')
        setPasteRefused(!text?.trim())
        if (text?.trim()) return submit(text)
        field.current?.focus()
    }

    return (
        <div className="flex flex-col gap-1.5">
            <TooltipDisabledReason reason={lockedReason} className="flex w-full">
                <div className="flex w-full gap-2">
                    <div className="min-w-0 flex-1">
                        <Input ref={field} hideRequired type="password" value={value} onChange={event => setValue(event.target.value)} onPaste={pasteIntoField} onKeyDown={event => event.key === 'Enter' && void submit(value)} onBlur={() => void submit(value)} disabled={held} placeholder={busy ? copy.checking : linked ? copy.accepted : copy.placeholder} className="h-8 w-full font-mono text-xs" />
                    </div>
                    <Button type="button" variant={flow.phase === 'waiting' ? 'default' : 'outline'} onMouseDown={event => event.preventDefault()} onClick={pasteFromClipboard} disabled={held} className="gap-1.5">
                        <ClipboardPasteIcon />
                        {copy.paste}
                    </Button>
                </div>
            </TooltipDisabledReason>
            {pasteRefused && !flow.error && <p className="text-[11px] text-muted-foreground">{copy.pasteHint}</p>}
            <StepError error={flow.error} />
        </div>
    )
}
