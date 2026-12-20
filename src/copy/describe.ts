import { Edition, FeatureOrPatch, RollCopy, TrackMeaning, barOf, spanAsRead, withBorneFeatures } from "linked-rolls"
import { noteNameOf, wordsOf } from "../version/laneMeaning"
import { textsOf } from "../facsimile/modificationLayout"
import { tracksOf } from "./picking"
import type { EventDimension } from "../desk/RollDesk"

/** What a selected item is, in a heading and a few lines beneath it. */
export interface ItemAccount {
    title: string
    lines: string[]
    /** What its writings say, each to be held more or less certainly read so. */
    readings?: Reading[]
    /** Where the text read from the copy differs from what was punched, as an authorised patch makes it. */
    notice?: string
}

/** What a writing says on one line, named by its transcription: that is what a reading is held of. */
export interface Reading {
    id: string
    text: string
}

/** What the writings of a feature say, those a patch bears among them. */
export const readingsOf = (feature: FeatureOrPatch): Reading[] =>
    withBorneFeatures(feature).flatMap(borne => borne.type === 'Writing'
        ? textsOf([borne]).map(text => ({ id: borne.transcription.id, text }))
        : [])

const millimetres = (value: number) => value.toFixed(1)

/** A stretch along the roll: "100.0–140.0 mm (40.0)". */
export const spanWords = ({ from, to }: { from: number, to: number }): string =>
    `${millimetres(from)}–${millimetres(to)} mm (${millimetres(to - from)})`

/**
 * The tracks a span lies across: "track 47", "tracks 39–57". Beyond the
 * bar's tracks lies the margin of the paper, which is said rather than
 * counted: "treble margin", "tracks 99–100 + treble margin". Where the
 * bar's count is not given, only the bass margin can be told.
 */
export const trackWords = (vertical: EventDimension['vertical'], trackCount = Infinity): string => {
    const [lowest, highest] = tracksOf(vertical)
    const from = Math.max(lowest, 1)
    const to = Math.min(highest, trackCount)

    return [
        lowest < 1 ? 'bass margin' : undefined,
        from > to ? undefined : from === to ? `track ${from}` : `tracks ${from}–${to}`,
        highest > trackCount ? 'treble margin' : undefined
    ].filter(Boolean).join(' + ')
}

/** What the bar reads on a track, as a command: "Note C4", "Crescendo on (bass)". */
export const meaningWords = (meaning: TrackMeaning): string =>
    meaning.type === 'note'
        ? `Note ${noteNameOf(meaning.pitch)}`
        : `${wordsOf(meaning.expressionType)}${meaning.scope ? ` (${meaning.scope})` : ''}`

const kindWords: Record<FeatureOrPatch['type'], string> = {
    HoleChain: 'Hole chain',
    Writing: 'Writing',
    Mark: 'Mark',
    Patch: 'Patch'
}

/** How a trace was made, as far as it says: "handwriting, pencil, verso". */
const madeWith = (feature: FeatureOrPatch): string => {
    const parts = [
        'technique' in feature ? feature.technique : undefined,
        'medium' in feature ? feature.medium : undefined,
        'material' in feature ? feature.material : undefined,
        'side' in feature ? feature.side : undefined
    ].filter(Boolean)
    return parts.join(', ')
}

/**
 * What a feature of the copy is, said so that it can be told from its
 * neighbours: what the bar reads of a chain, where it lies, how a trace was
 * made and what a writing says, its condition, and where the authorised
 * acts leave a chain other than it was punched.
 */
export const describeFeature = (edition: Edition, copy: RollCopy, feature: FeatureOrPatch): ItemAccount => {
    const place = `${trackWords(feature.vertical, barOf(copy).trackCount)} · ${spanWords(feature.horizontal)}`
    const condition = feature.condition ? [`condition: ${feature.condition.conditionType.replaceAll('-', ' ')}`] : []

    if (feature.type === 'HoleChain') {
        const meanings = barOf(copy).meaningsOf(feature.vertical)
        const title = meanings.length > 0 ? meanings.map(meaningWords).join(' + ') : 'Hole chain off the bar'
        const read = spanAsRead(edition, feature)
        const notice = read === feature.horizontal
            ? undefined
            : read
                ? `read as ${spanWords(read)}: shortened by an authorised patch`
                : 'closed by an authorised patch: not read'
        return { title, lines: [place, ...condition], ...(notice && { notice }) }
    }

    const how = madeWith(feature)
    return {
        title: `${kindWords[feature.type]}${how ? ` (${how})` : ''}`,
        lines: [place, ...condition],
        readings: readingsOf(feature)
    }
}

/** What a band is: where a new feature would go, told by the bar of the copy it was drawn on where that is given. */
export const describeBand = (band: EventDimension, copy?: RollCopy): ItemAccount => ({
    title: 'Area',
    lines: [`${trackWords(band.vertical, copy && barOf(copy).trackCount)} · ${spanWords(band.horizontal)}`]
})
