'use client'

import { localPartFromName, rolledCoworkerLook, settledLocalPart, type CheckCoworkerAddress, type CoworkerLook } from '@rerun/contracts'
import { AgentBuddy, hashedBuddyLook } from '@rerun/ui/iso-grid'
import { MOTION } from '@rerun/ui/motion'
import { AGENT_NAME_MAX, BrowseTemplates } from '@rerun/ui/new-agent'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { CoworkerLookPicker } from '@/components/agent/CoworkerLookPicker'
import { CoworkerAddressField, useAddressAvailability } from '@/components/agent/email/CoworkerAddressField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ArrowRightIcon, CheckIcon, ChevronRightIcon, DicesIcon } from '@/lib/icons'
import { randomUuid } from '@/lib/random-uuid'
import { cn } from '@/lib/utils'

export type NewCoworkerBox = { id: string; name: string | null }
// The coworker opens its chat by introducing itself and asking what it should do. `spaceId` is null
// when there was no Box to offer: the board then makes the first one.
export type NewCoworker = { name: string; look: CoworkerLook; spaceId: string | null; emailLocalPart?: string }

// Its address, asked when the install sends mail: the domain it is on, and who says whether a name is
// free (the Box picked names one of the other addresses offered).
export type NewCoworkerAddress = { domain: string; check: (localPart: string, boxName: string | null) => ReturnType<CheckCoworkerAddress> }

const BUDDY_SIZE = 96

type NewCoworkerDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    boxes: NewCoworkerBox[]
    // Opened from a Box: it is picked already.
    boxId?: string | null
    // The model the coworker runs on, on its own row under the Boxes.
    modelSlot?: ReactNode
    // A white label coworker wears a picture, picked once it exists: its look is not asked.
    withLook?: boolean
    address?: NewCoworkerAddress
    // The domain is still being read: Create waits, so the coworker is not made without the field.
    addressPending?: boolean
    onCreate: (coworker: NewCoworker) => void
    onBrowseTemplates: () => void
}

// A new coworker on one page, in one narrow column: the buddy and its die, the colours, the materials,
// the face and the sticker behind one link, the name, the Box, the model, Create. Its chat then opens
// and it introduces itself. Nothing is created before Create (RER-1297, the page of the mobile app).
export function NewCoworkerDialog({ open, onOpenChange, ...content }: NewCoworkerDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {open && <NewCoworkerContent {...content} />}
        </Dialog>
    )
}

function NewCoworkerContent({ boxes, boxId = null, modelSlot, withLook = true, address, addressPending = false, onCreate, onBrowseTemplates }: Omit<NewCoworkerDialogProps, 'open' | 'onOpenChange'>) {
    const t = useTranslations('dialogs.newCoworker')
    // The coworker does not exist yet: its look is read from an id drawn when the dialog opens, and
    // sent as it is shown, so the board shows the face that was picked.
    const [previewId] = useState(() => randomUuid())
    const [name, setName] = useState('')
    const [chosenLook, setLook] = useState<CoworkerLook | null>(null)
    const [rolls, setRolls] = useState(0)
    const [spaceId, setSpaceId] = useState<string | null>(boxId ?? (boxes.length === 1 ? boxes[0].id : null))
    // The address follows the name until it is typed in.
    const [typedLocalPart, setTypedLocalPart] = useState<string | null>(null)
    const look = chosenLook ?? hashedBuddyLook(previewId)
    const trimmed = name.trim()
    const localPart = settledLocalPart(typedLocalPart ?? (trimmed ? localPartFromName(trimmed) : ''))
    const boxName = boxes.find(box => box.id === spaceId)?.name ?? null
    const check = useCallback<CheckCoworkerAddress>(asked => (address ? address.check(asked, boxName) : noCheck(asked)), [address, boxName])
    const availability = useAddressAvailability(address ? localPart : '', check)
    const addressReady = address ? localPart.length > 0 && availability.status === 'available' : !addressPending
    const ready = trimmed.length > 0 && (spaceId !== null || boxes.length === 0) && addressReady

    const roll = () => {
        setRolls(count => count + 1)
        setLook(rolledCoworkerLook(look))
    }
    const create = () => {
        if (ready) onCreate({ name: trimmed, look, spaceId, ...(address ? { emailLocalPart: localPart } : {}) })
    }

    return (
        <DialogContent className="gap-0 p-0 sm:max-w-[30rem]" onOpenAutoFocus={event => event.preventDefault()}>
            <DialogTitle className="sr-only">{t('title')}</DialogTitle>
            <DialogDescription className="sr-only">{t('description')}</DialogDescription>
            <div className="flex max-h-[min(90dvh,48rem)] flex-col overflow-y-auto px-5 pt-8 pb-6 sm:px-8">
                <div className="relative mx-auto">
                    <motion.span key={rolls} className="block" {...(rolls > 0 ? MOTION.pop : {})}>
                        <AgentBuddy agentId={previewId} look={look} size={BUDDY_SIZE} mood={trimmed ? 'idle' : 'asleep'} alive />
                    </motion.span>
                    {withLook && (
                        <Button type="button" variant="outline" size="icon-sm" aria-label={t('roll')} title={t('roll')} onClick={roll} className="absolute top-[58%] start-[calc(100%+6px)] rounded-full">
                            <DicesIcon className="size-4" />
                        </Button>
                    )}
                </div>

                {withLook && (
                    <div className="mt-6 flex flex-col items-center gap-3">
                        <CoworkerLookPicker agentId={previewId} look={chosenLook} onChange={setLook} layout="row" sections={['color', 'material']} />
                        <FaceAndSticker previewId={previewId} look={chosenLook} onChange={setLook} />
                    </div>
                )}

                <div className="mt-5 flex flex-col gap-4">
                    <label className="flex flex-col gap-1.5">
                        <span className="text-sm font-medium">{t('nameLabel')}</span>
                        <Input
                            value={name}
                            onChange={event => setName(event.target.value)}
                            onKeyDown={event => {
                                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                                event.preventDefault()
                                create()
                            }}
                            placeholder={t('namePlaceholder')}
                            maxLength={AGENT_NAME_MAX}
                            autoFocus
                            autoComplete="off"
                            spellCheck={false}
                        />
                    </label>
                    <AnimatePresence initial={false}>
                        {address && trimmed && (
                            <motion.div {...MOTION.rise}>
                                <CoworkerAddressField label={t('emailLabel')} value={typedLocalPart ?? localPart} onChange={setTypedLocalPart} domain={address.domain} availability={availability} onSubmit={create} />
                            </motion.div>
                        )}
                    </AnimatePresence>
                    {boxes.length > 1 && <BoxPills boxes={boxes} value={spaceId} onChange={setSpaceId} />}
                    {modelSlot && (
                        <div className="flex min-w-0 items-center justify-between gap-3">
                            <span className="text-sm font-medium">{t('modelLabel')}</span>
                            <span className="min-w-0">{modelSlot}</span>
                        </div>
                    )}
                    {/* A long name is cut in the button rather than pushing it out of the dialog on a phone. */}
                    <Button type="button" disabled={!ready} onClick={create} className="w-full min-w-0">
                        <span className="truncate">{trimmed ? t('createNamed', { name: trimmed }) : t('create')}</span>
                        <ArrowRightIcon className="size-3.5" />
                    </Button>
                </div>

                <BrowseTemplates onBrowse={onBrowseTemplates} className="pt-6" />
            </div>
        </DialogContent>
    )
}

const noCheck: CheckCoworkerAddress = async () => ({ available: true, suggestions: [] })

// The face and the sticker wait in a popover: the picker of the Appearance, its other parts left out.
function FaceAndSticker({ previewId, look, onChange }: { previewId: string; look: CoworkerLook | null; onChange: (look: CoworkerLook | null) => void }) {
    const t = useTranslations('dialogs.newCoworker')
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="rounded-full">
                    {t('faceAndSticker')}
                    <ChevronRightIcon className="size-3.5 text-muted-foreground" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[min(380px,calc(100vw-32px))] p-3" sideOffset={6}>
                <CoworkerLookPicker agentId={previewId} look={look} onChange={onChange} layout="tabs" sections={['face', 'sticker']} />
            </PopoverContent>
        </Popover>
    )
}

// Every Box the caller manages, one pill each, the one picked filled: one tap, no menu.
function BoxPills({ boxes, value, onChange }: { boxes: NewCoworkerBox[]; value: string | null; onChange: (id: string) => void }) {
    const t = useTranslations('dialogs.newCoworker')
    const tAgent = useTranslations('agent')
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t('boxLabel')}</span>
            <div role="radiogroup" aria-label={t('boxLabel')} className="flex flex-wrap gap-1.5">
                {boxes.map(box => {
                    const selected = box.id === value
                    return (
                        <button key={box.id} type="button" role="radio" aria-checked={selected} onClick={() => onChange(box.id)} className={cn('ease-standard flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors duration-(--motion-fast)', selected ? 'border-transparent bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-accent/40')}>
                            {selected && <CheckIcon className="size-3.5 shrink-0" />}
                            <span className="truncate font-medium">{box.name?.trim() || tAgent('untitledBox')}</span>
                        </button>
                    )
                })}
            </div>
        </div>
    )
}
