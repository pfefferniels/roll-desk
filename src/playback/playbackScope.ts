import { Millimeters, mm } from "linked-rolls"
import type { RollRange } from "../desk/SelectionContext"

/**
 * The stretch of roll playback covers: the range set, or else the roll from
 * the position the ruler was clicked at to its end, or else the whole roll,
 * which is nothing to narrow it to.
 */
export const playbackScope = (
    range: RollRange | undefined,
    position: Millimeters | undefined,
    length: Millimeters
): RollRange | undefined =>
    range ?? (position === undefined ? undefined : [position, length])

/** A reading on the ruler, kept on the roll where the pointer strays past either end of it. */
export const onRoll = (at: Millimeters, length: Millimeters): Millimeters =>
    mm(Math.min(Math.max(at, 0), length))
