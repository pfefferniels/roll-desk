import { Edition, featuresOf, max, Millimeters, mm, Pixels, RollCopy, toAxis } from "linked-rolls"
import { onPaper } from "../facsimile/scanResolution"

/**
 * An edition whose copies carry no measurements yet still needs a canvas
 * wide enough to draw the first features onto.
 */
const shortestUsefulRoll = mm(5000)

/**
 * How far the roll runs, taken from the last measured feature of any
 * copy. Versions are drawn from those same features, so this covers
 * them as well.
 */
export const rollLength = (edition: Edition): Millimeters => {
    const measured = edition.copies
        .flatMap(featuresOf)
        .reduce((end, feature) => max(end, feature.horizontal.to), mm(0))

    return max(measured, shortestUsefulRoll)
}

/**
 * How far a copy's scan runs on the edition's axis, given the rows it
 * has along the roll. The paper goes on past the last perforation, and
 * what is written there, the date the copy was punched on above all,
 * lies where no feature has been measured yet.
 */
export const scanEnd = (copy: RollCopy, rows: Pixels): Millimeters =>
    toAxis(copy.measurements.alignment)(onPaper(rows, copy))
