'use client'

import { CopyBlock } from '@/components/dialogs/CopyBlock'
import { CopyLine } from '@/components/dialogs/CopyLine'
import { McpClientPicker } from '@/components/dialogs/McpClientPicker'
import { DocsLink } from '@/components/ui/docs-link'
import { Field } from '@/components/ui/field'
import { useBrand } from '@/components/brand/BrandProvider'
import { KEY_PLACEHOLDER, mcpClientDocs, mcpClientSnippets, mcpServerName, type McpClientId, type McpSnippet } from '@/lib/mcp/connect'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

// What to paste for the client at hand. Without a key it falls back to the placeholder, so the
// panel is readable before anyone has created one.
export function McpSnippets({ mcpUrl, apiKey = KEY_PLACEHOLDER }: { mcpUrl: string; apiKey?: string }) {
    const t = useTranslations('dialogs.copy')
    const tConnect = useTranslations('dialogs.mcpConnect')
    const [client, setClient] = useState<McpClientId>('claude-code')
    const serverName = mcpServerName(useBrand())
    const labelOf = (snippet: McpSnippet) => (typeof snippet.label === 'string' ? tConnect(`labels.${snippet.label}`) : snippet.label.file)

    return (
        <div className="min-w-0 rounded-xl bg-muted/50">
            <div className="px-3 pt-3">
                <McpClientPicker value={client} onChange={setClient} />
            </div>

            <div className="space-y-2.5 p-3">
                {mcpClientSnippets(client, mcpUrl, apiKey, serverName).map(snippet => {
                    const label = labelOf(snippet)
                    return (
                        <Field key={label} label={label} helperText={snippet.hint && tConnect(`hints.${snippet.hint}`)}>
                            {snippet.block ? <CopyBlock value={snippet.value} label={t('snippet', { label })} /> : <CopyLine value={snippet.value} label={t('snippet', { label })} />}
                        </Field>
                    )
                })}

                <DocsLink path={mcpClientDocs(client)}>{t('fullGuide')}</DocsLink>
            </div>
        </div>
    )
}
