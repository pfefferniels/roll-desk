import { afterEach, describe, expect, it, vi } from 'vitest'
import { greenChannelOfImageService, manifestOfImageService, tiffsOffered, type DecodeTile } from './iiif'
import { servingStretches, tiffOf } from './tiffFixture'

const info = (scaleFactors: number[], profile = ['http://iiif.io/api/image/2/level0.json'], [width, height, tile] = [2500, 1500, 1024]) => ({
    profile,
    width,
    height,
    tiles: [{ width: tile, scaleFactors }],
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

describe('manifestOfImageService', () => {
    it('knows where Stanford keeps the manifest of the object an image belongs to', () => {
        const manifest = 'https://purl.stanford.edu/gg384dv5303/iiif/manifest'
        expect(manifestOfImageService('https://stacks.stanford.edu/image/iiif/gg384dv5303%2Fgg384dv5303_0001')).toBe(manifest)
        expect(manifestOfImageService('https://stacks.stanford.edu/image/iiif/gg384dv5303%2fgg384dv5303_0001')).toBe(manifest)
        expect(manifestOfImageService('https://stacks.stanford.edu/image/iiif/gg384dv5303/gg384dv5303_0001')).toBe(manifest)
    })

    it('knows of none for a service whose address does not tell', () => {
        expect(manifestOfImageService('https://example.org/iiif/roll')).toBeUndefined()
        expect(manifestOfImageService('https://stacks.stanford.edu/image/iiif/roll')).toBeUndefined()
    })
})

describe('tiffsOffered', () => {
    it('finds the TIFFs among what a manifest offers for download', () => {
        expect(tiffsOffered({
            sequences: [{
                rendering: [
                    { '@id': 'https://example.org/file/roll_gr.tiff', label: 'Download green channel tiff', format: 'image/tiff' },
                    { '@id': 'https://example.org/file/roll.mid', format: 'audio/midi' },
                ],
                canvases: [{
                    rendering: [{ '@id': 'https://example.org/file/roll_0001.jp2', format: 'image/jp2' }],
                    images: [{ resource: { '@id': 'https://example.org/iiif/roll/full/full/0/default.tif' } }]
                }]
            }]
        })).toEqual(['https://example.org/file/roll_gr.tiff'])
    })

    it('reads a manifest of either version, and a rendering that stands alone', () => {
        expect(tiffsOffered({
            rendering: { id: 'https://example.org/roll.tif', type: 'Image' },
            items: [{ rendering: [{ id: 'https://example.org/download/7', format: 'image/tiff' }] }]
        })).toEqual(['https://example.org/roll.tif', 'https://example.org/download/7'])
    })

    it('finds none in what is no manifest', () => {
        expect(tiffsOffered('not found')).toEqual([])
        expect(tiffsOffered({ rendering: 'https://example.org/roll.tif' })).toEqual([])
    })
})

describe('greenChannelOfImageService, where the library offers the scan as a TIFF', () => {
    const service = 'https://stacks.stanford.edu/image/iiif/bb111cc2222%2Fbb111cc2222_0001'
    const manifestUrl = 'https://purl.stanford.edu/bb111cc2222/iiif/manifest'
    const tiffUrl = 'https://stacks.stanford.edu/file/bb111cc2222/bb111cc2222_gr.tiff'
    const manifest = { sequences: [{ rendering: [{ '@id': tiffUrl, format: 'image/tiff' }] }] }

    // A scan of four bands of three tiles.
    const [cols, rows, tile] = [300, 400, 128]

    /** A grey TIFF of the scan the service shows, or of what `green` gives instead. */
    const tiff = (green = greenAt, width = cols) =>
        tiffOf({ rows, cols: width, samplesPerPixel: 1, sample: green }, { rowsPerStrip: rows })

    /** The library: the image service, the manifest of the object, and the file. */
    const library = (file: Blob | undefined, { offered = manifest, whole = false }: { offered?: unknown, whole?: boolean } = {}) => {
        const stretches = servingStretches(tiffUrl, file ?? new Blob([]), { whole })
        const fetchAny = vi.fn(async (url: string, init?: RequestInit) => {
            if (url === tiffUrl && !file) throw new TypeError('Failed to fetch')
            if (url === manifestUrl) return offered ? new Response(JSON.stringify(offered)) : new Response(null, { status: 404 })
            if (url.endsWith('/info.json')) return new Response(JSON.stringify(info([1, 2], ['http://iiif.io/api/image/2/level2.json'], [cols, rows, tile])))
            return await stretches.answer(url, init) ?? new Response(url)
        })
        vi.stubGlobal('fetch', fetchAny)
        const tilesAsked = () => fetchAny.mock.calls.map(([url]) => url).filter(url => /\/default\.(jpg|png)$/.test(url))
        return { fetchAny: fetchAny as unknown as typeof fetch, tilesAsked, stretches }
    }

    const greenOf = async (url: string, fetchAny: typeof fetch) => {
        const channel = await greenChannelOfImageService(url, decode, fetchAny)
        const green = new Uint8Array(channel.rows * channel.cols)
        for await (const band of channel.bands()) green.set(band.data, band.row * channel.cols)
        return { channel, green }
    }

    const expected = Uint8Array.from({ length: rows * cols }, (_, i) => greenAt(Math.floor(i / cols), i % cols))

    it('reads the file rather than the tiles', async () => {
        const { fetchAny, tilesAsked, stretches } = library(tiff())
        const { channel, green } = await greenOf(service, fetchAny)
        expect([channel.rows, channel.cols]).toEqual([rows, cols])
        expect(green).toEqual(expected)
        // The tiles of two bands are looked at, to see that the file shows the same; none is asked for as a PNG.
        expect(tilesAsked()).toHaveLength(6)
        expect(tilesAsked().every(url => url.endsWith('.jpg'))).toBe(true)
        expect(stretches.asked.length).toBeGreaterThan(0)
    })

    it.each([
        ['lies mirrored', () => library(tiff((r, c) => greenAt(r, cols - 1 - c)))],
        ['lies upside down', () => library(tiff((r, c) => greenAt(rows - 1 - r, c)))],
        ['is of another size', () => library(tiff(greenAt, cols - 4))],
        ['is not sent in stretches', () => library(tiff(), { whole: true })],
        ['is no TIFF', () => library(new Blob(['<html>Not found</html>']))],
        ['cannot be reached', () => library(undefined)],
    ])('reads the tiles where the file %s', async (_, make) => {
        const { fetchAny, tilesAsked } = make()
        const { green } = await greenOf(service, fetchAny)
        expect(green).toEqual(expected)
        expect(tilesAsked().filter(url => url.endsWith('.png'))).toHaveLength(12)
    })

    it.each([
        ['offers no TIFF', { sequences: [{ rendering: [{ '@id': 'https://example.org/roll.mid', format: 'audio/midi' }] }] }],
        ['is not to be had', null],
    ])('reads the tiles where the manifest %s', async (_, offered) => {
        const { fetchAny, tilesAsked, stretches } = library(tiff(), { offered })
        const { green } = await greenOf(service, fetchAny)
        expect(green).toEqual(expected)
        expect(stretches.asked).toHaveLength(0)
        expect(tilesAsked()).toHaveLength(12)
    })

    it('does not look for a file where the address of the service tells of no manifest', async () => {
        const { fetchAny, stretches } = library(tiff())
        const { green } = await greenOf('https://example.org/iiif/roll', fetchAny)
        expect(green).toEqual(expected)
        expect(stretches.asked).toHaveLength(0)
        expect((fetchAny as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([url]) => url as string)).not.toContain(manifestUrl)
    })
})
