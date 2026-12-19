"use client"

import * as React from "react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"
import { Check, MinusIcon } from '../icons'

import { cn } from '../cn'
import { CHIP_LAYER } from '../primitives/chip-layer'

type CheckboxSize = "sm" | "default"
type CheckboxVariant = "light" | "brand"

const rootSizeClass: Record<CheckboxSize, string> = {
  sm: "size-4 rounded-[5px]",
  default: "size-6 rounded-md",
}

const indicatorSizeClass: Record<CheckboxSize, string> = {
  sm: "size-2.5",
  default: "size-3.5",
}

const checkedTone: Record<CheckboxVariant, string> = {
  light: "badge-beam--green",
  brand: "badge-beam--brand",
}

const ON = "group-data-[state=checked]/checkbox:opacity-100 group-data-[state=indeterminate]/checkbox:opacity-100"
const OFF = "group-data-[state=checked]/checkbox:opacity-0 group-data-[state=indeterminate]/checkbox:opacity-0"

const BOX = "group/checkbox badge-beam relative inline-flex shrink-0 items-center justify-center"
const MARK = "relative flex items-center justify-center text-(--badge-fg) transition-[opacity,scale] ease-standard duration-(--motion-base) data-[state=unchecked]:scale-50 data-[state=unchecked]:opacity-0"

function Chips() {
  return (
    <>
      <span aria-hidden className={cn(CHIP_LAYER, "badge-beam badge-beam--neutral group-aria-invalid/checkbox:[--badge-hue:var(--destructive)]", OFF)}>
        <span className="border-beam badge-fade-ring" />
      </span>
      <span aria-hidden className={cn(CHIP_LAYER, "opacity-0", ON)}>
        <span className="border-beam badge-fade-ring" />
      </span>
    </>
  )
}

function Ticks({ size }: { size: CheckboxSize }) {
  return (
    <>
      <Check className={cn(indicatorSizeClass[size], "group-data-[state=indeterminate]/checkbox:hidden")} strokeWidth={3} />
      <MinusIcon className={cn(indicatorSizeClass[size], "hidden group-data-[state=indeterminate]/checkbox:block")} strokeWidth={3} />
    </>
  )
}

// The box wears the Badge, like the Switch: the neutral chip while unticked, the green one once
// ticked, the two layers cross-fading; a box marked invalid wears the red chip.
function Checkbox({
  className,
  size = "default",
  variant = "light",
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root> & {
  size?: CheckboxSize
  variant?: CheckboxVariant
}) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        BOX,
        "peer cursor-pointer outline-none transition-[scale] ease-standard duration-(--motion-fast) active:not-disabled:scale-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
        checkedTone[variant],
        rootSizeClass[size],
        className
      )}
      {...props}
    >
      <Chips />
      <CheckboxPrimitive.Indicator forceMount className={MARK}>
        <Ticks size={size} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

// The same box, drawn only: for an option of a list that is itself the button, where a real
// checkbox would be a button inside a button.
function CheckboxMark({ checked, size = "default", variant = "light", className }: { checked: boolean; size?: CheckboxSize; variant?: CheckboxVariant; className?: string }) {
  const state = checked ? "checked" : "unchecked"
  return (
    <span aria-hidden data-state={state} className={cn(BOX, checkedTone[variant], rootSizeClass[size], className)}>
      <Chips />
      <span data-state={state} className={MARK}>
        <Ticks size={size} />
      </span>
    </span>
  )
}

export { Checkbox, CheckboxMark }
