import type { GreenChannel } from './greenChannel'
import { bilinear, kernelOf, resizeRows, rint } from './resample'
import { Barrel, imageOf, measureBarrel, PaperBand, trackPitchOf } from './trackGrid'

/**
 * The transmitted-light scan of the roll scanner of the Berner
 * Fachhochschule, an .mrs, as roll-image-parser wants a scan: on a
 * square grid of 300 dpi, the paper in the middle of 4096 columns, the
 * camera's distortion across the roll undone. A port of rollscan2image's
 * mrs2image.py and mrs2roll.py, which specify the format and give the
 * reasons; it gives their pixels.
 *
 * The file holds a grey byte a pixel, 2048 to a line every 0.2 mm, some
 * 123 dpi across: read here a stretch of lines at a time, it is never
 * held whole.
 */

const HEADER_BYTES = 124
const MARKER_BYTES = 10
const END_MARKER = '$999999999'
const HEADER = /^Headsize in Bytes = \d{10} Date = [\d.]+, MRS \w+ Nr = \S+, Scan Number = \d{10};Datasize in Bytes = (\d{10})/

const TARGET_DPI = 300
const TARGET_WIDTH = 4096
const MM_PER_INCH = 25.4
/** The transport's step: a line every 0.2 mm. */
const LINES_PER_MM = 5
/** Rows of the prepared scan made at once, and lines of the file read at once. */
const BLOCK_ROWS = 4000
/** Brightness below which a sample is paper, and above which a hole. */
const PAPER_MAX = 150
const HOLE_MIN = 170

const latin1 = new TextDecoder('latin1')

const bytesOf = async (blob: Blob, from: number, to: number): Promise<Uint8Array> =>
    new Uint8Array(await blob.slice(Math.max(0, from), to).arrayBuffer())

interface Geometry {
    /** Pixels across the roll. */
    samples: number
    /** Scan lines along the roll. */
    lines: number
    /** Scan lines between two chunk markers. */
    chunkLines: number
}

const isDigit = (byte: number | undefined) => byte !== undefined && byte >= 0x30 && byte <= 0x39

/** Where the first two chunk markers lie, a `$` and nine digits each. */
const firstMarkers = (head: Uint8Array): number[] => {
    const found: number[] = []
    for (let at = 0; at + MARKER_BYTES <= head.length && found.length < 2; at++) {
        if (head[at] !== 0x24) continue
        let digits = 0
        while (digits < 9 && isDigit(head[at + 1 + digits])) digits++
        if (digits < 9) continue
        found.push(at)
        at += MARKER_BYTES - 1
    }
    return found
}

/**
 * How long a scan line is: the shortest divisor of the chunk whose
 * lines resemble the ones after them. A chunk is a whole number of
 * lines, a thousand of them in an .mrs.
 */
const lineBytesOf = (head: Uint8Array, chunkBytes: number): number => {
    const candidates: number[] = []
    for (let d = 256; d <= Math.min(65536, chunkBytes); d++) {
        if (chunkBytes % d === 0) candidates.push(d)
    }
    if (candidates.length === 0) throw new Error(`No line of a plausible length fits the ${chunkBytes} bytes between two markers of the scan.`)
    if (candidates.length === 1) return candidates[0]!

    const start = HEADER_BYTES + MARKER_BYTES
    const window = head.subarray(start, start + 4 * 1024 * 1024)
    /** The median correlation of a line with the next, at this length of line. */
    const similarity = (stride: number): number => {
        const rows = Math.floor(window.length / stride)
        if (rows < 8) return -1
        const mean = new Float64Array(rows)
        const power = new Float64Array(rows)
        for (let r = 0; r < rows; r++) {
            let sum = 0
            for (let c = 0; c < stride; c++) sum += window[r * stride + c]!
            mean[r] = sum / stride
            let squares = 0
            for (let c = 0; c < stride; c++) squares += (window[r * stride + c]! - mean[r]!) ** 2
            power[r] = squares
        }
        const correlations = new Float64Array(rows - 1)
        for (let r = 0; r + 1 < rows; r++) {
            let product = 0
            for (let c = 0; c < stride; c++) {
                product += (window[r * stride + c]! - mean[r]!) * (window[(r + 1) * stride + c]! - mean[r + 1]!)
            }
            const norm = Math.sqrt(power[r]! * power[r + 1]!)
            correlations[r] = product / (norm > 0 ? norm : 1)
        }
        return median(correlations)
    }
    const scores = candidates.map(similarity)
    const best = Math.max(...scores)
    return candidates.find((_, i) => scores[i]! >= 0.9 * best)!
}

const median = (values: Float64Array | number[]): number => {
    const sorted = Float64Array.from(values).sort()
    const middle = sorted.length >> 1
    return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

const geometryOf = async (blob: Blob): Promise<Geometry> => {
    const head = await bytesOf(blob, 0, 8 << 20)
    const dataSize = HEADER.exec(latin1.decode(head.subarray(0, HEADER_BYTES)))?.[1]
    if (!dataSize) throw new Error('The file is not an MRS scan.')
    const markers = firstMarkers(head)
    if (markers.length < 2 || markers[0] !== HEADER_BYTES) {
        throw new Error('The MRS scan lacks the chunk markers its lines lie between.')
    }
    const chunkBytes = markers[1]! - markers[0] - MARKER_BYTES
    const samples = lineBytesOf(head, chunkBytes)
    // The data size spans the first and last markers too; between the
    // chunks lie as many markers as there are chunk boundaries.
    const payload = Number(dataSize) - 2 * MARKER_BYTES
    const chunks = Math.ceil(payload / (chunkBytes + MARKER_BYTES))
    return {
        samples,
        lines: Math.floor((payload - (chunks - 1) * MARKER_BYTES) / samples),
        chunkLines: chunkBytes / samples
    }
}

/**
 * The spacing of the tracks in mm, from the roll type in the trailer
 * the scanner writes after the lines: the first and last track, and how
 * many there are.
 */
const trackPitchMm = async (blob: Blob): Promise<number> => {
    const tail = latin1.decode(await bytesOf(blob, blob.size - (1 << 20), blob.size))
    const end = tail.lastIndexOf(END_MARKER)
    const rollType = end < 0 ? '' : tail.slice(end).split(/\[Rolltype\]/)[1]?.split('[')[0] ?? ''
    const value = (key: string) => Number(new RegExp(`^\\s*${key}\\s*=(.*)$`, 'm').exec(rollType)?.[1]?.trim() || NaN)
    const pitch = (value('Last Track') - value('First Track')) / (value('Number Of Tracks') - 1)
    if (!(pitch > 0)) throw new Error('The MRS scan names no roll type with its tracks, which its width is measured by.')
    return pitch
}

const offsetOfLine = ({ samples, chunkLines }: Geometry, line: number): number =>
    HEADER_BYTES + MARKER_BYTES + line * samples + Math.floor(line / chunkLines) * MARKER_BYTES

/** The lines from `start` up to `stop`, read in one piece and freed of the markers between them. */
const readLines = async (blob: Blob, geometry: Geometry, start: number, stop: number): Promise<Uint8Array> => {
    const { samples, chunkLines } = geometry
    const from = offsetOfLine(geometry, start)
    const bytes = await bytesOf(blob, from, offsetOfLine(geometry, stop - 1) + samples)
    const data = new Uint8Array((stop - start) * samples)
    for (let line = start; line < stop;) {
        const upto = Math.min(stop, (Math.floor(line / chunkLines) + 1) * chunkLines)
        const at = offsetOfLine(geometry, line) - from
        const piece = bytes.subarray(at, at + (upto - line) * samples)
        if (piece.length !== (upto - line) * samples) throw new Error(`The MRS scan ends inside its lines ${line} to ${upto}.`)
        data.set(piece, (line - start) * samples)
        line = upto
    }
    return data
}

/** The columns the paper lies on, from the medians of forty lines at twelve places along the roll. */
const findPaperBand = async (blob: Blob, geometry: Geometry): Promise<PaperBand> => {
    const { samples, lines } = geometry
    const lefts: number[] = []
    const rights: number[] = []
    const column = new Float64Array(40)
    for (let i = 0; i < 12; i++) {
        const start = Math.trunc((i < 11 ? i * ((0.95 - 0.05) / 11) + 0.05 : 0.95) * lines)
        const stop = Math.min(start + 40, lines)
        const block = await readLines(blob, geometry, start, stop)
        const dark: number[] = []
        for (let c = 0; c < samples; c++) {
            for (let r = 0; r < stop - start; r++) column[r] = block[r * samples + c]!
            if (median(column.subarray(0, stop - start)) < PAPER_MAX) dark.push(c)
        }
        if (dark.length > Math.floor(samples / 4)) {
            lefts.push(dark[0]!)
            rights.push(dark[dark.length - 1]!)
        }
    }
    if (lefts.length === 0) throw new Error('The edges of the paper could not be found in the MRS scan.')
    return { left: Math.trunc(median(lefts)), right: Math.trunc(median(rights)) }
}

/** How often a hole's centre across the roll falls in each column. */
const holeHistogram = async (blob: Blob, geometry: Geometry, band: PaperBand): Promise<Float64Array> => {
    const { samples, lines } = geometry
    const hist = new Float64Array(samples)
    const inset = 4
    for (let start = 0; start < lines; start += BLOCK_ROWS) {
        const stop = Math.min(start + BLOCK_ROWS, lines)
        const block = await readLines(blob, geometry, start, stop)
        for (let r = 0; r < stop - start; r++) {
            let opened = -1
            for (let c = band.left + inset; c <= band.right - inset; c++) {
                const open = c < band.right - inset && block[r * samples + c]! > HOLE_MIN
                if (open && opened < 0) opened = c
                else if (!open && opened >= 0) {
                    hist[rint((opened + c - 1) / 2)]!++
                    opened = -1
                }
            }
        }
    }
    return hist
}

/** How the lines and columns of the file map onto the prepared scan. */
interface Frame {
    /** The column of the file that column 0 of the prepared scan shows. */
    left: number
    /** The columns of the file to one of the prepared scan. */
    step: number
    rows: number
    yScale: number
}

const frameOf = (band: PaperBand, pitch: number, pitchMm: number, lines: number): Frame => {
    const target = TARGET_DPI / MM_PER_INCH
    const xScale = target / (pitch / pitchMm)
    const yScale = target / LINES_PER_MM
    const span = TARGET_WIDTH / xScale
    const left = (band.left + band.right) / 2 - span / 2
    return { left, step: (left + span - left) / TARGET_WIDTH, rows: rint(lines * yScale), yScale }
}

/** The column of the file each column of the prepared scan is read at: the one below, and how far towards the next. */
const columnMap = (frame: Frame, barrel: Barrel | undefined, samples: number) => {
    const lower = new Int32Array(TARGET_WIDTH)
    const weight = new Float32Array(TARGET_WIDTH)
    const rest = new Float32Array(TARGET_WIDTH)
    for (let i = 0; i < TARGET_WIDTH; i++) {
        const straight = i * frame.step + frame.left
        const wanted = barrel ? imageOf(barrel, straight) : straight
        lower[i] = Math.min(Math.max(Math.floor(wanted), 0), samples - 2)
        weight[i] = Math.min(Math.max(wanted - lower[i]!, 0), 1)
        rest[i] = 1 - weight[i]!
    }
    return { lower, weight, rest }
}

export const greenChannelOfMrs = async (blob: Blob): Promise<GreenChannel> => {
    const geometry = await geometryOf(blob)
    const { samples, lines } = geometry
    const pitchMm = await trackPitchMm(blob)
    const band = await findPaperBand(blob, geometry)
    const hist = await holeHistogram(blob, geometry, band)
    // A hundred tracks or so lie on the paper, of whichever Welte system.
    const width = band.right - band.left
    const combPitch = trackPitchOf(hist, [width / 105, width / 98])
    const barrel = measureBarrel(hist, band, combPitch)
    const frame = frameOf(band, barrel?.pitch ?? combPitch, pitchMm, lines)
    const { lower, weight, rest } = columnMap(frame, barrel, samples)

    return {
        rows: frame.rows,
        cols: TARGET_WIDTH,
        bands: async function* () {
            for (let first = 0; first < frame.rows; first += BLOCK_ROWS) {
                const last = Math.min(first + BLOCK_ROWS, frame.rows)
                const top = first / frame.yScale
                const bottom = Math.min(last / frame.yScale, lines)
                const from = Math.max(0, Math.floor(top) - 2)
                const to = Math.min(lines, Math.ceil(bottom) + 2)
                const block = await readLines(blob, geometry, from, to)
                const scaled = resizeRows(block, samples, kernelOf(to - from, top - from, bottom - from, last - first, bilinear))
                const data = new Uint8Array((last - first) * TARGET_WIDTH)
                for (let r = 0; r < last - first; r++) {
                    for (let c = 0; c < TARGET_WIDTH; c++) {
                        const at = r * samples + lower[c]!
                        // In single precision, as numpy weighs the two columns.
                        data[r * TARGET_WIDTH + c] = rint(Math.fround(
                            Math.fround(scaled[at]! * rest[c]!) + Math.fround(scaled[at + 1]! * weight[c]!)))
                    }
                }
                yield { row: first, height: last - first, data }
            }
        }
    }
}
