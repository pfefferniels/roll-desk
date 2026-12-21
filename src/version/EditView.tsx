import {
    admittedAtEnds, CollationTolerance, defaultCollationTolerance, distance, Edit, EditShape, HorizontalSpan,
    isCommand, max, min, positionOfSameFunction, Track, TrackerBar, symbolIn, pathIn, placeOf, Edition
} from "linked-rolls";
import { getHull, Hull, hullPadding } from "./Hull";
import { getBoundingBox } from "../geometry/getBoundingBox";
import { MouseEventHandler, SVGProps, useContext, useMemo } from "react";
import { AnySymbol } from "linked-rolls";
import { usePinchZoom } from "../canvas/usePinchZoom";
import { Arrow } from "./Arrow";
import { EditionContext } from "../edition/EditionContext";
import { Box, boxOf, rollGeometry, Translation } from "../canvas/rollGeometry";
import { apart, cornersOf, middleOf, point, Point } from "../geometry/drawing";
import { add, scale, subtract } from "linked-rolls";
import { ArrowLine, arrowLine, End, endOf, inOneLane } from "../geometry/arrow";
import { Svg, svg } from "../canvas/units";
import { glowReach, outlineStrength, settling } from "../geometry/glow";
import { Arguable } from "../accounts/Arguable";
import { ring } from "./stacking";
import { counterpartsOf, Drawn } from "./counterparts";


export type { Translation }

/** How one side of an edit is drawn: the colour it is filled with, and the deeper one its glow carries. */
interface EditColours {
    fill: string
    glow: string
}

const insertion: EditColours = { fill: '#aceebb', glow: '#2f9e44' }
const deletion: EditColours = { fill: '#fb7f78', glow: '#d64545' }

/** A shift puts one thing in the place of another and is drawn as an arrow, which has no fill of its own. */
const shiftGlow = '#4b5563'

/** Where a command put out of its place stood: an outline, the command itself being off the roll. */
const formerPlace: SVGProps<SVGRectElement> = {
    fill: 'none',
    stroke: '#666',
    strokeWidth: 0.8,
    strokeDasharray: '2 1.5',
    pointerEvents: 'none',
    style: { transition: settling }
}

/** How an edit stands while a motivation is in focus: as one of its own, or as the ground around it. */
export type Focus = 'lit' | 'dimmed'

/** How far an edit's glow reaches, and how plainly the shape itself is drawn. */
interface EditLook {
    reach: Svg
    fillOpacity: number
    outline: number
}

/**
 * The look an edit drawn this wide takes.
 *
 * With a motivation in focus its own edits come forward and the rest fall
 * back to their bare geometry, so that what belongs together is seen at a
 * glance without an area drawn around it.
 */
const lookOf = (width: Svg, focus?: Focus): EditLook => {
    const reach = glowReach(width)

    if (focus === 'dimmed') return { reach: svg(0), fillOpacity: 0.15, outline: 0.15 }
    if (focus === 'lit') return { reach: svg(reach * 1.6), fillOpacity: 1, outline: 1 }

    return { reach, fillOpacity: 0.8, outline: outlineStrength(width) }
}

/**
 * The lane a symbol is drawn in: the one the bar reads it on, and where
 * it has no word for it, the one it gives the same function.
 *
 * The track is the bar's answer rather than the carriers', since copies
 * of two systems number their tracks differently and a symbol may be
 * carried by both. The fallback is for what a version does away with: a
 * green version deletes the red `SlowCrescendoOn` it inherits, and the
 * green bar has no position for that, so the edit would have nowhere to
 * be drawn and would vanish instead of being shown.
 */
const laneOf = (symbol: AnySymbol, bar: TrackerBar): Track | undefined => {
    if (!isCommand(symbol)) return undefined

    const read = bar.positionOf(symbol)
    if (read !== undefined) return read

    return symbol.type === 'expression' ? positionOfSameFunction(bar, symbol) : undefined
}

export const getSymbolBBox = (symbol: AnySymbol, edition: Edition, translation: Translation) => {
    const horizontal = placeOf(edition, symbol)
    const position = laneOf(symbol, translation.bar)
    if (!horizontal || position === undefined) return undefined

    return boxOf({ horizontal, vertical: { from: position } }, translation)
}

/** The symbols an edit does away with, those of them the edition still holds. */
const deletedSymbolsOf = (edit: Edit, edition: Edition): AnySymbol[] =>
    (edit.delete ?? [])
        .map(symbolId => symbolIn(edition, symbolId))
        .filter(symbol => !!symbol)

/** The symbols among these that have a box to be drawn in, each with it. */
const drawn = (symbols: readonly AnySymbol[], edition: Edition, translation: Translation): Drawn[] =>
    symbols.flatMap(symbol => {
        const box = getSymbolBBox(symbol, edition, translation)
        return box ? [{ symbol, box }] : []
    })

/**
 * The symbols an edit is drawn by, those it inserts apart from those it
 * deletes.
 *
 * What a version does away with is drawn where it stood, which for a
 * version coded for another system means the bar its parent was coded
 * for: a green version's deletions are red commands, and the arrow
 * saying what became of them ought to start from the lane the red scale
 * put them in.
 */
const drawnOf = (
    edit: Edit,
    edition: Edition,
    translation: Translation,
    deletedIn: Translation = translation
) => ({
    inserted: drawn(edit.insert ?? [], edition, translation),
    deleted: drawn(deletedSymbolsOf(edit, edition), edition, deletedIn)
})

interface EditBoxes {
    insertions: Box[]
    deletions: Box[]
}

/** Where an edit is drawn, the boxes it inserts apart from the ones it deletes. */
export const editBoxes = (
    edit: Edit,
    edition: Edition,
    translation: Translation,
    deletedIn: Translation = translation
): EditBoxes => {
    const { inserted, deleted } = drawnOf(edit, edition, translation, deletedIn)
    return { insertions: inserted.map(({ box }) => box), deletions: deleted.map(({ box }) => box) }
}

/**
 * The boxes an edit's hull is drawn round: what it inserts, or what it
 * deletes. An edit that does both is drawn as an arrow, and has none.
 */
export const hullBoxesOf = (
    edit: Edit,
    edition: Edition,
    translation: Translation,
    deletedIn: Translation = translation
): Box[] => {
    const { insertions, deletions } = editBoxes(edit, edition, translation, deletedIn)
    return (insertions.length && deletions.length) ? [] : [...insertions, ...deletions]
}

/**
 * The layout what a version does away with is drawn in: the bar its
 * parent was coded for, where that is another system's, laid out the
 * same way as the version's own. That puts a deleted command where its
 * own scale had it, which is what the arrow should start from.
 */
export const useDeletedIn = (deletedOn?: TrackerBar) => {
    const translation = usePinchZoom()
    const { trackHeight, spacing, compass, bar } = translation

    return useMemo(
        () => deletedOn && deletedOn.id !== bar.id
            ? { ...translation, ...rollGeometry(trackHeight, spacing, deletedOn, compass) }
            : translation,
        [deletedOn, bar, translation, trackHeight, spacing, compass]
    )
}

export const getEditBBoxes = (
    edit: Edit,
    edition: Edition,
    translation: Translation,
    deletedIn: Translation = translation
) => {
    const { insertions, deletions } = editBoxes(edit, edition, translation, deletedIn)
    return [...insertions, ...deletions]
}

export { endOf }
export type { End }

const ends: readonly End[] = ['onset', 'offset']

/** The stretch of roll a set of symbols covers, from the first onset to the last offset. */
export type Stretch = Pick<HorizontalSpan, 'from' | 'to'>

export const stretchOf = (
    symbols: readonly AnySymbol[],
    edition: Edition
): Stretch | undefined => {
    const places = symbols.map(symbol => placeOf(edition, symbol)).filter(place => !!place)
    if (!places.length) return undefined

    return {
        from: places.map(place => place.from).reduce(min),
        to: places.map(place => place.to).reduce(max)
    }
}

/**
 * The ends an edit moved further than the collation it came out of would
 * have overlooked, which are the ends there is anything to say about.
 *
 * Where both ends moved and the command kept its length, it was moved as
 * a whole, and the arrow at its onset says that; a shortening or a
 * prolonging moves the offset alone. The length is measured against the
 * tolerance at the end, since it is the end that has to have moved for
 * the command to have grown or shrunk.
 */
export const endsThatMoved = (
    was: Stretch | undefined,
    now: Stretch | undefined,
    tolerance: CollationTolerance
): readonly End[] => {
    if (!was || !now) return []

    const admitted = admittedAtEnds(tolerance, {
        from: subtract(now.from, was.from),
        to: subtract(now.to, was.to)
    })
    const moved = { onset: !admitted.from, offset: !admitted.to }
    const keptItsLength =
        distance(subtract(was.to, was.from), subtract(now.to, now.from)) <= tolerance.toleranceEnd

    if (moved.onset && moved.offset && keptItsLength) return ['onset']

    return ends.filter(end => moved[end])
}

/** An edit whose two ends both moved draws an arrow at each, so each needs its own id. */
export const arrowId = (edit: Edit, end: End, drawn: readonly End[]): string =>
    drawn.length > 1 ? `${edit.id}-${end}` : edit.id

/** The least box round all of these. */
const around = (boxes: readonly Box[]): Box => getBoundingBox(boxes.flatMap(cornersOf))

/** The one of these that reaches furthest at an end: the first to begin, or the last to end. */
const outermost = (boxes: readonly Box[], end: End): Box | undefined =>
    boxes.reduce<Box | undefined>((furthest, box) => {
        if (!furthest) return box
        const further = end === 'onset'
            ? box.x < furthest.x
            : add(box.x, box.width) > add(furthest.x, furthest.width)
        return further ? box : furthest
    }, undefined)

/** The one of these whose middle lies nearest to the middle of a place. */
const nearestTo = (place: Box, boxes: readonly Box[]): Box | undefined =>
    boxes.reduce<Box | undefined>((nearest, box) =>
        nearest && apart(middleOf(nearest), middleOf(place)) <= apart(middleOf(box), middleOf(place))
            ? nearest
            : box, undefined)

/** An arrow an edit draws, and the line it takes, see `arrowLine`. */
export interface EditArrow {
    id: string
    line: ArrowLine
}

/** How an edit that puts one thing in the place of another is drawn. */
export interface Replacement {
    /** The box round all that was done away with. */
    was: Box
    /** The box round what stands in its place. */
    now: Box
    arrows: EditArrow[]
}

/**
 * The arrows of an edit that both inserts and deletes, or nothing where
 * it does only one of the two.
 *
 * They run from what the edit deletes to what stands in its place, which
 * is not all it inserts: only the counterparts of what it deleted, see
 * `counterpartsOf`. An arrow to the box round every insertion would
 * point at the bare paper between two of them wherever the old place
 * lies there.
 *
 * Which ends the arrows are drawn at is read off the places themselves
 * rather than off the edit's type: a command that kept its lane gets one
 * at each end that the collation would have called a difference, and
 * one that changed lane gets the arrow between the two boxes, since
 * there it is the lane that moved.
 *
 * An arrow at an end joins the two symbols that reach furthest there,
 * the first to begin or the last to end, rather than the corners of the
 * boxes round all of them, where there may be nothing. Given what else
 * is drawn on the roll, a move along it takes the way that keeps
 * clearest of that, and where the edit draws two arrows the second does
 * not run along the first.
 */
export const replacementOf = (
    edit: Edit,
    edition: Edition,
    translation: Translation,
    deletedIn: Translation = translation,
    tolerance: CollationTolerance = defaultCollationTolerance,
    obstacles: readonly Box[] = []
): Replacement | undefined => {
    const { inserted, deleted } = drawnOf(edit, edition, translation, deletedIn)
    const standing = counterpartsOf(deleted, inserted)
    if (!deleted.length || !standing.length) return undefined

    const boxes = standing.map(({ box }) => box)
    const former = deleted.map(({ box }) => box)
    const was = around(former)
    const now = around(boxes)

    const moved = inOneLane(was, now)
        ? endsThatMoved(
            stretchOf(deleted.map(({ symbol }) => symbol), edition),
            stretchOf(standing.map(({ symbol }) => symbol), edition),
            tolerance
        )
        : []

    if (!moved.length) {
        const line = arrowLine(was, now, {
            onto: nearestTo(was, boxes) ?? now,
            obstacles,
            joined: [...former, ...boxes]
        })
        return { was, now, arrows: [{ id: edit.id, line }] }
    }

    const arrows = moved.reduce<EditArrow[]>((drawn, end) => {
        const line = arrowLine(outermost(former, end) ?? was, outermost(boxes, end) ?? now, {
            end,
            obstacles,
            beside: drawn.flatMap(({ line }) => line.run ?? [])
        })
        return [...drawn, { id: arrowId(edit, end, moved), line }]
    }, [])

    return { was, now, arrows }
}

/** How far the mark of an edit's belief is raised above what the edit touches. */
const beliefMarkRise = svg(20)

/** Where the mark of the belief an edit is held under sits: just above the right edge of what it touches. */
export const beliefMarkAt = (boxes: readonly Box[]): Point => {
    const { x, y, width } = around(boxes)
    return point(add(x, width), subtract(y, beliefMarkRise))
}

/** The word written under an edit's insertions, where its shape calls for one. */
export const editLabel = (shape: EditShape | undefined): string | undefined => {
    if (!shape) return undefined
    if (shape === 'additional-accent') return '>'
    // a shift is already told by the arrow from the old place to the new one
    if (shape === 'shift') return undefined
    // in a transfer nearly every edit of expression matter is a recoding, so
    // the word would say nothing that the version does not say already
    if (shape === 'recoding') return undefined
    return shape.replaceAll('-', ' ')
}

/** An edit that inserts as well as deletes draws two hulls, so each needs its own id. */
export const hullId = (edit: Edit, part: 'insert' | 'delete'): string =>
    (edit.insert?.length && edit.delete?.length)
        ? `${edit.id}-${part}`
        : edit.id

interface EditHullProps {
    id: string
    boxes: Box[]
    colours: EditColours
    /** How far the hull keeps from the boxes. */
    padding: Svg
    focus?: Focus
    label?: string
    onClick?: MouseEventHandler
}

/** The hull around one side of an edit, the inserted symbols or the deleted ones. */
const EditHull = ({ id, boxes, colours, padding, focus, label, onClick }: EditHullProps) => {
    const { points, hull } = getHull(boxes, padding)
    const bbox = getBoundingBox(points)
    const { reach, fillOpacity, outline } = lookOf(bbox.width, focus)

    return (
        <Hull
            id={id}
            hull={hull}
            fillOpacity={fillOpacity}
            fill={colours.fill}
            glow={{ colour: colours.glow, reach }}
            outline={outline}
            onClick={e => onClick?.(e)}
            label={label && (
                <text
                    x={bbox.x + 8}
                    y={bbox.y + bbox.height + 8}
                    fontSize={12}
                    fill='black'
                    style={{ pointerEvents: 'none' }}
                    fontWeight='bold'
                >
                    {label}
                </text>
            )}
        />
    )
}

interface EditViewProps {
    edit: Edit;
    /** The shape the edit takes in its version, read off it (`shapeOf`). */
    shape?: EditShape;
    /**
     * The bar the version this is based on was coded for, where that is
     * another system's. What the edit deletes is drawn by it.
     */
    deletedOn?: TrackerBar;
    /**
     * The tolerance this version was collated at, which decides which of
     * an edit's ends counts as moved. The edition's own is the fallback.
     */
    tolerance?: CollationTolerance;
    /** Where the edit stands while a motivation is in focus, nowhere in particular when none is. */
    focus?: Focus;
    /** What else is drawn on the roll, which the edit's arrows keep clear of, see `replacementOf`. */
    obstacles?: readonly Box[];
    /**
     * The version has no parent, so there is nothing its edits differ
     * from: they set down the text rather than change it.
     */
    atRoot?: boolean;
    /**
     * By how many rings the hull is drawn wider than its own margin, so
     * that it shows round the edits lying over it, see `stacked`.
     */
    rings?: number;
    onClick?: MouseEventHandler;
}

export const EditView = ({ edit, shape, deletedOn, tolerance, focus, obstacles, atRoot, rings = 0, onClick }: EditViewProps) => {
    const { edition } = useContext(EditionContext)
    const translation = usePinchZoom()
    const deletedIn = useDeletedIn(deletedOn)

    // Finding a way clear of everything on the roll is not to be done again each time the pointer moves.
    const replacement = useMemo(
        () => edition && !atRoot ? replacementOf(edit, edition, translation, deletedIn, tolerance, obstacles) : undefined,
        [edit, edition, atRoot, translation, deletedIn, tolerance, obstacles]
    )

    if (!edition) return null

    const { insertions, deletions } = editBoxes(edit, edition, translation, deletedIn)
    // What is drawn, not what the edit names: a symbol no bar can place
    // has no box, and an arrow to or from nothing draws nothing.
    const inserted = insertions.length
    const deleted = deletions.length

    const annotated = edit['@annotation'] && pathIn(edition, edit.id)

    // An edit that is argued carries the mark of its belief where it lies,
    // so that it is read off the roll rather than from a list apart from
    // it. Only an edit that falls back behind a motivation in focus drops
    // the mark, along with the rest of its drawing.
    const belief = focus !== 'dimmed' && annotated && (inserted + deleted) > 0 && (
        <Arguable asSVG={{ buttonPlacement: beliefMarkAt([...insertions, ...deletions]) }} path={annotated}>
            {null}
        </Arguable>
    )

    // A root's every symbol is an insertion, and a hull round each would
    // mark out the whole roll, which is to mark out nothing. What an edit
    // there is argued under is still worth seeing where it lies.
    if (atRoot) return belief ? <g data-motivation={edit.motivation}>{belief}</g> : null

    /**
     * An edit that both inserts and deletes puts one thing in the place
     * of another, and the arrow from the outline of the old to the new
     * says that on its own, see `replacementOf`. Hulls and a word as
     * well would say it three times over, which on a transfer between
     * systems is every expression on the roll.
     */
    if (replacement) {
        const span = around([replacement.was, replacement.now])
        const { reach, outline } = lookOf(span.width, focus)
        const glow = { colour: shiftGlow, reach }

        return (
            <g data-motivation={edit.motivation}>
                {deletions.map(box => (
                    <rect key={`${box.x} ${box.y}`} {...box} {...formerPlace} opacity={outline} />
                ))}

                {replacement.arrows.map(({ id, line }) => (
                    <Arrow
                        key={id}
                        line={line}
                        glow={glow}
                        outline={outline}
                        onClick={onClick}
                        svgProps={{ id }}
                    />
                ))}

                {belief}
            </g>
        )
    }

    const padding = add(hullPadding, scale(ring, rings))

    return (
        <g data-motivation={edit.motivation}>

            {inserted > 0 && (
                <EditHull
                    id={hullId(edit, 'insert')}
                    boxes={insertions}
                    colours={insertion}
                    padding={padding}
                    focus={focus}
                    label={editLabel(shape)}
                    onClick={onClick}
                />
            )}

            {deleted > 0 && (
                <EditHull
                    id={hullId(edit, 'delete')}
                    boxes={deletions}
                    colours={deletion}
                    padding={padding}
                    focus={focus}
                    onClick={onClick}
                />
            )}

            {belief}
        </g>
    );
}
