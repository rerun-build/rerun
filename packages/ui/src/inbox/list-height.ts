export const LIST_DEFAULT_MAX_HEIGHT = 'min(22rem, 50dvh)'
export const LIST_MIN_HEIGHT = 160
export const LIST_MAX_HEIGHT = 576
// Header, chips and footer of the card, plus the corner row it rises from.
const LIST_CHROME_HEIGHT = 224
export const DRAG_THRESHOLD = 3
const KEYBOARD_RESIZE_STEP = 32

export type ResizeKey = 'ArrowUp' | 'ArrowDown'

export const listMaxHeightFor = (height: number | null, fallback: string) =>
    height === null ? fallback : `clamp(${LIST_MIN_HEIGHT}px, ${height}px, min(${LIST_MAX_HEIGHT}px, calc(100dvh - ${LIST_CHROME_HEIGHT}px)))`

export const clampListHeight = (height: number, viewportHeight: number) =>
    Math.min(Math.max(height, LIST_MIN_HEIGHT), Math.min(LIST_MAX_HEIGHT, viewportHeight - LIST_CHROME_HEIGHT))

export const isResizeKey = (key: string): key is ResizeKey => key === 'ArrowUp' || key === 'ArrowDown'

export const heightAfterResizeKey = (currentHeight: number, key: ResizeKey, viewportHeight: number) =>
    clampListHeight(currentHeight + (key === 'ArrowUp' ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP), viewportHeight)
