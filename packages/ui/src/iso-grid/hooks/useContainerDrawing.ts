'use client'

import { useState } from 'react'
import { MIN_CONTAINER_SPAN } from '../iso'
import type { Cell } from '../board-geometry'
import type { IsoGridProps } from '../types'

// Drawing a new container in 'draw' mode, from the cell pressed to the cell released.
export function useContainerDrawing(canDraw: boolean, onCreateContainerRequest: IsoGridProps['onCreateContainerRequest']) {
    const [drawStart, setDrawStart] = useState<Cell | null>(null)
    const [drawEnd, setDrawEnd] = useState<Cell | null>(null)

    const startDrawing = (cell: Cell) => {
        setDrawStart(cell)
        setDrawEnd(cell)
    }

    // Returns true when a drawing was in progress and is now over.
    const finishDrawing = () => {
        if (!drawStart || !drawEnd || !canDraw || !onCreateContainerRequest) return false
        const colStart = Math.min(drawStart.col, drawEnd.col)
        const colEnd = Math.max(drawStart.col, drawEnd.col)
        const rowStart = Math.min(drawStart.row, drawEnd.row)
        const rowEnd = Math.max(drawStart.row, drawEnd.row)

        // A drawn container respects the same floor as a resized one.
        if (colEnd - colStart >= MIN_CONTAINER_SPAN - 1 && rowEnd - rowStart >= MIN_CONTAINER_SPAN - 1) {
            onCreateContainerRequest({ colStart, rowStart, colEnd, rowEnd })
        }

        setDrawStart(null)
        setDrawEnd(null)
        return true
    }

    return { drawStart, drawEnd, startDrawing, extendDrawing: setDrawEnd, finishDrawing }
}
