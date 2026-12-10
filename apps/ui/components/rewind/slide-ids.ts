export const REWIND_SLIDE_IDS = ['intro', 'hours', 'night', 'mvp', 'marathon', 'apps', 'reading', 'memory', 'persona', 'share'] as const
export type RewindSlideId = (typeof REWIND_SLIDE_IDS)[number]
