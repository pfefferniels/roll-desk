import { describe, expect, it } from 'vitest'
import { greenChannelOfMrs } from './mrs'
import type { GreenChannel } from './greenChannel'

const SAMPLES = 2048
/** Lines between two chunk markers of an .mrs. */
const CHUNK_LINES = 1000

interface Scan {
    lines: number
    /** The grey value of line `r`, pixel `c`. */
    sample: (r: number, c: number) => number
    /** The text after the last marker; none, and the scan names no roll type. */
    trailer?: string
}

/** An .mrs: its header, the lines in chunks with a marker before each, the last marker and the trailer. */
const mrsOf = ({ lines, sample, trailer = '' }: Scan): Blob => {
    const chunks = Math.ceil(lines / CHUNK_LINES)
    const dataSize = lines * SAMPLES + (chunks + 1) * 10
    const pad = (value: number, digits = 10) => String(value).padStart(digits, '0')
    const header = `Headsize in Bytes = ${pad(124)} Date = 01.02.2019, MRS SW Nr = 2.1.0, Scan Number = ${pad(7)};Datasize in Bytes = ${pad(dataSize)}`
    const tail = trailer && `Def.size in Bytes = ${pad(trailer.length)}${trailer}`
    const bytes = new Uint8Array(header.length + dataSize + tail.length)
    const encoder = new TextEncoder()
    let at = 0
    const write = (text: string) => {
        bytes.set(encoder.encode(text), at)
        at += text.length
    }
    write(header)
    for (let r = 0; r < lines; r++) {
        if (r % CHUNK_LINES === 0) write('$' + pad(r / CHUNK_LINES, 9))
        for (let c = 0; c < SAMPLES; c++) bytes[at++] = sample(r, c)
    }
    write('$' + pad(999999999, 9))
    write(tail)
    return new Blob([bytes])
}

const PAPER = 90
const LIGHT = 250
const HOLE = 255
const PITCH = 15.5

/** The middle of track `t` of a hundred, 15.5 pixels apart on paper from pixel 224 to 1791. */
const trackAt = (t: number) => 240 + PITCH * t
/** Every track is open for 300 lines, each beginning five lines after the one before; track 60 across the second marker too. */
const open = (r: number, t: number) => (r >= 100 + 5 * t && r < 400 + 5 * t) || (t === 60 && r >= 950 && r < 1050)

const roll: Scan = {
    lines: 1200,
    sample: (r, c) => {
        if (c < 224 || c > 1791) return LIGHT
        const t = Math.round((c - 240) / PITCH)
        return t >= 0 && t < 100 && Math.abs(c - trackAt(t)) <= 3 && open(r, t) ? HOLE : PAPER
    },
    // 3.1 mm from track to track: five pixels a millimetre across, as along.
    trailer: '[Soundtrack 1]\r\nSoundtrack Name=Test\r\n[Rolltype]\r\nName=Welte T100\r\nNumber Of Tracks=100\r\n'
        + 'Roll Width=327.0\r\nFirst Track=5.0\r\nLast Track=311.9\r\nTrack 1=\r\n[Definition]\r\nTitle=Test\r\n'
}

const planeOf = async (channel: GreenChannel) => {
    const plane = new Uint8Array(channel.rows * channel.cols)
    for await (const band of channel.bands()) plane.set(band.data, band.row * channel.cols)
    return (r: number, c: number) => plane[r * channel.cols + c]
}

/** Both axes are enlarged from 127 dpi to 300. */
const SCALE = 300 / 127
const row = (line: number) => Math.round(line * SCALE)
/** The column a pixel lands on: the middle of the paper, pixel 1007.5, lies on column 2048. */
const column = (pixel: number) => Math.round(2048 + (pixel - 1007.5) * SCALE)

describe('greenChannelOfMrs', () => {
    it('puts the scan on a grid of 300 dpi, the paper in the middle of 4096 columns', async () => {
        const channel = await greenChannelOfMrs(mrsOf(roll))
        expect([channel.rows, channel.cols]).toEqual([row(1200), 4096])
        const at = await planeOf(channel)
        expect([at(row(50), column(215)), at(row(50), column(232)), at(row(50), column(1783)), at(row(50), column(1800))])
            .toEqual([LIGHT, PAPER, PAPER, LIGHT])
    })

    it('measures the width of a pixel by the tracks of the roll', async () => {
        const at = await planeOf(await greenChannelOfMrs(mrsOf(roll)))
        for (const t of [0, 50, 99]) {
            const middle = row(250 + 5 * t)
            expect([at(middle, column(trackAt(t))), at(middle, column(trackAt(t) + PITCH / 2))], `track ${t}`).toEqual([HOLE, PAPER])
            expect([at(row(90 + 5 * t), column(trackAt(t))), at(row(410 + 5 * t), column(trackAt(t)))], `track ${t}`).toEqual([PAPER, PAPER])
        }
    })

    it('reads across the markers between the chunks of lines', async () => {
        const at = await planeOf(await greenChannelOfMrs(mrsOf(roll)))
        for (const line of [960, 999, 1000, 1001, 1040]) {
            expect([at(row(line), column(trackAt(60))), at(row(line), column(trackAt(60) + PITCH / 2))], `line ${line}`).toEqual([HOLE, PAPER])
        }
    })

    it('refuses a scan that names no roll type to measure it by', async () => {
        await expect(greenChannelOfMrs(mrsOf({ ...roll, trailer: undefined }))).rejects.toThrow('names no roll type')
    })

    it('measures such a scan by the tracks of the system the roll is of', async () => {
        const at = await planeOf(await greenChannelOfMrs(mrsOf({ ...roll, trailer: undefined }), 3.1))
        expect([at(row(250), column(trackAt(0))), at(row(250 + 5 * 99), column(trackAt(99)))]).toEqual([HOLE, HOLE])
    })

    it('refuses what is not an MRS scan', async () => {
        await expect(greenChannelOfMrs(new Blob(['not a scan at all']))).rejects.toThrow('not an MRS scan')
    })
})

/** Pixels to a line of an .mrsc, of red, green and blue each. */
const COLOUR_SAMPLES = 2098
/** The lines by which the camera records green after blue, and red after green. */
const LAG = 9

interface ColourScan {
    lines: number
    /** Whether line `r`, pixel `c` shows what lies behind the paper. */
    open: (r: number, c: number) => boolean
    /** How bright the paper is against what lies behind it, in red, green and blue. */
    paper: [number, number, number]
    /** How bright pixel `c` is where nothing covers what lies behind the paper. */
    backing: (c: number) => number
}

/** An .mrsc: its header, a marker before every line of red, green and blue, the last marker and no trailer. */
const mrscOf = ({ lines, open, paper, backing }: ColourScan): Blob => {
    const dataSize = lines * (COLOUR_SAMPLES * 3 + 10) + 10
    const pad = (value: number, digits = 10) => String(value).padStart(digits, '0')
    const header = `Headsize in Bytes = ${pad(124)} Date = 01.02.2019, MRS Co Nr = 2.1.0, Scan Number = ${pad(0)};Datasize in Bytes = ${pad(dataSize)}`
    const bytes = new Uint8Array(header.length + dataSize)
    const encoder = new TextEncoder()
    let at = 0
    const write = (text: string) => {
        bytes.set(encoder.encode(text), at)
        at += text.length
    }
    write(header)
    for (let r = 0; r < lines; r++) {
        write('$' + pad(r, 9))
        for (let c = 0; c < COLOUR_SAMPLES; c++) {
            // Blue shows this line of the roll, green and red what passed the camera before.
            for (const channel of [0, 1, 2]) {
                const shown = open(Math.max(0, r - (2 - channel) * LAG), c) ? 1 : paper[channel]!
                // A grain that is the same wherever it is asked for.
                const grain = ((r * 31 + c * 17 + channel * 7) % 5) - 2
                bytes[at++] = Math.round(backing(c) * shown) + grain
            }
        }
    }
    write('$' + pad(999999999, 9))
    return new Blob([bytes])
}

/** A hundred tracks 13.5 pixels apart on paper from pixel 364 to 1733, the first two centimetres of them open at a time. */
const colourTrackAt = (t: number) => 380.75 + 13.5 * t
const colourOpen = (r: number, c: number) => {
    if (c < 364 || c > 1733) return true
    const t = Math.round((c - 380.75) / 13.5)
    return t >= 0 && t < 100 && Math.abs(c - colourTrackAt(t)) <= 3 && r >= 100 + 5 * t && r < 400 + 5 * t
}

const colourRoll: ColourScan = {
    lines: 1200,
    open: colourOpen,
    // Red paper on something white, and less light towards either end of the line.
    paper: [0.8, 0.45, 0.4],
    backing: c => 140 - 80 * ((c - 1048.5) / 1048.5) ** 2
}

/** The column a pixel of the colour scan lands on: the middle of the paper, pixel 1048.5, lies on column 2048. */
const colourColumn = (pixel: number) => Math.round(2048 + (pixel - 1048.5) * (300 / 25.4) / (13.5 / 3.1))
/** The row a line of the roll lands on: the green of it is recorded nine lines on. */
const colourRow = (line: number) => Math.round((line + LAG) * SCALE)

describe('greenChannelOfMrs, of a scan in reflected light', () => {
    it('tells the holes from the paper by what lies behind it', async () => {
        const channel = await greenChannelOfMrs(mrscOf(colourRoll), 3.1)
        expect([channel.rows, channel.cols]).toEqual([row(1200), 4096])
        const at = await planeOf(channel)
        for (const t of [0, 50, 99]) {
            const middle = colourRow(250 + 5 * t)
            expect([at(middle, colourColumn(colourTrackAt(t))), at(middle, colourColumn(colourTrackAt(t) + 6.75))], `track ${t}`).toEqual([255, 170])
            expect([at(colourRow(88 + 5 * t), colourColumn(colourTrackAt(t))), at(colourRow(412 + 5 * t), colourColumn(colourTrackAt(t)))], `track ${t}`)
                .toEqual([170, 170])
        }
    })

    it('shows beside the paper what a hole shows, however dark the ends of the line', async () => {
        const at = await planeOf(await greenChannelOfMrs(mrscOf(colourRoll), 3.1))
        expect([at(colourRow(50), colourColumn(296)), at(colourRow(50), colourColumn(355)), at(colourRow(50), colourColumn(372)),
            at(colourRow(50), colourColumn(1725)), at(colourRow(50), colourColumn(1742)), at(colourRow(50), colourColumn(1801))])
            .toEqual([255, 255, 170, 170, 255, 255])
    })

    it('reads a roll on something darker than its paper as well', async () => {
        const at = await planeOf(await greenChannelOfMrs(mrscOf({ ...colourRoll, paper: [1.9, 1.6, 1.5], backing: c => 0.5 * colourRoll.backing(c) }), 3.1))
        const middle = colourRow(250 + 5 * 50)
        expect([at(middle, colourColumn(colourTrackAt(50))), at(middle, colourColumn(colourTrackAt(50) + 6.75)), at(colourRow(50), colourColumn(355))])
            .toEqual([255, 170, 255])
    })

    it('refuses a scan whose paper does not differ from what lies behind it', async () => {
        await expect(greenChannelOfMrs(mrscOf({ ...colourRoll, paper: [1, 1, 1] }), 3.1)).rejects.toThrow(/edges of the paper|apart from what lies behind/)
    })

    it('has no roll type of its own to be measured by', async () => {
        await expect(greenChannelOfMrs(mrscOf(colourRoll))).rejects.toThrow('names no roll type')
    })
})
