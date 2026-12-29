import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'

import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { rasterizeVectorLogo } from './fetch-logo'

const svg = (attributes: string, body = '<rect width="100%" height="100%" fill="red"/>') => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attributes}>${body}</svg>`)
const square = (side: number | string) => `width="${side}" height="${side}"`

describe('rasterizeVectorLogo', () => {
    it.each([
        ['a 24 px icon', square(24)],
        ['a 1 px icon', `${square(1)} viewBox="0 0 24 24"`],
        ['a 1em icon', `${square('1em')} viewBox="0 0 24 24"`],
        ['a 14 px icon', square(14)],
        ['a size with a fraction', square(120.5)],
        ['a large one', square(4000)],
        ['one with only a viewBox', 'viewBox="0 0 24 24"'],
        ['one in points', `${square('12pt')} viewBox="0 0 12 12"`],
        ['one in millimetres', `${square('4.233mm')} viewBox="0 0 16 16"`],
        ['one in inches', `${square('0.2in')} viewBox="0 0 20 20"`],
    ])('lands %s on the target size', async (_, attributes) => {
        await expect(sharp(await rasterizeVectorLogo(svg(attributes), 512)).metadata()).resolves.toMatchObject({ format: 'png', width: 512, height: 512 })
    })

    it.each(['width="24" height="6"', 'width="72pt" height="18pt" viewBox="0 0 72 18"'])('keeps the proportions of a line of lettering (%s)', async attributes => {
        await expect(sharp(await rasterizeVectorLogo(svg(attributes), 1600)).metadata()).resolves.toMatchObject({ width: 1600, height: 400 })
    })

    it('gives any other image back untouched', async () => {
        const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).png().toBuffer())
        await expect(rasterizeVectorLogo(png, 512)).resolves.toBe(png)
    })
})

describe('what a vector may carry', () => {
    const asked: string[] = []
    const server = createServer((request, response) => {
        asked.push(request.url ?? '')
        response.end()
    })
    beforeAll(() => new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)))
    afterAll(() => void server.close())

    const pixels = async (body: string) => (await sharp(await rasterizeVectorLogo(svg(square(64), body), 64)).stats()).channels.map(channel => Math.round(channel.mean))

    it('draws past a script', async () => {
        await expect(pixels('<script>document.documentElement.innerHTML = ""</script><rect width="64" height="64" fill="red"/>')).resolves.toEqual([255, 0, 0, 255])
    })

    it('draws nothing of the machine it runs on', async () => {
        const file = path.join(process.cwd(), 'public/icon-192.png')
        for (const href of [`file://${file}`, file]) await expect(pixels(`<image href="${href}" xlink:href="${href}" width="64" height="64"/>`)).resolves.toEqual([0, 0, 0, 0])
    })

    it('asks nothing of the network', async () => {
        const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
        await expect(pixels(`<style>@import url(${origin}/a.css);</style><image href="${origin}/a.png" width="64" height="64"/>`)).resolves.toEqual([0, 0, 0, 0])
        expect(asked).toEqual([])
    })

    it('refuses an entity read from a file', async () => {
        const entity = new TextEncoder().encode(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/hosts">]><svg xmlns="http://www.w3.org/2000/svg" ${square(64)}><text y="20">&x;</text></svg>`)
        await expect(rasterizeVectorLogo(entity, 64)).rejects.toMatchObject({ code: 'imageUnreadable' })
    })
})
