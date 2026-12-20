import { describe, expect, it } from 'vitest'
import { HoleChain, mm, Note, pixelsPerInch, px, Resolution, RollCopy, track } from 'linked-rolls'
import { isBand, ScanRegion, scanRegionOf, selectionAsIIIFLink, selectionOf } from './RollGrid'
import { EventDimension } from '../desk/RollDesk'

const corner = (x: number, position: number) => ({ x: mm(x), track: track(position) })

const span: EventDimension = {
    horizontal: { from: mm(10), to: mm(40), unit: 'mm' },
    vertical: { from: track(5), to: track(12), unit: 'track' }
}

const copyScannedAt = (resolution?: Resolution): RollCopy => ({
    type: 'RollCopy',
    id: 'copy',
    conditions: [],
    modifications: [],
    keeper: { name: 'Stanford', sameAs: [] },
    scan: 'roll',
    measurements: {
        trackCalibration: { unit: 'px', offset: px(2000), separation: px(25), shift: track(0) },
        ...(resolution && { scanResolution: { value: resolution, unit: 'px/in' } })
    }
})

describe('what a rubber band encloses', () => {
    it('selects nothing while it still sits on its corner', () => {
        expect(selectionOf({ from: corner(10, 5), to: corner(10, 5) })).toBeUndefined()
    })

    it('reads the same whichever way round it was drawn', () => {
        const forwards = selectionOf({ from: corner(10, 5), to: corner(40, 12) })

        expect(forwards).toEqual(selectionOf({ from: corner(40, 12), to: corner(10, 5) }))
        expect(forwards).toEqual({
            horizontal: { from: mm(10), to: mm(40), unit: 'mm' },
            vertical: { from: track(5), to: track(12), unit: 'track' }
        })
    })

    it('keeps a band that only moved across the roll', () => {
        expect(selectionOf({ from: corner(10, 5), to: corner(10, 8) })).toMatchObject({
            horizontal: { from: mm(10), to: mm(10) },
            vertical: { from: track(5), to: track(8) }
        })
    })
})

describe('the band among the selected items', () => {
    it('is a span standing for nothing else', () => {
        expect(isBand({ ...span, id: 'band' })).toBe(true)
    })

    it('is not a feature, which carries a span of its own', () => {
        const hole: HoleChain = { ...span, id: 'hole', type: 'HoleChain' }

        expect(isBand(hole)).toBe(false)
    })

    it('is not a symbol, which carries no span at all', () => {
        const note: Note = { id: 'note', type: 'note', pitch: 60, carriers: [] }

        expect(isBand(note)).toBe(false)
    })
})

describe('the crop a selection is taken as', () => {
    it('takes the roll-wise edges at the resolution the copy states', () => {
        expect(selectionAsIIIFLink(span, copyScannedAt(pixelsPerInch(600))))
            .toBe('roll/2112,236,200,708/full/0/default.jpg')
    })

    it('takes them at the assumed resolution for a copy that states none', () => {
        expect(selectionAsIIIFLink(span, copyScannedAt()))
            .toBe('roll/2112,118,200,354/full/0/default.jpg')
    })

    it('takes them back through the copy\'s alignment onto its own paper', () => {
        // On its own paper the copy stands at x / 2 + 5, so the 10 to 40 mm selected are 10 to 25 mm of the scan.
        const aligned = copyScannedAt(pixelsPerInch(600))
        aligned.measurements.alignment = { shift: { horizontal: mm(-5), vertical: track(0) }, scale: 2 }
        expect(selectionAsIIIFLink(span, aligned)).toBe('roll/2112,236,200,354/full/0/default.jpg')
    })

    it('takes the margin with a band that reaches the outermost track, where the scan is known', () => {
        const scan = { columns: 4096 }
        const copy = copyScannedAt()
        const treble: EventDimension = { ...span, vertical: { from: track(91), to: track(100), unit: 'track' } }
        const bass: EventDimension = { ...span, vertical: { from: track(1), to: track(4), unit: 'track' } }
        const end = (region: ScanRegion | undefined) => region && region.x + region.width

        expect(scanRegionOf(treble, copy, scan)?.x).toBe(scanRegionOf(treble, copy)?.x)
        expect(end(scanRegionOf(treble, copy, scan))).toBe(4096)

        expect(scanRegionOf(bass, copy, scan)?.x).toBe(0)
        expect(end(scanRegionOf(bass, copy, scan))).toBe(end(scanRegionOf(bass, copy)))

        // A band between the edges is cropped to its tracks, whatever is known of the scan.
        expect(scanRegionOf(span, copy, scan)).toEqual(scanRegionOf(span, copy))
    })

    it('has nothing to crop for a copy whose scan cannot be drawn', () => {
        expect(selectionAsIIIFLink(span, { ...copyScannedAt(), measurements: {} })).toBeUndefined()
    })
})
