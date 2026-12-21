import { describe, expect, it } from 'vitest'
import { add, assignReference, CollationTolerance, Edit, Edition, editShapes, Expression, mm, Note, welteT100 } from 'linked-rolls'
import {
    arrowId, beliefMarkAt, editLabel, endOf, endsThatMoved, getSymbolBBox, hullId, replacementOf, Stretch, stretchOf,
    Translation
} from './EditView'
import { svg } from '../canvas/units'
import { expression, fixtureEdition, hole } from '../edition/editionFixture'
import { lanesOf, rollGeometry } from '../canvas/rollGeometry'

const note = (id: string): Note => ({ type: 'note', id, pitch: 60, carriers: [assignReference(`hole-${id}`)] })

const edit = (parts: Partial<Edit>): Edit => ({ type: 'edit', id: 'edit-1', ...parts })

const stretch = (from: number, to: number): Stretch => ({ from: mm(from), to: mm(to) })

describe('the word written under an edit', () => {
    it('is left out where there is no shape to write', () => {
        expect(editLabel(undefined)).toBeUndefined()
    })

    it('is a sign of its own for an accent', () => {
        expect(editLabel('additional-accent')).toBe('>')
    })

    it('is left out for a shift, which the arrow already tells', () => {
        expect(editLabel('shift')).toBeUndefined()
    })

    it('is otherwise the name of the shape, read as words', () => {
        expect(editLabel('add-redundancy')).toBe('add redundancy')
    })

    /** A transfer is made of recodings, so writing the word under each would bury the text. */
    it('is left out for a recoding, which the transfer already tells', () => {
        expect(editLabel('recoding')).toBeUndefined()
    })

    it('is given for every shape the library knows, the shift and the recoding apart', () => {
        const unlabelled = editShapes.filter(shape => !editLabel(shape))

        expect(unlabelled).toEqual(['recoding', 'shift'])
    })
})

describe('the id a hull is drawn under', () => {
    it('is the edit itself where the edit only inserts', () => {
        expect(hullId(edit({ insert: [note('a')] }), 'insert')).toBe('edit-1')
    })

    it('is the edit itself where the edit only deletes', () => {
        expect(hullId(edit({ delete: ['a'] }), 'delete')).toBe('edit-1')
    })

    it('tells the two hulls apart where the edit does both', () => {
        const replacement = edit({ insert: [note('a')], delete: ['b'] })

        expect(hullId(replacement, 'insert')).toBe('edit-1-insert')
        expect(hullId(replacement, 'delete')).toBe('edit-1-delete')
    })
})

describe('the stretch of roll a set of symbols covers', () => {
    /** An edition whose one copy carries each note at the place given. */
    const placing = (places: Record<string, [number, number]>): Edition => {
        const edition = fixtureEdition()
        const [copy] = edition.copies
        const produced = Object.entries(places).map(([id, [from, to]]) => hole(`hole-${id}`, from, to, 47))
        return { ...edition, copies: [{ ...copy!, production: { produced } }] }
    }

    it('runs from the first onset to the last offset', () => {
        const edition = placing({ a: [100, 120], b: [90, 110] })

        expect(stretchOf([note('a'), note('b')], edition)).toEqual({ from: 90, to: 120 })
    })

    it('is nothing where none of them has a place', () => {
        expect(stretchOf([note('a')], placing({}))).toBeUndefined()
    })
})

/**
 * The tolerance says what the collation would have overlooked, so an end
 * that differs by more than it is an end the edit has something to say
 * about. These are the values the edition of WM 225 collates at.
 */
const tolerance: CollationTolerance = { toleranceStart: mm(3.5), toleranceEnd: mm(5) }

describe('the ends of an edit that moved', () => {
    it('are neither where both stayed within the tolerance', () => {
        expect(endsThatMoved(stretch(100, 120), stretch(103, 124), tolerance)).toEqual([])
    })

    it('are the onset alone where the command moved and kept its length', () => {
        expect(endsThatMoved(stretch(100, 120), stretch(115, 135), tolerance)).toEqual(['onset'])
    })

    it('are the offset alone where the command was prolonged', () => {
        expect(endsThatMoved(stretch(100, 120), stretch(100, 140), tolerance)).toEqual(['offset'])
    })

    it('are the onset alone where it begins earlier and ends where it did', () => {
        expect(endsThatMoved(stretch(100, 120), stretch(80, 120), tolerance)).toEqual(['onset'])
    })

    it('are both where the command moved and changed its length', () => {
        expect(endsThatMoved(stretch(100, 120), stretch(115, 160), tolerance)).toEqual(['onset', 'offset'])
    })

    it('are none where one of the two has no place', () => {
        expect(endsThatMoved(undefined, stretch(100, 120), tolerance)).toEqual([])
    })

    /**
     * A window measured from the readings is centred on the displacement
     * between the two copies, so what it overlooks is not what a window
     * about zero would overlook.
     */
    describe('against a window centred away from zero', () => {
        const displaced: CollationTolerance = {
            ...tolerance,
            offsetStart: mm(-3),
            offsetEnd: mm(-3)
        }

        it('are neither where the command sits where the offset puts it', () => {
            expect(endsThatMoved(stretch(100, 120), stretch(96, 116), displaced)).toEqual([])
        })

        it('are the onset where a window about zero would have overlooked it', () => {
            expect(endsThatMoved(stretch(100, 120), stretch(101, 121), displaced)).toEqual(['onset'])
        })
    })
})

describe('the box an arrow about one end joins', () => {
    const command = { x: svg(10), y: svg(40), width: svg(30), height: svg(3) }

    it('sits at the onset, with no width of its own', () => {
        expect(endOf(command, 'onset')).toEqual({ x: 10, y: 40, width: 0, height: 3 })
    })

    it('sits at the offset for the other end', () => {
        expect(endOf(command, 'offset')).toEqual({ x: 40, y: 40, width: 0, height: 3 })
    })
})

describe('the id an arrow is drawn under', () => {
    it('is the edit itself where one end moved', () => {
        expect(arrowId(edit({}), 'onset', ['onset'])).toBe('edit-1')
    })

    it('tells the two arrows apart where both ends moved', () => {
        expect(arrowId(edit({}), 'offset', ['onset', 'offset'])).toBe('edit-1-offset')
    })
})

describe('where the mark of an edit\'s belief sits', () => {
    it('is just above the right edge of everything the edit touches', () => {
        const boxes = [
            { x: svg(10), y: svg(40), width: svg(5), height: svg(3) },
            { x: svg(30), y: svg(50), width: svg(10), height: svg(3) }
        ]

        expect(beliefMarkAt(boxes)).toEqual({ x: 40, y: 20 })
    })
})

describe('the arrows of an edit that puts one thing in the place of another', () => {
    const { bandOf } = rollGeometry(lanesOf(svg(3), svg(10)), svg(16), welteT100)
    const translation: Translation = { bandOf, bar: welteT100, translateX: x => svg(x * 0.2) }

    /** The lane the red bar reads a treble command on, which is where its hole is punched. */
    const laneOf = (expressionType: string): number => {
        const lane = welteT100.positionOf({ type: 'expression', scope: 'treble', expressionType })
        if (lane === undefined) throw new Error(`the bar reads no ${expressionType}`)
        return lane
    }

    const on = laneOf('SlowCrescendoOn')
    const off = laneOf('SlowCrescendoOff')

    /** A treble command with a hole of its own, on the lane the bar reads it on. */
    const punched = (id: string, expressionType: string, from: number, to: number) => ({
        symbol: expression(id, expressionType, `hole-${id}`),
        hole: hole(`hole-${id}`, from, to, laneOf(expressionType))
    })

    /** An edition whose first version holds the commands given, and whose second makes the one edit. */
    const editing = (
        held: ReturnType<typeof punched>[],
        inserted: ReturnType<typeof punched>[]
    ): { edition: Edition, edit: Edit } => {
        const edition = fixtureEdition()
        const [copy] = edition.copies
        const [first, second] = edition.versions
        const edit: Edit = {
            type: 'edit',
            id: 'edit-b',
            delete: held.map(({ symbol }) => symbol.id),
            insert: inserted.map(({ symbol }) => symbol)
        }

        return {
            edit,
            edition: {
                ...edition,
                copies: [{ ...copy!, production: { produced: [...held, ...inserted].map(({ hole }) => hole) } }],
                versions: [
                    { ...first!, edits: [{ type: 'edit', id: 'edit-a', insert: held.map(({ symbol }) => symbol) }] },
                    { ...second!, edits: [edit] }
                ]
            }
        }
    }

    /** Where the line of an arrow sets out. */
    const startOf = (d: string): [number, number] => {
        const [x, y] = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
        return [x ?? NaN, y ?? NaN]
    }

    const boxOf = (symbol: Expression, edition: Edition) => {
        const box = getSymbolBBox(symbol, edition, translation)
        if (!box) throw new Error(`${symbol.id} has nowhere to be drawn`)
        return box
    }

    /**
     * Edit e75929f4 of WM 225: R2 moves a SlowCrescendoOn four
     * centimetres on and puts a SlowCrescendoOff just before the place
     * it leaves, so that the old place lies between the two it inserts.
     * An arrow to the box round both pointed at the bare paper there.
     */
    describe('where it moves one command and inserts another beside the old place', () => {
        const was = punched('was', 'SlowCrescendoOn', 5589.1, 5593.6)
        const before = punched('off', 'SlowCrescendoOff', 5583.3, 5589)
        const moved = punched('on', 'SlowCrescendoOn', 5627.4, 5633)
        const { edit, edition } = editing([was], [before, moved])

        const replacement = replacementOf(edit, edition, translation)
        const [arrow] = replacement?.arrows ?? []
        const origin = boxOf(was.symbol, edition)
        const target = boxOf(moved.symbol, edition)

        it('are one arrow, to the command of the same kind', () => {
            expect(replacement?.arrows).toHaveLength(1)
            expect(replacement?.now).toEqual(target)
            expect(arrow?.line.head.x).toBeGreaterThan(target.x)
            expect(arrow?.line.head.x).toBeLessThan(add(target.x, target.width))
        })

        it('rise over the lane in an arc from the old onset and come down on the new one', () => {
            const { d, head, angle, run } = arrow!.line
            const [startX, startY] = startOf(d)

            expect(run).toBeUndefined()
            expect(startX).toBeGreaterThan(origin.x)
            expect(startX).toBeLessThan(add(origin.x, origin.width))
            expect(startY).toBeLessThan(origin.y)
            expect(head.y).toBeLessThan(target.y)
            expect(head.y).toBeGreaterThan(target.y - target.height)
            expect(angle).toBeGreaterThan(0)
            expect(angle).toBeLessThan(90)
        })

        it('swing under the lane instead where something is punched over it on the way', () => {
            const over = { ...origin, x: svg((origin.x + target.x) / 2), y: svg(origin.y - origin.height) }
            const [under] = replacementOf(edit, edition, translation, translation, undefined, [over])?.arrows ?? []
            const [, startY] = startOf(under!.line.d)

            expect(under?.line.run).toBeUndefined()
            expect(startY).toBeGreaterThan(add(origin.y, origin.height))
            expect(under?.line.head.y).toBeGreaterThan(add(target.y, target.height))
        })

        it('leave alone the command inserted for its own sake', () => {
            const plain = boxOf(before.symbol, edition)

            expect(off).not.toBe(on)
            expect(replacement?.now.y).not.toBe(plain.y)
            expect(replacement?.now.x).toBeGreaterThan(add(plain.x, plain.width))
        })
    })

    /** Edit f1b495e7, a SlowCrescendoOff moved on its own, which was drawn rightly all along. */
    it('join the two boxes where the edit deletes one command and inserts one', () => {
        const was = punched('was', 'SlowCrescendoOff', 5640, 5645)
        const moved = punched('off', 'SlowCrescendoOff', 5653.6, 5658.8)
        const { edit, edition } = editing([was], [moved])

        const replacement = replacementOf(edit, edition, translation)

        expect(replacement?.was).toEqual(boxOf(was.symbol, edition))
        expect(replacement?.now).toEqual(boxOf(moved.symbol, edition))
        expect(replacement?.arrows).toHaveLength(1)
        expect(replacement?.arrows[0]?.line.head.y).toBeLessThan(replacement!.now.y)
    })

    /**
     * A crescendo shifted as a whole, as `shift-to-metrical-accent` does:
     * both of its commands have their like, so the arrow joins the pair
     * that was to the pair that is. With the roll's commands in its way
     * it keeps under the two lanes they take up, since over the first
     * command lies the lane of the second.
     */
    it('join the whole of the old to the whole of the new where each command has its like', () => {
        const held = [punched('was-on', 'SlowCrescendoOn', 1964, 1970), punched('was-off', 'SlowCrescendoOff', 1986, 1991)]
        const shifted = [punched('on', 'SlowCrescendoOn', 1931, 1937), punched('off', 'SlowCrescendoOff', 1953, 1958)]
        const { edit, edition } = editing(held, shifted)

        const punchedThere = [...held, ...shifted].map(({ symbol }) => boxOf(symbol, edition))
        const replacement = replacementOf(edit, edition, translation, translation, undefined, punchedThere)
        const [first, last] = shifted.map(({ symbol }) => boxOf(symbol, edition))

        expect(replacement?.arrows).toHaveLength(1)
        expect(replacement?.now.x).toBe(first!.x)
        expect(add(replacement!.now.x, replacement!.now.width)).toBeCloseTo(add(last!.x, last!.width), 6)
        expect(replacement?.now.height).toBe(add(first!.height, last!.height))
        expect(replacement?.arrows[0]?.line.head.y).toBeGreaterThan(add(replacement!.now.y, replacement!.now.height))
    })

    it('are none where the edit only inserts', () => {
        const { edit, edition } = editing([], [punched('on', 'SlowCrescendoOn', 100, 105)])

        expect(replacementOf(edit, edition, translation)).toBeUndefined()
    })
})
