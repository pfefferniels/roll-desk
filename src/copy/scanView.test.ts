import { describe, expect, it } from 'vitest'
import { px } from 'linked-rolls'
import { tilesWithin, ImageService } from '../facsimile/IIIF'
import { asOnTheDesk, filterOf, fittingScale, isAsOnTheDesk, turned, turnedBy, zoomed } from './scanView'

describe('looking at a part of the scan', () => {
    it('turns by quarters, either way round', () => {
        expect(turnedBy(3, 1)).toBe(0)
        expect(turnedBy(0, -1)).toBe(3)
        expect(turned({ width: 40, height: 900 }, 1)).toEqual({ width: 900, height: 40 })
        expect(turned({ width: 40, height: 900 }, 2)).toEqual({ width: 40, height: 900 })
    })

    it('starts as the desk shows the roll: along it to the right', () => {
        expect(turned({ width: 40, height: 900 }, asOnTheDesk.turns)).toEqual({ width: 900, height: 40 })
    })

    it('zooms in steps, staying put at either end', () => {
        expect(zoomed(1, 1)).toBe(1.5)
        expect(zoomed(1, -1)).toBe(1)
        expect(zoomed(8, 1)).toBe(8)
        expect(zoomed(2.5, -1)).toBe(2)
    })

    it('fits the turned region into the box', () => {
        expect(fittingScale({ width: 900, height: 40 }, { width: 450, height: 320 })).toBe(0.5)
        expect(fittingScale({ width: 40, height: 900 }, { width: 450, height: 300 })).toBeCloseTo(1 / 3)
    })

    it('filters only what was changed', () => {
        expect(filterOf(asOnTheDesk)).toBeUndefined()
        expect(filterOf({ ...asOnTheDesk, brightness: 150, contrast: 200 })).toBe('brightness(150%) contrast(200%)')
        expect(isAsOnTheDesk({ ...asOnTheDesk, contrast: 120 })).toBe(false)
    })
})

describe('tilesWithin', () => {
    const service: ImageService = {
        baseUrl: 'scan', width: px(4096), height: px(100000), tileWidth: px(1024), scaleFactors: [2, 4]
    }

    it('takes only the tiles the region lies on', () => {
        const tiles = tilesWithin(service, 2, { x: 1000, y: 5000, width: 100, height: 200 })
        expect(tiles.map(tile => [tile.x, tile.y])).toEqual([[0, 4096]])
        expect(tiles[0]?.url).toBe('scan/0,4096,2048,2048/1024,/0/default.jpg')
    })

    it('takes every tile a region crosses', () => {
        const tiles = tilesWithin(service, 2, { x: 2000, y: 4000, width: 100, height: 200 })
        expect(tiles.map(tile => [tile.x, tile.y])).toEqual([[0, 2048], [2048, 2048], [0, 4096], [2048, 4096]])
    })
})
