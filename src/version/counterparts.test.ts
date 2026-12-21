import { describe, expect, it } from 'vitest'
import { AnySymbol, assignReference, Expression, Note } from 'linked-rolls'
import { counterpartsOf, Drawn, kindOf } from './counterparts'
import { svg } from '../canvas/units'

const command = (id: string, expressionType: string, scope: Expression['scope'] = 'treble'): Expression =>
    ({ type: 'expression', id, expressionType, scope, carriers: [assignReference(`hole-${id}`)] })

const note = (id: string, pitch: number): Note =>
    ({ type: 'note', id, pitch, carriers: [assignReference(`hole-${id}`)] })

/** A symbol drawn from `from` to `to` along the roll. The lane is left out, since nothing here asks for it. */
const drawn = (symbol: AnySymbol, from: number, to: number): Drawn =>
    ({ symbol, box: { x: svg(from), y: svg(0), width: svg(to - from), height: svg(10) } })

const idsOf = (found: readonly Drawn[]) => found.map(({ symbol }) => symbol.id)

describe('what a symbol is', () => {
    it('is the command and the half of the keyboard it governs', () => {
        expect(kindOf(command('a', 'SlowCrescendoOn'))).toBe(kindOf(command('b', 'SlowCrescendoOn')))
        expect(kindOf(command('a', 'SlowCrescendoOn'))).not.toBe(kindOf(command('b', 'SlowCrescendoOff')))
        expect(kindOf(command('a', 'SlowCrescendoOn'))).not.toBe(kindOf(command('b', 'SlowCrescendoOn', 'bass')))
    })

    it('is the key for a note', () => {
        expect(kindOf(note('a', 60))).toBe(kindOf(note('b', 60)))
        expect(kindOf(note('a', 60))).not.toBe(kindOf(note('b', 62)))
    })
})

describe('the inserted symbols that stand in the place of the deleted ones', () => {
    /**
     * R2 of WM 225 moves a SlowCrescendoOn later and puts a
     * SlowCrescendoOff just before its old place, in one edit. The off
     * lies nearer, and nothing became it.
     */
    it('are those of the same kind, however near another lies', () => {
        const deleted = [drawn(command('was', 'SlowCrescendoOn'), 5589, 5594)]
        const inserted = [
            drawn(command('off', 'SlowCrescendoOff'), 5583, 5589),
            drawn(command('on', 'SlowCrescendoOn'), 5627, 5633)
        ]

        expect(idsOf(counterpartsOf(deleted, inserted))).toEqual(['on'])
    })

    it('are the nearest where the edit inserts none of the same kind', () => {
        const deleted = [drawn(command('was', 'ForzandoOn'), 100, 105)]
        const inserted = [
            drawn(command('far', 'SforzandoPiano'), 300, 305),
            drawn(command('near', 'SforzandoForte'), 110, 115)
        ]

        expect(idsOf(counterpartsOf(deleted, inserted))).toEqual(['near'])
    })

    it('are one for each deleted symbol, by kind first and by distance after', () => {
        const deleted = [
            drawn(command('was-on', 'SlowCrescendoOn'), 100, 105),
            drawn(command('was-forzando', 'ForzandoOn'), 100, 105)
        ]
        const inserted = [
            drawn(command('accent', 'SforzandoForte'), 400, 405),
            drawn(command('on', 'SlowCrescendoOn'), 300, 305),
            drawn(command('off', 'SlowCrescendoOff'), 700, 705)
        ]

        expect(idsOf(counterpartsOf(deleted, inserted))).toEqual(['accent', 'on'])
    })

    /** A crescendo moved as a whole: each of its two commands went where its like is now. */
    it('are all of them where each has its like', () => {
        const deleted = [drawn(command('was-on', 'SlowCrescendoOn'), 100, 105), drawn(command('was-off', 'SlowCrescendoOff'), 120, 125)]
        const inserted = [drawn(command('on', 'SlowCrescendoOn'), 90, 95), drawn(command('off', 'SlowCrescendoOff'), 110, 115)]

        expect(idsOf(counterpartsOf(deleted, inserted))).toEqual(['on', 'off'])
    })

    /** A note struck again: the first of the two begins where the old one did. */
    it('are, of two alike that both lie over the old place, the one beginning nearest', () => {
        const deleted = [drawn(note('was', 57), 100, 200)]
        const inserted = [drawn(note('again', 57), 160, 200), drawn(note('first', 57), 100, 150)]

        expect(idsOf(counterpartsOf(deleted, inserted))).toEqual(['first'])
    })

    /** A latched pair recoded as one held command, which is what a transfer does throughout. */
    it('are the one inserted where it stands for several', () => {
        const deleted = [drawn(command('was-on', 'SlowCrescendoOn'), 100, 105), drawn(command('was-off', 'SlowCrescendoOff'), 120, 125)]
        const inserted = [drawn(command('held', 'Crescendo'), 100, 125)]

        expect(idsOf(counterpartsOf(deleted, inserted))).toEqual(['held'])
    })

    it('are none where one of the two sides is empty', () => {
        const some = [drawn(note('a', 60), 100, 200)]

        expect(counterpartsOf([], some)).toEqual([])
        expect(counterpartsOf(some, [])).toEqual([])
    })
})
