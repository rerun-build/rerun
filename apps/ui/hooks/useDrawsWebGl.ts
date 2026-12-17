import { useSyncExternalStore } from 'react'

let webGl: boolean | null = null
const drawsWebGl = () => (webGl ??= document.createElement('canvas').getContext('webgl2') !== null)
const noChange = () => () => {}

// Whether a shader can draw here. False on the server, which has no canvas, so the first client render matches it.
export function useDrawsWebGl(): boolean {
    return useSyncExternalStore(noChange, drawsWebGl, () => false)
}
