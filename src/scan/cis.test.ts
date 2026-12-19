import { describe, expect, it } from 'vitest'
import { greenChannelOfCis } from './cis'
import type { GreenChannel } from './greenChannel'

interface Scan {
    lines: number
    width: number
    /** Whether light reached the sensor at line `r`, pixel `c`. */
    lit: (r: number, c: number) => boolean
    dpi?: number
    lpi?: number
    /** The status word of the header of 2003; the header of 2002 where none is given. */
    status?: number
}

/** The runs of a line, dark first, a line that begins lit opening with a run of none. */
const runsOf = (width: number, lit: (c: number) => boolean): number[] => {
    const runs: number[] = []
    let dark = true
    let length = 0
    for (let c = 0; c < width; c++) {
        if (lit(c) === dark) {
            runs.push(length)
            dark = !dark
            length = 0
        }
        length++
    }
    return [...runs, length]
}

const STEPPER = 0x0004
const BICOLOUR = 0x0040

/** A CIS file: its header, then a run sequence a channel and a status word for every line. */
const cisOf = ({ lines, width, lit, dpi = 300, lpi = 300, status }: Scan, tail: number[] = []): Blob => {
    const words: number[] = []
    for (let r = 0; r < lines; r++) {
        words.push(...runsOf(width, c => lit(r, c)))
        // The printing a bi-colour scanner sees: none here.
        if (status !== undefined && status & BICOLOUR) words.push(0, width)
        words.push(0)
    }
    words.push(...tail)
    const view = new DataView(new ArrayBuffer(52 + 2 * words.length))
    const title = status === undefined ? 'R Stibbons (c) 2000 02-07'.padEnd(40) : 'test roll'.padEnd(32)
    new Uint8Array(view.buffer).set(new TextEncoder().encode(title))
    if (status !== undefined) {
        view.setUint16(34, status, true)
        view.setUint16(38, dpi, true)
    }
    view.setUint16(40, width, true)
    view.setUint16(44, 80, true)
    view.setUint16(46, lpi, true)
    view.setUint32(48, lines, true)
    words.forEach((word, i) => view.setUint16(52 + 2 * i, word, true))
    return new Blob([view.buffer])
}

const planeOf = async (channel: GreenChannel) => {
    const plane = new Uint8Array(channel.rows * channel.cols)
    for await (const band of channel.bands()) plane.set(band.data, band.row * channel.cols)
    return (r: number, c: number) => plane[r * channel.cols + c]
}

const PAPER = 170
const NOT_PAPER = 255

// Paper on the pixels 500 to 2499 of 3000, light beside it, a punch 40 pixels across and 30 lines long.
const inPunch = (r: number, c: number) => r >= 50 && r < 80 && c >= 1000 && c < 1040
const roll: Scan = {
    lines: 200,
    width: 3000,
    lit: (r, c) => c < 500 || c >= 2500 || inPunch(r, c),
    status: STEPPER
}

describe('greenChannelOfCis', () => {
    it('puts the paper in the middle of 4096 columns, its holes light', async () => {
        const channel = await greenChannelOfCis(cisOf(roll))
        expect([channel.rows, channel.cols]).toEqual([200, 4096])
        const at = await planeOf(channel)
        // The middle of the paper, pixel 1500, lies on column 2048.
        expect([at(10, 1047), at(10, 1048), at(10, 3047), at(10, 3048)]).toEqual([NOT_PAPER, PAPER, PAPER, NOT_PAPER])
        expect([at(49, 1560), at(50, 1560), at(79, 1560), at(80, 1560)]).toEqual([PAPER, NOT_PAPER, NOT_PAPER, PAPER])
        expect([at(60, 1547), at(60, 1548), at(60, 1587), at(60, 1588)]).toEqual([PAPER, NOT_PAPER, NOT_PAPER, PAPER])
    })

    it('rescales along the roll and across it each by its own resolution', async () => {
        const channel = await greenChannelOfCis(cisOf({ ...roll, dpi: 150, lpi: 100 }))
        expect(channel.rows).toBe(600)
        const at = await planeOf(channel)
        // Twice as wide and three times as long, the middle of the paper still on column 2048.
        expect([at(149, 1100), at(150, 1100), at(239, 1100), at(240, 1100)]).toEqual([PAPER, NOT_PAPER, NOT_PAPER, PAPER])
        expect([at(200, 1047), at(200, 1048), at(200, 1127), at(200, 1128)]).toEqual([PAPER, NOT_PAPER, NOT_PAPER, PAPER])
    })

    it('reads the header of 2002, which states no resolution across, by the width of its sensor', async () => {
        const early: Scan = { lines: 180, width: 2432, lit: (_, c) => c < 200 || c >= 2232, lpi: 180 }
        const channel = await greenChannelOfCis(cisOf(early))
        expect(channel.rows).toBe(300)
        const at = await planeOf(channel)
        // 2032 pixels of paper at 203 dpi are 3003 columns at 300.
        expect([at(100, 545), at(100, 548), at(100, 3547), at(100, 3551)]).toEqual([NOT_PAPER, PAPER, PAPER, NOT_PAPER])
    })

    it('drops single lit pixels and keeps the punches whole', async () => {
        const speckled: Scan = { ...roll, lit: (r, c) => roll.lit(r, c) || (r % 7 === 3 && c % 97 === 5) }
        const clean = await planeOf(await greenChannelOfCis(cisOf(roll)))
        const at = await planeOf(await greenChannelOfCis(cisOf(speckled)))
        for (let r = 0; r < 200; r++) {
            for (let c = 1048; c < 3048; c++) {
                if (at(r, c) !== clean(r, c)) throw new Error(`Row ${r}, column ${c} reads ${at(r, c)}.`)
            }
        }
    })

    it('paints out the scanner bed beside the paper, dark as the paper is', async () => {
        // A strip of bed, a lit gap, the paper, a lit gap, bed again.
        const onBed = (c: number) => c < 150 || c >= 2900
        const bedded: Scan = { ...roll, lit: (r, c) => !onBed(c) && roll.lit(r, c) }
        const at = await planeOf(await greenChannelOfCis(cisOf(bedded)))
        expect([at(10, 600), at(10, 1040), at(10, 1048), at(10, 3047), at(10, 3055), at(10, 3500)])
            .toEqual([NOT_PAPER, NOT_PAPER, PAPER, PAPER, NOT_PAPER, NOT_PAPER])
    })

    it('turns a scan made from the end of the roll, or with the bass on the right', async () => {
        const fromEnd = await planeOf(await greenChannelOfCis(cisOf(roll), { fromEnd: true }))
        expect([fromEnd(119, 1560), fromEnd(120, 1560), fromEnd(149, 1560), fromEnd(150, 1560)])
            .toEqual([PAPER, NOT_PAPER, NOT_PAPER, PAPER])
        const bassOnRight = await planeOf(await greenChannelOfCis(cisOf(roll), { bassOnRight: true }))
        // The punch on the pixels 1000 to 1039 lies on 1960 to 1999 once mirrored.
        expect([bassOnRight(60, 2507), bassOnRight(60, 2508), bassOnRight(60, 2547), bassOnRight(60, 2548)])
            .toEqual([PAPER, NOT_PAPER, NOT_PAPER, PAPER])
    })

    it('reads the holes of a bi-colour scan, the printing after them on every line', async () => {
        const at = await planeOf(await greenChannelOfCis(cisOf({ ...roll, status: STEPPER | BICOLOUR })))
        expect([at(49, 1560), at(50, 1560), at(60, 1547), at(60, 1548)]).toEqual([PAPER, NOT_PAPER, PAPER, NOT_PAPER])
    })

    it('refuses a file whose runs do not fill its lines', async () => {
        await expect(greenChannelOfCis(cisOf({ ...roll, status: STEPPER | BICOLOUR | 0x0020 })))
            .rejects.toThrow(/do not add up|status word/)
        await expect(greenChannelOfCis(cisOf(roll, [7]))).rejects.toThrow('1 words after its last line')
        await expect(greenChannelOfCis(new Blob(['not a scan']))).rejects.toThrow('too short')
    })
})
