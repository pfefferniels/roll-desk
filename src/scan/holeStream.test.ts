import { describe, expect, it } from 'vitest'
import type { AnalysedBox } from 'linked-rolls'
import { DrawnHole, holesInView, readFrontIn, STREAM_ROWS } from './holeStream'

/** The one hole drawn. */
const only = (drawn: DrawnHole[]): DrawnHole => {
    const [first] = drawn
    if (drawn.length !== 1 || !first) throw new Error(`${drawn.length} holes drawn`)
    return first
}

const hole = (row: number, column: number, length = 40, width = 20): AnalysedBox =>
    ({ row, column, length, width, area: length * width })

describe('the holes on the stretch just read', () => {
    it('fills the drawing from the left while the rows read do not fill it', () => {
        const drawn = only(holesInView([hole(1000, 0)], 2000, 4000, STREAM_ROWS, 100))
        expect(drawn.x).toBe(1000)
        expect(readFrontIn(2000, STREAM_ROWS)).toBe(2000)
    })

    it('then keeps the rows read last, the newest at the right', () => {
        const read = 3 * STREAM_ROWS
        const drawn = holesInView([hole(read - 100, 0)], read, 4000, STREAM_ROWS, 100)
        expect(only(drawn).x).toBe(STREAM_ROWS - 100)
        expect(readFrontIn(read, STREAM_ROWS)).toBeUndefined()
    })

    it('draws the bass edge, column 0, at the bottom', () => {
        const bass = only(holesInView([hole(0, 0, 40, 400)], 100, 4000, STREAM_ROWS, 100))
        expect(bass.y + bass.height).toBe(100)
    })

    it('leaves out what has run off, looking only at the holes found last', () => {
        const read = 3 * STREAM_ROWS
        const holes = [hole(10, 0), hole(STREAM_ROWS, 0), hole(read - 50, 0)]
        expect(holesInView(holes, read, 4000, 100, 100)).toHaveLength(1)
    })

    it('picks out the holes just found, and keeps every hole visible', () => {
        const drawn = holesInView([hole(0, 0, 1, 1), hole(9000, 0)], 9100, 4000, 100, 100)
        expect(drawn.map(d => d.fresh)).toEqual([true])
        const tiny = only(holesInView([hole(9000, 0, 1, 1)], 9100, 4000, 100, 100))
        expect(tiny.width).toBe(1)
        expect(tiny.height).toBe(1.5)
    })

    it('draws all the rows read, and none of them as just found, when whole', () => {
        const read = 3 * STREAM_ROWS
        const drawn = holesInView([hole(0, 0), hole(read / 2, 0), hole(read - 50, 0)], read, 4000, 300, 100, true)
        expect(drawn.map(d => d.x)).toEqual([read - 50, read / 2, 0].map(row => row / read * 300))
        expect(drawn.some(d => d.fresh)).toBe(false)
    })
})
