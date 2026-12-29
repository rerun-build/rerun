import { renderMermaidSvg } from './use-mermaid-svg'

// A copy of the page, about to be printed light: each diagram drawn in the dark palette is drawn again
// from its source in the light one. One after the other, since Mermaid configures itself globally; a
// diagram that cannot be drawn again keeps the picture it had.
export async function drawDiagramsLight(root: HTMLElement): Promise<void> {
    for (const picture of root.querySelectorAll<HTMLElement>('[data-diagram-picture]')) {
        const source = picture.closest('[data-diagram]')?.querySelector('code')?.textContent
        if (!source?.trim()) continue
        try {
            picture.innerHTML = await renderMermaidSvg(source, 'light')
        } catch {}
    }
}
