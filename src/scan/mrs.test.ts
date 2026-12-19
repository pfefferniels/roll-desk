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

    it('refuses what is not an MRS scan', async () => {
        await expect(greenChannelOfMrs(new Blob(['not a scan at all']))).rejects.toThrow('not an MRS scan')
    })
})
