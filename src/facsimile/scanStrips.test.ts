import { describe, expect, it } from 'vitest'
import { mm, Pixels, px, RollCopy, subtract, track, welteT100 } from 'linked-rolls'
import { drawnAt, reachOf, svg, svgPerMm, svgPerScanPixel } from '../canvas/units'
import { lanesOf, marginLanes, rollGeometry } from '../canvas/rollGeometry'
import { betweenPlacements, scanInBand, ScanPlacement, wholeScan } from './scanPlacement'
import { scanLayoutOf, stretchOf } from './scanStrips'

const alongRoll = { x0: svg(0), perRow: svgPerScanPixel(0.125) }
const scan = { rows: px(8000), columns: px(3200) }
const columns = { from: px(800), to: px(2400) }
const band = { y: svg(120), height: svg(400) }

const whole = wholeScan(alongRoll, scan, svg(600))
const inLanes = scanInBand(alongRoll, columns, band)

const columnY = (placement: ScanPlacement, column: Pixels) =>
    subtract(placement.y0, reachOf(placement.perColumn, column))

describe('moving the lanes onto the scan', () => {
    const layouts = [0, 0.25, 0.5, 0.75, 1]
    const sampled = [columns.from, px(1000), px(1600), columns.to]

    it('draws every column of a block where the strip shows it, however far it is cut', () => {
        layouts.forEach(layout => {
            const placement = betweenPlacements(whole, inLanes, layout)
            const { factor, offset } = stretchOf({ inLanes, placement })
            sampled.forEach(column => {
                expect(factor * columnY(inLanes, column) + offset).toBeCloseTo(columnY(placement, column), 9)
            })
        })
    })

    it('leaves the lanes where they are once the scan is cut into them', () => {
        const { factor, offset } = stretchOf({ inLanes, placement: inLanes })
        expect(factor).toBe(1)
        expect(offset).toBeCloseTo(0, 9)
    })
})

describe('cutting a scan into strips', () => {
    const copy: RollCopy = {
        type: 'RollCopy',
        id: 'copy',
        conditions: [],
        modifications: [],
        scan: 'https://example.org/iiif/roll',
        measurements: {
            trackCalibration: { unit: 'px', offset: px(150), separation: px(37.5), shift: track(0) }
        }
    }
    const geometry = rollGeometry(lanesOf(svg(3), svg(10)), svg(60), welteT100)
    const drawing = {
        ...geometry,
        translateX: (x: ReturnType<typeof mm>) => drawnAt(x, svgPerMm(2)),
        rollLength: mm(10000)
    }
    const service = { width: px(4096), height: px(100000) }

    const clipsAt = (layout: number) => {
        const laid = scanLayoutOf(copy, service, drawing, layout)
        if (!laid) throw new Error('the calibration can be drawn')
        return laid.strips.map(strip => strip.clip).toSorted((a, b) => a.y - b.y)
    }

    it('never lays one strip over another', () => {
        [0, 0.1, 0.4, 0.7, 1].forEach(layout => {
            const clips = clipsAt(layout)
            clips.slice(1).forEach((clip, i) => {
                const above = clips[i]
                if (!above) return
                expect(clip.y).toBeGreaterThanOrEqual(above.y + above.height - 1e-9)
            })
        })
    })

    it('leaves no seam between the strips while the scan lies whole', () => {
        const clips = clipsAt(0)
        clips.slice(1).forEach((clip, i) => {
            const above = clips[i]
            if (!above) return
            expect(clip.y).toBeCloseTo(above.y + above.height, 9)
        })
    })

    it('shows each strip in the band of its block once cut into the lanes, the margin with the blocks at the edges', () => {
        const laid = scanLayoutOf(copy, service, drawing, 1)
        laid?.strips.forEach(strip => {
            const band = geometry.bandOf(geometry.drawnTracks(strip.area))
            expect(strip.clip.y).toBeCloseTo(band.y, 9)
            expect(strip.clip.height).toBeCloseTo(band.height, 9)
        })

        const keyboard = laid?.strips.find(strip => strip.area.role === 'note')
        const treble = laid?.strips.find(strip => strip.area.role === 'treble-expression')
        if (!keyboard || !treble) throw new Error('the bar has a keyboard and a treble block')
        expect(keyboard.clip.height).toBeCloseTo(geometry.areaBand(keyboard.area).height, 9)
        expect(treble.clip.height).toBeCloseTo(geometry.areaBand(treble.area).height + marginLanes * 10, 9)
        // The margin is drawn at the scale of the lanes beside it.
        expect(treble.inLanes.perColumn).toBeCloseTo(10 / 37.5, 9)
    })
})
