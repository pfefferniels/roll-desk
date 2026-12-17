import { describe, expect, it } from 'vitest'
import { mm } from 'linked-rolls'
import { onRoll, playbackScope } from './playbackScope'

const length = mm(5000)

describe('the stretch playback covers', () => {
    it('is the whole roll where neither a range nor a position is set', () => {
        expect(playbackScope(undefined, undefined, length)).toBeUndefined()
    })

    it('runs from the position to the end of the roll', () => {
        expect(playbackScope(undefined, mm(1200), length)).toEqual([1200, 5000])
    })

    it('is the range where one is set', () => {
        expect(playbackScope([mm(100), mm(300)], mm(1200), length)).toEqual([100, 300])
    })
})

describe('a reading on the ruler', () => {
    it('stays where it was clicked on the roll', () => {
        expect(onRoll(mm(1200), length)).toBe(1200)
    })

    it('is kept to the start and the end of the roll', () => {
        expect(onRoll(mm(-20), length)).toBe(0)
        expect(onRoll(mm(5100), length)).toBe(5000)
    })
})
