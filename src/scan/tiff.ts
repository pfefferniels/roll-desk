import { greenOf, GreenChannel, RowBand } from './greenChannel'

/**
 * The green channel of an uncompressed TIFF, as roll-image-parser reads
 * it: eight bits a sample, RGB or grey, stored in strips. Stanford's
 * scans are such files, two gigabytes for a roll, which no browser
 * decodes as an image; read here a slice at a time, from a file or
 * from a server that sends the stretches of one asked for, they need
 * not be held in memory at all.
 */

const TAG = {
    imageWidth: 256,
    imageLength: 257,
    bitsPerSample: 258,
    compression: 259,
    stripOffsets: 273,
    samplesPerPixel: 277,
    rowsPerStrip: 278,
    planarConfiguration: 284,
} as const

/** Bytes a value of each TIFF field type takes. */
const SIZE_OF_TYPE: Record<number, number> = { 1: 1, 3: 2, 4: 4, 16: 8 }

interface Entry {
    type: number
    count: number
    /** Where the values lie: inside the entry or elsewhere in the file. */
    offset: number
    inline: DataView | undefined
}

interface Layout {
    rows: number
    cols: number
    samplesPerPixel: number
    stripOffsets: number[]
    rowsPerStrip: number
}

/** The bytes of a file, a stretch at a time. */
interface Bytes {
    read: (offset: number, length: number) => Promise<ArrayBuffer>
}

const bytesOfBlob = (blob: Blob): Bytes => ({
    read: (offset, length) => blob.slice(offset, offset + length).arrayBuffer()
})

/** What a server answers when it is busy, or holds back one who asks much of it: worth asking again. */
const BUSY = [429, 502, 503, 504]

/**
 * How often a stretch is asked for again when the server is busy or the
 * line fails, and how long is waited before the first of these; twice
 * as long before each one after, half a minute in all. A scan is some
 * hundred stretches, and should not be lost for one of them.
 */
const ASKED_AGAIN = 5
const FIRST_WAIT_MS = 1000

const waitFor = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

/**
 * The bytes of a file on a server, each stretch asked for by its range,
 * and asked for `again` times more where the server is busy or the line
 * fails. A server that answers with the whole file instead is refused
 * before any of it is taken: a scan is most of a gigabyte.
 */
const bytesAt = (url: string, fetchBytes: typeof fetch, wait: typeof waitFor, askedAgain: number): Bytes => {
    const ask = async (offset: number, length: number): Promise<ArrayBuffer | undefined> => {
        const response = await fetchBytes(url, {
            headers: { Range: `bytes=${offset}-${offset + length - 1}` },
            cache: 'no-store'
        }).catch(() => undefined)
        if (!response) return undefined
        if (response.status !== 206) {
            await response.body?.cancel().catch(() => undefined)
            if (BUSY.includes(response.status)) return undefined
            throw new Error(response.ok
                ? `${url} is not sent in the stretches asked for.`
                : `${url} answered ${response.status}`)
        }
        // A line that fails while the stretch comes in is worth another try as well.
        const bytes = await response.arrayBuffer().catch(() => undefined)
        if (bytes && bytes.byteLength !== length) {
            throw new Error(`${url} sent ${bytes.byteLength} bytes where ${length} were asked for.`)
        }
        return bytes
    }
    return {
        read: async (offset, length) => {
            for (let again = 0; ; again++) {
                const bytes = await ask(offset, length)
                if (bytes) return bytes
                if (again >= askedAgain) {
                    throw new Error(`${url} is not to be had: the server is busy, or the line fails.`)
                }
                await wait(FIRST_WAIT_MS * 2 ** again)
            }
        }
    }
}

const readBytes = async (bytes: Bytes, offset: number, length: number): Promise<DataView> =>
    new DataView(await bytes.read(offset, length))

const valueAt = (view: DataView, at: number, type: number, little: boolean): number => {
    switch (type) {
        case 1: return view.getUint8(at)
        case 3: return view.getUint16(at, little)
        case 4: return view.getUint32(at, little)
        case 16: return Number(view.getBigUint64(at, little))
        default: throw new Error(`The TIFF stores a field as type ${type}, which is not read here.`)
    }
}

const valuesOf = async (bytes: Bytes, entry: Entry, little: boolean): Promise<number[]> => {
    const size = SIZE_OF_TYPE[entry.type]
    if (!size) throw new Error(`The TIFF stores a field as type ${entry.type}, which is not read here.`)
    const view = entry.inline ?? await readBytes(bytes, entry.offset, entry.count * size)
    return Array.from({ length: entry.count }, (_, i) => valueAt(view, i * size, entry.type, little))
}

/** The fields of the first image in the file, by tag. */
const readDirectory = async (bytes: Bytes): Promise<{ entries: Map<number, Entry>, little: boolean }> => {
    const header = await readBytes(bytes, 0, 16)
    const order = header.getUint16(0, false)
    if (order !== 0x4949 && order !== 0x4d4d) throw new Error('The file is not a TIFF.')
    const little = order === 0x4949
    const version = header.getUint16(2, little)
    if (version !== 42 && version !== 43) throw new Error('The file is not a TIFF.')
    const big = version === 43

    const directory = big ? Number(header.getBigUint64(8, little)) : header.getUint32(4, little)
    const countSize = big ? 8 : 2
    const entrySize = big ? 20 : 12
    const valueSize = big ? 8 : 4

    const countView = await readBytes(bytes, directory, countSize)
    const count = big ? Number(countView.getBigUint64(0, little)) : countView.getUint16(0, little)
    const view = await readBytes(bytes, directory + countSize, count * entrySize)

    const entries = new Map<number, Entry>()
    for (let i = 0; i < count; i++) {
        const at = i * entrySize
        const tag = view.getUint16(at, little)
        const type = view.getUint16(at + 2, little)
        const values = big ? Number(view.getBigUint64(at + 4, little)) : view.getUint32(at + 4, little)
        const valueAt = at + (big ? 12 : 8)
        const fits = values * (SIZE_OF_TYPE[type] ?? Infinity) <= valueSize
        entries.set(tag, {
            type,
            count: values,
            offset: big ? Number(view.getBigUint64(valueAt, little)) : view.getUint32(valueAt, little),
            inline: fits ? new DataView(view.buffer, view.byteOffset + valueAt, valueSize) : undefined
        })
    }
    return { entries, little }
}

const layoutOf = async (bytes: Bytes): Promise<Layout> => {
    const { entries, little } = await readDirectory(bytes)
    const first = async (tag: number, fallback?: number): Promise<number> => {
        const entry = entries.get(tag)
        if (!entry) {
            if (fallback === undefined) throw new Error(`The TIFF lacks field ${tag}.`)
            return fallback
        }
        const [value] = await valuesOf(bytes, entry, little)
        if (value === undefined) throw new Error(`The TIFF leaves field ${tag} empty.`)
        return value
    }
    const all = async (tag: number): Promise<number[]> => {
        const entry = entries.get(tag)
        if (!entry) throw new Error(`The TIFF lacks field ${tag}.`)
        return valuesOf(bytes, entry, little)
    }

    const cols = await first(TAG.imageWidth)
    const rows = await first(TAG.imageLength)
    const samplesPerPixel = await first(TAG.samplesPerPixel, 1)

    if (await first(TAG.compression, 1) !== 1) {
        throw new Error('The TIFF is compressed; the analysis reads uncompressed scans only.')
    }
    if ((await all(TAG.bitsPerSample)).some(bits => bits !== 8)) {
        throw new Error('The TIFF does not store eight bits a sample.')
    }
    if (samplesPerPixel > 1 && await first(TAG.planarConfiguration, 1) !== 1) {
        throw new Error('The TIFF stores its colours in separate planes, which is not read here.')
    }

    return {
        rows,
        cols,
        samplesPerPixel,
        stripOffsets: await all(TAG.stripOffsets),
        rowsPerStrip: Math.min(await first(TAG.rowsPerStrip, rows), rows)
    }
}

/** How many rows are read from the file at once. */
const BAND_ROWS = 256

const offsetOfRow = (layout: Layout, row: number): number => {
    const strip = layout.stripOffsets[Math.floor(row / layout.rowsPerStrip)]
    if (strip === undefined) throw new Error(`The TIFF gives no strip for row ${row}.`)
    return strip + (row % layout.rowsPerStrip) * layout.cols * layout.samplesPerPixel
}

/**
 * The rows of a band, read in as few slices as the strips allow: rows
 * that follow one another in the file come in one read.
 */
const readBand = async (bytes: Bytes, layout: Layout, row: number, height: number): Promise<RowBand> => {
    const rowBytes = layout.cols * layout.samplesPerPixel
    const data = new Uint8Array(height * layout.cols)
    let start = 0
    while (start < height) {
        let end = start + 1
        while (end < height && offsetOfRow(layout, row + end) === offsetOfRow(layout, row + start) + (end - start) * rowBytes) {
            end++
        }
        const offset = offsetOfRow(layout, row + start)
        const samples = new Uint8Array(await bytes.read(offset, (end - start) * rowBytes))
        greenOf(samples, layout.samplesPerPixel, (end - start) * layout.cols, data, start * layout.cols)
        start = end
    }
    return { row, height, data }
}

export const greenChannelOfTiff = async (blob: Blob): Promise<GreenChannel> => {
    const bytes = bytesOfBlob(blob)
    const layout = await layoutOf(bytes)
    return {
        rows: layout.rows,
        cols: layout.cols,
        bands: async function* () {
            for (let row = 0; row < layout.rows; row += BAND_ROWS) {
                yield await readBand(bytes, layout, row, Math.min(BAND_ROWS, layout.rows - row))
            }
        }
    }
}

/** About how many bytes of the file a band read from a server takes. */
const REMOTE_BAND_BYTES = 4 * 1024 * 1024

/**
 * How many bands are asked of the server at once. The stretches of a
 * file cost a server nothing to work out, so that they come as fast as
 * the line carries them: Stanford's send a roll in ten seconds so,
 * where one stretch after another takes minutes.
 */
const REMOTE_BANDS_AT_ONCE = 16

/** A scan in a file on a server: its green channel, and any of its rows on their own. */
export interface RemoteGreenChannel extends GreenChannel {
    /** The green of `height` rows from `row` on. */
    read: (row: number, height: number) => Promise<RowBand>
}

/**
 * The green channel of an uncompressed TIFF on a server that sends the
 * stretches of a file asked for (HTTP ranges), and lets the desk ask
 * (CORS). The bands are asked for ahead of the one being read, and
 * handed over in their order.
 */
export const greenChannelOfTiffAt = async (
    url: string,
    fetchBytes: typeof fetch = fetch,
    { bandBytes = REMOTE_BAND_BYTES, wait = waitFor }: { bandBytes?: number, wait?: (ms: number) => Promise<void> } = {}
): Promise<RemoteGreenChannel> => {
    // The head of the file is asked for once: whether the file can be had at all shows there.
    const layout = await layoutOf(bytesAt(url, fetchBytes, wait, 0))
    const bytes = bytesAt(url, fetchBytes, wait, ASKED_AGAIN)
    const bandRows = Math.max(1, Math.floor(bandBytes / (layout.cols * layout.samplesPerPixel)))
    return {
        rows: layout.rows,
        cols: layout.cols,
        read: (row, height) => readBand(bytes, layout, row, height),
        bands: async function* () {
            const pending: Promise<RowBand>[] = []
            let next = 0
            const ask = () => {
                if (next >= layout.rows) return
                const band = readBand(bytes, layout, next, Math.min(bandRows, layout.rows - next))
                // Failing ahead of its turn, a band is reported when its turn comes.
                band.catch(() => undefined)
                pending.push(band)
                next += bandRows
            }
            for (let i = 0; i < REMOTE_BANDS_AT_ONCE; i++) ask()
            while (pending.length) {
                const band = await pending.shift()!
                ask()
                yield band
            }
        }
    }
}
