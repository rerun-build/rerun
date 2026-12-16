'use client'

import type { Brand } from '@rerun/contracts'
import { AgentBuddy } from '@rerun/ui/iso-grid'

import { ChevronLeftIcon } from '@/lib/icons'

import { PreviewConversation, PreviewPortraits } from './AppPreview'

// The phone's own top line, above the app: the island of the frame sits in its middle.
function StatusBar() {
    return (
        <div aria-hidden className="flex h-12 shrink-0 items-end justify-between px-7 pb-1.5 text-[15px] font-semibold tabular-nums">
            <span>9:41</span>
            <span className="flex items-end gap-1.5">
                <span className="flex items-end gap-[2px]">
                    {[5, 7, 9, 11].map(height => (
                        <span key={height} className="w-[3px] rounded-[1px] bg-foreground" style={{ height }} />
                    ))}
                </span>
                <span className="relative h-[11px] w-[22px] rounded-[3px] border border-foreground/40 p-[1.5px]">
                    <span className="block h-full w-4/5 rounded-[1.5px] bg-foreground" />
                </span>
            </span>
        </div>
    )
}

// The app on a phone, as the agency's clients get it from the stores: a conversation with a coworker.
export function PhonePreview({ brand, coworkerImageUrls }: { brand: Brand; coworkerImageUrls: string[] }) {
    return (
        <PreviewPortraits brand={brand} coworkerImageUrls={coworkerImageUrls}>
            <main className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
                <StatusBar />
                <Chat />
            </main>
        </PreviewPortraits>
    )
}

function Chat() {
    return (
        <>
            <header className="flex shrink-0 items-center gap-2 px-4 pt-2 pb-1">
                <span className="flex size-10 items-center justify-center rounded-full bg-card shadow-sm ring-1 ring-border">
                    <ChevronLeftIcon className="size-5" />
                </span>
                <span className="mx-auto flex items-center gap-2 rounded-full bg-card py-1.5 ps-2 pe-4 text-sm font-medium shadow-sm ring-1 ring-border">
                    <AgentBuddy agentId="lab-nova" mood="idle" size={24} facing="right" />
                    Nova
                </span>
                <span className="size-10" />
            </header>
            <PreviewConversation />
        </>
    )
}
