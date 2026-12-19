import { describe, expect, it } from 'vitest'
import { greenChannelOfTiff, greenChannelOfTiffAt } from './tiff'
import type { GreenChannel } from './greenChannel'
import { tiffOf, servingStretches, stretchAsked, type Image } from './tiffFixture'

const rgb: Image = {
    rows: 600,
    cols: 7,
    samplesPerPixel: 3,
    sample: (r, c, s) => s === 1 ? (r * 7 + c) % 251 : 255 - s,
}

const greenOfAll = async (channel: GreenChannel): Promise<number[]> => {
    const green = new Array<number>(channel.rows * channel.cols)
    for await (const band of channel.bands()) {
        band.data.forEach((value, i) => { green[band.row * channel.cols + i] = value })
    }
    return green
}

const expectedGreen = (image: Image) =>
    Array.from({ length: image.rows * image.cols }, (_, i) =>
        image.sample(Math.floor(i / image.cols), i % image.cols, image.samplesPerPixel === 1 ? 0 : 1))

describe('greenChannelOfTiff', () => {
    it('reads the green samples of an RGB scan in one strip', async () => {
        const channel = await greenChannelOfTiff(tiffOf(rgb, { rowsPerStrip: rgb.rows }))
        expect([channel.rows, channel.cols]).toEqual([600, 7])
        expect(await greenOfAll(channel)).toEqual(expectedGreen(rgb))
    })

    it('follows strips that lie out of order in the file', async () => {
        const blob = tiffOf(rgb, { rowsPerStrip: 100, stripOrder: [3, 0, 5, 1, 4, 2] })
        expect(await greenOfAll(await greenChannelOfTiff(blob))).toEqual(expectedGreen(rgb))
    })

    it('reads a big-endian BigTIFF', async () => {
        const blob = tiffOf(rgb, { rowsPerStrip: 1, big: true, little: false })
        expect(await greenOfAll(await greenChannelOfTiff(blob))).toEqual(expectedGreen(rgb))
    })

    it('reads a grey scan as its only channel', async () => {
        const grey: Image = { rows: 300, cols: 5, samplesPerPixel: 1, sample: (r, c) => (r + c) % 256 }
        const channel = await greenChannelOfTiff(tiffOf(grey, { rowsPerStrip: 64 }))
        expect(await greenOfAll(channel)).toEqual(expectedGreen(grey))
    })

    it('refuses what is not a TIFF', async () => {
        await expect(greenChannelOfTiff(new Blob(['not an image at all']))).rejects.toThrow('not a TIFF')
    })
})

describe('greenChannelOfTiffAt', () => {
    const url = 'https://example.org/file/roll_gr.tiff'
    const grey: Image = { rows: 300, cols: 5, samplesPerPixel: 1, sample: (r, c) => (r * 5 + c) % 256 }

    /** `fetch` of the file alone. */
    const fetching = (file: Blob, options?: { whole?: boolean }) => {
        const server = servingStretches(url, file, options)
        const fetchBytes = (async (address: string, init?: RequestInit) =>
            await server.answer(address, init) ?? new Response(null, { status: 404 })) as typeof fetch
        return { ...server, fetchBytes }
    }

    it('reads the green samples from the stretches of the file it asks for', async () => {
        const file = tiffOf(rgb, { rowsPerStrip: 100, stripOrder: [3, 0, 5, 1, 4, 2] })
        const { asked, fetchBytes } = fetching(file)
        const channel = await greenChannelOfTiffAt(url, fetchBytes)
        expect([channel.rows, channel.cols]).toEqual([600, 7])
        expect(await greenOfAll(channel)).toEqual(expectedGreen(rgb))
        // Never the file whole: the pixels are asked for a strip at a time.
        expect(Math.max(...asked.map(([from, to]) => to - from + 1))).toBe(100 * 7 * 3)
    })

    it('hands the bands over in their order, asked for ahead', async () => {
        const file = tiffOf(grey, { rowsPerStrip: grey.rows })
        const server = servingStretches(url, file)
        let atOnce = 0
        let most = 0
        // The later a stretch lies in the file, the sooner it is answered.
        const fetchBytes = (async (address: string, init?: RequestInit) => {
            atOnce++
            most = Math.max(most, atOnce)
            const response = await server.answer(address, init)
            const [from] = stretchAsked(init) ?? [0]
            await new Promise(resolve => setTimeout(resolve, Math.max(0, 20 - from / 100)))
            atOnce--
            return response ?? new Response(null, { status: 404 })
        }) as typeof fetch

        const channel = await greenChannelOfTiffAt(url, fetchBytes, { bandBytes: 10 * grey.cols })
        const rows: number[] = []
        for await (const band of channel.bands()) rows.push(band.row)
        expect(rows).toEqual(Array.from({ length: 30 }, (_, i) => i * 10))
        expect(most).toBe(16)
    })

    it('reads any rows on their own', async () => {
        const { fetchBytes } = fetching(tiffOf(grey, { rowsPerStrip: 64 }))
        const channel = await greenChannelOfTiffAt(url, fetchBytes)
        const band = await channel.read(120, 20)
        expect([band.row, band.height]).toEqual([120, 20])
        expect([...band.data]).toEqual(expectedGreen(grey).slice(120 * 5, 140 * 5))
    })

    it('refuses a server that sends the whole file whatever is asked', async () => {
        const { fetchBytes } = fetching(tiffOf(grey, { rowsPerStrip: 64 }), { whole: true })
        await expect(greenChannelOfTiffAt(url, fetchBytes)).rejects.toThrow('not sent in the stretches asked for')
    })

    /**
     * `fetch` of the file, but that the band which holds row 100 is
     * answered by `instead` the first `times` it is asked for.
     */
    const failingAtRow100 = (instead: () => Promise<Response>, times = Infinity) => {
        const server = servingStretches(url, tiffOf(grey, { rowsPerStrip: grey.rows }))
        const row100 = 8 + 100 * grey.cols
        let failed = 0
        const waited: number[] = []
        const fetchBytes = (async (address: string, init?: RequestInit) => {
            const [from, to] = stretchAsked(init) ?? [0, 0]
            return to - from + 1 === 10 * grey.cols && from <= row100 && row100 <= to && failed++ < times
                ? instead()
                : await server.answer(address, init) ?? new Response(null, { status: 404 })
        }) as typeof fetch
        const wait = (ms: number) => { waited.push(ms); return Promise.resolve() }
        return { fetchBytes, wait, waited }
    }

    const rowsRead = async (channel: GreenChannel, rows: number[] = []) => {
        for await (const band of channel.bands()) rows.push(band.row)
        return rows
    }

    it('reports a stretch the server does not send when its turn comes', async () => {
        const { fetchBytes, wait } = failingAtRow100(() => Promise.resolve(new Response(null, { status: 404 })))
        const channel = await greenChannelOfTiffAt(url, fetchBytes, { bandBytes: 10 * grey.cols, wait })
        const rows: number[] = []
        await expect(rowsRead(channel, rows)).rejects.toThrow('answered 404')
        expect(rows).toEqual(Array.from({ length: 10 }, (_, i) => i * 10))
    })

    it.each([
        ['is busy', () => Promise.resolve(new Response(null, { status: 429 }))],
        ['cannot be reached', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('asks again for a stretch when the server %s, waiting longer each time', async (_, instead) => {
        const { fetchBytes, wait, waited } = failingAtRow100(instead, 3)
        const channel = await greenChannelOfTiffAt(url, fetchBytes, { bandBytes: 10 * grey.cols, wait })
        expect(await greenOfAll(channel)).toEqual(expectedGreen(grey))
        expect(waited).toEqual([1000, 2000, 4000])
    })

    it('does not wait on a file that cannot be had at all', async () => {
        const waited: number[] = []
        const fetchBytes = (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch
        await expect(greenChannelOfTiffAt(url, fetchBytes, { wait: ms => { waited.push(ms); return Promise.resolve() } }))
            .rejects.toThrow('not to be had')
        expect(waited).toEqual([])
    })

    it('gives up on a server that stays busy', async () => {
        const { fetchBytes, wait, waited } = failingAtRow100(() => Promise.resolve(new Response(null, { status: 503 })))
        const channel = await greenChannelOfTiffAt(url, fetchBytes, { bandBytes: 10 * grey.cols, wait })
        await expect(rowsRead(channel)).rejects.toThrow('the server is busy, or the line fails')
        expect(waited).toEqual([1000, 2000, 4000, 8000, 16000])
    })
})
