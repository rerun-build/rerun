'use client'

import { useTranslations } from 'next-intl'
import { type PointerEvent, type ReactNode } from 'react'

import { ForemanTabs } from '@/components/foreman/ForemanTabs'
import { ForemanThreadCrumb } from '@/components/foreman/ForemanThreadCrumb'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipLabeled } from '@/components/ui/tooltip'
import type { SessionStatus } from '@/lib/board/types'
import type { ForemanPlacement } from '@/lib/foreman-layout'
import { PanelLeftIcon, PanelRightIcon, PictureInPicture2Icon, PlusIcon } from '@/lib/icons'
import { foremanOrbState, selectForemanOpen, useForemanStore } from '@/stores/foreman.store'
import { type ForemanAnchor, ForemanCloseButton, ForemanHeaderBar } from '@rerun/ui/foreman'

type PositionChoice = ForemanAnchor

const POSITION_CHOICES = [
    { value: 'dock-left', labelKey: 'dockLeft', icon: PanelLeftIcon },
    { value: 'dock-right', labelKey: 'dockRight', icon: PanelRightIcon },
    { value: 'float', labelKey: 'float', icon: PictureInPicture2Icon },
] as const satisfies readonly { value: PositionChoice; labelKey: string; icon: unknown }[]

function positionChoiceOf(placement: ForemanPlacement): PositionChoice {
    return placement.mode === 'float' ? 'float' : `dock-${placement.side}`
}

/** Floating from the menu puts the window at the bottom, on the side where it was docked. */
function placementFor(choice: PositionChoice, current: ForemanPlacement): ForemanPlacement {
    const size = { width: current.width, height: current.height, dockWidth: current.dockWidth }
    if (choice === 'dock-left') return { mode: 'dock', side: 'left', ...size }
    if (choice === 'dock-right') return { mode: 'dock', side: 'right', ...size }
    if (current.mode === 'float') return current
    return { mode: 'float', corner: current.side === 'left' ? 'bottom-left' : 'bottom-right', ...size }
}

/**
 * Laid over the stack, on a blurred veil that fades out downward rather than an opaque bar: old
 * messages keep dissolving underneath, but the controls stand out. Below `md` it is the sheet's
 * handle: drag it to change height or close it, and a tap on the grabber toggles between the two
 * detents. From `md` it is the column's handle: grab it to dock left, right, or float it in a
 * corner. The position menu does the same by keyboard.
 */
export function ForemanHeader({
    placement,
    onDragPointerDown,
    onToggleSheetDetent,
    onNewChat,
    thread,
    onBackToGeneral,
    history,
}: {
    placement: ForemanPlacement
    onDragPointerDown: (event: PointerEvent<HTMLElement>) => void
    onToggleSheetDetent: () => void
    onNewChat: () => void
    /** The thread on screen, null on General. */
    thread: { title: string; status: SessionStatus | null } | null
    onBackToGeneral: () => void
    /** The button to every conversation and the list it opens; absent where the foreman has a single one. */
    history?: ReactNode
}) {
    const t = useTranslations('foreman.header')
    const close = useForemanStore(state => state.close)
    const open = useForemanStore(selectForemanOpen)
    const activity = useForemanStore(state => state.activity)
    const onAssistant = useForemanStore(state => state.tab === 'assistant')
    const choice = positionChoiceOf(placement)

    return (
        <ForemanHeaderBar
            anchor={choice}
            orbState={foremanOrbState({ open, activity })}
            orbPaused={!open}
            onClose={close}
            onGutter
            onDragPointerDown={onDragPointerDown}
            onToggleSheetDetent={onToggleSheetDetent}
            actions={
                <>
                    <ForemanPlacementMenu placement={placement} />
                    {history}
                    <Button size="sm" onClick={onNewChat}>
                        <PlusIcon />
                        {t('newConversation')}
                    </Button>
                </>
            }
            tabs={
                <>
                    <ForemanTabs />
                    {thread && onAssistant && <ForemanThreadCrumb title={thread.title} status={thread.status} onBack={onBackToGeneral} />}
                </>
            }
        />
    )
}

/** The position menu: the keyboard's way to dock the column left, right, or float it in a corner. */
function ForemanPlacementMenu({ placement }: { placement: ForemanPlacement }) {
    const t = useTranslations('foreman.header')
    const choice = positionChoiceOf(placement)
    const ChoiceIcon = POSITION_CHOICES.find(option => option.value === choice)?.icon ?? PanelRightIcon
    return (
        <DropdownMenu modal={false}>
            <TooltipLabeled label={t('move')} side="bottom">
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={t('moveChat')} className="max-md:hidden">
                        <ChoiceIcon className="size-3.5" />
                    </Button>
                </DropdownMenuTrigger>
            </TooltipLabeled>
            <DropdownMenuContent align="end" className="w-auto">
                <DropdownMenuRadioGroup value={choice} onValueChange={value => useForemanStore.getState().setPlacement(placementFor(value as PositionChoice, placement))}>
                    {POSITION_CHOICES.map(({ value, labelKey, icon: Icon }) => (
                        <DropdownMenuRadioItem key={value} value={value}>
                            <Icon />
                            {t(`position.${labelKey}`)}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

/** On the board, the end of the bar its tabs sit in, as a coworker's chat closes its panel there: the position menu and the close button. */
export function ForemanFrameActions({ placement }: { placement: ForemanPlacement }) {
    const close = useForemanStore(state => state.close)
    return (
        <>
            <ForemanPlacementMenu placement={placement} />
            <ForemanCloseButton anchor={positionChoiceOf(placement)} onClose={close} />
        </>
    )
}
