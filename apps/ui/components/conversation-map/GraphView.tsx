'use client'

import { memo, useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FocusCenterIcon, MinusIcon, PlusIcon } from '@/lib/icons'
import type { Graph } from './graph'
import { mountGraph, type MapSnapshot } from './interaction'
import type { MapFilters } from './paint'

type Props = MapFilters & {
    graph: Graph
    colors: Map<string, string>
    title: string
    onSelect: (id: string | null) => void
}

const PointTargets = memo(function PointTargets({ graph, colors, selected }: Pick<Props, 'graph' | 'colors' | 'selected'>) {
    return (
        <g fill="transparent" stroke="transparent" strokeWidth={13}>
            {graph.nodes.map(n => (
                <circle key={n.id} data-point={n.id} tabIndex={0} role="button" aria-label={n.title} aria-pressed={n.id === selected} vectorEffect="non-scaling-stroke" className="outline-none transition-none" style={{ color: colors.get(n.box) }} />
            ))}
        </g>
    )
})

export function GraphView({ appearance, graph, colors, title, selected, matches, linking, onSelect }: Props) {
    const t = useTranslations('kit.canvas')
    const svg = useRef<SVGSVGElement>(null)
    const canvas = useRef<HTMLCanvasElement>(null)
    const snapshot = useRef<MapSnapshot | null>(null)
    const scene = useRef<ReturnType<typeof mountGraph> | null>(null)
    useLayoutEffect(() => {
        const instance = mountGraph(svg.current!, canvas.current!, graph, snapshot.current)
        snapshot.current = null
        scene.current = instance
        return () => {
            scene.current = null
            snapshot.current = instance.dispose()
        }
    }, [graph])
    useLayoutEffect(() => {
        scene.current?.update({ appearance, selected, matches, linking, onSelect })
    }, [appearance, graph, selected, matches, linking, onSelect])
    return (
        <div className="relative min-h-0 flex-1">
            <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full bg-background text-foreground transition-none" />
            <svg ref={svg} aria-label={title} role="group" tabIndex={0} className="absolute inset-0 size-full cursor-grab touch-none select-none outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
                <PointTargets graph={graph} colors={colors} selected={selected} />
            </svg>
            <div className="absolute end-3 bottom-3 flex items-center rounded-lg border bg-background p-0.5 shadow-xs">
                <Button size="icon-sm" variant="ghost" aria-label={t('zoomOut')} onClick={() => scene.current?.zoom(0.8)}>
                    <MinusIcon className="size-4" />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={t('recenterView')} onClick={() => scene.current?.reset()}>
                    <FocusCenterIcon className="size-4" />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={t('zoomIn')} onClick={() => scene.current?.zoom(1.25)}>
                    <PlusIcon className="size-4" />
                </Button>
            </div>
        </div>
    )
}
