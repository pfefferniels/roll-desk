import type { GreenChannel } from './greenChannel'
import { box, kernelOf, resizeColumns, resizeRows, rint } from './resample'

/**
 * A scan of the rollscanners group's contact image sensor scanners, a
 * .CIS, as roll-image-parser wants a scan: on a square grid of 300 dpi,
 * the paper in the middle of 4096 columns, the scanner bed beside it
 * painted out. A port of rollscan2image's cis2image.py and cis2roll.py,
 * which document the format and give the reasons.
 *
 * The file is a bit a pixel in runs, a few megabytes for a roll, and is
 * held whole; its lines are drawn a block at a time.
 */

const HEADER_BYTES = 52
const TARGET_DPI = 300
const TARGET_WIDTH = 4096
/** Rows of the prepared scan made at once. */
const BLOCK_ROWS = 4000
/** What the parser reads as not paper, and as paper. */
const BACKGROUND = 255
const PAPER = 170
/** Columns kept beyond the paper, on top of how far it wanders. */
const EDGE_MARGIN = 16
/** How many blocks of how many lines the paper is measured on. */
const SAMPLE_BLOCKS = 24
const SAMPLE_LINES = 64
/** An early file states no resolution: the two sensors of its day, by their width, and the bed for any other. */
const EARLY_SENSORS: Record<number, number> = { 2432: 203, 3648: 300 }
const EARLY_BED_INCHES = 12.16

/** Which way a scan was made, where not as the parser wants it: leader first, bass at column 0. */
export interface CisOrientation {
    /** The scan begins at the end of the roll. */
    fromEnd?: boolean
    /** The bass lies at the last column. */
    bassOnRight?: boolean
}

interface Header {
    /** Dots per inch across the roll. */
    dpi: number
    /** Lines per inch along it. */
    lpi: number
    pixels: number
    lines: number
    /** Run sequences to a line: the holes, then a twin array's and the printing where there are any. */
    channels: number
}

const headerOf = (bytes: Uint8Array): Header => {
    if (bytes.length < HEADER_BYTES) throw new Error('The file is too short to be a CIS scan.')
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const word = (at: number) => view.getUint16(at, true)
    const pixels = word(40)
    const lines = view.getUint32(48, true)
    // The header of 2002 has a description where that of 2003 has its
    // reserved word, status word and resolution; from byte 40 on they agree.
    const early = word(32) !== 0 || bytes.subarray(34, 40).every(byte => byte >= 0x20 && byte < 0x7f)
    const status = early ? 0 : word(34)
    const header: Header = {
        dpi: early ? EARLY_SENSORS[pixels] ?? rint(pixels / EARLY_BED_INCHES) : word(38),
        lpi: word(46) / 2 ** ((status >> 8) & 0xf),
        pixels,
        lines,
        channels: 1 + ((status >> 5) & 1) + ((status >> 6) & 1)
    }
    if (!(header.dpi > 0 && header.lpi > 0 && pixels > 0 && lines > 0)) {
        throw new Error('The CIS scan states no size or no resolution.')
    }
    return header
}

/** The file with the run sequence of every line's holes found. */
interface Scan {
    header: Header
    words: Uint16Array
    /** Where the runs of each line's holes begin and end among the words. */
    starts: Uint32Array
    ends: Uint32Array
}

/**
 * Every line holds a run sequence a channel, each adding up to the
 * width of the line, and then a status word; so the lines are found by
 * walking the file from its start.
 */
const scanOf = (bytes: Uint8Array): Scan => {
    const header = headerOf(bytes)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const words = new Uint16Array((bytes.length - HEADER_BYTES) >> 1)
    for (let i = 0; i < words.length; i++) words[i] = view.getUint16(HEADER_BYTES + 2 * i, true)

    const starts = new Uint32Array(header.lines)
    const ends = new Uint32Array(header.lines)
    let at = 0
    for (let line = 0; line < header.lines; line++) {
        for (let channel = 0; channel < header.channels; channel++) {
            const start = at
            let sum = 0
            while (sum < header.pixels && at < words.length) sum += words[at++]!
            if (sum !== header.pixels) {
                throw new Error(`Line ${line} of the CIS scan: its runs do not add up to the ${header.pixels} pixels of a line.`)
            }
            if (channel === 0) {
                starts[line] = start
                ends[line] = at
            }
        }
        if (at >= words.length) throw new Error(`Line ${line} of the CIS scan lacks its status word.`)
        at++
    }
    if (at !== words.length) throw new Error(`The CIS scan goes on for ${words.length - at} words after its last line.`)
    return { header, words, starts, ends }
}

/** The lines from `start` up to `stop`, 1 where light reached the sensor: the runs begin dark and alternate. */
const rowsOf = ({ header, words, starts, ends }: Scan, start: number, stop: number): Uint8Array => {
    const rows = new Uint8Array((stop - start) * header.pixels)
    for (let line = start; line < stop; line++) {
        let at = (line - start) * header.pixels
        let lit = 0
        for (let i = starts[line]!; i < ends[line]!; i++) {
            if (lit) rows.fill(1, at, at + words[i]!)
            at += words[i]!
            lit ^= 1
        }
    }
    return rows
}

/** Whether every pixel of the three by three around each is set, or any is: an image worn down, or grown. */
const worn = (mask: Uint8Array, cols: number, all: boolean): Uint8Array => {
    const rows = mask.length / cols
    const across = new Uint8Array(mask.length)
    const out = new Uint8Array(mask.length)
    const of = (a: number, b: number, c: number) => all ? a & b & c : a | b | c
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const at = r * cols + c
            across[at] = of(c > 0 ? mask[at - 1]! : 0, mask[at]!, c + 1 < cols ? mask[at + 1]! : 0)
        }
    }
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const at = r * cols + c
            out[at] = of(r > 0 ? across[at - cols]! : 0, across[at]!, r + 1 < rows ? across[at + cols]! : 0)
        }
    }
    return out
}

/**
 * Drops whatever is narrower than three pixels either way. A one-bit
 * scan keeps single lit pixels that eight bits would have averaged away
 * and the parser counts as dust; a punch is twenty pixels across.
 */
const open3 = (mask: Uint8Array, cols: number): Uint8Array => worn(worn(mask, cols, true), cols, false)

/** The scan as the parser should see it: without its speckles, bass at column 0, the roll running down. */
const linesOf = (scan: Scan, { fromEnd = false, bassOnRight = false }: CisOrientation, first: number, last: number): Uint8Array => {
    const { pixels, lines } = scan.header
    const [from, to] = fromEnd ? [lines - last, lines - first] : [first, last]
    // The opening needs two lines beyond the block on either side to come out as on the whole scan.
    const top = Math.max(0, from - 2)
    const opened = open3(rowsOf(scan, top, Math.min(lines, to + 2)), pixels)
    const block = new Uint8Array((last - first) * pixels)
    for (let r = 0; r < last - first; r++) {
        const source = (fromEnd ? to - 1 - r : from + r) - top
        const row = opened.subarray(source * pixels, (source + 1) * pixels)
        block.set(bassOnRight ? row.reverse() : row, r * pixels)
    }
    return block
}

/** The runs of columns dark more often than not, first and last column of each. */
const darkRuns = (lit: Float64Array): [number, number][] => {
    const runs: [number, number][] = []
    let start = -1
    for (let c = 0; c <= lit.length; c++) {
        const dark = c < lit.length && lit[c]! <= 0.5
        if (dark && start < 0) start = c
        else if (!dark && start >= 0) {
            runs.push([start, c - 1])
            start = -1
        }
    }
    return runs
}

/** Where the roll lies across the sensor, and how far the frame may reach beside it. */
interface Paper {
    left: number
    right: number
    /** How far the edges move along the roll. */
    wander: number
    /** The outermost column on either side still free of the scanner bed. */
    clearLeft: number
    clearRight: number
}

/**
 * The sensor is wider than the roll and sees the bed beside it, dark as
 * the paper is. A column under the paper is dark on nearly every line,
 * a track being open only briefly; so the paper is the widest run of
 * such columns, and the dark runs on either side of it are the bed.
 */
const findPaper = (scan: Scan, flipColumns: boolean): Paper => {
    const { pixels, lines } = scan.header
    const profiles: Float64Array[] = []
    const lastStart = Math.max(0, lines - SAMPLE_LINES)
    for (let i = 0; i < SAMPLE_BLOCKS; i++) {
        const first = Math.trunc(i < SAMPLE_BLOCKS - 1 ? i * (lastStart / (SAMPLE_BLOCKS - 1)) : lastStart)
        const stop = Math.min(first + SAMPLE_LINES, lines)
        const block = rowsOf(scan, first, stop)
        const profile = new Float64Array(pixels)
        block.forEach((lit, at) => { profile[at % pixels]! += lit })
        profiles.push((flipColumns ? profile.reverse() : profile).map(count => count / (stop - first)))
    }
    const overall = new Float64Array(pixels).map((_, c) => profiles.reduce((sum, profile) => sum + profile[c]!, 0) / profiles.length)
    const runs = darkRuns(overall)
    const widest = runs.reduce<[number, number] | undefined>(
        (best, run) => !best || run[1] - run[0] > best[1] - best[0] ? run : best, undefined)
    if (!widest) throw new Error('The paper of the roll could not be found in the CIS scan.')
    const [left, right] = widest

    // Followed from just inside the paper, an edge is found even where a track open all the block splits the paper.
    const inset = 8
    const around = (anchor: number) => profiles
        .map(profile => darkRuns(profile).find(([start, end]) => start <= anchor && end >= anchor))
        .filter(run => run !== undefined)
    const lefts = around(left + inset).map(run => run[0])
    const rights = around(right - inset).map(run => run[1])
    const wander = lefts.length > 0 && rights.length > 0
        ? Math.max(Math.max(...lefts) - Math.min(...lefts), Math.max(...rights) - Math.min(...rights))
        : 0

    const before = runs.filter(([, end]) => end < left).at(-1)
    const after = runs.find(([start]) => start > right)
    return {
        left,
        right,
        wander,
        clearLeft: before ? before[1] + 1 : 0,
        clearRight: after ? after[0] - 1 : pixels - 1
    }
}

/** The prepared scan, and where the columns of the file land in it. */
interface Frame {
    rows: number
    /** The columns of the file once rescaled across the roll. */
    columns: number
    /** The column of the prepared scan that rescaled column 0 lands on. */
    offset: number
    /** The columns of the prepared scan the file is copied into; the rest is background. */
    span: [number, number]
    yScale: number
}

const frameOf = ({ dpi, lpi, pixels, lines }: Header, paper: Paper): Frame => {
    const xScale = TARGET_DPI / dpi
    const yScale = TARGET_DPI / lpi
    // The margin kept for the roll's wander stops where the bed begins.
    const margin = paper.wander + EDGE_MARGIN
    const first = Math.max(paper.clearLeft, paper.left - margin)
    const last = Math.min(paper.clearRight, paper.right + margin) + 1
    const offset = rint(TARGET_WIDTH / 2 - (paper.left + paper.right + 1) / 2 * xScale)
    return {
        rows: rint(lines * yScale),
        columns: rint(pixels * xScale),
        offset,
        span: [Math.max(0, rint(first * xScale) + offset), Math.min(TARGET_WIDTH, rint(last * xScale) + offset)],
        yScale
    }
}

export const greenChannelOfCis = async (blob: Blob, orientation: CisOrientation = {}): Promise<GreenChannel> => {
    const scan = scanOf(new Uint8Array(await blob.arrayBuffer()))
    const { pixels, lines } = scan.header
    const frame = frameOf(scan.header, findPaper(scan, Boolean(orientation.bassOnRight)))
    const across = frame.columns === pixels ? undefined : kernelOf(pixels, 0, pixels, frame.columns, box)

    return {
        rows: frame.rows,
        cols: TARGET_WIDTH,
        bands: function* () {
            for (let first = 0; first < frame.rows; first += BLOCK_ROWS) {
                const last = Math.min(first + BLOCK_ROWS, frame.rows)
                const top = first / frame.yScale
                const bottom = Math.min(last / frame.yScale, lines)
                const from = Math.max(0, Math.floor(top))
                const to = Math.min(lines, Math.ceil(bottom))
                // Averaged over the area of each pixel and cut at a half again: the hard edges of one bit stay.
                const block = linesOf(scan, orientation, from, to).map(lit => lit * 255)
                const wide = across ? resizeColumns(block, pixels, across) : block
                const scaled = resizeRows(wide, frame.columns, kernelOf(to - from, top - from, bottom - from, last - first, box))
                const data = new Uint8Array((last - first) * TARGET_WIDTH).fill(BACKGROUND)
                for (let r = 0; r < last - first; r++) {
                    for (let c = frame.span[0]; c < frame.span[1]; c++) {
                        if (scaled[r * frame.columns + c - frame.offset]! < 128) data[r * TARGET_WIDTH + c] = PAPER
                    }
                }
                yield { row: first, height: last - first, data }
            }
        }
    }
}
