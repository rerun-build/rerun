"use client"

import * as React from "react"
import { AnimatePresence, motion } from "motion/react"
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui"

import { cn } from '../cn'
import { Checkbox } from '../forms/checkbox'
import { CheckIcon, ChevronRightIcon } from '../icons'
import { GLIDE, ICON_MOVE, ICON_POSES, ICON_REST, MOTION, type IconPose } from '../motion'
import { unfoldFrom } from '../motion/presets'
import { SHEET_SCRIM, SheetPanel } from './sheet-panel'
import { useOpenState } from './use-open-state'

// The menu and each submenu keep their own open state, so their content can stay mounted while it
// folds back into its trigger. `null`: a content placed under a bare Radix root, drawn without motion.
type MenuOpen = { open: boolean; setOpen: (open: boolean) => void }
const MenuOpenContext = React.createContext<MenuOpen | null>(null)
const SubOpenContext = React.createContext<boolean | null>(null)

type Glide = { scope: string; active: string | null; setActive: React.Dispatch<React.SetStateAction<string | null>> }

const GlideContext = React.createContext<Glide | null>(null)

// In a `glide` group one highlight travels from row to row instead of blinking off one and on the
// next. The row the focus leaves for another row of the group keeps it until that row takes it.
function useGlide(enabled: boolean, lit = false) {
  const glide = React.useContext(GlideContext)
  const id = React.useId()
  if (!glide || !enabled) return null
  const shown = glide.active === id || lit
  return {
    highlight: (
      <AnimatePresence>
        {shown && <motion.span aria-hidden layoutId={glide.scope} {...MOTION.fade} transition={GLIDE} className="absolute inset-0 -z-10 rounded-[inherit] bg-popover-hover" />}
      </AnimatePresence>
    ),
    onFocus: () => glide.setActive(id),
    onBlur: (event: React.FocusEvent) => {
      const next = event.relatedTarget
      if (next instanceof Element && next.closest(`[data-glide-group="${glide.scope}"]`)) return
      glide.setActive(current => (current === id ? null : current))
    },
  }
}

function chain<E extends React.FocusEvent>(own: ((event: E) => void) | undefined, ...more: (((event: E) => void) | undefined)[]) {
  return (event: E) => {
    own?.(event)
    for (const handler of more) handler?.(event)
  }
}

// Whether the row is lit, by the pointer or the keyboard: Radix moves the focus to the highlighted row.
const ItemLitContext = React.createContext(false)

function useLit() {
  const [lit, setLit] = React.useState(false)
  return { lit, onFocus: () => setLit(true), onBlur: () => setLit(false) }
}

// A row's icon answers the highlight with its own small gesture, held while the row is lit.
function DropdownMenuIcon({ pose, className, children }: { pose: IconPose; className?: string; children: React.ReactNode }) {
  const lit = React.useContext(ItemLitContext)
  return (
    <motion.span aria-hidden animate={lit ? ICON_POSES[pose] : ICON_REST} transition={ICON_MOVE} className={cn("flex shrink-0 [&_svg:not([class*='size-'])]:size-4", className)}>
      {children}
    </motion.span>
  )
}

const ITEM_HIGHLIGHT = "transition-colors duration-(--motion-fast) ease-standard focus:bg-popover-hover"

function DropdownMenu({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange)
  const menu = React.useMemo(() => ({ open: isOpen, setOpen }), [isOpen, setOpen])
  return (
    <MenuOpenContext.Provider value={menu}>
      <DropdownMenuPrimitive.Root data-slot="dropdown-menu" open={isOpen} onOpenChange={setOpen} {...props} />
    </MenuOpenContext.Provider>
  )
}

function DropdownMenuPortal({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Portal>) {
  return (
    <DropdownMenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />
  )
}

function DropdownMenuTrigger({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return (
    <DropdownMenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      {...props}
    />
  )
}

const CONTENT = "z-50 max-h-(--radix-dropdown-menu-content-available-height) w-(--radix-dropdown-menu-trigger-width) min-w-32 origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-xl bg-popover p-1 text-popover-foreground shadow-(--shadow-popover) outline-hidden"

// The menu grows out of its trigger and folds back into it. `sheet`: on a phone the same rows come up
// in a sheet from the bottom edge instead, `className` then dresses its body and `sheetClassName` the
// sheet itself; an `aria-label` names it, apart from its trigger.
function DropdownMenuContent({
  className,
  align = "start",
  side = "bottom",
  sideOffset = 4,
  sheet = false,
  sheetClassName,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content> & { sheet?: boolean; sheetClassName?: string }) {
  const menu = React.useContext(MenuOpenContext)
  if (menu === null)
    return (
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content data-slot="dropdown-menu-content" side={side} sideOffset={sideOffset} align={align} className={cn(CONTENT, className)} {...props}>
          {children}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    )
  const named = sheet && props["aria-label"] !== undefined ? { "aria-labelledby": undefined } : {}
  return (
    <AnimatePresence>
      {/* Radix's menu portal takes one child: the scrim has its own. */}
      {menu.open && sheet && (
        <DropdownMenuPrimitive.Portal key="scrim" forceMount>
          <motion.div {...MOTION.fade} className={SHEET_SCRIM} />
        </DropdownMenuPrimitive.Portal>
      )}
      {menu.open && (
        <DropdownMenuPrimitive.Portal key="content" forceMount>
          <DropdownMenuPrimitive.Content forceMount asChild data-slot="dropdown-menu-content" data-menu-sheet={sheet || undefined} side={side} sideOffset={sideOffset} align={align} {...props} {...named}>
            {sheet ? (
              <SheetPanel onClose={() => menu.setOpen(false)} className={sheetClassName} bodyClassName={className}>
                {children}
              </SheetPanel>
            ) : (
              <motion.div {...unfoldFrom(side)} className={cn(CONTENT, className)}>
                {children}
              </motion.div>
            )}
          </DropdownMenuPrimitive.Content>
        </DropdownMenuPrimitive.Portal>
      )}
    </AnimatePresence>
  )
}

// `glide`: its rows share one highlight that glides to the row under the pointer or the keyboard.
function DropdownMenuGroup({
  glide = false,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Group> & { glide?: boolean }) {
  const scope = React.useId()
  const [active, setActive] = React.useState<string | null>(null)
  const value = React.useMemo(() => ({ scope, active, setActive }), [scope, active])
  const group = <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" data-glide-group={glide ? scope : undefined} {...props} />
  return <GlideContext.Provider value={glide ? value : null}>{group}</GlideContext.Provider>
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  asChild,
  children,
  onFocus,
  onBlur,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  inset?: boolean
  variant?: "default" | "destructive"
}) {
  const glide = useGlide(!asChild)
  const lit = useLit()
  return (
    // Around the item, not in it: an `asChild` item hands its props to its one child.
    <ItemLitContext.Provider value={lit.lit}>
      <DropdownMenuPrimitive.Item
        data-slot="dropdown-menu-item"
        data-inset={inset}
        data-variant={variant}
        asChild={asChild}
        onFocus={chain(onFocus, glide?.onFocus, lit.onFocus)}
        onBlur={chain(onBlur, glide?.onBlur, lit.onBlur)}
        className={cn(
          "group/dropdown-menu-item relative isolate flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:text-accent-foreground not-data-[variant=destructive]:focus:[&_svg]:text-accent-foreground data-inset:ps-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive",
          !glide && ITEM_HIGHLIGHT,
          className
        )}
        {...props}
      >
        {glide ? (
          <>
            {glide.highlight}
            {children}
          </>
        ) : (
          children
        )}
      </DropdownMenuPrimitive.Item>
    </ItemLitContext.Provider>
  )
}

// `indicator="checkbox"` puts a checkbox before the text, for a menu of filters, instead of the check at the end.
function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  inset,
  indicator = "check",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem> & {
  inset?: boolean
  indicator?: "check" | "checkbox"
}) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      data-inset={inset}
      className={cn(
        "relative flex cursor-default items-center gap-1.5 rounded-md py-1 ps-1.5 text-sm outline-hidden select-none focus:text-accent-foreground focus:[&_svg]:text-accent-foreground data-inset:ps-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        indicator === "check" ? "pe-8" : "gap-2 pe-1.5",
        ITEM_HIGHLIGHT,
        className
      )}
      checked={checked}
      {...props}
    >
      {indicator === "checkbox" ? (
        <span className="flex h-5 shrink-0 items-center" data-slot="dropdown-menu-checkbox-item-indicator">
          <Checkbox size="sm" checked={checked} tabIndex={-1} aria-hidden className="pointer-events-none" />
        </span>
      ) : (
        <span
          className="pointer-events-none absolute end-2 flex items-center justify-center"
          data-slot="dropdown-menu-checkbox-item-indicator"
        >
          <DropdownMenuPrimitive.ItemIndicator>
            <CheckIcon
            />
          </DropdownMenuPrimitive.ItemIndicator>
        </span>
      )}
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  return (
    <DropdownMenuPrimitive.RadioGroup
      data-slot="dropdown-menu-radio-group"
      {...props}
    />
  )
}

function DropdownMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem> & {
  inset?: boolean
}) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      data-inset={inset}
      className={cn(
        "relative flex cursor-default items-center gap-1.5 rounded-md py-1 pe-8 ps-1.5 text-sm outline-hidden select-none focus:text-accent-foreground focus:[&_svg]:text-accent-foreground data-inset:ps-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        ITEM_HIGHLIGHT,
        className
      )}
      {...props}
    >
      <span
        className="pointer-events-none absolute end-2 flex items-center justify-center"
        data-slot="dropdown-menu-radio-item-indicator"
      >
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon
          />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.RadioItem>
  )
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label> & {
  inset?: boolean
}) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn(
        "px-1.5 py-1 text-xs font-medium text-muted-foreground data-inset:ps-7",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}

// The text of an item that explains itself: its label, then a short hint under it.
function DropdownMenuItemText({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span>{label}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </span>
  )
}

function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        "ms-auto text-xs tracking-widest text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuSub({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <SubOpenContext.Provider value={isOpen}>
      <DropdownMenuPrimitive.Sub data-slot="dropdown-menu-sub" open={isOpen} onOpenChange={setOpen} {...props} />
    </SubOpenContext.Provider>
  )
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  onFocus,
  onBlur,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & {
  inset?: boolean
}) {
  const open = React.useContext(SubOpenContext) === true
  const glide = useGlide(true, open)
  const lit = useLit()
  return (
    <DropdownMenuPrimitive.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      onFocus={chain(onFocus, glide?.onFocus, lit.onFocus)}
      onBlur={chain(onBlur, glide?.onBlur, lit.onBlur)}
      className={cn(
        "relative isolate flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:text-accent-foreground not-data-[variant=destructive]:focus:[&_svg]:text-accent-foreground data-inset:ps-7 data-[state=open]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        !glide && cn(ITEM_HIGHLIGHT, "data-[state=open]:bg-popover-hover"),
        className
      )}
      {...props}
    >
      {glide?.highlight}
      <ItemLitContext.Provider value={lit.lit || open}>{children}</ItemLitContext.Provider>
      <ChevronRightIcon className="ms-auto" />
    </DropdownMenuPrimitive.SubTrigger>
  )
}

const SUB_CONTENT = "z-50 min-w-[96px] origin-(--radix-dropdown-menu-content-transform-origin) overflow-hidden rounded-xl bg-popover p-1 text-popover-foreground shadow-(--shadow-popover) outline-hidden"

function DropdownMenuSubContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  const open = React.useContext(SubOpenContext)
  if (open === null)
    return (
      <DropdownMenuPrimitive.SubContent data-slot="dropdown-menu-sub-content" className={cn(SUB_CONTENT, className)} {...props}>
        {children}
      </DropdownMenuPrimitive.SubContent>
    )
  return (
    <AnimatePresence>
      {open && (
        <DropdownMenuPrimitive.SubContent forceMount asChild data-slot="dropdown-menu-sub-content" {...props}>
          <motion.div {...MOTION.unfoldSide} className={cn(SUB_CONTENT, className)}>
            {children}
          </motion.div>
        </DropdownMenuPrimitive.SubContent>
      )}
    </AnimatePresence>
  )
}

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuIcon,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuItemText,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
