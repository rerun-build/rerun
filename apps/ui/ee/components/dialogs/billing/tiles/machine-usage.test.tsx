import type { MachineReading } from '@rerun/contracts'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { MachineGauges, MachineUsage } from './MachineUsage'

const usageOf = (machine: MachineReading | null) => renderToStaticMarkup(createElement(MachineUsage, { size: 'small', diskGib: 20, machine }))
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const count = (html: string, needle: string) => html.split(needle).length - 1

const LIVE: MachineReading = { size: 'small', diskGib: 20, usedDiskGib: 6.4, usage: { usedMemoryGib: 2.5, memoryGib: 8, cpuShare: 0.24, vcpus: 2 } }

describe('MachineUsage', () => {
    it('shows the disk, the memory and the CPU of the last minute, each with its share', () => {
        const html = usageOf(LIVE)
        expect(text(html)).toContain('Disk 32% · 6.4 of 20 GB')
        expect(text(html)).toContain('Memory 31% · 2.5 of 8 GB')
        expect(text(html)).toContain('CPU 24% · 2 vCPU')
        expect(html).toContain('aria-valuenow="32"')
        expect(html).toContain('aria-valuenow="31"')
        expect(html).toContain('aria-valuenow="24"')
        expect(html).not.toContain('var(--warning)')
        expect(html).not.toContain('var(--destructive)')
    })

    it('turns a meter orange from 80% and red from 90%', () => {
        const html = usageOf({ ...LIVE, usedDiskGib: 16, usage: { usedMemoryGib: 7.2, memoryGib: 8, cpuShare: 0.85, vcpus: 2 } })
        expect(count(html, 'var(--warning))')).toBe(2)
        expect(count(html, 'var(--destructive))')).toBe(1)
    })

    it('colours a meter by the percent it shows, never by a share just under it', () => {
        const html = usageOf({ ...LIVE, usedDiskGib: 15.92, usage: { usedMemoryGib: 7.16, memoryGib: 8, cpuShare: 0.24, vcpus: 2 } })
        expect(text(html)).toContain('Disk 80% · 16 of 20 GB')
        expect(text(html)).toContain('Memory 90% · 7.2 of 8 GB')
        expect(count(html, 'var(--warning))')).toBe(1)
        expect(count(html, 'var(--destructive))')).toBe(1)
    })

    it('gives only the totals of memory and CPU for a stopped machine or a stale sample, the disk keeping its last reading', () => {
        const html = usageOf({ ...LIVE, usage: null })
        expect(text(html)).toContain('Disk 32% · 6.4 of 20 GB')
        expect(text(html)).toContain('Memory 8 GB')
        expect(text(html)).toContain('CPU 2 vCPU')
        expect(count(html, 'aria-valuenow="0"')).toBe(2)
    })

    it('gives only the totals of the size for a machine that never reported', () => {
        const html = usageOf(null)
        expect(text(html)).toContain('Disk 20 GB')
        expect(text(html)).toContain('Memory 8 GB')
        expect(text(html)).not.toContain('%')
    })
})

describe('MachineGauges', () => {
    const gaugesOf = (machine: MachineReading | null) => renderToStaticMarkup(createElement(MachineGauges, { size: 'small', diskGib: 20, machine }))

    it('draws the same three meters as short bars, what each one is and how full it is in its label', () => {
        const html = gaugesOf({ ...LIVE, usedDiskGib: 16 })
        expect(html).toContain('aria-label="Disk: 80%"')
        expect(html).toContain('aria-label="Memory: 31%"')
        expect(html).toContain('aria-label="CPU: 24%"')
        expect(count(html, 'var(--warning))')).toBe(1)
    })

    it('names a meter without a share when the machine never reported it', () => {
        const html = gaugesOf({ ...LIVE, usage: null })
        expect(html).toContain('aria-label="Memory"')
        expect(html).toContain('aria-label="CPU"')
    })
})
