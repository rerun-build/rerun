import type { ITheme } from '@xterm/xterm'

const ink = (color: string, share: number) => `color-mix(in oklab, ${color} ${share}%, var(--background))`

// The sixteen colours a program prints with, out of the theme's own. xterm keeps each readable on the
// background (`minimumContrastRatio`).
const COLORS = {
    background: 'var(--background)',
    foreground: ink('var(--foreground)', 85),
    cursor: 'var(--foreground)',
    cursorAccent: 'var(--background)',
    selectionBackground: ink('var(--ring)', 35),
    black: 'var(--muted-foreground)',
    red: 'var(--destructive)',
    green: 'var(--success)',
    yellow: 'var(--warning)',
    blue: 'var(--brand-text)',
    magenta: 'var(--attention)',
    cyan: 'var(--info)',
    white: ink('var(--foreground)', 85),
    brightBlack: 'var(--muted-foreground)',
    brightRed: 'var(--destructive)',
    brightGreen: 'var(--success)',
    brightYellow: 'var(--warning)',
    brightBlue: 'var(--brand-text)',
    brightMagenta: 'var(--attention)',
    brightCyan: 'var(--info)',
    brightWhite: 'var(--foreground)',
} satisfies ITheme

// xterm draws with plain colours: each variable is read as the page paints it now.
export function readTerminalTheme(host: HTMLElement): ITheme {
    const probe = host.appendChild(document.createElement('span'))
    const theme = Object.fromEntries(
        Object.entries(COLORS).map(([name, color]) => {
            probe.style.color = color
            return [name, getComputedStyle(probe).color]
        }),
    )
    probe.remove()
    return theme
}
