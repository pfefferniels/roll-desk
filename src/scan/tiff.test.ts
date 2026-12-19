import { describe, expect, it } from 'vitest'
import { greenChannelOfTiff } from './tiff'
import type { GreenChannel } from './greenChannel'

interface Image {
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
const tiffOf = (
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
