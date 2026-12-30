"use client"

import * as React from "react"

import { cn } from "../cn"
import { Field } from "./field"
import { useFieldSurface } from "./field-surface"

interface TextareaProps extends React.ComponentProps<"textarea"> {
  label?: string
  optional?: boolean
  helperText?: string
  hideRequired?: boolean
}

function Textarea({ className, label, optional, helperText, hideRequired, ...props }: TextareaProps) {
  const surface = useFieldSurface("self")
  return (
    <Field label={label} optional={optional} hideRequired={hideRequired} helperText={helperText} htmlFor={props.id}>
      <textarea
        data-slot="textarea"
        className={cn(
          // field-sizing-content sizes the field on its longest word: without wrap-anywhere, a long URL widens the grid around it.
          "flex field-sizing-content wrap-anywhere min-h-20 w-full px-3 py-2 text-base placeholder:text-muted-foreground md:text-sm",
          surface,
          className
        )}
        {...props}
      />
    </Field>
  )
}

export { Textarea }
export type { TextareaProps }
