import { coworkerNamed } from '@/components/demo/northwind'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'

const TOUR_COWORKER = coworkerNamed('B2B Sales Rep')

const INBOX = '[data-place="inbox"] button'
const COWORKER_PANE = 'section [data-shell-surface]'
// The Chief of Staff's composer has a model pill too.
const MODEL = `${COWORKER_PANE} [data-place="model"]`
const MENU = '[data-radix-popper-content-wrapper]'
const LAST_MESSAGES = 3

type TourStepId = 'team' | 'chat' | 'model' | 'inbox' | 'chief'
export type TourSide = 'beside' | 'top'

export type TourStep = {
    id: TourStepId
    side: TourSide
    // Puts the app on the step's screen, and gives back what undoes it when the tour moves on.
    open: () => (() => void) | void
    // What the step shows, once it is on screen.
    shown: () => Element[]
}

// Safari has `checkVisibility` since 17.4.
const isShown = (element: Element) => element.checkVisibility?.({ opacityProperty: true }) ?? element.getClientRects().length > 0
const onScreen = (selector: string) => [...document.querySelectorAll(selector)].filter(isShown)
const first = (selector: string) => onScreen(selector).slice(0, 1)
const expanded = (selector: string) => first(selector)[0]?.getAttribute('aria-expanded') === 'true'
// The Chief of Staff's conversation stays drawn under a coworker's: each is read in its own pane.
const lastMessages = (pane: string) => () => onScreen(`${pane} [data-message-id]`).slice(-LAST_MESSAGES)

const press = (selector: string) => first(selector).forEach(element => (element as HTMLElement).click())

// The screen that holds the menu may still be on its way in: its button is pressed once it shows.
function openMenu(selector: string) {
    let frame = 0
    const open = () => {
        if (first(selector).length === 0) frame = requestAnimationFrame(open)
        else if (!expanded(selector)) press(selector)
    }
    open()
    return () => {
        cancelAnimationFrame(frame)
        if (expanded(selector)) press(selector)
    }
}

const openCoworker = () => useBoardStore.getState().selectAgent(TOUR_COWORKER.id)

export const TOUR_STEPS: readonly TourStep[] = [
    {
        id: 'team',
        side: 'beside',
        open: () => {},
        shown: () => first('[data-place="coworkers"]'),
    },
    {
        id: 'chat',
        side: 'top',
        open: openCoworker,
        shown: lastMessages(COWORKER_PANE),
    },
    {
        id: 'model',
        side: 'beside',
        open: () => {
            openCoworker()
            return openMenu(MODEL)
        },
        shown: () => [...first(MODEL), ...first(MENU)],
    },
    {
        id: 'inbox',
        side: 'beside',
        open: () => openMenu(INBOX),
        shown: () => [...first(INBOX), ...first(MENU)],
    },
    {
        id: 'chief',
        side: 'top',
        open: () => useForemanStore.getState().openInCenter(),
        shown: lastMessages('[data-shell-surface]'),
    },
]
