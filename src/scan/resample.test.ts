import { describe, expect, it } from 'vitest'
import { bilinear, box, kernelOf, resizeColumns, resizeRows, rint } from './resample'

describe('resizing as Pillow does', () => {
    it('takes the nearest pixel where a box filter enlarges', () => {
        const row = Uint8Array.of(0, 255)
        expect([...resizeColumns(row, 2, kernelOf(2, 0, 2, 4, box))]).toEqual([0, 0, 255, 255])
    })

    it('averages the pixels a box filter shrinks into one', () => {
        const row = Uint8Array.of(0, 255, 255, 255)
        expect([...resizeColumns(row, 4, kernelOf(4, 0, 4, 2, box))]).toEqual([128, 255])
    })

    it('weighs the two rows a bilinear filter lies between', () => {
        const rows = Uint8Array.of(0, 200)
        expect([...resizeRows(rows, 1, kernelOf(2, 0, 2, 4, bilinear))]).toEqual([0, 50, 150, 200])
    })

    it('resizes a stretch of the rows only', () => {
        const rows = Uint8Array.of(10, 20, 30, 40)
        expect([...resizeRows(rows, 1, kernelOf(4, 1, 3, 2, box))]).toEqual([20, 30])
    })

    it('leaves every column of a row in its place when resizing the rows', () => {
        const rows = Uint8Array.of(1, 2, 3, 101, 102, 103)
        expect([...resizeRows(rows, 3, kernelOf(2, 0, 2, 1, box))]).toEqual([51, 52, 53])
    })
})

describe('rounding as numpy does', () => {
    it('rounds a half to the even number', () => {
        expect([0.5, 1.5, 2.5, 2.4, 2.6].map(rint)).toEqual([0, 2, 2, 2, 3])
    })
})
