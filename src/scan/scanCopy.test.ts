import { describe, expect, it } from 'vitest'
import { welteT100 } from 'linked-rolls'
import { imageServiceOf, isScanFile, progressLabel, readScan, scanFileOf, scanSourceOf } from './scanCopy'

describe('a scan the desk analyses itself', () => {
    it('is a TIFF, by its name', () => {
        expect(isScanFile({ name: 'gg384dv5303_0001.tiff' })).toBe(true)
        expect(isScanFile({ name: 'ROLL.TIF' })).toBe(true)
        expect(isScanFile({ name: 'gg384dv5303_analysis.txt' })).toBe(false)
        expect(isScanFile({ name: 'scan.tiff.jpg' })).toBe(false)
    })

    it('is the scan of a roll scanner too, the Berner Fachhochschule\u2019s or the rollscanners group\u2019s', () => {
        expect(isScanFile({ name: 'WR0225_02_I_SW.mrs' })).toBe(true)
        expect(isScanFile({ name: 'Welte Licensee 7005 Etude Japonaise.CIS' })).toBe(true)
    })

    it('is the scanner\u2019s picture in reflected light too, read as its other scan is', () => {
        expect(isScanFile({ name: 'WR0225_02_I_Co.mrsc' })).toBe(true)
        expect(scanSourceOf(new File([], 'WR0225_02_I_Co.MRSC')).kind).toBe('mrs')
    })

    it('is, of the two an MRS scanner writes, the one in transmitted light', () => {
        const [colour, grey, notes] = [{ name: 'WR0225_02_I_Co.mrsc' }, { name: 'WR0225_02_I_SW.mrs' }, { name: 'notes.txt' }]
        expect(scanFileOf([colour, notes, grey])).toBe(grey)
        expect(scanFileOf([notes, colour])).toBe(colour)
        expect(scanFileOf([notes])).toBeUndefined()
    })

    it('is taken by the analysis as what its name says, a CIS scan with the way it was made', () => {
        const scan = (name: string) => new File([], name)
        expect(scanSourceOf(scan('roll.tiff')).kind).toBe('tiff')
        expect(scanSourceOf(scan('roll.MRS')).kind).toBe('mrs')
        expect(scanSourceOf(scan('roll.cis'), { fromEnd: true })).toMatchObject({ kind: 'cis', orientation: { fromEnd: true } })
    })

    it('names its image service by the base, with or without info.json', () => {
        const base = 'https://stacks.stanford.edu/image/iiif/gg384dv5303%2Fgg384dv5303_0001'
        expect(imageServiceOf(`${base}/info.json`)).toBe(base)
        expect(imageServiceOf(` ${base}/ `)).toBe(base)
        expect(imageServiceOf(base)).toBe(base)
    })

    it('says that the scan is being opened, before anything of it is read', () => {
        expect(progressLabel({ stage: 'opening' })).toBe('Opening the scan')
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
