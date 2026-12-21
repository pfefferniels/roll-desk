import {
    add,
    HorizontalSpan,
    max,
    Millimeters,
    scale,
    subtract,
    Track,
    track,
    TrackArea,
    TrackerBar,
    TrackRole,
    VerticalSpan
} from 'linked-rolls'
import { Band, Box } from '../geometry/drawing'
import { Svg, svg } from './units'

export type { Band, Box }

/** How tall a lane is drawn in each block of the bar. */
export type LaneHeights = Readonly<Record<TrackRole, Svg>>

/** Lanes of one height for the keyboard and another for the expression on either side. */
export const lanesOf = (note: Svg, expression: Svg): LaneHeights => ({
    'bass-expression': expression,
    note,
    'treble-expression': expression
})

/** The lowest and the highest note a piece plays, as MIDI pitches. */
export interface Compass {
    lowest: number
    highest: number
}

/**
 * The bar's blocks with the keyboard cut down to the keys within the
 * compass, so that what the piece never plays takes no room. It is cut by
 * pitch rather than by track, so that two bars numbering their keyboards
 * differently are cut to the same notes. An end the bar has no key for
 * stays where the bar has it.
 */
export const areasWithin = (bar: TrackerBar, compass?: Compass): readonly TrackArea[] => {
    if (!compass) return bar.areas

    const keyOf = (pitch: number) => bar.positionOf({ type: 'note', pitch })

    return bar.areas.map(area => {
        if (area.role !== 'note') return area

        const ends = [keyOf(compass.lowest) ?? area.from, keyOf(compass.highest) ?? area.to]
        return { ...area, from: track(Math.min(...ends)), to: track(Math.max(...ends)) }
    })
}

export interface Dimension {
    horizontal: Pick<HorizontalSpan, 'from' | 'to'>
    vertical: Pick<VerticalSpan, 'from' | 'to'>
}

export interface RollGeometry {
    /** Total height of the drawing. */
    height: Svg

    /**
     * Top edge of a track's lane. Features are drawn downwards from
     * here, so `trackToY(t)` and `trackToY(t) + laneHeight(t)` bracket
     * exactly the band that belongs to track t.
     */
    trackToY: (position: Track) => Svg

    /** Height of one lane, which differs from one block of the bar to the next. */
    laneHeight: (position: Track) => Svg

    /** The track whose lane contains y, or 'gap' between the blocks. */
    yToTrack: (y: Svg) => Track | 'gap'

    /** The band covered by a vertical span, whichever way round it runs. */
    bandOf: (span: Pick<VerticalSpan, 'from' | 'to'>) => Band

    /** The band covered by a whole block of the tracker bar. */
    areaBand: (area: TrackArea) => Band

    /**
     * The tracks a block is drawn with: its own, and at either edge of
     * the bar the lanes of margin beside them, see `marginLanes`.
     */
    drawnTracks: (area: TrackArea) => Required<Pick<VerticalSpan, 'from' | 'to'>>

    roleOf: (position: Track) => TrackRole | undefined

    /** The blocks as they are drawn, the keyboard cut to the compass where one is given. */
    areas: readonly TrackArea[]

    /** The bar the drawing is laid out on, which decides what every lane means. */
    bar: TrackerBar
}

export type Translation =
    Pick<RollGeometry, 'bandOf' | 'bar'> & { translateX: (x: Millimeters) => Svg }

/** Where a feature or symbol is drawn, given its measured extent. */
export const boxOf = (
    { horizontal, vertical }: Dimension,
    { translateX, bandOf }: Translation
): Box => ({
    x: translateX(horizontal.from),
    width: subtract(translateX(horizontal.to), translateX(horizontal.from)),
    ...bandOf(vertical)
})

/** The least a box is drawn at, so that the smallest feature still shows. */
const visible = svg(0.5)

export const atLeastVisible = (box: Box): Box => ({
    ...box,
    width: max(box.width, visible),
    height: max(box.height, visible)
})

/**
 * How many lanes of margin are drawn beyond the bar at either edge. The
 * paper is wider than the bar reads, by a lane or two on each side, and
 * what stands there, the day a copy was punched on above all, lies on no
 * track. It is placed in tracks all the same, counted on beyond the
 * bar's last and back from its first, so that a mark can be drawn where
 * the writing is.
 */
export const marginLanes = 2

/**
 * The stripes of the drawing that belong to no block of the bar: the
 * paper above the first, between each two, and below the last. What is
 * drawn of the roll keeps to the blocks, and these are where the rest
 * of the desk is drawn, the dynamics among it.
 */
export const beyondTheBlocks = ({ areas, areaBand }: Pick<RollGeometry, 'areas' | 'areaBand'>): Band[] => {
    const far = svg(1e6)
    const blocks = areas.map(areaBand).sort((a, b) => a.y - b.y)

    // Each stripe runs from the bottom of one block to the top of the next.
    const tops = [scale(far, -1), ...blocks.map(({ y, height }) => add(y, height))]
    const bottoms = [...blocks.map(({ y }) => y), far]

    return tops.flatMap((from, at) => {
        const to = bottoms[at]
        return to !== undefined && to > from ? [{ y: from, height: subtract(to, from) }] : []
    })
}

/** One block of the bar, once it is known where it starts and how tall it is. */
interface Block {
    area: TrackArea
    top: Svg
    laneHeight: Svg
    span: Svg
}

/**
 * Lays the tracker bar out top to bottom, treble first, with a gap
 * between the blocks. Track numbers count upwards from the bass edge,
 * so a higher track sits higher on the screen. Given a compass, the
 * keyboard reaches only as far as it, see `areasWithin`.
 */
export const rollGeometry = (
    lanes: LaneHeights,
    spacing: Svg,
    bar: TrackerBar,
    compass?: Compass
): RollGeometry => {
    const areas = areasWithin(bar, compass)
    const blocks = [...areas].reverse()

    const tops = blocks.reduce<Block[]>((acc, area) => {
        const previous = acc[acc.length - 1]
        const top = previous
            ? add(add(previous.top, previous.span), spacing)
            : svg(0)
        const laneHeight = lanes[area.role]
        return [...acc, { area, top, laneHeight, span: scale(laneHeight, area.to - area.from + 1) }]
    }, [])

    const last = tops.at(-1)
    const height = last ? add(last.top, last.span) : svg(0)

    const blockOf = (position: Track) =>
        tops.find(({ area }) => position >= area.from && position <= area.to)

    // The outermost tracks of the bar, and the blocks that reach them: beyond these lies the margin.
    const highest = Math.max(...bar.areas.map(area => area.to))
    const lowest = Math.min(...bar.areas.map(area => area.from))
    const treble = tops.find(({ area }) => area.to === highest)
    const bass = tops.find(({ area }) => area.from === lowest)

    /**
     * A track beyond the bar lies in the margin, as many lanes out from
     * the block at that edge as it is counted beyond it. A key beyond
     * the compass, which a compass taken from the piece leaves none of,
     * is drawn at the top rather than left out.
     */
    const trackToY = (position: Track) => {
        if (treble && position > highest) return subtract(treble.top, scale(treble.laneHeight, position - highest))
        if (bass && position < lowest) return add(add(bass.top, bass.span), scale(bass.laneHeight, lowest - position - 1))

        const block = blockOf(position)
        if (!block) return svg(0)
        return add(block.top, scale(block.laneHeight, block.area.to - position))
    }

    const laneHeight = (position: Track) => {
        if (treble && position > highest) return treble.laneHeight
        if (bass && position < lowest) return bass.laneHeight

        const role = bar.roleOf(position)
        return role ? lanes[role] : lanes.note
    }

    const drawnTracks = (area: TrackArea) => ({
        from: track(area.from === lowest ? area.from - marginLanes : area.from),
        to: track(area.to === highest ? area.to + marginLanes : area.to)
    })

    const areaBand = (area: TrackArea): Band => {
        const block = blockOf(area.from)
        if (!block) return { y: svg(0), height: svg(0) }
        return { y: block.top, height: block.span }
    }

    const yToTrack = (y: Svg): Track | 'gap' => {
        for (const { area, top, span, laneHeight: lane } of tops) {
            const drawn = drawnTracks(area)
            const from = subtract(top, scale(lane, drawn.to - area.to))
            const to = add(add(top, span), scale(lane, area.from - drawn.from))
            if (y < from || y >= to) continue
            return track(drawn.to - Math.floor(subtract(y, from) / lane))
        }
        return 'gap'
    }

    const bandOf = ({ from, to }: Pick<VerticalSpan, 'from' | 'to'>): Band => {
        const [lower, upper] = to === undefined || to === from
            ? [from, from]
            : from < to ? [from, to] : [to, from]

        const y = trackToY(upper)
        return { y, height: subtract(add(trackToY(lower), laneHeight(lower)), y) }
    }

    return {
        height,
        trackToY,
        laneHeight,
        yToTrack,
        bandOf,
        areaBand,
        drawnTracks,
        roleOf: (position: Track) => bar.roleOf(position),
        areas,
        bar
    }
}

/**
 * The whole bar in lanes of one height, filling the given drawing. This is
 * what a preview wants: too small to keep the blocks apart, and the same way
 * up as the desk.
 */
export const evenGeometry = (height: Svg, bar: TrackerBar): RollGeometry => {
    const lane = scale(height, 1 / bar.trackCount)
    return rollGeometry(lanesOf(lane, lane), svg(0), bar)
}

/** How a block of the drawing is moved across the roll: `y` is drawn at `factor · y + offset`. */
export interface Stretch {
    factor: number
    offset: Svg
}

const unstretched: Stretch = { factor: 1, offset: svg(0) }

const stretch = ({ factor, offset }: Stretch, y: Svg): Svg => add(scale(y, factor), offset)

/**
 * The same drawing with each block of the bar stretched and moved across
 * the roll on its own, as the scan of a copy lies while it is not yet
 * wholly cut into the lanes. Along the roll nothing moves. A block given
 * no stretch stays where it is.
 */
export const stretchedAcross = (
    geometry: RollGeometry,
    stretchOf: (area: TrackArea) => Stretch | undefined
): RollGeometry => {
    // A track in the margin is moved with the block it lies beside.
    const blockOf = (position: Track) =>
        geometry.areas.find(area => {
            const drawn = geometry.drawnTracks(area)
            return position >= drawn.from && position <= drawn.to
        })

    const stretchAt = (position: Track): Stretch => {
        const area = blockOf(position)
        return (area && stretchOf(area)) ?? unstretched
    }

    const areaBand = (area: TrackArea): Band => {
        const band = geometry.areaBand(area)
        const by = stretchOf(area) ?? unstretched
        return { y: stretch(by, band.y), height: scale(band.height, by.factor) }
    }

    const laneHeight = (position: Track) =>
        scale(geometry.laneHeight(position), stretchAt(position).factor)

    const bandOf = (span: Pick<VerticalSpan, 'from' | 'to'>): Band => {
        const { from, to = from } = span
        const [lower, upper] = from <= to ? [from, to] : [to, from]
        const band = geometry.bandOf(span)
        const top = stretch(stretchAt(upper), band.y)
        const bottom = stretch(stretchAt(lower), add(band.y, band.height))
        return { y: top, height: subtract(bottom, top) }
    }

    const yToTrack = (y: Svg): Track | 'gap' => {
        for (const area of geometry.areas) {
            const drawn = geometry.drawnTracks(area)
            const band = bandOf(drawn)
            if (y < band.y || y >= add(band.y, band.height)) continue
            const below = Math.floor(subtract(y, band.y) / laneHeight(area.from))
            return track(Math.max(drawn.from, drawn.to - below))
        }
        return 'gap'
    }

    return {
        ...geometry,
        trackToY: position => stretch(stretchAt(position), geometry.trackToY(position)),
        laneHeight,
        yToTrack,
        bandOf,
        areaBand
    }
}
