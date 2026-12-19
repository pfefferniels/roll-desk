import { px } from 'linked-rolls'
import { fetchImageService, ImageService, Tile, tilesOf } from '../facsimile/IIIF'
import { greenOf, GreenChannel, RowBand } from './greenChannel'
import { greenChannelOfTiffAt, RemoteGreenChannel } from './tiff'

/** The pixels of a decoded tile, four bytes each as a canvas gives them. */
export interface DecodedTile {
    width: number
    height: number
    rgba: Uint8ClampedArray | Uint8Array
}

export type DecodeTile = (image: Blob) => Promise<DecodedTile>

/**
 * A tile decoded as it was sent: no colour profile applied, since the
 * parser's threshold is set on the scanner's own values.
 */
export const decodeInBrowser: DecodeTile = async image => {
    const bitmap = await createImageBitmap(image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No canvas to decode the tiles of the scan on.')
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    return { width: canvas.width, height: canvas.height, rgba: data }
}

/** How many bands of tiles are asked for ahead of the one being read. */
const LOOKAHEAD = 3

/**
 * Whether the service can send its tiles as PNG. A server of level 1 or
 * 2 renders tiles from its master and can; a tile pyramid cut in
 * advance has JPEGs only. The difference is the analysis: a JPEG blurs
 * the edges of the holes across the parser's threshold, which on
 * Stanford's scans splits one hole in six and specks the paper with
 * fifty times the dust, where the PNG of a tile differs from the
 * scanner's TIFF by three levels of green at most.
 */
const offersPng = (info: unknown): boolean => {
    if (typeof info !== 'object' || info === null) return false
    const { profile } = info as { profile?: unknown }
    const entries = Array.isArray(profile) ? profile : [profile]
    return entries.some(entry =>
        (typeof entry === 'string' && /level[12](\.json)?$/.test(entry))
        || (typeof entry === 'object' && entry !== null
            && Array.isArray((entry as { formats?: unknown }).formats)
            && (entry as { formats: unknown[] }).formats.includes('png')))
}

/** The tiles at full size, a row of them to a band, from the top. */
export const tileRowsOf = (service: ImageService, format: 'jpg' | 'png' = 'jpg'): Tile[][] => {
    const rows = new Map<number, Tile[]>()
    for (const tile of tilesOf(service, 1, { from: px(0), to: service.width })) {
        const inFormat = { ...tile, url: tile.url.replace(/\.jpg$/, `.${format}`) }
        rows.set(tile.y, [...rows.get(tile.y) ?? [], inFormat])
    }
    return [...rows.values()].map(row => row.sort((a, b) => a.x - b.x))
}

const readBand = async (
    tiles: Tile[],
    cols: number,
    decode: DecodeTile,
    fetchTile: typeof fetch
): Promise<RowBand> => {
    const [first] = tiles
    if (!first) throw new Error('A band of the scan has no tiles.')
    const height = first.height
    const data = new Uint8Array(height * cols)
    await Promise.all(tiles.map(async tile => {
        const response = await fetchTile(tile.url)
        if (!response.ok) throw new Error(`${tile.url} answered ${response.status}`)
        const decoded = await decode(await response.blob())
        if (decoded.width !== tile.width || decoded.height !== tile.height) {
            throw new Error(`${tile.url} came as ${decoded.width}×${decoded.height} pixels, not at full size.`)
        }
        for (let r = 0; r < tile.height; r++) {
            greenOf(
                decoded.rgba.subarray(r * tile.width * 4, (r + 1) * tile.width * 4) as Uint8Array,
                4,
                tile.width,
                data,
                r * cols + tile.x
            )
        }
    }))
    return { row: first.y, height, data }
}

/**
 * Where the manifest of the object an image service shows is found. The
 * service itself does not say, so this is known for the libraries whose
 * addresses tell: Stanford's, which names the object in the address of
 * its image.
 */
export const manifestOfImageService = (baseUrl: string): string | undefined => {
    const stanford = /^https:\/\/stacks\.stanford\.edu\/image\/iiif\/([a-z]{2}\d{3}[a-z]{2}\d{4})(?:%2F|\/)/i.exec(baseUrl)
    return stanford?.[1] ? `https://purl.stanford.edu/${stanford[1].toLowerCase()}/iiif/manifest` : undefined
}

/** The TIFFs a manifest offers for download, as `rendering` of the object or of a canvas, in its order. */
export const tiffsOffered = (manifest: unknown): string[] => {
    const found: string[] = []
    const visit = (value: unknown, key: string | undefined, depth: number) => {
        if (depth > 12 || typeof value !== 'object' || value === null) return
        if (Array.isArray(value)) {
            value.forEach(entry => visit(entry, key, depth + 1))
            return
        }
        const entry = value as Record<string, unknown>
        if (key === 'rendering') {
            const id = entry['@id'] ?? entry.id
            if (typeof id === 'string' && (entry.format === 'image/tiff' || /\.tiff?$/i.test(id)) && !found.includes(id)) {
                found.push(id)
            }
        }
        Object.entries(entry).forEach(([name, inner]) => visit(inner, name, depth + 1))
    }
    visit(manifest, undefined, 0)
    return found
}

/** How far the green of a pixel may lie from the tile's before it counts as another pixel. */
const SAME_PIXEL_WITHIN = 100

/** The share of the pixels compared that may be others: a JPEG tile of the same scan has none. */
const OTHER_PIXELS_ALLOWED = 0.002

/**
 * Whether a file holds the scan the service shows, the same way up and
 * round: the tiles of two bands, a third and two thirds down the roll,
 * are held against the rows of the file. A file of the same size that
 * lies mirrored, or is another image, would otherwise be analysed
 * without a word, its bass for its treble.
 */
const showsTheScan = async (
    file: RemoteGreenChannel,
    service: ImageService,
    decode: DecodeTile,
    fetchTile: typeof fetch
): Promise<boolean> => {
    const rows = tileRowsOf(service)
    const bands = [...new Set([Math.floor(rows.length / 3), Math.floor(2 * rows.length / 3)])]
        .map(index => rows[index])
        .filter(tiles => tiles !== undefined)
    let compared = 0
    let others = 0
    await Promise.all(bands.map(async tiles => {
        const [first] = tiles
        if (!first) return
        const [band, ...decoded] = await Promise.all([
            file.read(first.y, first.height),
            ...tiles.map(async tile => {
                const response = await fetchTile(tile.url)
                if (!response.ok) throw new Error(`${tile.url} answered ${response.status}`)
                return decode(await response.blob())
            })
        ])
        tiles.forEach((tile, i) => {
            const image = decoded[i]
            if (!image || image.width !== tile.width || image.height !== tile.height) {
                throw new Error(`${tile.url} did not come at full size.`)
            }
            for (let r = 0; r < tile.height; r++) {
                for (let c = 0; c < tile.width; c++) {
                    const green = image.rgba[(r * tile.width + c) * 4 + 1]!
                    if (Math.abs(green - band.data[r * file.cols + tile.x + c]!) > SAME_PIXEL_WITHIN) others++
                }
            }
            compared += tile.width * tile.height
        })
    }))
    return compared > 0 && others <= compared * OTHER_PIXELS_ALLOWED
}

/**
 * The scan as a file, where the library offers its green channel as a
 * TIFF beside the image service and sends the stretches of it asked
 * for: the scanner's own pixels, which need neither rendering by the
 * server nor decoding here. Nothing, where there is no such file, or
 * it is not the scan the service shows.
 */
const scanFileOf = async (
    service: ImageService,
    decode: DecodeTile,
    fetchTile: typeof fetch
): Promise<GreenChannel | undefined> => {
    const manifest = manifestOfImageService(service.baseUrl)
    if (!manifest) return undefined
    const response = await fetchTile(manifest)
    if (!response.ok) return undefined
    for (const url of tiffsOffered(await response.json())) {
        const file = await greenChannelOfTiffAt(url, fetchTile).catch(() => undefined)
        if (!file || file.rows !== service.height || file.cols !== service.width) continue
        if (await showsTheScan(file, service, decode, fetchTile).catch(() => false)) return file
    }
    return undefined
}

/**
 * The green channel of a scan behind an IIIF image service: read from
 * the TIFF the library offers of it, where there is one, and else put
 * together from the service's tiles at full size. A service that
 * offers the scan only reduced, as the tile pyramids cut for the desk
 * do, cannot be analysed: the parser measures holes in the scan's own
 * pixels. Tiles are asked for as PNG where the service renders them.
 */
export const greenChannelOfImageService = async (
    url: string,
    decode: DecodeTile = decodeInBrowser,
    fetchTile: typeof fetch = fetch
): Promise<GreenChannel> => {
    const service = await fetchImageService(url)
    if (!service.scaleFactors.includes(1)) {
        throw new Error(`${service.baseUrl} offers the scan at 1/${Math.min(...service.scaleFactors)} of its size at most; the analysis needs it at full size.`)
    }
    // Whatever goes wrong with the file, the tiles are still there.
    const file = await scanFileOf(service, decode, fetchTile).catch(() => undefined)
    if (file) return file

    const info: unknown = await (await fetchTile(`${service.baseUrl}/info.json`)).json()
    const rows = tileRowsOf(service, offersPng(info) ? 'png' : 'jpg')

    return {
        rows: service.height,
        cols: service.width,
        bands: async function* () {
            const pending: Promise<RowBand>[] = []
            const ask = (index: number) => {
                const tiles = rows[index]
                if (!tiles) return
                const band = readBand(tiles, service.width, decode, fetchTile)
                // Failing ahead of its turn, a band is reported when its turn comes.
                band.catch(() => undefined)
                pending.push(band)
            }
            for (let i = 0; i <= LOOKAHEAD; i++) ask(i)
            for (let i = 0; i < rows.length; i++) {
                const band = await pending.shift()!
                ask(i + LOOKAHEAD + 1)
                yield band
            }
        }
    }
}
