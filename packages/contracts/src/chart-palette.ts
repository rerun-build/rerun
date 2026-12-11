// Categorical palette of chart series, shared by all monitoring charts of the web and the app.
// Deliberately independent of the --chart-* tokens (a grey scale): here we need distinct hues, picked
// at level 500 to stay readable on both light and dark backgrounds.
export const CHART_PALETTE = ['#6366f1', '#22c55e', '#f59e0b', '#ec4899', '#06b6d4', '#a855f7', '#ef4444', '#84cc16']

// Series folded into "Other" and values with no known group.
export const CHART_FALLBACK_COLOR = '#9ca3af'

export function chartColorAt(index: number): string {
    return CHART_PALETTE[index % CHART_PALETTE.length]
}
