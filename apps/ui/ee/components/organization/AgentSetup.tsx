'use client'

import { ORGANIZATION_API_KEY_PREFIX } from '@rerun/contracts'
import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'

import { CopyBlock } from '@/components/dialogs/CopyBlock'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { ChevronDownIcon, CopyIcon } from '@/lib/icons'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { claudeMcpAddCommand, mcpClientSnippets } from '@/lib/mcp/connect'
import { docsUrl } from '@/lib/site'
import { cn } from '@/lib/utils'

import type { ConsoleResult } from './types'

export type AgentSetupConnection = {
    brandName: string
    mcpUrl: string
    restUrl: string
    serverName: string
    // Creates the write key the prompt carries, on the first copy only.
    onCreateKey: () => Promise<ConsoleResult<{ key: string }>>
    // Why the person may not create that key (only an owner may).
    blockReason?: string
}

const MASKED_KEY = `${ORGANIZATION_API_KEY_PREFIX}••••••••`
const AGENT_MARKS = ['claude', 'openai', 'cursor'] as const

// The clipboard is written with a promise: Safari drops a copy made after an await, the key being
// created on the first click.
function writeWhenReady(text: Promise<string>) {
    return navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(value => new Blob([value], { type: 'text/plain' })) })])
}

function useSetupPrompt({ brandName, mcpUrl, restUrl, serverName, onCreateKey }: AgentSetupConnection) {
    const t = useTranslations('organization.agentSetup')
    const errorText = useErrorText()
    const [key, setKey] = useState<string | null>(null)
    const [copying, setCopying] = useState(false)
    const inFlight = useRef(false)
    const [copied, setCopied] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const promptFor = (value: string) =>
        t('prompt', {
            name: brandName,
            mcpUrl,
            restUrl,
            key: value,
            command: claudeMcpAddCommand(mcpUrl, value, serverName),
            codex: mcpClientSnippets('chatgpt', mcpUrl, value, serverName)
                .map(snippet => snippet.value)
                .join(' && '),
            docs: docsUrl('/api/organization/mcp'),
        })

    const copy = async () => {
        if (inFlight.current) return
        inFlight.current = true
        setCopying(true)
        setError(null)
        // A browser rejects the write with its own error when the promise inside it fails: the refusal is kept aside.
        let refusal: Extract<ConsoleResult, { ok: false }> | null = null
        const ready = key
            ? Promise.resolve(key)
            : onCreateKey().then(result => {
                  if (!result.ok) {
                      refusal = result
                      throw new Error('The key was refused')
                  }
                  setKey(result.key)
                  return result.key
              })
        try {
            await writeWhenReady(ready.then(promptFor))
            setCopied(true)
        } catch {
            setError(refusal ? errorText(refusal) : t('copyFailed'))
        } finally {
            inFlight.current = false
            setCopying(false)
        }
    }

    return { shown: promptFor(key ?? MASKED_KEY), copy, copying, copied, error }
}

function AgentMarks({ className }: { className?: string }) {
    return (
        <span aria-hidden className={cn('flex shrink-0 items-center -space-x-1', className)}>
            {AGENT_MARKS.map(mark => (
                <span key={mark} className="flex size-6 items-center justify-center rounded-full border border-border bg-background">
                    <ProviderIcon provider={mark} className="size-3.5" />
                </span>
            ))}
        </span>
    )
}

function CopyPromptButton({ setup, blockReason, className }: { setup: ReturnType<typeof useSetupPrompt>; blockReason?: string; className?: string }) {
    const t = useTranslations('organization.agentSetup')
    return (
        <TooltipDisabledReason reason={blockReason} className={className}>
            <Button size="sm" loading={setup.copying} disabled={!!blockReason} onClick={setup.copy} className={blockReason ? 'w-full' : className}>
                {setup.copied ? <GlassStatus size="xs" animated /> : <CopyIcon />}
                {setup.copied ? t('copied') : t('copy')}
            </Button>
        </TooltipDisabledReason>
    )
}

function PromptToggle({ setup }: { setup: ReturnType<typeof useSetupPrompt> }) {
    const t = useTranslations('organization.agentSetup')
    const [open, setOpen] = useState(false)
    return (
        <Collapsible open={open} onOpenChange={setOpen} className="min-w-0">
            <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="text-muted-foreground">
                    {open ? t('hide') : t('show')}
                    <ChevronDownIcon className={cn('transition-transform', open && 'rotate-180')} />
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3">
                <CopyBlock value={setup.shown} label={t('copy')} wrap onCopy={{ copy: () => void setup.copy(), copied: setup.copied }} />
            </CollapsibleContent>
        </Collapsible>
    )
}

// Above the steps, which stay as they are: the agent is offered, never imposed.
export function AgentSetupCard({ connection }: { connection: AgentSetupConnection }) {
    const t = useTranslations('organization.agentSetup')
    const setup = useSetupPrompt(connection)
    return (
        <div className="min-w-0 rounded-xl border border-border bg-muted/20 p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
                <AgentMarks />
                <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm font-medium">{t('title')}</p>
                    <p className="text-xs text-muted-foreground">{t('description')}</p>
                </div>
                <CopyPromptButton setup={setup} blockReason={connection.blockReason} className="max-sm:w-full" />
            </div>
            {setup.error && <p className="mt-2 text-xs text-destructive">{setup.error}</p>}
            <div className="mt-1 -ms-2">
                <PromptToggle setup={setup} />
            </div>
        </div>
    )
}
