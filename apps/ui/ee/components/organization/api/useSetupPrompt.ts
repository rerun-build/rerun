'use client'

import { ORGANIZATION_API_KEY_PREFIX } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'

import { useErrorText } from '@/hooks/useErrorText'
import { claudeMcpAddCommand, mcpClientSnippets } from '@/lib/mcp/connect'
import { docsUrl } from '@/lib/site'
import { writeClipboard } from '@/lib/use-copy'

import type { ConsoleResult } from '../types'
import { useShownKey, type CreatedKey } from './useShownKey'

type AgentSetupConnection = {
    brandName: string
    mcpUrl: string
    restUrl: string
    serverName: string
    // Creates the write key the prompt carries, on the first copy only.
    onCreateKey: () => Promise<ConsoleResult<CreatedKey>>
    // The keys still in use, where the page lists them.
    keys?: readonly { id: string }[]
    // Why the person may not create that key (only an owner may).
    blockReason?: string
}

const MASKED_KEY = `${ORGANIZATION_API_KEY_PREFIX}••••••••`

export function useSetupPrompt({ brandName, mcpUrl, restUrl, serverName, onCreateKey, keys }: AgentSetupConnection) {
    const t = useTranslations('organization.agentSetup')
    const errorText = useErrorText()
    const [key, setKey] = useShownKey(keys)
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

    // Says whether the prompt was copied.
    const copy = async (): Promise<boolean> => {
        if (inFlight.current) return false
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
                  setKey(result)
                  return result.key
              })
        try {
            await writeClipboard(ready.then(promptFor))
            setCopied(true)
            return true
        } catch {
            setError(refusal ? errorText(refusal) : t('copyFailed'))
            return false
        } finally {
            inFlight.current = false
            setCopying(false)
        }
    }

    return { shown: promptFor(key ?? MASKED_KEY), copy, copying, copied, error }
}
