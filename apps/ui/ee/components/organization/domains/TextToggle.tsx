import type { ReactNode } from 'react'

// A question under a task, which opens its answer in place.
export function TextToggle({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
    return (
        <button type="button" aria-expanded={open} onClick={onToggle} className="self-start rounded-md text-start text-sm text-muted-foreground underline decoration-foreground/20 underline-offset-4 transition-colors duration-(--motion-fast) ease-standard outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
            {children}
        </button>
    )
}
