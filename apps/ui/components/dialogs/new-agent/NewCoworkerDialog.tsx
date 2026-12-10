'use client'

import type { CoworkerLook } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { AgentBuddy, hashedBuddyLook } from '@rerun/ui/iso-grid'
import { ScrollFade } from '@rerun/ui/primitives'
import { AGENT_NAME_MAX, type AgentSuggestion, BrowseTemplates, type ConnectorCatalog, FieldCard, Floor, ForYouCards, OrbLight, PickCard, ROOM_FADE, roomFloorLight, useFollow } from '@rerun/ui/new-agent'
import { AnimatedSize, StepTransition, useStepper } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState, type ReactNode } from 'react'

import { CoworkerLookPicker } from '@/components/agent/CoworkerLookPicker'
import { SplitDialogContent } from '@/components/dialogs/SplitDialogContent'
import { Button } from '@/components/ui/button'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ArrowLeft, ArrowRightIcon } from '@/lib/icons'
import { randomUuid } from '@/lib/random-uuid'
import { cn } from '@/lib/utils'

export type NewCoworkerBox = { id: string; name: string | null; coworkerIds: string[] }
// `job` is the first message, and `serviceSlugs` the apps it starts with, when the coworker was
// picked from a suggestion; without a job, the coworker opens its chat by asking what it should do.
// `spaceId` is null when there was no Box to offer: the board then makes the first one.
export type NewCoworker = { name: string; look: CoworkerLook; spaceId: string | null; serviceSlugs: string[]; job?: string; suggestionId?: string }

const STEPS = ['name', 'look', 'box'] as const
type Step = (typeof STEPS)[number]
// A white label coworker wears a picture, picked once it exists: its look is not asked. Without a Box
// to offer, none is asked either.
function stepsOf(withLook: boolean, withBox: boolean): readonly Step[] {
    return STEPS.filter(step => (step !== 'look' || withLook) && (step !== 'box' || withBox))
}

const BUDDY_SIZE = 64
const SHOWN_IN_BOX = 4

type Draft = {
    previewId: string
    name: string
    setName: (name: string) => void
    look: CoworkerLook
    chosenLook: CoworkerLook | null
    setLook: (look: CoworkerLook | null) => void
    boxId: string | null
    setBoxId: (id: string) => void
    picked: string | null
    pick: (suggestion: AgentSuggestion) => void
    trimmed: string
    ready: boolean
    submit: () => void
}

// The coworker does not exist yet: its look is read from an id drawn when the dialog opens, and sent
// as it is shown, so the board shows the face that was picked. A suggestion brings its name, the
// character its card shows and its job.
function useDraft(boxes: NewCoworkerBox[], initialBoxId: string | null, onCreate: (coworker: NewCoworker) => void): Draft {
    const [previewId] = useState(() => randomUuid())
    const [name, setName] = useState('')
    const [chosenLook, setLook] = useState<CoworkerLook | null>(null)
    const [boxId, setBoxId] = useState<string | null>(initialBoxId ?? (boxes.length === 1 ? boxes[0].id : null))
    const [suggestion, setSuggestion] = useState<AgentSuggestion | null>(null)
    const look = chosenLook ?? hashedBuddyLook(previewId)
    const trimmed = name.trim()
    const pick = (picked: AgentSuggestion) => {
        setSuggestion(picked)
        setName(picked.name)
        setLook(hashedBuddyLook(picked.id))
    }
    const placed = boxId !== null || boxes.length === 0
    const submit = () => {
        if (trimmed && placed) onCreate({ name: trimmed, look, spaceId: boxId, serviceSlugs: suggestion?.apps ?? [], ...(suggestion && { job: suggestion.kickoff, suggestionId: suggestion.id }) })
    }
    return { previewId, name, setName, look, chosenLook, setLook, boxId, setBoxId, picked: suggestion?.id ?? null, pick, trimmed, ready: trimmed.length > 0 && placed, submit }
}

type NewCoworkerDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    boxes: NewCoworkerBox[]
    // Opened from a Box: it is picked already.
    boxId?: string | null
    suggestions: AgentSuggestion[]
    suggestionsHeading?: string
    catalog: ConnectorCatalog | null
    // Shown beside Next while the name is asked: the model the coworker runs on.
    modelSlot?: ReactNode
    withLook?: boolean
    onCreate: (coworker: NewCoworker) => void
    onBrowseTemplates: () => void
}

const EASE = [0.22, 1, 0.36, 1] as const
const GROW = { duration: 0.42, ease: EASE }
const SWAP = { duration: 0.26, ease: EASE }

// A new coworker in three answers, its name, its look and its Box, asked by the coworker itself
// standing in the room it is about to join; then its chat opens and it asks what it should do.
// Nothing is created before the last button.
export function NewCoworkerDialog({ open, onOpenChange, ...content }: NewCoworkerDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {open && <NewCoworkerContent {...content} />}
        </Dialog>
    )
}

type Flow = { step: Step; direction: number; isFirst: boolean; isLast: boolean; canGoOn: boolean; next: () => void; back: () => void; pick: (suggestion: AgentSuggestion) => void }

function NewCoworkerContent({ boxes, boxId = null, suggestions, suggestionsHeading, catalog, modelSlot, withLook = true, onCreate, onBrowseTemplates }: Omit<NewCoworkerDialogProps, 'open' | 'onOpenChange'>) {
    const t = useTranslations('dialogs.newCoworker')
    const draft = useDraft(boxes, boxId, onCreate)
    const steps = stepsOf(withLook, boxes.length > 0)
    const stepper = useStepper(steps.length)
    const step = steps[stepper.index]
    const canGoOn = step === 'name' ? draft.trimmed.length > 0 : step === 'box' ? draft.ready : true
    const flow: Flow = {
        step,
        direction: stepper.direction,
        isFirst: stepper.isFirst,
        isLast: stepper.isLast,
        canGoOn,
        next: () => (stepper.isLast ? draft.submit() : canGoOn && stepper.goForward()),
        back: stepper.back,
        pick: suggestion => {
            draft.pick(suggestion)
            stepper.goForward()
        },
    }
    const rootRef = useRef<HTMLDivElement>(null)
    const anchorRef = useRef<HTMLSpanElement>(null)
    useFollow({ rootRef, anchorRef })
    const awake = draft.trimmed.length > 0
    const question: Record<Step, string> = { name: t('stage.name'), look: t('stage.look'), box: t('stage.box') }
    const under = <Under suggestions={suggestions} heading={suggestionsHeading} catalog={catalog} picked={draft.picked} onPick={flow.pick} onBrowseTemplates={onBrowseTemplates} />
    const stage = { draft, boxes, flow, under, modelSlot }

    return (
        <SplitDialogContent aside={null} gridClassName="sm:grid-cols-1">
            <DialogTitle className="sr-only">{t('title')}</DialogTitle>
            <DialogDescription className="sr-only">{t('description')}</DialogDescription>
            <div ref={rootRef} className="relative isolate flex min-h-0 flex-1 flex-col items-center overflow-x-hidden overflow-y-auto bg-background px-4 sm:h-full sm:overflow-hidden sm:px-10">
                <div className="relative flex w-full max-w-[700px] flex-col items-center pt-6 pb-8 sm:pt-[9vh] sm:pb-12">
                    <div className="hidden sm:contents">
                        <Floor fade={ROOM_FADE} lights={[roomFloorLight(awake)]} style={{ top: BUDDY_SIZE / 2 }} />
                        <OrbLight focused={awake} top={BUDDY_SIZE / 2} className="z-10" />
                    </div>
                    <div className="relative z-20">
                        <span ref={anchorRef} aria-hidden className="absolute top-1/2 start-1/2" />
                        <div style={{ transform: 'translate(var(--orb-x, 0px), var(--orb-y, 0px))' }}>
                            <AgentBuddy agentId={draft.previewId} look={draft.look} size={BUDDY_SIZE} mood={awake ? 'idle' : 'asleep'} alive />
                        </div>
                    </div>
                    <StepTransition stepKey={step} direction={stepper.direction} variant="header" className="mt-5 w-full">
                        <h2 className="text-center font-heading text-2xl font-medium tracking-tight">{question[step]}</h2>
                    </StepTransition>
                    <Stage {...stage} />
                </div>
            </div>
        </SplitDialogContent>
    )
}

type StageProps = { draft: Draft; boxes: NewCoworkerBox[]; flow: Flow; under: ReactNode; modelSlot?: ReactNode }

// The old step fades out while the new one fades in, in the same place: a frame that keeps its size
// shows no blank between them.
function Crossfade({ stepKey, direction, className, children }: { stepKey: string; direction: number; className?: string; children: ReactNode }) {
    return (
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
            <motion.div key={stepKey} custom={direction} initial={{ opacity: 0, y: direction * 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: direction * -10 }} transition={SWAP} className={className}>
                {children}
            </motion.div>
        </AnimatePresence>
    )
}

function StepBody({ draft, boxes, flow }: Pick<StageProps, 'draft' | 'boxes' | 'flow'>) {
    if (flow.step === 'name') return <NameField draft={draft} onEnter={flow.next} />
    if (flow.step === 'look') return <CoworkerLookPicker agentId={draft.previewId} look={draft.chosenLook} onChange={draft.setLook} layout="tabs" />
    return <BoxChoices draft={draft} boxes={boxes} />
}

// The model is picked with the name, and Back takes its place on the steps after.
function Footer({ flow, name, modelSlot }: { flow: Flow; name: string; modelSlot?: ReactNode }) {
    const t = useTranslations('dialogs.newCoworker')
    return (
        <div className="relative mt-3 flex h-8 shrink-0 items-center gap-1">
            <AnimatePresence initial={false} mode="popLayout">
                {flow.isFirst
                    ? modelSlot && (
                          <motion.span key="model" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={SWAP} className="min-w-0">
                              {modelSlot}
                          </motion.span>
                      )
                    : (
                          <motion.span key="back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={SWAP}>
                              <Button type="button" variant="ghost" size="sm" onClick={flow.back} className="text-muted-foreground">
                                  <ArrowLeft />
                                  {t('back')}
                              </Button>
                          </motion.span>
                      )}
            </AnimatePresence>
            {/* A long name is cut in the button rather than pushing it out of the card on a phone. */}
            <Button type="button" onClick={flow.next} disabled={!flow.canGoOn} className="ms-auto min-w-0 shrink">
                <span className="truncate">{flow.isLast ? t('create', { name }) : t('next')}</span>
                <ArrowRightIcon className="size-3.5" />
            </Button>
        </div>
    )
}

function Under({ suggestions, heading, catalog, picked, onPick, onBrowseTemplates }: { suggestions: AgentSuggestion[]; heading?: string; catalog: ConnectorCatalog | null; picked: string | null; onPick: (suggestion: AgentSuggestion) => void; onBrowseTemplates: () => void }) {
    return (
        <div className="w-full">
            {suggestions.length > 0 && <ForYouCards suggestions={suggestions} heading={heading} catalog={catalog} picked={picked} closest={null} onPick={onPick} className="pt-9" />}
            <BrowseTemplates onBrowse={onBrowseTemplates} className="pt-7" />
        </div>
    )
}

// The coworker and its question never move: the column hangs from the top, the card alone
// changes height, slowly, and the suggestions fade out under it.
function Stage({ draft, boxes, flow, under, modelSlot }: StageProps) {
    return (
        <>
            <FieldCard focused={draft.trimmed.length > 0} className="mt-6 w-full">
                <AnimatedSize transition={GROW}>
                    <Crossfade stepKey={flow.step} direction={flow.direction}>
                        <ScrollFade className="max-h-[min(22rem,45dvh)] overflow-y-auto">
                            <StepBody draft={draft} boxes={boxes} flow={flow} />
                        </ScrollFade>
                    </Crossfade>
                </AnimatedSize>
                <Footer flow={flow} name={draft.trimmed} modelSlot={modelSlot} />
            </FieldCard>
            <AnimatePresence initial={false}>
                {flow.step === 'name' && (
                    <motion.div key="under" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={SWAP} className="w-full">
                        {under}
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    )
}

// Under 16px, iOS zooms the page in when the field takes the focus.
function NameField({ draft, onEnter }: { draft: Draft; onEnter: () => void }) {
    const t = useTranslations('dialogs.newCoworker')
    return (
        <input
            aria-label={t('nameLabel')}
            value={draft.name}
            onChange={event => draft.setName(event.target.value)}
            onKeyDown={event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                event.preventDefault()
                onEnter()
            }}
            placeholder={t('namePlaceholder')}
            maxLength={AGENT_NAME_MAX}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="relative block h-12 w-full bg-transparent px-1 text-xl font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
        />
    )
}

// Each Box shows who already works there, rising out of its card the way a suggestion's coworker
// does; the Box picked shows the new one among them.
function BoxChoices({ draft, boxes }: { draft: Draft; boxes: NewCoworkerBox[] }) {
    const tAgent = useTranslations('agent')
    const tBoxes = useTranslations('dialogs.boxPicker')
    return (
        <div role="radiogroup" className="-mx-1 px-1 pt-7 pb-1">
            <div className="grid grid-cols-1 gap-x-2.5 gap-y-8 sm:grid-cols-3">
                {boxes.map(box => {
                    const selected = draft.boxId === box.id
                    return (
                        <PickCard key={box.id} role="radio" aria-checked={selected} lit={selected} onClick={() => draft.setBoxId(box.id)} className={cn('pt-5', selected && 'bg-brand/5')}>
                            {selected && <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} />}
                            <BoxCrowd box={box} newcomer={selected ? draft : null} />
                            <span className="w-full truncate text-[13px] leading-tight font-medium">{box.name?.trim() || tAgent('untitledBox')}</span>
                            <span className="text-xs leading-snug text-muted-foreground">{tBoxes('coworkers', { count: box.coworkerIds.length })}</span>
                        </PickCard>
                    )
                })}
            </div>
        </div>
    )
}

function BoxCrowd({ box, newcomer }: { box: NewCoworkerBox; newcomer: Draft | null }) {
    const shown = box.coworkerIds.slice(0, newcomer ? SHOWN_IN_BOX - 1 : SHOWN_IN_BOX)
    if (!newcomer && shown.length === 0) return null
    return (
        <span className="absolute -top-5 start-2 flex items-end">
            {newcomer && <AgentBuddy agentId={newcomer.previewId} look={newcomer.look} size={40} alive className="relative z-10" />}
            {shown.map((id, index) => (
                <AgentBuddy key={id} agentId={id} size={34} className={cn('-ms-2', index === 0 && !newcomer && 'ms-0')} />
            ))}
        </span>
    )
}
