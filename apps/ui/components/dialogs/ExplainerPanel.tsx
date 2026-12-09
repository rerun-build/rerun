'use client'

import { GlassStatus } from '@rerun/ui/primitives'

export type ExplainerPoint = {
    label: string
    description: string
}

// Right-hand column shared by the create dialogs: a title and a list of checkpoints, instead of a
// live preview.
export function ExplainerPanel({ title, points }: { title: string; points: readonly ExplainerPoint[] }) {
    return (
        <div className="hidden flex-col justify-center border-s bg-muted/30 p-8 sm:flex">
            <h3 className="mb-6 text-lg font-medium">{title}</h3>
            <ul className="flex flex-col gap-4">
                {points.map(point => (
                    <li key={point.label} className="flex items-start gap-3">
                        <ExplainerCheck />
                        <div className="min-w-0">
                            <p className="text-sm font-medium">{point.label}</p>
                            <p className="text-sm text-muted-foreground">{point.description}</p>
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    )
}

// The house's glass check, the size of an explainer's lines.
export function ExplainerCheck() {
    return <GlassStatus size="md" className="mt-0.5" />
}
