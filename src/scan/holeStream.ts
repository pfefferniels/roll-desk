import type { AnalysedBox } from 'linked-rolls'

/** How many rows of the scan the stream shows: some 34 cm of paper at 300 dpi. */
export const STREAM_ROWS = 4000

/** How far behind the rows read a hole counts as just found. */
const FRESH_ROWS = 400

/** A hole as drawn: its box in the drawing, and whether it was just found. */
export interface DrawnHole {
    x: number
    y: number
    width: number
    height: number
    fresh: boolean
}

/**
 * The holes on the stretch of paper just read, drawn `width` × `height`:
 * the roll runs from left to right, as on the desk, its last
 * `STREAM_ROWS` rows read across the width (the first rows fill it from
 * the left), and the scan's columns from the bass edge at the bottom up;
 * or, `whole`, all the rows read. A hole is drawn at least a pixel long
 * and one and a half high, so that none disappears.
 *
 * `holes` are in the order they were found, which is the order of their
 * last rows, so only those found last are looked at.
 */
export const holesInView = (
    holes: readonly AnalysedBox[],
    read: number,
    cols: number,
    width: number,
    height: number,
    whole = false
): DrawnHole[] => {
    const span = whole ? Math.max(read, 1) : STREAM_ROWS
    const start = Math.max(0, read - span)
    const drawn: DrawnHole[] = []
    for (let i = holes.length - 1; i >= 0; i--) {
        const hole = holes[i]
        if (hole === undefined || hole.row + hole.length < start) break
        drawn.push({
            x: (hole.row - start) / span * width,
            y: height - (hole.column + hole.width) / cols * height,
            width: Math.max(1, hole.length / span * width),
            height: Math.max(1.5, hole.width / cols * height),
            fresh: !whole && hole.row + hole.length >= read - FRESH_ROWS
        })
    }
    return drawn
}

/** Where the rows read end in the drawing, while they do not yet fill it. */
export const readFrontIn = (read: number, width: number): number | undefined =>
    read < STREAM_ROWS ? read / STREAM_ROWS * width : undefined
