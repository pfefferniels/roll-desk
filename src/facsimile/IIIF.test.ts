import { describe, expect, it } from 'vitest'
import { px } from 'linked-rolls'
import { ImageService, levelsFor, overviewFactorOf, scaleFactorFor, tilesOf } from './IIIF'
import { svgPerScanPixel } from '../canvas/units'

const service: ImageService = {
    baseUrl: 'https://example.org/iiif/scan',
    width: px(4096),
    height: px(5000),
    tileWidth: px(1024),
    scaleFactors: [2, 4, 8]
}

describe('naming the tiles of an image service', () => {
    it('picks the coarsest scale that keeps a scan pixel per screen pixel', () => {
        expect(scaleFactorFor(service, svgPerScanPixel(1 / 8))).toEqual(8)
        expect(scaleFactorFor(service, svgPerScanPixel(1 / 5))).toEqual(4)
        expect(scaleFactorFor(service, svgPerScanPixel(1))).toEqual(2)
        expect(scaleFactorFor(service, svgPerScanPixel(1 / 100))).toEqual(8)
    })

    it('aligns the regions to the tile grid at the scale', () => {
        const tiles = tilesOf(service, 4, { from: px(0), to: px(4096) })
        expect(tiles.map(tile => [tile.x, tile.y])).toEqual([[0, 0], [0, 4096]])
        expect(tiles[0]).toMatchObject({ width: 4096, height: 4096, tileWidth: 1024, tileHeight: 1024 })
    })

    it('rounds a ragged edge up to a whole pixel', () => {
        const tiles = tilesOf(service, 4, { from: px(0), to: px(4096) })
        const last = tiles.at(-1)
        expect(tiles).toHaveLength(2)
        expect(last).toMatchObject({ height: 904, tileHeight: 226 })
        expect(last?.url).toEqual('https://example.org/iiif/scan/0,4096,4096,904/1024,/0/default.jpg')
    })

    it('fetches only the tile columns a span of scan columns touches', () => {
        const columns = tilesOf(service, 2, { from: px(2100), to: px(2500) }).map(tile => tile.x)
        expect(new Set(columns)).toEqual(new Set([2048]))
    })

    it('names no tile for a span outside the scan', () => {
        expect(tilesOf(service, 2, { from: px(5000), to: px(6000) })).toEqual([])
    })
})

describe('drawing a scan coarse first', () => {
    // A roll as Stanford serves it: sixteen metres at 300 dpi.
    const roll: ImageService = {
        baseUrl: 'https://example.org/iiif/roll',
        width: px(4096),
        height: px(196560),
        tileWidth: px(1024),
        scaleFactors: [1, 2, 4, 8, 16, 32, 64]
    }

    it('takes for the overview the finest scale at which the whole scan is a handful of tiles', () => {
        expect(overviewFactorOf(roll)).toEqual(32)
        expect(tilesOf(roll, 32, { from: px(0), to: roll.width })).toHaveLength(6)
    })

    it('takes the coarsest scale on offer where none is that coarse', () => {
        expect(overviewFactorOf({ ...roll, scaleFactors: [1, 2, 4] })).toEqual(4)
    })

    it('draws every scale from the overview down to the one the zoom asks for, coarsest first', () => {
        expect(levelsFor(roll, 8)).toEqual([32, 16, 8])
        expect(levelsFor(roll, 1)).toEqual([32, 16, 8, 4, 2, 1])
    })

    it('draws a zoom that asks for no more than the overview at that scale alone', () => {
        expect(levelsFor(roll, 32)).toEqual([32])
        expect(levelsFor(roll, 64)).toEqual([64])
    })
})
