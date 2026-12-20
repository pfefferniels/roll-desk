import type { GreenChannel } from './greenChannel'
import { bilinear, kernelOf, resizeRows, rint } from './resample'
import { Barrel, imageOf, measureBarrel, PaperBand, solve3, trackPitchOf } from './trackGrid'

/**
 * A scan of the roll scanner of the Berner Fachhochschule as
 * roll-image-parser wants a scan: on a square grid of 300 dpi, the
 * paper in the middle of 4096 columns, the camera's distortion across
 * the roll undone. A port of rollscan2image's mrs2image.py and
 * mrs2roll.py, which specify the format and give the reasons; of an
 * .mrs it gives their pixels.
 *
 * The scanner writes two files. The .mrs is of transmitted light, a
 * grey byte a pixel, 2048 to a line every 0.2 mm, some 123 dpi across:
 * a hole is light. The .mrsc is of reflected light, three bytes a
 * pixel and 2098 to a line: a hole shows what lies behind the paper,
 * and is told from the paper here before the scan is put on the grid.
 * Either is read a stretch of lines at a time, never held whole.
 */

const HEADER_BYTES = 124
const MARKER_BYTES = 10
const END_MARKER = '$999999999'
/** The camera is named before `Nr`: `SW` the grey one, `Co` the one in colour. */
const HEADER = /^Headsize in Bytes = \d{10} Date = [\d.]+, MRS (\w+) Nr = \S+, Scan Number = \d{10};Datasize in Bytes = (\d{10})/
const COLOUR = 'Co'
/** Of red, green and blue the green is read, as of any scan. */
const GREEN = 1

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
/** What a scan in reflected light is painted in, once its holes are told from its paper: as a scan of a CIS scanner is. */
const BACKGROUND = 255
const PAPER = 170

const latin1 = new TextDecoder('latin1')

const bytesOf = async (blob: Blob, from: number, to: number): Promise<Uint8Array> =>
    new Uint8Array(await blob.slice(Math.max(0, from), to).arrayBuffer())

interface Geometry {
    /** Pixels across the roll. */
    samples: number
    /** Bytes to a pixel: one of grey, or red, green and blue. */
    channels: number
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
    const [, camera, dataSize] = HEADER.exec(latin1.decode(head.subarray(0, HEADER_BYTES))) ?? []
    if (!dataSize) throw new Error('The file is not an MRS scan.')
    const channels = camera === COLOUR ? 3 : 1
    const markers = firstMarkers(head)
    if (markers.length < 2 || markers[0] !== HEADER_BYTES) {
        throw new Error('The MRS scan lacks the chunk markers its lines lie between.')
    }
    const chunkBytes = markers[1]! - markers[0] - MARKER_BYTES
    // A chunk of an .mrsc is one line: the colours of a pixel, lying a byte apart, would mislead the search.
    const lineBytes = channels > 1 ? chunkBytes : lineBytesOf(head, chunkBytes)
    if (lineBytes % channels) throw new Error('The file is not an MRS scan.')
    // The data size spans the first and last markers too; between the
    // chunks lie as many markers as there are chunk boundaries.
    const payload = Number(dataSize) - 2 * MARKER_BYTES
    const chunks = Math.ceil(payload / (chunkBytes + MARKER_BYTES))
    return {
        samples: lineBytes / channels,
        channels,
        lines: Math.floor((payload - (chunks - 1) * MARKER_BYTES) / lineBytes),
        chunkLines: chunkBytes / lineBytes
    }
}

/**
 * The spacing of the tracks in mm, from the roll type in the trailer
 * the scanner writes after the lines of an .mrs: the first and last
 * track, and how many there are. An .mrsc has no trailer.
 */
const trackPitchMm = async (blob: Blob): Promise<number | undefined> => {
    const tail = latin1.decode(await bytesOf(blob, blob.size - (1 << 20), blob.size))
    const end = tail.lastIndexOf(END_MARKER)
    const rollType = end < 0 ? '' : tail.slice(end).split(/\[Rolltype\]/)[1]?.split('[')[0] ?? ''
    const value = (key: string) => Number(new RegExp(`^\\s*${key}\\s*=(.*)$`, 'm').exec(rollType)?.[1]?.trim() || NaN)
    const pitch = (value('Last Track') - value('First Track')) / (value('Number Of Tracks') - 1)
    return pitch > 0 ? pitch : undefined
}

const offsetOfLine = ({ samples, channels, chunkLines }: Geometry, line: number): number =>
    HEADER_BYTES + MARKER_BYTES + line * samples * channels + Math.floor(line / chunkLines) * MARKER_BYTES

/** The lines from `start` up to `stop`, a byte to a pixel. */
type Read = (start: number, stop: number) => Promise<Uint8Array>

/** The lines read in one piece and freed of the markers between them: their grey, or of colours their green. */
const readLines = async (blob: Blob, geometry: Geometry, start: number, stop: number): Promise<Uint8Array> => {
    const { samples, channels, chunkLines } = geometry
    const lineBytes = samples * channels
    const from = offsetOfLine(geometry, start)
    const bytes = await bytesOf(blob, from, offsetOfLine(geometry, stop - 1) + lineBytes)
    const data = new Uint8Array((stop - start) * samples)
    for (let line = start; line < stop;) {
        const upto = Math.min(stop, (Math.floor(line / chunkLines) + 1) * chunkLines)
        const at = offsetOfLine(geometry, line) - from
        const piece = bytes.subarray(at, at + (upto - line) * lineBytes)
        if (piece.length !== (upto - line) * lineBytes) throw new Error(`The MRS scan ends inside its lines ${line} to ${upto}.`)
        const to = (line - start) * samples
        if (channels === 1) data.set(piece, to)
        else for (let i = 0; i < (upto - line) * samples; i++) data[to + i] = piece[i * channels + GREEN]!
        line = upto
    }
    return data
}

/** Places along the roll, and lines at each, on which the paper is measured against what lies behind it. */
const PLACES = 48
const PLACE_LINES = 20
/** Columns either way across which an edge of the paper is looked for. */
const REACH = 3
/** How near an edge of the paper a column counts for neither side, and how far beyond it the scan is looked at. */
const NEAR = 16
const FAR = 64
/** By how much of the paper's brightness what lies behind it has to differ. */
const MIN_CONTRAST = 0.1

/**
 * The lines of a scan in reflected light with its holes told from its
 * paper: 0 the paper, 255 what lies behind it, which a hole shows as
 * the margins beside the paper do.
 *
 * Nothing in the file says how bright either is, and the camera sees
 * less of both towards the ends of its line. So both are measured on
 * the scan: the paper's brightness across the roll, fitted with a
 * parabola as the scanner's own correction is, and by how much the
 * margins differ from it. Every pixel is then placed between the two.
 */
const toldApart = async (read: Read, samples: number, lines: number): Promise<Read> => {
    // The median of each column: paper wherever a track is not mostly holes.
    const counts = new Uint32Array(samples * 256)
    let taken = 0
    for (let i = 0; i < PLACES; i++) {
        const start = Math.trunc((0.05 + 0.9 * i / (PLACES - 1)) * lines)
        const stop = Math.min(start + PLACE_LINES, lines)
        const block = await read(start, stop)
        for (let r = 0; r < stop - start; r++) {
            for (let c = 0; c < samples; c++) counts[c * 256 + block[r * samples + c]!]!++
        }
        taken += stop - start
    }
    const profile = Float64Array.from({ length: samples }, (_, c) => {
        let level = 0
        for (let below = counts[c * 256]!; below * 2 < taken; below += counts[c * 256 + level]!) level++
        return Math.max(level, 1)
    })

    // The paper ends where the brightness steps most, and at the other end the other way.
    const step = (c: number) => Math.log(profile[c + REACH]! / profile[c - REACH]!)
    const steepest = (among: (c: number) => boolean): number => {
        let found = -1
        for (let c = REACH; c < samples - REACH; c++) {
            if (among(c) && (found < 0 || Math.abs(step(c)) > Math.abs(step(found)))) found = c
        }
        return found
    }
    const one = steepest(() => true)
    const other = one < 0 ? -1 : steepest(c => Math.abs(c - one) >= samples / 4 && step(c) * step(one) < 0)
    if (other < 0) throw new Error('The edges of the paper could not be found in the MRS scan.')
    const [left, right] = one < other ? [one, other] : [other, one]

    // Fitted on columns scaled to ±1, and once more without what is not plain paper.
    const inner = Array.from({ length: Math.max(0, right - left - 2 * NEAR + 1) }, (_, i) => left + NEAR + i)
    const x = (c: number) => (c - (left + right) / 2) / ((right - left) / 2)
    const parabola = (columns: number[]) => {
        const normal = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
        const moment = [0, 0, 0]
        for (const c of columns) {
            const terms = [1, x(c), x(c) ** 2]
            for (let a = 0; a < 3; a++) {
                moment[a]! += terms[a]! * profile[c]!
                for (let b = 0; b < 3; b++) normal[a]![b]! += terms[a]! * terms[b]!
            }
        }
        const fit = solve3(normal, moment)
        return fit && ((c: number) => fit[0] + fit[1] * x(c) + fit[2] * x(c) ** 2)
    }
    const unlike = new Error('The MRSC scan does not show its paper apart from what lies behind it.')
    const rough = parabola(inner)
    if (!rough) throw unlike
    const off = (c: number) => Math.abs(profile[c]! / rough(c) - 1)
    const usual = median(inner.map(off))
    const paper = parabola(inner.filter(c => off(c) <= 3 * usual + 0.005)) ?? rough

    const margins: number[] = []
    for (let c = Math.max(0, left - FAR); c <= left - NEAR; c++) margins.push(profile[c]! / paper(c))
    for (let c = right + NEAR; c <= Math.min(samples - 1, right + FAR); c++) margins.push(profile[c]! / paper(c))
    const backing = median(margins)
    if (!(Math.abs(backing - 1) >= MIN_CONTRAST)) throw unlike

    // What each brightness counts as in each column; far beside the paper there is nothing but what lies behind it.
    const told = new Uint8Array(samples * 256).fill(BACKGROUND)
    for (let c = Math.max(0, left - FAR); c <= Math.min(samples - 1, right + FAR); c++) {
        const level = paper(c)
        if (!(level > 0)) continue
        for (let value = 0; value < 256; value++) {
            told[c * 256 + value] = Math.min(Math.max(Math.round(255 * (value / level - 1) / (backing - 1)), 0), 255)
        }
    }
    return async (start, stop) => {
        const block = await read(start, stop)
        for (let r = 0; r < stop - start; r++) {
            for (let c = 0; c < samples; c++) block[r * samples + c] = told[c * 256 + block[r * samples + c]!]!
        }
        return block
    }
}

/** The columns the paper lies on, from the medians of forty lines at twelve places along the roll. */
const findPaperBand = async (read: Read, samples: number, lines: number): Promise<PaperBand> => {
    const lefts: number[] = []
    const rights: number[] = []
    const column = new Float64Array(40)
    for (let i = 0; i < 12; i++) {
        const start = Math.trunc((i < 11 ? i * ((0.95 - 0.05) / 11) + 0.05 : 0.95) * lines)
        const stop = Math.min(start + 40, lines)
        const block = await read(start, stop)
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
const holeHistogram = async (read: Read, samples: number, lines: number, band: PaperBand): Promise<Float64Array> => {
    const hist = new Float64Array(samples)
    const inset = 4
    for (let start = 0; start < lines; start += BLOCK_ROWS) {
        const stop = Math.min(start + BLOCK_ROWS, lines)
        const block = await read(start, stop)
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

/**
 * `trackPitch` is the spacing of the tracks in mm of the system the
 * roll is of: what the scan is measured by where it names no roll type,
 * as an .mrsc never does.
 */
export const greenChannelOfMrs = async (blob: Blob, trackPitch?: number): Promise<GreenChannel> => {
    const geometry = await geometryOf(blob)
    const { samples, lines } = geometry
    const reflected = geometry.channels > 1
    const pitchMm = await trackPitchMm(blob) ?? trackPitch
    if (!pitchMm) throw new Error('The MRS scan names no roll type with its tracks, which its width is measured by.')
    const raw: Read = (start, stop) => readLines(blob, geometry, start, stop)
    const read = reflected ? await toldApart(raw, samples, lines) : raw
    const band = await findPaperBand(read, samples, lines)
    const hist = await holeHistogram(read, samples, lines, band)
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
                const block = await read(from, to)
                const scaled = resizeRows(block, samples, kernelOf(to - from, top - from, bottom - from, last - first, bilinear))
                const data = new Uint8Array((last - first) * TARGET_WIDTH)
                for (let r = 0; r < last - first; r++) {
                    for (let c = 0; c < TARGET_WIDTH; c++) {
                        const at = r * samples + lower[c]!
                        // In single precision, as numpy weighs the two columns.
                        const value = rint(Math.fround(
                            Math.fround(scaled[at]! * rest[c]!) + Math.fround(scaled[at + 1]! * weight[c]!)))
                        // Halfway between paper and hole lies the edge of the hole.
                        data[r * TARGET_WIDTH + c] = !reflected ? value : value < 128 ? PAPER : BACKGROUND
                    }
                }
                yield { row: first, height: last - first, data }
            }
        }
    }
}
