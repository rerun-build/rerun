// The workspace menu is a tinted sheet (`bg-popover-sunken`) with its groups on raised pieces of the
// menu's own material. A row says its label in full colour; its icon stays quiet beside it.
export const MENU_ROW = 'h-8 w-full gap-2.5 rounded-lg px-2 text-foreground'

export const MENU_ICON = 'text-muted-foreground'

export const MENU_GROUP_TITLE = 'px-2 pt-1.5 pb-1 text-xs font-normal text-muted-foreground'

export const RAISED = 'bg-popover-raised shadow-(--shadow-popover-raised)'

// Under the pointer a raised chip lifts a little more instead of turning grey.
export const RAISED_CHIP = `${RAISED} transition-shadow ease-standard duration-(--motion-fast) focus:bg-popover-raised focus:shadow-(--shadow-popover-raised-hover)`

// A group, or the card holding them, steps aside when none of its rows applies to this workspace.
export const HIDDEN_WHEN_EMPTY = 'not-has-[[role=menuitem]]:hidden'

// A panel opened from a row inside the menu's raised pieces (the credits' "i", Add-ons) lines up with
// the machine's detail, past the edge of those pieces wherever its row ends. The menu is still scaling
// in when the row is hovered, so the distance is measured in its own units.
export function offsetToMenuEdge(trigger: HTMLElement): number {
    const menu = trigger.closest<HTMLElement>('[data-slot=dropdown-menu-content]')
    if (!menu) return 0
    const menuBox = menu.getBoundingClientRect()
    const triggerBox = trigger.getBoundingClientRect()
    const scale = menuBox.width / menu.offsetWidth || 1
    const padding = parseFloat(getComputedStyle(menu).paddingInlineEnd) || 0
    const rtl = getComputedStyle(menu).direction === 'rtl'
    const gap = rtl ? triggerBox.left - menuBox.left : menuBox.right - triggerBox.right
    return Math.max(gap / scale - padding, 0)
}
