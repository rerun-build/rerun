'use client'

import type { OrganizationCoworkerImage } from '@rerun/contracts'
import { CoworkerPortrait, useCoworkerPortraits } from '@rerun/ui/inbox'
import { AgentBuddy, FrontBuddy, type BuddyMood } from '@rerun/ui/iso-grid'
import { cssBezier, EASE } from '@rerun/ui/motion'
import { ScrollFade } from '@rerun/ui/primitives'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type ComponentProps, type CSSProperties } from 'react'

import { listCoworkerImagesAction } from '@/app/api/_actions/coworker-image.actions'
import { CoworkerImagePicker } from '@/components/agent/CoworkerImagePicker'
import { CoworkerLookPicker, type CoworkerLookTab } from '@/components/agent/CoworkerLookPicker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { IsoAgent } from '@/lib/board/types'
import { PaintbrushIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'

const SIZE = 116
const LIFT = 'translateY(-12px)'
const TURN_MS = 240
const EASE_IN = 'cubic-bezier(0.5, 0, 0.75, 0)'
const SETTLE = cssBezier(EASE.standard)

type StandingBuddyProps = {
    agentId: string
    mood: BuddyMood
    // Hovered or focused: it stands up and loses its paint, a figurine waiting for its colours.
    active: boolean
    // The editor is open: it stays up, back in colour to show each choice on it.
    editing: boolean
    // Its material or its sticker is being chosen: it turns to its board pose, where both show.
    showsBoard: boolean
}

// It faces you as it does in the list, its chat and its updates. Choosing what only the board shows, the
// face turns away and the iso block turns in; leaving plays it backwards. With reduced motion only the
// paint changes. Standing to be dressed, it is awake and in its own colour whatever it is doing on the board.
function StandingBuddy({ agentId, mood, active, editing, showsBoard }: StandingBuddyProps) {
    const shown = active || editing
    const sketch = active && !editing
    const side = SIZE + 24

    const isoTurn: CSSProperties = {
        transform: showsBoard ? 'rotateY(0deg)' : 'rotateY(-90deg)',
        transition: `transform ${showsBoard ? TURN_MS * 1.8 : TURN_MS}ms ${showsBoard ? SETTLE : EASE_IN} ${showsBoard ? TURN_MS : 0}ms, opacity 0ms linear ${TURN_MS}ms`,
        opacity: showsBoard ? 1 : 0,
        backfaceVisibility: 'hidden',
    }
    const frontTurn: CSSProperties = {
        transform: showsBoard ? `${LIFT} rotateY(90deg)` : `${shown ? LIFT : 'translateY(0)'} rotateY(0deg)`,
        transition: `transform ${showsBoard ? TURN_MS : TURN_MS * 1.8}ms ${showsBoard ? EASE_IN : SETTLE} ${showsBoard ? 0 : TURN_MS}ms, opacity 0ms linear ${TURN_MS}ms, filter 380ms ease ${shown ? TURN_MS * 1.6 : 0}ms`,
        opacity: showsBoard ? 0 : 1,
        backfaceVisibility: 'hidden',
        filter: sketch ? 'grayscale(1) contrast(0.8) brightness(1.2)' : 'none',
    }

    return (
        <span className="relative flex items-center justify-center [perspective:700px] motion-reduce:[&_*]:!transition-none" style={{ width: side, height: side }}>
            <span
                aria-hidden
                className={cn('absolute inset-0 rounded-2xl transition-opacity duration-300', shown ? 'opacity-100' : 'opacity-0')}
                style={{
                    backgroundImage: 'radial-gradient(color-mix(in srgb, var(--foreground) 22%, transparent) 1px, transparent 1px)',
                    backgroundSize: '10px 10px',
                    maskImage: 'radial-gradient(closest-side, black 55%, transparent)',
                }}
            />
            <SketchCorners shown={shown} />
            <span aria-hidden className={cn('pointer-events-none absolute bottom-2 left-1/2 h-4 -translate-x-1/2 rounded-[50%] border border-dashed border-foreground/35 transition-all duration-500', shown && !showsBoard ? 'w-[56%] opacity-100' : 'w-[40%] opacity-0')} />
            {/* A face turned edge-on under the perspective still catches clicks along the card's centre line,
                far below the buddy (RER-713): the button takes the pointer, never the drawings. */}
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center" style={isoTurn}>
                <AgentBuddy agentId={agentId} size={SIZE} facing="left" alive />
            </span>
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center" style={frontTurn}>
                <FrontBuddy agentId={agentId} mood={shown ? 'idle' : mood} size={SIZE} />
            </span>
        </span>
    )
}

// In a white label workspace the card shows the coworker's picture, lifted a little under the pointer.
function StandingPortrait({ agent, mood, shown }: { agent: IsoAgent; mood: BuddyMood; shown: boolean }) {
    const side = SIZE + 24
    return (
        <span className="relative flex items-center justify-center" style={{ width: side, height: side }}>
            <SketchCorners shown={shown} />
            <span className={cn('flex transition-transform duration-300 motion-reduce:transition-none', shown && '-translate-y-1')}>
                <CoworkerPortrait name={agent.name} imageUrl={agent.look?.image?.url} mood={mood} size={96} />
            </span>
        </span>
    )
}

// The library is read when the picker opens: an agency's change shows the next time.
function CoworkerImageEditor({ agent }: { agent: IsoAgent }) {
    const [library, setLibrary] = useState<OrganizationCoworkerImage[] | null>(null)
    const [uploading, setUploading] = useState(false)
    const wearAgentImage = useBoardStore(s => s.wearAgentImage)
    const uploadAgentImage = useBoardStore(s => s.uploadAgentImage)
    useEffect(() => {
        let current = true
        void listCoworkerImagesAction().then(images => current && setLibrary(images), () => current && setLibrary([]))
        return () => {
            current = false
        }
    }, [])

    const uploaded = agent.look?.upload ?? null
    const worn = agent.look?.image ?? null
    const choices = [...(uploaded ? [uploaded] : []), ...(library ?? [])]
    const upload = async (file: File) => {
        setUploading(true)
        await uploadAgentImage(agent.id, file)
        setUploading(false)
    }
    return (
        <CoworkerImagePicker
            name={agent.name}
            library={(library ?? []).map(image => ({ id: image.id, name: image.name, imageUrl: image.url }))}
            uploaded={uploaded && { id: uploaded.id, name: agent.name, imageUrl: uploaded.url }}
            selectedId={worn?.id ?? null}
            disabled={library === null || uploading}
            loading={library === null}
            onPick={id => {
                const chosen = id === null ? null : choices.find(choice => choice.id === id)
                if (chosen !== undefined) wearAgentImage(agent.id, chosen && { id: chosen.id, url: chosen.url })
            }}
            onUpload={file => void upload(file)}
        />
    )
}

function SketchCorners({ shown }: { shown: boolean }) {
    const corner = 'absolute size-3 border-foreground/50'
    return (
        <span aria-hidden className={cn('pointer-events-none absolute transition-all duration-300', shown ? 'inset-1 opacity-100' : 'inset-3 opacity-0')}>
            <span className={cn(corner, 'start-0 top-0 rounded-ss-md border-s border-t')} />
            <span className={cn(corner, 'end-0 top-0 rounded-se-md border-e border-t')} />
            <span className={cn(corner, 'bottom-0 start-0 rounded-es-md border-b border-s')} />
            <span className={cn(corner, 'bottom-0 end-0 rounded-ee-md border-b border-e')} />
        </span>
    )
}

type BuddyCustomizerProps = {
    agent: IsoAgent
    mood: BuddyMood
    // Why it cannot be changed, when it cannot: the buddy stays still and says it in a tooltip.
    lockedReason?: string
}

// The coworker's buddy on its card is where its look is changed: it stands up to be dressed when the
// pointer comes, and a click opens the editor under it, in a sheet on a phone.
export function BuddyCustomizer({ agent, mood, lockedReason }: BuddyCustomizerProps) {
    const t = useTranslations('agent.agentCard')
    const narrow = useIsMobile()
    const setAgentLook = useBoardStore(s => s.setAgentLook)
    const whiteLabel = useCoworkerPortraits() !== null
    const [open, setOpenState] = useState(false)
    const [tab, setTab] = useState<CoworkerLookTab>('color')
    const setOpen = (next: boolean) => {
        setOpenState(next)
        if (!next) setTab('color')
    }
    const [hovered, setHovered] = useState(false)
    const locked = !!lockedReason
    const active = hovered && !locked
    const editing = open && !locked
    const undressed = agent.look == null && !whiteLabel

    const editor = whiteLabel ? <CoworkerImageEditor agent={agent} /> : <CoworkerLookPicker agentId={agent.id} look={agent.look ?? null} onChange={look => setAgentLook(agent.id, look)} layout="tabs" onTabChange={setTab} />

    const button = (props: ComponentProps<'button'>) => (
        <button
            type="button"
            aria-label={t('customizeName', { name: agent.name })}
            disabled={locked}
            onPointerEnter={event => event.pointerType === 'mouse' && setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            onFocus={event => event.currentTarget.matches(':focus-visible') && setHovered(true)}
            onBlur={() => setHovered(false)}
            className="relative flex flex-col items-center rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
            {...props}
        >
            {undressed && !locked && !active && !editing && (
                <span className="pointer-events-none absolute -top-2 start-[58%] z-10 whitespace-nowrap rounded-full bg-foreground px-2.5 py-1 text-[11px] font-medium text-background shadow-md motion-safe:animate-[bounce_2.4s_ease-in-out_3]">
                    {t('customizeMe')}
                    <span className="absolute -bottom-1 start-3 size-2 rotate-45 bg-foreground" />
                </span>
            )}
            {whiteLabel ? <StandingPortrait agent={agent} mood={mood} shown={active || editing} /> : <StandingBuddy agentId={agent.id} mood={mood} active={active} editing={editing} showsBoard={editing && (tab === 'material' || tab === 'sticker')} />}
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                <span
                    className={cn(
                        'pointer-events-none flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-foreground px-2.5 text-[11px] font-medium text-background shadow-md transition-all duration-300',
                        active && !editing ? 'translate-y-0 opacity-100 delay-300' : '-translate-y-1 opacity-0',
                    )}
                >
                    <PaintbrushIcon className="size-3" />
                    {t('customize')}
                </span>
            </span>
        </button>
    )

    if (narrow) {
        return (
            <>
                <TooltipDisabledReason reason={lockedReason}>{button({ onClick: () => setOpen(true) })}</TooltipDisabledReason>
                <Sheet open={editing} onOpenChange={setOpen}>
                    <SheetContent side="bottom" className="max-h-[80dvh] gap-0 rounded-t-2xl p-0">
                        <SheetHeader className="pb-1">
                            <SheetTitle>{t('lookTitle', { name: agent.name })}</SheetTitle>
                            <SheetDescription className="sr-only">{t('lookDescription')}</SheetDescription>
                        </SheetHeader>
                        <ScrollFade className="min-h-0 flex-1 px-4 pb-4">{editor}</ScrollFade>
                    </SheetContent>
                </Sheet>
            </>
        )
    }

    return (
        <TooltipDisabledReason reason={lockedReason}>
            <Popover open={editing} onOpenChange={setOpen}>
                <PopoverTrigger asChild>{button({})}</PopoverTrigger>
                <PopoverContent side="bottom" align="center" aria-label={t('lookTitle', { name: agent.name })} className="w-[340px] max-w-[calc(100vw-24px)] p-0">
                    <ScrollFade className="max-h-[min(520px,var(--radix-popover-content-available-height))] p-3">{editor}</ScrollFade>
                </PopoverContent>
            </Popover>
        </TooltipDisabledReason>
    )
}
