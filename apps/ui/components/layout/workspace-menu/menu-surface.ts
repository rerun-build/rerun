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
