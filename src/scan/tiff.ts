import { greenOf, GreenChannel, RowBand } from './greenChannel'

/**
 * The green channel of an uncompressed TIFF, as roll-image-parser reads
 * it: eight bits a sample, RGB or grey, stored in strips. Stanford's
 * scans are such files, two gigabytes for a roll, which no browser
 * decodes as an image; read here a slice at a time from the file, they
 * need not be held in memory at all.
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

const readBytes = async (blob: Blob, offset: number, length: number): Promise<DataView> =>
    new DataView(await blob.slice(offset, offset + length).arrayBuffer())

const valueAt = (view: DataView, at: number, type: number, little: boolean): number => {
    switch (type) {
        case 1: return view.getUint8(at)
        case 3: return view.getUint16(at, little)
        case 4: return view.getUint32(at, little)
        case 16: return Number(view.getBigUint64(at, little))
        default: throw new Error(`The TIFF stores a field as type ${type}, which is not read here.`)
    }
}

const valuesOf = async (blob: Blob, entry: Entry, little: boolean): Promise<number[]> => {
    const size = SIZE_OF_TYPE[entry.type]
    if (!size) throw new Error(`The TIFF stores a field as type ${entry.type}, which is not read here.`)
    const view = entry.inline ?? await readBytes(blob, entry.offset, entry.count * size)
    return Array.from({ length: entry.count }, (_, i) => valueAt(view, i * size, entry.type, little))
}

/** The fields of the first image in the file, by tag. */
const readDirectory = async (blob: Blob): Promise<{ entries: Map<number, Entry>, little: boolean }> => {
    const header = await readBytes(blob, 0, 16)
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

    const countView = await readBytes(blob, directory, countSize)
    const count = big ? Number(countView.getBigUint64(0, little)) : countView.getUint16(0, little)
    const view = await readBytes(blob, directory + countSize, count * entrySize)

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

const layoutOf = async (blob: Blob): Promise<Layout> => {
    const { entries, little } = await readDirectory(blob)
    const first = async (tag: number, fallback?: number): Promise<number> => {
        const entry = entries.get(tag)
        if (!entry) {
            if (fallback === undefined) throw new Error(`The TIFF lacks field ${tag}.`)
            return fallback
        }
        const [value] = await valuesOf(blob, entry, little)
        if (value === undefined) throw new Error(`The TIFF leaves field ${tag} empty.`)
        return value
    }
    const all = async (tag: number): Promise<number[]> => {
        const entry = entries.get(tag)
        if (!entry) throw new Error(`The TIFF lacks field ${tag}.`)
        return valuesOf(blob, entry, little)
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
const readBand = async (blob: Blob, layout: Layout, row: number, height: number): Promise<RowBand> => {
    const rowBytes = layout.cols * layout.samplesPerPixel
    const data = new Uint8Array(height * layout.cols)
    let start = 0
    while (start < height) {
        let end = start + 1
        while (end < height && offsetOfRow(layout, row + end) === offsetOfRow(layout, row + start) + (end - start) * rowBytes) {
            end++
        }
        const offset = offsetOfRow(layout, row + start)
        const samples = new Uint8Array(await blob.slice(offset, offset + (end - start) * rowBytes).arrayBuffer())
        greenOf(samples, layout.samplesPerPixel, (end - start) * layout.cols, data, start * layout.cols)
        start = end
    }
    return { row, height, data }
}

export const greenChannelOfTiff = async (blob: Blob): Promise<GreenChannel> => {
    const layout = await layoutOf(blob)
    return {
        rows: layout.rows,
        cols: layout.cols,
        bands: async function* () {
            for (let row = 0; row < layout.rows; row += BAND_ROWS) {
                yield await readBand(blob, layout, row, Math.min(BAND_ROWS, layout.rows - row))
            }
        }
    }
}
