import { add, AnySymbol, distance, max, min, subtract } from "linked-rolls";
import { Box } from "../geometry/drawing";
import { Svg, svg } from "../canvas/units";

/** A symbol of an edit, with the box it is drawn in. */
export interface Drawn {
    symbol: AnySymbol
    box: Box
}

/**
 * What a symbol is, so that another can be told to be the same thing in
 * another place: the command and the half of the keyboard it governs, or
 * the key.
 */
export const kindOf = (symbol: AnySymbol): string => {
    if (symbol.type === 'expression') return `${symbol.scope} ${symbol.expressionType}`
    if (symbol.type === 'note') return `note ${symbol.pitch}`
    return symbol.type
}

/**
 * How far apart two boxes lie along the roll: by the paper between them,
 * which is none where they overlap, and then by how far apart they begin.
 */
const apartAlongTheRoll = (a: Box, b: Box): readonly [Svg, Svg] => [
    max(svg(0), subtract(max(a.x, b.x), min(add(a.x, a.width), add(b.x, b.width)))),
    distance(a.x, b.x)
]

/**
 * The inserted symbols that stand in the place of what an edit deletes,
 * in the order the edit inserts them.
 *
 * The two sides are paired one to one: a deleted symbol with an inserted
 * one of its own kind first, since that is the same command or key in
 * another place, and what is left on both sides after that with whatever
 * lies nearest. An inserted symbol left without a partner was put there
 * for its own sake, and nothing became it: an edit that moves a
 * `SlowCrescendoOn` and puts a `SlowCrescendoOff` before its old place
 * says of the first where it went, and of the second only that it is
 * there.
 */
export const counterpartsOf = <T extends Drawn>(deleted: readonly Drawn[], inserted: readonly T[]): T[] => {
    const pairs = deleted
        .flatMap(was => inserted.map(now => ({
            was,
            now,
            ofOneKind: kindOf(was.symbol) === kindOf(now.symbol),
            apart: apartAlongTheRoll(was.box, now.box)
        })))
        .sort((a, b) =>
            Number(b.ofOneKind) - Number(a.ofOneKind)
            || a.apart[0] - b.apart[0]
            || a.apart[1] - b.apart[1])

    const paired = new Set<Drawn>()
    const standing = new Set<T>()

    pairs.forEach(({ was, now }) => {
        if (paired.has(was) || standing.has(now)) return
        paired.add(was)
        standing.add(now)
    })

    return inserted.filter(now => standing.has(now))
}
