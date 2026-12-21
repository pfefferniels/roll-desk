import { add, distance, max, min, scale, subtract } from 'linked-rolls'
import { along, apart, Box, minus, padded, perpendicular, plus, Point, point, times, unit } from './drawing'
import { Degrees, degrees, Svg, svg } from '../canvas/units'

export type { Point }

/** What an arrow joins: the box a feature or symbol is drawn in. */
export type Boxed = Box

/** The curve an arrow takes, and where its head sits and which way it points. */
export interface ArrowLine {
    /** The path of the shaft, stopping short of the tip by the head's length. */
    d: string

    /** The tip, which is the edge of the thing being pointed at. */
    head: Point

    /** Which way the head points, as an SVG rotation. */
    angle: Degrees

    /**
     * The stretch the line runs straight along the roll, as a box with
     * no thickness, for another arrow not to run along. Only a move that
     * could not be drawn as one arc has one, see `alongTheRoll`.
     */
    run?: Boxed
}

/** One end of a thing on the roll: where it begins, and where it ends. */
export type End = 'onset' | 'offset'

/** A box taken at one of its ends, with no width of its own. */
export const endOf = (box: Boxed, end: End): Boxed =>
    ({ ...box, x: end === 'onset' ? box.x : add(box.x, box.width), width: svg(0) })

/** What an arrow is told of its surroundings. */
export interface Surroundings {
    /** The end of the two things the arrow is about, where it is not about the whole of them. */
    end?: End

    /** The one thing the arrow lands on where `to` is drawn round several. */
    onto?: Boxed

    /** What else is drawn on the roll, which a move along it keeps clear of as far as it can. */
    obstacles?: readonly Boxed[]

    /** The things the arrow joins. They are among the obstacles, and are none to it. */
    joined?: readonly Boxed[]

    /**
     * The runs of the arrows drawn beside this one, see `ArrowLine`. It
     * may cross those arrows, but its own run may not lie along one of
     * theirs, where the two could no longer be told apart.
     */
    beside?: readonly Boxed[]
}

/**
 * How far an arrow bows out of the straight, as a fraction of its
 * length, so that a short one and a long one read as the same gesture.
 */
const BOW = 0.2

/** The most any arrow bows, so that a long one does not swing across the roll. */
const MAX_BOW = svg(22)

/** The length of the head, which the shaft stops short by. */
const HEAD = svg(9)

/** Half the width of the head at its base, against its length. */
const HEAD_SPREAD = 0.42

/** The air left between an arrow and the commands it runs between. */
const GAP = svg(3)

/**
 * The shortest an arrow is drawn. Below this the two ends are the same
 * place, which happens whenever a command was replaced without moving:
 * a red Mezzoforte pair and the green hold that stands for it sit in the
 * same lane over the same stretch of roll.
 */
export const LEAST_LENGTH = svg(30)

/**
 * The least a command must have moved along the roll for the arrow to be
 * drawn as a move. Below this the old onset and the new one are one
 * place on the drawing at this zoom, and nothing readable runs between
 * them.
 */
const LEAST_MOVE = svg(2)

/** The lean of an arrow that has nowhere to come from, three parts down to two across. */
const LEAN = Math.PI / 3

export const centreOf = (box: Boxed): Point =>
    point(add(box.x, scale(box.width, 0.5)), add(box.y, scale(box.height, 0.5)))

/**
 * Where a ray from the middle of a box towards a point leaves it.
 *
 * An arrow stops at the edge of what it joins rather than at the middle,
 * so that its head arrives at a command instead of being buried in
 * it.
 */
const edgeTowards = (box: Boxed, target: Point): Point => {
    const middle = centreOf(box)
    const towards = minus(target, middle)
    if (towards.x === 0 && towards.y === 0) return middle

    const reach = Math.min(
        towards.x === 0 ? Infinity : (box.width / 2) / Math.abs(towards.x),
        towards.y === 0 ? Infinity : (box.height / 2) / Math.abs(towards.y)
    )
    return along(middle, towards, reach)
}

const stepped = (from: Point, towards: Point, by: Svg): Point => {
    const direction = unit(minus(towards, from))
    return direction ? along(from, direction, by) : from
}

/**
 * Where an arrow with nowhere to come from starts and ends: down and
 * across into the top of what it points at, so that it reads as an
 * arrow beside a long command rather than as a spike on it.
 */
const stub = (to: Boxed): { start: Point, tip: Point } => {
    const tip = point(centreOf(to).x, subtract(to.y, GAP))
    return {
        start: point(
            subtract(tip.x, scale(LEAST_LENGTH, Math.cos(LEAN))),
            subtract(tip.y, scale(LEAST_LENGTH, Math.sin(LEAN)))
        ),
        tip
    }
}

/** Whether the arrow between the two edges would double back on itself. */
const doublesBack = (start: Point, tip: Point, from: Point, to: Point): boolean =>
    (tip.x - start.x) * (to.x - from.x) + (tip.y - start.y) * (to.y - from.y) <= 0

/** The arrow given its three points, the shaft stopping short of the tip by the head. */
const curved = (start: Point, control: Point, tip: Point): ArrowLine => {
    const angle = Math.atan2(tip.y - control.y, tip.x - control.x)
    const shaftEnd = point(
        subtract(tip.x, svg(Math.cos(angle) * HEAD)),
        subtract(tip.y, svg(Math.sin(angle) * HEAD))
    )

    return {
        d: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${shaftEnd.x} ${shaftEnd.y}`,
        head: tip,
        angle: degrees(angle * 180 / Math.PI)
    }
}

/** Whether the two are drawn in one and the same lane. */
export const inOneLane = (from: Boxed, to: Boxed): boolean =>
    from.y === to.y && from.height === to.height

/**
 * Whether the edit moved its command along the roll: the lane it is read
 * on is the one it was read on before, and the two onsets are far enough
 * apart on the drawing to be told apart.
 */
const movedAlongTheRoll = (from: Boxed, to: Boxed): boolean =>
    inOneLane(from, to) && distance(from.x, to.x) >= LEAST_MOVE

/** How near a thing may come to a line before the line runs into it. */
const TOUCH = svg(1)

/**
 * How far in from its end a move along the roll stands on a command, as
 * far as the command is long enough. An arrow standing on the very edge
 * would stand as much on whatever ends or begins beside it.
 */
const FOOTING = svg(4)

/** A box taken where a move about one of its ends stands on it, so far in from that end. */
const footOf = (box: Boxed, end: End, inwards: Svg): Boxed => ({
    ...box,
    x: end === 'onset' ? add(box.x, inwards) : subtract(add(box.x, box.width), inwards),
    width: svg(0)
})

/** How many heights a move is tried at, on either side of its lane. */
const HEIGHTS = 3

/** How many straight pieces a curve is cut into, to see what it runs into. */
const PIECES = 12

/** Which way out of its lane a move goes: over it, or under it. */
type Out = -1 | 1

const ways: readonly Out[] = [-1, 1]

/**
 * A way a move along the roll may take: the line, and the short straight
 * pieces it is cut into, each as the box it runs over.
 */
interface Way {
    line: ArrowLine
    pieces: Boxed[]
}

/** Where a move leaves a box and where it arrives at one: a little air off the edge it goes out by. */
const beside = (box: Boxed, out: Out): Point =>
    point(box.x, out < 0 ? subtract(box.y, GAP) : add(add(box.y, box.height), GAP))

/** A straight stretch between two points, as the box with no thickness it runs over. */
const spanned = (a: Point, b: Point): Boxed => ({
    x: min(a.x, b.x),
    y: min(a.y, b.y),
    width: distance(a.x, b.x),
    height: distance(a.y, b.y)
})

/** A curve from one point to another, bent towards a third, cut into straight pieces. */
const cutUp = (start: Point, control: Point, end: Point): Boxed[] => {
    const at = (t: number): Point =>
        plus(plus(times(start, (1 - t) ** 2), times(control, 2 * t * (1 - t))), times(end, t ** 2))

    return Array.from({ length: PIECES }, (_, piece) => spanned(at(piece / PIECES), at((piece + 1) / PIECES)))
}

/**
 * How far an arc swings out of the lane: some of the same bow whatever
 * the move, and, where the move is too short to give the arrow a length
 * of its own, as much as the arrow needs to be seen and hit.
 */
const swingOf = (span: Svg): Svg => max(
    min(scale(span, BOW), MAX_BOW),
    svg(Math.sqrt(Math.max(0, LEAST_LENGTH ** 2 - span ** 2)))
)

/** A move drawn as one arc, swinging so far out of the lane on one side of it. */
const arc = (from: Boxed, to: Boxed, out: Out, swing: Svg): Way => {
    const start = beside(from, out)
    const tip = beside(to, out)
    const middle = times(plus(start, tip), 0.5)
    const control = point(middle.x, add(middle.y, scale(swing, out)))

    return { line: curved(start, control, tip), pieces: cutUp(start, control, tip) }
}

/**
 * A move put together from two arcs and what lies between them: out of
 * the lane in a quarter turn, straight along the roll, and in a quarter
 * turn back onto the new onset, which it comes down on squarely.
 *
 * It keeps to the lane only where it leaves and arrives, and runs along
 * the middle of a row of lanes, between the perforations of the rows on
 * either side of it. That takes it past what a single arc, sweeping
 * across those rows, would run into.
 */
const arch = (from: Boxed, to: Boxed, out: Out, rise: Svg): Way => {
    const start = beside(from, out)
    const tip = beside(to, out)
    const level = add(out < 0 ? from.y : add(from.y, from.height), scale(rise, out))

    const ahead = tip.x < start.x ? -1 : 1
    const turn = min(scale(distance(start.x, tip.x), 0.5), distance(level, start.y))
    const leaving = point(add(start.x, scale(turn, ahead)), level)
    const arriving = point(subtract(tip.x, scale(turn, ahead)), level)
    const shaftEnd = point(tip.x, add(tip.y, scale(HEAD, out)))

    const up = point(start.x, level)
    const down = point(tip.x, level)
    const run = spanned(leaving, arriving)

    return {
        line: {
            d: [
                `M ${start.x} ${start.y}`,
                `Q ${up.x} ${up.y} ${leaving.x} ${leaving.y}`,
                `L ${arriving.x} ${arriving.y}`,
                `Q ${down.x} ${down.y} ${shaftEnd.x} ${shaftEnd.y}`
            ].join(' '),
            head: tip,
            angle: degrees(-90 * out),
            run
        },
        pieces: [...cutUp(start, up, leaving), run, ...cutUp(arriving, down, tip)]
    }
}

/**
 * The ways a move may take, in the order they are preferred in: as one
 * arc before anything put together, low before high, and over the lane
 * before under it.
 *
 * The arcs grow by a lane at a time. What is put together runs along
 * the middle of a row, the nearest being the first that leaves the head
 * room to come down.
 */
const waysOf = (from: Boxed, to: Boxed): Way[] => {
    const span = distance(from.x, to.x)
    const row = from.height > 0 ? from.height : GAP
    const heights = Array.from({ length: HEIGHTS }, (_, height) => height)

    const least = add(add(GAP, HEAD), GAP)
    const first = Math.max(0, Math.ceil(least / row - 0.5))

    return [
        ...heights.flatMap(height => ways.map(out => arc(from, to, out, add(swingOf(span), scale(row, height))))),
        ...heights.flatMap(height => ways.map(out => arch(from, to, out, scale(row, first + height + 0.5))))
    ]
}

const meet = (a: Boxed, b: Boxed): boolean =>
    a.x <= add(b.x, b.width) && b.x <= add(a.x, a.width)
    && a.y <= add(b.y, b.height) && b.y <= add(a.y, a.height)

const same = (a: Boxed, b: Boxed): boolean =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** The least box round all of these. */
const around = (boxes: readonly Boxed[]): Boxed => {
    const left = boxes.map(({ x }) => x).reduce(min)
    const top = boxes.map(({ y }) => y).reduce(min)
    return {
        x: left,
        y: top,
        width: subtract(boxes.map(({ x, width }) => add(x, width)).reduce(max), left),
        height: subtract(boxes.map(({ y, height }) => add(y, height)).reduce(max), top)
    }
}

/** How many of the things a line comes within reach of. */
const met = (pieces: readonly Boxed[], things: readonly Boxed[], reach: Svg): number =>
    things.filter(thing => {
        const about = padded(thing, reach)
        return pieces.some(piece => meet(piece, about))
    }).length

/** Whether a line runs along the run of one of the arrows drawn beside it. */
const follows = ({ run }: ArrowLine, others: readonly Boxed[]): boolean =>
    run !== undefined && others.some(other => meet(run, padded(other, GAP)))

/**
 * The way on which a move runs into least of what is drawn on the roll.
 * Among those that run into as little, one arc is taken before anything
 * put together, then the way that keeps a little air from everything
 * else, and then the first in the order `waysOf` prefers them in.
 */
const clearestWay = (from: Boxed, to: Boxed, { obstacles = [], joined = [], beside = [] }: Surroundings): Way => {
    const [simplest, ...others] = waysOf(from, to)
    if (!simplest) throw new Error('a move along the roll has no way to take')
    if (!obstacles.length && !beside.length) return simplest

    // Only what lies about the move can be in its way, and the roll holds thousands of things.
    const candidates = [simplest, ...others]
    const about = padded(around(candidates.flatMap(({ pieces }) => pieces)), max(GAP, TOUCH))
    const things = obstacles.filter(thing => meet(thing, about) && !joined.some(end => same(end, thing)))

    const [clearest] = candidates
        .map(way => ({
            way,
            touched: met(way.pieces, things, TOUCH) + (follows(way.line, beside) ? 1 : 0),
            puttogether: way.line.run ? 1 : 0,
            neared: met(way.pieces, things, GAP)
        }))
        // a stable sort, so the order the ways are preferred in decides what this does not
        .sort((a, b) => a.touched - b.touched || a.puttogether - b.puttogether || a.neared - b.neared)

    return clearest?.way ?? simplest
}

/**
 * The arrow for a command that kept its lane and only moved along the
 * roll: out of the lane at the old onset, in an arc beside it, and back
 * into the lane onto the new one.
 *
 * It joins the onsets rather than the boxes, since what such an edit
 * says is that this began there and begins here now, or the offsets
 * where it is about those, and it runs beside the lane rather than in
 * it, where it would lie over the very perforations it is about. Which
 * side it takes and how far it swings out is whatever keeps it clearest
 * of the rest of the roll, and where no arc gets through, it is put
 * together from two, see `clearestWay`.
 */
const alongTheRoll = (before: Boxed, after: Boxed, end: End, surroundings: Surroundings): ArrowLine => {
    // as far in on the one as on the other, so that the arrow is as long as the move
    const inwards = min(FOOTING, scale(min(before.width, after.width), 0.5))

    return clearestWay(footOf(before, end, inwards), footOf(after, end, inwards), surroundings).line
}

/**
 * The arrow for one thing put in the place of another, which on a
 * transfer between systems is a command repunched in another lane.
 *
 * It holds up wherever the two fall: far apart or lying over each other,
 * across the paper or along it, in either direction. Each end stops at
 * the edge of its box with a little air, so the head arrives at a
 * command rather than inside it, and every arrow keeps some of the
 * same bow whatever its length, so that a straight one is not taken for
 * a command. Where the two are so nearly one place that no arrow
 * between them could be read, one is drawn from above into `onto`, the
 * one thing it is to land on, which is the second itself unless that is
 * drawn round several.
 */
const intoThePlaceOf = (from: Boxed, to: Boxed, onto: Boxed): ArrowLine => {
    const fromMiddle = centreOf(from)
    const toMiddle = centreOf(to)

    const onEdge = {
        start: stepped(edgeTowards(from, toMiddle), toMiddle, GAP),
        tip: stepped(edgeTowards(to, fromMiddle), fromMiddle, GAP)
    }

    const usable = apart(onEdge.start, onEdge.tip) >= LEAST_LENGTH
        && !doublesBack(onEdge.start, onEdge.tip, fromMiddle, toMiddle)

    const { start, tip } = usable ? onEdge : stub(onto)

    const shaft = minus(tip, start)
    const bow = min(scale(apart(start, tip), BOW), MAX_BOW)
    const sideways = unit(perpendicular(shaft))
    const middle = times(plus(start, tip), 0.5)

    return curved(start, sideways ? along(middle, sideways, bow) : middle, tip)
}

/**
 * The arrow from one thing on the roll to another, saying that the
 * first became the second.
 *
 * Which of the two it draws is read off where the two are drawn. A
 * command still on its own lane was moved along the paper, and the
 * arrow runs from the old onset to the new one, as it does for a shift.
 * Anything else took the place of what it replaced, lane and all, which
 * is what a repunching for another system does, and there the arrow
 * joins the two where they stand.
 *
 * Either end may be drawn round several things, and the middle of such
 * a box may be bare paper between them. An arrow with nowhere to come
 * from points at the middle of what it is given, so it is given `onto`,
 * the box of one of them, where `to` is not one already.
 */
export const arrowLine = (from: Boxed, to: Boxed, surroundings: Surroundings = {}): ArrowLine => {
    const { end, onto } = surroundings
    const about = { joined: [from, to], ...surroundings }

    if (!end) {
        return movedAlongTheRoll(from, to)
            ? alongTheRoll(from, to, 'onset', about)
            : intoThePlaceOf(from, to, onto ?? to)
    }

    const [was, now] = [endOf(from, end), endOf(to, end)]
    return movedAlongTheRoll(was, now)
        ? alongTheRoll(from, to, end, about)
        : intoThePlaceOf(was, now, onto ?? now)
}

/** The head, as a triangle whose tip is the origin and which points along +x. */
export const headPoints = (): string => {
    const back = scale(HEAD, -1)
    const spread = scale(HEAD, HEAD_SPREAD)
    return `0,0 ${back},${scale(spread, -1)} ${back},${spread}`
}
