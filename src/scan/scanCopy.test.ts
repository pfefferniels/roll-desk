import { describe, expect, it } from 'vitest'
import { welteT100 } from 'linked-rolls'
import { imageServiceOf, isScanFile, progressLabel, readScan } from './scanCopy'

describe('a scan the desk analyses itself', () => {
    it('is a TIFF, by its name', () => {
        expect(isScanFile({ name: 'gg384dv5303_0001.tiff' })).toBe(true)
        expect(isScanFile({ name: 'ROLL.TIF' })).toBe(true)
        expect(isScanFile({ name: 'gg384dv5303_analysis.txt' })).toBe(false)
        expect(isScanFile({ name: 'scan.tiff.jpg' })).toBe(false)
    })

    it('names its image service by the base, with or without info.json', () => {
        const base = 'https://stacks.stanford.edu/image/iiif/gg384dv5303%2Fgg384dv5303_0001'
        expect(imageServiceOf(`${base}/info.json`)).toBe(base)
        expect(imageServiceOf(` ${base}/ `)).toBe(base)
        expect(imageServiceOf(base)).toBe(base)
    })

    it('says how far the reading has got, and which step the analysis is on', () => {
        expect(progressLabel({ stage: 'reading', rows: 512, of: 2048, cols: 4096, holes: [] })).toBe('Reading the scan: 25 %')
        expect(progressLabel({ stage: 'analysing', step: 'analyzeHoles' })).toBe('Finding the holes: analyzeHoles')
    })

    it('is refused for a bar the parser knows no rolls for, before any work', async () => {
        await expect(readScan({ kind: 'iiif', url: 'https://example.org/iiif/roll' }, { ...welteT100, id: 'ampico-b' }))
            .rejects.toThrow(/not rolls for ampico-b/)
    })
})
