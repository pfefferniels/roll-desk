/** What the tests of reading scans are read from: a TIFF made up, and a server of its stretches. */

export interface Image {
    rows: number
    cols: number
    samplesPerPixel: number
    /** The sample `s` of the pixel at `r`, `c`. */
    sample: (r: number, c: number, s: number) => number
}

/**
 * An uncompressed TIFF of the image, its rows cut into strips that lie
 * in the file in the order given, so that rows which follow one another
 * on the image need not in the file.
 */
export const tiffOf = (
    image: Image,
    { rowsPerStrip, big = false, little = true, stripOrder }: { rowsPerStrip: number, big?: boolean, little?: boolean, stripOrder?: number[] }
): Blob => {
    const rowBytes = image.cols * image.samplesPerPixel
    const strips = Math.ceil(image.rows / rowsPerStrip)
    const order = stripOrder ?? Array.from({ length: strips }, (_, i) => i)
    const headerBytes = big ? 16 : 8
    const pixels = new Uint8Array(image.rows * rowBytes)
    const offsets = Array.from({ length: strips }, () => 0)
    let at = 0
    for (const strip of order) {
        offsets[strip] = headerBytes + at
        for (let r = strip * rowsPerStrip; r < Math.min(image.rows, (strip + 1) * rowsPerStrip); r++) {
            for (let c = 0; c < image.cols; c++) {
                for (let s = 0; s < image.samplesPerPixel; s++) {
                    pixels[at++] = image.sample(r, c, s)
                }
            }
        }
    }

    const sizes: Record<number, number> = { 3: 2, 4: 4, 16: 8 }
    const fields: [tag: number, type: number, values: number[]][] = [
        [256, 4, [image.cols]],
        [257, 4, [image.rows]],
        [258, 3, Array.from({ length: image.samplesPerPixel }, () => 8)],
        [259, 3, [1]],
        [262, 3, [image.samplesPerPixel === 1 ? 1 : 2]],
        [273, big ? 16 : 4, offsets],
        [277, 3, [image.samplesPerPixel]],
        [278, 4, [rowsPerStrip]],
        [284, 3, [1]],
    ]
    const inlineBytes = big ? 8 : 4
    const entrySize = big ? 20 : 12

    // The values too long for their entry follow the pixels, then the directory.
    let outOfLine = headerBytes + pixels.length
    const placed = fields.map(([tag, type, values]) => {
        const bytes = values.length * sizes[type]!
        if (bytes <= inlineBytes) return { tag, type, values, at: undefined }
        const at = outOfLine
        outOfLine += bytes
        return { tag, type, values, at }
    })
    const directoryAt = outOfLine
    const view = new DataView(new ArrayBuffer(directoryAt + (big ? 8 : 2) + fields.length * entrySize + inlineBytes))

    const write = (at: number, type: number, value: number) => {
        if (type === 3) view.setUint16(at, value, little)
        else if (type === 4) view.setUint32(at, value, little)
        else view.setBigUint64(at, BigInt(value), little)
    }

    view.setUint16(0, little ? 0x4949 : 0x4d4d, false)
    view.setUint16(2, big ? 43 : 42, little)
    if (big) {
        view.setUint16(4, 8, little)
        view.setBigUint64(8, BigInt(directoryAt), little)
    }
    else {
        view.setUint32(4, directoryAt, little)
    }
    new Uint8Array(view.buffer).set(pixels, headerBytes)

    let entry = directoryAt
    if (big) view.setBigUint64(entry, BigInt(fields.length), little)
    else view.setUint16(entry, fields.length, little)
    entry += big ? 8 : 2
    for (const { tag, type, values, at } of placed) {
        view.setUint16(entry, tag, little)
        view.setUint16(entry + 2, type, little)
        if (big) view.setBigUint64(entry + 4, BigInt(values.length), little)
        else view.setUint32(entry + 4, values.length, little)
        const valueAt = entry + (big ? 12 : 8)
        if (at === undefined) values.forEach((value, i) => write(valueAt + i * sizes[type]!, type, value))
        else {
            write(valueAt, big ? 16 : 4, at)
            values.forEach((value, i) => write(at + i * sizes[type]!, type, value))
        }
        entry += entrySize
    }
    return new Blob([view.buffer])
}

/** The stretch of a file a request asks for by its `Range`: its first and its last byte. */
export const stretchAsked = (init?: RequestInit): [from: number, to: number] | undefined => {
    const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('Range') ?? '')
    return range ? [Number(range[1]), Number(range[2])] : undefined
}

/**
 * A server of the file at `url` that sends the stretch a request asks
 * for by its `Range`, as a file server does, and notes each stretch
 * asked for. `whole` makes it one that sends the whole file whatever is
 * asked.
 */
export const servingStretches = (url: string, file: Blob, { whole = false }: { whole?: boolean } = {}) => {
    const asked: [from: number, to: number][] = []
    const answer = async (address: string, init?: RequestInit): Promise<Response | undefined> => {
        if (address !== url) return undefined
        const stretch = stretchAsked(init)
        if (whole || !stretch) return new Response(file)
        const [from, to] = stretch
        asked.push([from, to])
        return new Response(await file.slice(from, to + 1).arrayBuffer(), {
            status: 206,
            headers: { 'Content-Range': `bytes ${from}-${to}/${file.size}` }
        })
    }
    return { asked, answer }
}
