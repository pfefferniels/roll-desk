import { describe, expect, it } from 'vitest'
import { Alignment, mm, pixelsPerInch, px, RollCopy, track } from 'linked-rolls'
import { scanEnd } from './rollLength'

const copyWith = (measurements: RollCopy['measurements']): RollCopy =>
    ({ type: 'RollCopy', id: 'copy', conditions: [], modifications: [], measurements })

const by = (shift: number, scale: number): Alignment =>
    ({ shift: { horizontal: mm(shift), vertical: track(0) }, scale })

describe('where a scan ends on the roll', () => {
    it('lies past the last perforation, as far as the scan has rows', () => {
        // The first Stanford copy of WM 570: its last hole ends near 15.8 m, its scan runs on for another metre.
        const end = scanEnd(copyWith({}), px(198600))

        expect(end).toBeCloseTo(198600 / 300.25 * 25.4, 6)
        expect(end).toBeGreaterThan(16800)
    })

    it('is read against the resolution the copy states', () => {
        const copy = copyWith({ scanResolution: { value: pixelsPerInch(600), unit: 'px/in' } })

        expect(scanEnd(copy, px(6000))).toBeCloseTo(254, 9)
    })

    it('goes through the copy\'s alignment onto the axis', () => {
        const copy = copyWith({ alignment: by(-100, 1.01) })

        expect(scanEnd(copy, px(6005))).toBeCloseTo((6005 / 300.25 * 25.4 - 100) * 1.01, 9)
    })
})
