import { afterEach, describe, expect, it, vi } from 'vitest'
import { greenChannelOfImageService, type DecodeTile } from './iiif'

const info = (scaleFactors: number[], profile = ['http://iiif.io/api/image/2/level0.json']) => ({
    profile,
    width: 2500,
    height: 1500,
    tiles: [{ width: 1024, scaleFactors }],
})

/** A tile whose green value at each pixel is its column and row in the scan, folded into a byte. */
const tileFor = (url: string) => {
    const [x, y, width, height] = /\/(\d+),(\d+),(\d+),(\d+)\//.exec(url)!.slice(1).map(Number) as [number, number, number, number]
    return { x, y, width, height }
}

const greenAt = (r: number, c: number) => (r * 3 + c) % 256

/** The service, answering for each tile with a blob that names it, decoded by the fake decoder below. */
const serving = (scaleFactors: number[], profile?: string[]) => vi.fn((url: string) => Promise.resolve(
    url.endsWith('/info.json')
        ? new Response(JSON.stringify(info(scaleFactors, profile)))
        : new Response(url)
))

const decode: DecodeTile = async image => {
    const { x, y, width, height } = tileFor(await image.text())
    const rgba = new Uint8Array(width * height * 4)
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            rgba.set([0, greenAt(y + r, x + c), 255, 255], (r * width + c) * 4)
        }
    }
    return { width, height, rgba }
}

afterEach(() => vi.unstubAllGlobals())

describe('greenChannelOfImageService', () => {
    it('puts the tiles at full size together into bands of rows', async () => {
        const fetchTile = serving([1, 2, 4])
        vi.stubGlobal('fetch', fetchTile)
        const channel = await greenChannelOfImageService('https://example.org/iiif/roll', decode, fetchTile as unknown as typeof fetch)
        expect([channel.rows, channel.cols]).toEqual([1500, 2500])

        const bands = []
        for await (const band of channel.bands()) bands.push(band)
        expect(bands.map(band => [band.row, band.height])).toEqual([[0, 1024], [1024, 476]])

        for (const band of bands) {
            for (const [r, c] of [[0, 0], [band.height - 1, 2499], [17, 1024], [band.height - 1, 1023]] as const) {
                expect(band.data[r * 2500 + c]).toBe(greenAt(band.row + r, c))
            }
        }
        expect(fetchTile.mock.calls.map(([url]) => url))
            .toContain('https://example.org/iiif/roll/2048,1024,452,476/452,/0/default.jpg')
    })

    it('asks a server that renders its tiles for PNGs', async () => {
        const fetchTile = serving([1, 2], ['http://iiif.io/api/image/2/level2.json'])
        vi.stubGlobal('fetch', fetchTile)
        const channel = await greenChannelOfImageService('https://example.org/iiif/roll', decode, fetchTile as unknown as typeof fetch)
        for await (const band of channel.bands()) expect(band.height).toBeGreaterThan(0)
        const tiles = fetchTile.mock.calls.map(([url]) => url).filter(url => !url.endsWith('info.json'))
        expect(tiles.every(url => url.endsWith('/0/default.png'))).toBe(true)
    })

    it('refuses a service that offers the scan only reduced', async () => {
        vi.stubGlobal('fetch', serving([2, 4, 8]))
        await expect(greenChannelOfImageService('https://example.org/iiif/roll', decode))
            .rejects.toThrow('at 1/2 of its size at most')
    })
})
