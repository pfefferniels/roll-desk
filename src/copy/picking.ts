import { FeatureOrPatch, Millimeters, Track, isRollFeature } from "linked-rolls"
import type { EventDimension, UserSelection } from "../desk/RollDesk"

/**
 * Whether a selected item is a rubber band. A band is a bare span, where
 * a feature carries its span along with everything else it is.
 */
export const isBand = (item: UserSelection): item is EventDimension =>
    !isRollFeature(item) && 'horizontal' in item && 'vertical' in item

/** Whether two selected items are the same thing, by id where they have one. */
export const sameItem = (a: UserSelection, b: UserSelection): boolean =>
    a === b || ('id' in a && 'id' in b && a.id === b.id)

/**
 * The selection once an item is picked: on its own, or, where the pick
 * adds to the selection (Shift, Ctrl or ⌘ held), toggled in or out of it.
 */
export const picked = (selection: readonly UserSelection[], item: UserSelection, additive: boolean): UserSelection[] => {
    if (!additive) return [item]
    return selection.some(other => sameItem(other, item))
        ? selection.filter(other => !sameItem(other, item))
        : [...selection, item]
}

/**
 * The selection once a band is drawn: the band, which is where a new
 * feature goes, and the features it takes in. Drawn adding to the
 * selection, it keeps what was selected but any earlier band, a
 * selection holding one place for a new feature at most.
 */
export const banded = (
    selection: readonly UserSelection[],
    band: EventDimension,
    enclosed: readonly FeatureOrPatch[],
    additive: boolean
): UserSelection[] => {
    const kept = additive ? selection.filter(item => !isBand(item)) : []
    const added = enclosed.filter(feature => !kept.some(item => sameItem(item, feature)))
    return [...kept, band, ...added]
}

/** The lowest and the highest track a vertical span reaches, whichever order it states them in. */
export const tracksOf = ({ from, to = from }: { from: Track, to?: Track }): [number, number] =>
    from <= to ? [from, to] : [to, from]

const overlaps = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1]
const contains = (outer: [number, number], inner: [number, number]) => outer[0] <= inner[0] && inner[1] <= outer[1]

/**
 * The features a band takes in. Chains of holes and marks are small, and
 * one the band touches is taken; a patch or a writing may be as large as
 * a label, and is taken only where the band encloses it, so that a band
 * drawn on a label for a note does not take the label as well.
 */
export const enclosedBy = (band: EventDimension, features: readonly FeatureOrPatch[]): FeatureOrPatch[] => {
    const along: [number, number] = [band.horizontal.from, band.horizontal.to]
    const across = tracksOf(band.vertical)

    return features.filter(feature => {
        const own: [number, number] = [feature.horizontal.from, feature.horizontal.to]
        const tracks = tracksOf(feature.vertical)
        return feature.type === 'Patch' || feature.type === 'Writing'
            ? contains(along, own) && contains(across, tracks)
            : overlaps(along, own) && overlaps(across, tracks)
    })
}

/** A place on the roll: along it in millimetres, across it in tracks. */
export interface RollPlace {
    x: Millimeters
    track: Track
}

/**
 * The feature a click at the place lands on, the smallest where several
 * lie there, as a hole on a patch or a writing on a label does. A feature
 * is reached from half a track above or below it, and from `slack` along
 * the roll, so that a short hole is not missed by a hair.
 */
export const featureAt = (
    place: RollPlace,
    features: readonly FeatureOrPatch[],
    slack = 0
): FeatureOrPatch | undefined => {
    const under = features.filter(feature => {
        const [lowest, highest] = tracksOf(feature.vertical)
        return feature.horizontal.from - slack <= place.x && place.x <= feature.horizontal.to + slack
            && lowest - 0.5 <= place.track && place.track <= highest + 0.5
    })
    const size = (feature: FeatureOrPatch) => {
        const [lowest, highest] = tracksOf(feature.vertical)
        return (feature.horizontal.to - feature.horizontal.from) * (highest - lowest + 1)
    }
    return under.toSorted((a, b) => size(a) - size(b))[0]
}
