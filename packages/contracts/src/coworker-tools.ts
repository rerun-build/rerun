import type { ToolGesture } from './coworker-act.js'

// The object a coworker holds while it works, drawn alike by the web kit and the mobile app: each layer
// is one picture in a 24-unit box, moved whole by a transform. Every shape is ringed in white, so the
// object reads on any theme and in front of any colour of coworker.
export type CoworkerToolShape = { d: string; fill?: string; stroke?: string; width?: number; ringed?: boolean }
export type CoworkerToolLayer = { id: string; origin: readonly [number, number]; shapes: readonly CoworkerToolShape[] }

// `side` and `at` are shares of the coworker's square: the side of the object, and its top start corner.
export type CoworkerTool = { side: number; at: readonly [number, number]; layers: readonly CoworkerToolLayer[] }

export const COWORKER_TOOL_BOX = 24
export const COWORKER_TOOL_RING = { color: '#ffffff', width: 2.4 }

const INK = '#1d2333'
const PAPER = '#ffffff'
const RULE = '#9aa3b8'
const BLUE = '#2f7ff0'

const CENTRE = [12, 12] as const

const PENCIL: CoworkerToolLayer = {
    id: 'pencil',
    origin: [5, 17],
    shapes: [
        { d: 'M5 17 L5.9 12.7 L10.7 6.3 L11.9 4.7 L14.9 6.9 L13.7 8.5 L8.9 14.9 Z', fill: INK, ringed: true },
        { d: 'M5.9 12.7 L10.7 6.3 L13.7 8.5 L8.9 14.9 Z', fill: '#ffb81f' },
        { d: 'M5 17 L5.9 12.7 L8.9 14.9 Z', fill: '#f6d7a4' },
        { d: 'M5 17 L5.3 15.5 L6.4 16.3 Z', fill: INK },
        { d: 'M10.7 6.3 L11.9 4.7 L14.9 6.9 L13.7 8.5 Z', fill: '#ff7f96' },
    ],
}

export const COWORKER_TOOLS: Record<ToolGesture, CoworkerTool> = {
    writing: {
        side: 0.62,
        at: [0.76, 0.43],
        layers: [
            {
                id: 'page',
                origin: CENTRE,
                shapes: [
                    { d: 'M4 8 H17 A2 2 0 0 1 19 10 V20.5 A2 2 0 0 1 17 22.5 H4 A2 2 0 0 1 2 20.5 V10 A2 2 0 0 1 4 8 Z', fill: PAPER, stroke: RULE, width: 1, ringed: true },
                    { d: 'M5 12.5 H12', stroke: RULE, width: 1.7 },
                ],
            },
            { id: 'line', origin: [5, 17], shapes: [{ d: 'M5 17.4 H15', stroke: INK, width: 1.9 }] },
            PENCIL,
        ],
    },
    reading: {
        side: 0.64,
        at: [0.75, 0.41],
        layers: [
            {
                id: 'book',
                origin: CENTRE,
                shapes: [
                    { d: 'M1.5 7.5 Q7.5 5.6 12 8 Q16.5 5.6 22.5 7.5 V21 Q16.5 19.2 12 21.6 Q7.5 19.2 1.5 21 Z', fill: BLUE, ringed: true },
                    { d: 'M3 7.2 Q8 5.8 12 8.2 V19.8 Q8 17.6 3 19 Z', fill: PAPER },
                    { d: 'M21 7.2 Q16 5.8 12 8.2 V19.8 Q16 17.6 21 19 Z', fill: PAPER },
                    { d: 'M5 10.3 L9.8 11 M5 13.6 L9.8 14.3 M19 10.3 L14.2 11 M19 13.6 L14.2 14.3', stroke: RULE, width: 1.5 },
                    { d: 'M12 8.2 V19.8', stroke: RULE, width: 0.8 },
                ],
            },
            { id: 'leaf', origin: [12, 14], shapes: [{ d: 'M21 7.2 Q16 5.8 12 8.2 V19.8 Q16 17.6 21 19 Z', fill: '#e6ebf5', stroke: RULE, width: 0.6 }] },
        ],
    },
    searching: {
        side: 0.54,
        at: [0.275, 0.455],
        layers: [
            {
                id: 'lens',
                origin: [10, 10],
                shapes: [
                    { d: 'M15.2 15.2 L20.4 20.4', stroke: INK, width: 3.6, ringed: true },
                    { d: 'M17 10 A7 7 0 1 1 3 10 A7 7 0 1 1 17 10 Z', stroke: INK, width: 2.2, ringed: true },
                    { d: 'M17 10 A7 7 0 1 1 3 10 A7 7 0 1 1 17 10 Z', fill: 'rgba(214, 233, 255, 0.2)' },
                    { d: 'M6.2 9.4 A4 4 0 0 1 9.4 6.2', stroke: '#ffffff', width: 1.5 },
                ],
            },
        ],
    },
    running: {
        side: 0.62,
        at: [0.76, 0.42],
        layers: [
            {
                id: 'screen',
                origin: CENTRE,
                shapes: [
                    { d: 'M4.5 5.5 H19.5 A3 3 0 0 1 22.5 8.5 V18.5 A3 3 0 0 1 19.5 21.5 H4.5 A3 3 0 0 1 1.5 18.5 V8.5 A3 3 0 0 1 4.5 5.5 Z', fill: INK, ringed: true },
                    { d: 'M5.6 9.8 L8.9 13.1 L5.6 16.4', stroke: '#4ade80', width: 2 },
                ],
            },
            { id: 'typed', origin: [11.5, 16.4], shapes: [{ d: 'M11.6 16.4 H18.2', stroke: '#ffffff', width: 2 }] },
        ],
    },
    clicking: {
        side: 0.6,
        at: [0.7, 0.46],
        layers: [
            { id: 'ring', origin: [8, 7], shapes: [{ d: 'M14 7 A6 6 0 1 1 2 7 A6 6 0 1 1 14 7 Z', stroke: BLUE, width: 1.8 }] },
            { id: 'cursor', origin: [8, 7], shapes: [{ d: 'M8 7 V20.6 L11.5 17.5 L13.9 22.6 L16.7 21.3 L14.4 16.4 L19 16 Z', fill: INK, stroke: INK, width: 0.8, ringed: true }] },
        ],
    },
    sending: {
        side: 0.62,
        at: [0.74, 0.36],
        layers: [
            {
                id: 'plane',
                origin: CENTRE,
                shapes: [
                    { d: 'M2 11.6 L22 3 L15.4 20.6 L10.9 14.9 Z', fill: '#7cbcff', ringed: true },
                    { d: 'M22 3 L10.9 14.9 L15.4 20.6 Z', fill: BLUE },
                    { d: 'M22 3 L10.9 14.9 L10.6 19.4 L13 17.6', fill: '#1b56b3' },
                ],
            },
        ],
    },
    using: {
        side: 0.58,
        at: [0.76, 0.45],
        layers: [
            {
                id: 'wrench',
                origin: [17, 7],
                shapes: [
                    {
                        d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
                        fill: '#b4bfd2',
                        stroke: INK,
                        width: 1.5,
                        ringed: true,
                    },
                ],
            },
        ],
    },
}
