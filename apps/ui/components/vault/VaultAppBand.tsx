'use client'

import type { McpToolSummary } from '@rerun/contracts'
import { Marquee, MOTION } from '@rerun/ui/motion'
import { AppCoin, type CatalogEntry } from '@rerun/ui/new-agent'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { ShaderBand } from '@/components/ui/shader-band'
import { EyeIcon, PencilIcon } from '@/lib/icons'

// `tools`: what the last test listed, null when no test listed them (never run, or an older engine):
// the band then only says how many there are. `icon`: the mark of an app the catalog has no logo for.
type Props = { app: CatalogEntry; icon: ReactNode; colors: string[]; toolCount: number; tools: McpToolSummary[] | null }

// A row of chips goes round without a hole, however few tools the connection has, and at the pace of
// the design, however many: a row takes a fixed time to go round, so more chips would go by faster.
// The count above says how many tools there are in all.
const CHIPS_PER_ROW = 8
export const MAX_CHIPS_PER_ROW = 12

const filled = (row: McpToolSummary[]) => Array.from({ length: Math.max(CHIPS_PER_ROW, row.length) }, (_, at) => row[at % row.length])

export function toolRows(tools: McpToolSummary[]): McpToolSummary[][] {
    const shown = tools.slice(0, MAX_CHIPS_PER_ROW * 2)
    const half = Math.ceil(shown.length / 2)
    return [shown.slice(0, half), shown.slice(half)].filter(row => row.length > 0)
}

// The head of an app's page, on the grain of its colours: what the connection lets a coworker do, how
// much of it changes things, and each tool going by in two rows, an eye for those that read, a pencil
// for those that change.
export function VaultAppBand({ app, icon, colors, toolCount, tools }: Props) {
    const t = useTranslations('vault')
    const changes = tools?.filter(tool => !tool.reads).length ?? 0
    const rows = tools ? toolRows(tools) : []
    const chip = (tool: McpToolSummary, index: number) => (
        <span key={`${tool.name}-${index}`} className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/35 px-3 py-1.5 text-sm backdrop-blur-md">
            {tool.reads ? <EyeIcon className="size-3 text-white/60" /> : <PencilIcon className="size-3 text-white/80" />}
            {tool.title ?? toolLabel(tool.name, app.slug)}
        </span>
    )
    return (
        <div className="relative isolate overflow-hidden rounded-2xl text-white">
            <ShaderBand colors={colors} fade={false} className="-z-10" />
            <div className="flex flex-col gap-4 py-5 @lg:py-7">
                <motion.div {...MOTION.rise} className="flex items-center gap-3 px-4 @lg:px-8">
                    {app.icon && /^https?:\/\//i.test(app.icon) ? <AppCoin app={app} size={44} /> : <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-black/35 backdrop-blur-md">{icon}</span>}
                    <div>
                        <p className="text-2xl font-semibold tracking-tight">{t('apps.toolCount', { count: toolCount })}</p>
                        {tools && <p className="text-sm text-white/80">{t('apps.toolsChange', { count: changes })}</p>}
                    </div>
                </motion.div>
                {rows.length > 0 && (
                    <motion.div {...MOTION.fade} className="flex flex-col gap-2">
                        {rows.map((row, at) => (
                            <Marquee key={at} reverse={at % 2 === 1} speed={at % 2 === 1 ? 'slow' : 'base'}>
                                {filled(row).map(chip)}
                            </Marquee>
                        ))}
                    </motion.div>
                )}
            </div>
        </div>
    )
}

// A tool as a person reads it: `linear_search_issues`, `GMAIL_SEND_EMAIL` or `createPaymentLink` become
// "Search issues", "Send email", "Create payment link". The app's own name in front of it goes.
export function toolLabel(name: string, appSlug: string): string {
    const words = name
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .split(/[\s_\-.]+/)
        .filter(Boolean)
        .map(word => word.toLowerCase())
    const app = appSlug.toLowerCase().split('-').filter(Boolean)
    const rest = app.length > 0 && words.slice(0, app.length).join(' ') === app.join(' ') && words.length > app.length ? words.slice(app.length) : words
    const sentence = rest.join(' ')
    return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}
