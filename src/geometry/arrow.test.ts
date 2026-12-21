import { describe, expect, it } from 'vitest'
import { add } from 'linked-rolls'
import { arrowLine, ArrowLine, Boxed, centreOf, LEAST_LENGTH } from './arrow'
import { apart, plus, Point, point, times } from './drawing'
import { svg } from '../canvas/units'

const numbersIn = (d: string): number[] =>
    (d.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number)

/** The nth number of a path, counted from the end where n is negative. */
const numberIn = (d: string, nth: number): number => {
    const found = numbersIn(d).at(nth)
    if (found === undefined) throw new Error(`the path has no number ${nth}: ${d}`)
    return found
}

const startOf = (d: string): Point => point(svg(numberIn(d, 0)), svg(numberIn(d, 1)))

const endOf = (d: string): Point => point(svg(numberIn(d, -2)), svg(numberIn(d, -1)))

const controlOf = (d: string): Point => point(svg(numberIn(d, 2)), svg(numberIn(d, 3)))

/** Where the curve passes half way along, which a quadratic reaches half way to its control point. */
const halfWayOf = ({ d, head }: ArrowLine): Point =>
    times(plus(times(plus(startOf(d), head), 0.5), controlOf(d)), 0.5)

/** How far an arrow runs along its curve, which is what there is of it to see and to hit. */
const reachOf = (line: ArrowLine): number => {
    const halfWay = halfWayOf(line)
    return apart(startOf(line.d), halfWay) + apart(halfWay, line.head)
}

const box = (x: number, y: number, width: number, height: number): Boxed =>
    ({ x: svg(x), y: svg(y), width: svg(width), height: svg(height) })

const inside = (at: Point, of: Boxed): boolean =>
    at.x > of.x && at.x < add(of.x, of.width)
    && at.y > of.y && at.y < add(of.y, of.height)

/**
 * Every arrangement two commands can fall in. A command is a wide,
 * shallow box, one lane high and as long as it sounds, so most of these
 * are wide boxes lying over each other.
 */
const arrangements: Record<string, [Boxed, Boxed]> = {
    'two lanes apart, the same stretch of roll': [box(100, 60, 200, 10), box(100, 450, 200, 10)],
    'the same, the other way up': [box(100, 450, 200, 10), box(100, 60, 200, 10)],
    'one lane apart': [box(100, 440, 200, 10), box(100, 460, 200, 10)],
    'lying exactly over each other': [box(100, 200, 200, 10), box(100, 200, 200, 10)],
    'overlapping by most of their length': [box(100, 200, 200, 10), box(120, 200, 200, 10)],
    'overlapping, and a lane apart': [box(100, 200, 200, 10), box(120, 220, 200, 10)],
    'one inside the other': [box(100, 200, 400, 10), box(200, 200, 60, 10)],
    'along the roll, clear of each other': [box(100, 200, 60, 10), box(400, 200, 60, 10)],
    'along the roll, backwards': [box(400, 200, 60, 10), box(100, 200, 60, 10)],
    'a hair apart': [box(100, 200, 60, 10), box(101, 201, 60, 10)],
    'up in the margin above the bar': [box(100, -40, 60, 10), box(100, 10, 60, 10)],
    'far down a ten metre roll': [box(12000, 40, 200, 10), box(12000, 460, 200, 10)],
    'the deleted one spanning two lanes': [box(100, 440, 200, 20), box(100, 60, 200, 10)]
}

describe('the arrow between two things on the roll', () => {
    it('is drawn in every arrangement the two can fall in', () => {
        Object.entries(arrangements).forEach(([name, [from, to]]) => {
            const line = arrowLine(from, to)

            expect(numbersIn(line.d).every(Number.isFinite), name).toBe(true)
            expect(line.d.startsWith('M'), name).toBe(true)
            expect(Number.isFinite(line.angle), name).toBe(true)
        })
    })

    it('always reaches far enough to be seen and hit', () => {
        Object.entries(arrangements).forEach(([name, [from, to]]) => {
            expect(reachOf(arrowLine(from, to)), name).toBeGreaterThanOrEqual(LEAST_LENGTH - 1e-6)
        })
    })

    /**
     * A head buried in a black command reads as a spike growing out
     * of it rather than as an arrow arriving at it.
     */
    it('never puts its head inside what it points at', () => {
        Object.entries(arrangements).forEach(([name, [from, to]]) => {
            expect(inside(arrowLine(from, to).head, to), name).toBe(false)
        })
    })

    it('never ends its shaft inside what it points at', () => {
        Object.entries(arrangements).forEach(([name, [from, to]]) => {
            expect(inside(endOf(arrowLine(from, to).d), to), name).toBe(false)
        })
    })

    it('stops at the near edge of what it points at, where there is room', () => {
        const { head } = arrowLine(box(100, 60, 200, 10), box(100, 450, 200, 10))

        // just above the target's top edge, coming down onto it
        expect(head.y).toBeLessThan(450)
        expect(head.y).toBeGreaterThan(440)
    })

    /** Two commands in one place: the arrow comes down into the second from above. */
    it('comes down into one replaced where it stood', () => {
        const target = box(100, 200, 200, 10)
        const { d, head } = arrowLine(box(100, 200, 200, 10), target)

        expect(head.y).toBeLessThan(target.y)
        expect(head.x).toBeCloseTo(centreOf(target).x, 6)
        expect(startOf(d).y).toBeLessThan(head.y)
        expect(startOf(d).x).toBeLessThan(head.x)
    })

    /**
     * A box drawn round two commands has bare paper at its middle, and
     * an arrow coming down there would point at nothing.
     */
    it('comes down on the one thing it is given to land on, where what it points at is drawn round several', () => {
        const around = box(100, 200, 200, 20)
        const one = box(260, 210, 40, 10)
        const { head } = arrowLine(box(180, 210, 20, 10), around, { onto: one })

        expect(head.x).toBeCloseTo(centreOf(one).x, 6)
        expect(head.x).not.toBeCloseTo(centreOf(around).x, 6)
        expect(head.y).toBeLessThan(one.y)
        expect(head.y).toBeGreaterThan(around.y)
    })

    it('points its head the way the shaft arrives', () => {
        const down = arrowLine(box(100, 60, 200, 10), box(100, 450, 200, 10))
        const up = arrowLine(box(100, 450, 200, 10), box(100, 60, 200, 10))
        const right = arrowLine(box(100, 200, 60, 10), box(400, 200, 60, 10))

        expect(Math.abs(down.angle - 90)).toBeLessThan(50)
        expect(Math.abs(up.angle + 90)).toBeLessThan(50)
        expect(Math.abs(right.angle)).toBeLessThan(50)
    })

    it('bows out of the straight without swinging across the roll', () => {
        const bowOf = (from: Boxed, to: Boxed) => {
            const { d } = arrowLine(from, to)
            const [cx, cy] = [numberIn(d, 2), numberIn(d, 3)]
            const middle = { x: (startOf(d).x + endOf(d).x) / 2, y: (startOf(d).y + endOf(d).y) / 2 }
            return Math.hypot(cx - middle.x, cy - middle.y)
        }

        expect(bowOf(box(0, 0, 10, 10), box(0, 80, 10, 10))).toBeGreaterThan(2)
        expect(bowOf(box(0, 0, 10, 10), box(0, 4000, 10, 10))).toBeLessThan(26)
    })

    it('bows the same way whichever end it starts from', () => {
        const thereX = numberIn(arrowLine(box(0, 0, 10, 10), box(0, 400, 10, 10)).d, 2)
        const backX = numberIn(arrowLine(box(0, 400, 10, 10), box(0, 0, 10, 10)).d, 2)

        expect(Math.sign(thereX - 5)).not.toEqual(Math.sign(backX - 5))
    })

    it('takes the middle of a box as the place to reckon from', () => {
        expect(centreOf(box(10, 20, 100, 8))).toEqual({ x: 60, y: 24 })
    })
})

/**
 * A command moved along the roll and one repunched for another system
 * are two different things, and the arrow is read accordingly: the first
 * joins the onsets, the second the two boxes.
 */
describe('the arrow for a command that kept its lane', () => {
    const before = box(100, 200, 200, 10)
    const after = box(120, 200, 200, 10)
    const lane = add(before.y, before.height)

    it('runs from the old onset to the new one, a little in from the edge, however far the two overlap', () => {
        const { d, head } = arrowLine(before, after)

        expect(startOf(d).x).toBeGreaterThan(before.x)
        expect(startOf(d).x).toBeLessThan(before.x + 5)
        expect(head.x - startOf(d).x).toBeCloseTo(after.x - before.x, 6)
    })

    it('is as long as the move where one of the two is too short to stand far in on', () => {
        const short = box(120, 200, 2, 10)
        const { d, head } = arrowLine(before, short)

        expect(startOf(d).x).toBeCloseTo(before.x + 1, 6)
        expect(head.x).toBeCloseTo(short.x + 1, 6)
    })

    it('joins the offsets where it is about those', () => {
        const longer = box(100, 200, 260, 10)
        const { d, head } = arrowLine(before, longer, { end: 'offset' })

        expect(startOf(d).x).toBeLessThan(300)
        expect(startOf(d).x).toBeGreaterThan(295)
        expect(head.x - startOf(d).x).toBeCloseTo(60, 6)
    })

    it('rises over the lane in one arc, clear of the perforations it speaks about, and comes down on the new onset', () => {
        const line = arrowLine(before, after)

        expect(line.run).toBeUndefined()
        expect(startOf(line.d).y).toBeLessThan(before.y)
        expect(line.head.y).toBeLessThan(after.y)
        expect(line.head.y).toBeGreaterThan(after.y - 5)
        expect(halfWayOf(line).y).toBeLessThan(startOf(line.d).y)
        expect(line.angle).toBeGreaterThan(0)
        expect(line.angle).toBeLessThan(180)
    })

    it('swings the same way whichever way along the roll the command went', () => {
        const back = arrowLine(after, before)

        expect(halfWayOf(back).y).toBeCloseTo(halfWayOf(arrowLine(before, after)).y, 6)
        expect(back.head.x).toBeLessThan(startOf(back.d).x)
    })

    describe('given what else is drawn on the roll', () => {
        /** Something in the row over the lane, between the two onsets. */
        const above = box(108, 180, 6, 10)
        /** The same in the row under the lane. */
        const below = box(108, 220, 6, 10)

        it('swings under the lane where something stands in its way over it', () => {
            const line = arrowLine(before, after, { obstacles: [above] })

            expect(line.run).toBeUndefined()
            expect(startOf(line.d).y).toBeGreaterThan(lane)
            expect(line.head.y).toBeGreaterThan(lane)
            expect(halfWayOf(line).y).toBeGreaterThan(startOf(line.d).y)
        })

        it('swings further out where that takes it over what is in its way', () => {
            // low over the lane and under it, but only as far out as the arc swings at its least
            const low = [box(112, 184, 4, 4), box(112, 222, 4, 4)]
            const least = arrowLine(before, after)
            const line = arrowLine(before, after, { obstacles: low })

            expect(line.run).toBeUndefined()
            expect(halfWayOf(line).y).toBeLessThan(halfWayOf(least).y - 4)
        })

        it('is put together from two arcs where no single arc gets through', () => {
            const line = arrowLine(before, after, { obstacles: [above, below] })

            // out of the lane, along the middle of a row clear of both, and straight down on the new onset
            expect(line.run?.y).toBe(165)
            expect(line.run?.height).toBe(0)
            expect(startOf(line.d).y).toBeLessThan(before.y)
            expect(line.head.x - startOf(line.d).x).toBeCloseTo(after.x - before.x, 6)
            expect(line.angle).toBe(90)
            expect(endOf(line.d).x).toBeCloseTo(line.head.x, 6)
            expect(endOf(line.d).y).toBeLessThan(line.head.y)
        })

        it('keeps to one arc, on the side with less in its way, where nothing gets through', () => {
            const column = [box(108, 150, 6, 50), box(112, 150, 2, 50)]
            const line = arrowLine(before, after, { obstacles: [...column, box(108, 210, 6, 50)] })

            expect(line.run).toBeUndefined()
            expect(startOf(line.d).y).toBeGreaterThan(lane)
        })

        it('takes no notice of what lies off its way', () => {
            const line = arrowLine(before, after, { obstacles: [box(400, 180, 6, 10), box(108, 100, 6, 10)] })

            expect(line).toEqual(arrowLine(before, after))
        })

        /** The two it joins are drawn on the roll like everything else, and are handed over with it. */
        it('takes none of what it joins', () => {
            const line = arrowLine(before, after, { obstacles: [before, after] })

            expect(line).toEqual(arrowLine(before, after))
        })

        it('is kept from what comes too near to tell apart, where that decides nothing else', () => {
            // not in the way over the lane, but within a hair of where the arc leaves it
            const beside = box(100, 190, 2.5, 10)
            const line = arrowLine(before, after, { obstacles: [beside] })

            expect(line.run).toBeUndefined()
            expect(startOf(line.d).y).toBeGreaterThan(lane)
        })

        it('does not run along the arrow drawn beside it, where both are put together', () => {
            const first = arrowLine(before, after, { obstacles: [above, below] })
            const second = arrowLine(before, after, {
                obstacles: [above, below],
                beside: first.run ? [first.run] : []
            })

            expect(second.run?.y).toBe(245)
            expect(startOf(second.d).y).toBeGreaterThan(lane)
            expect(second.angle).toBe(-90)
        })
    })

    it('gives way to the arrow between the two boxes once the lane changes', () => {
        const repunched = box(120, 300, 200, 10)
        const line = arrowLine(before, repunched)

        expect(startOf(line.d).y).toBeGreaterThanOrEqual(lane)
        expect(line.head.y).toBeLessThan(repunched.y)
    })

    it('gives way to it as well where the command did not move', () => {
        const shortened = box(100, 200, 60, 10)
        const line = arrowLine(before, shortened)

        expect(line.head.y).toBeLessThan(shortened.y)
        expect(line.head.x).toBeCloseTo(centreOf(shortened).x, 6)
    })
})
