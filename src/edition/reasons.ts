import { AnyArgumentation, derivationsOf, Edition, getAt, isPlaced, isRollFeature, isSymbol, NestedFeature, pathIn, WithId, withBorneFeatures } from "linked-rolls"
import { linkTarget } from "./addresses"
import { nameOf } from "./names"

/** What a reason is introduced as, where its kind is worth saying. A plain argument needs no word before it. */
export const reasonLabels: Record<AnyArgumentation['type'], string | undefined> = {
    simpleArgumentation: undefined,
    inference: 'Inference',
    beliefAdoption: 'Adopted from',
    meaningComprehension: 'Meaning comprehension',
    measurement: 'Measurement'
}

/** Who gave the reason, where a name is given. The editor writes an actor nobody named as a blank name. */
export const actorOf = (reason: AnyArgumentation): string | undefined =>
    reason.actor?.name.trim() || undefined

/** Something a reason cites: an entity of the edition, a page on the web, or an id nothing answers to. */
export type Citation =
    | { kind: 'entity', id: string, label: string }
    | { kind: 'web', href: string, label: string }
    | { kind: 'unknown', label: string }

/** The address on the web the text gives, or nothing where it gives none. */
export const webAddressOf = (id: string): URL | undefined => {
    const url = URL.canParse(id) ? new URL(id) : undefined
    return url && (url.protocol === 'https:' || url.protocol === 'http:') ? url : undefined
}

/** The version or copy the entity lies on, by name. */
const placeOf = (edition: Edition, id: string): string | undefined => {
    const target = linkTarget(edition, id)
    if (target?.on === 'version') return nameOf(edition, target.versionId)
    if (target?.on === 'copy') return nameOf(edition, target.copyId)
    return undefined
}

/**
 * What a premise names where it names a belief of the edition: what is
 * held, in words. A derivation is told by the versions it joins.
 */
const beliefNamed = (edition: Edition, id: string): string | undefined => {
    for (const version of edition.versions) {
        const derivation = derivationsOf(version).find(derivation => derivation.belief?.id === id)
        if (derivation) return `that ${nameOf(edition, version.id) ?? version.id} derives from ${nameOf(edition, derivation.parent) ?? derivation.parent}`
    }
    return undefined
}

/**
 * What an entry of a reason's `used` or `premises` cites, as a reader can
 * follow it. A web address is named by the last segment of its path,
 * which says which file it is, and a belief by what it holds.
 */
export const citationOf = (edition: Edition, id: string): Citation => {
    const url = webAddressOf(id)
    if (url) return { kind: 'web', href: id, label: url.pathname.split('/').filter(Boolean).at(-1) ?? url.host }

    const name = nameOf(edition, id)
    if (name) return { kind: 'entity', id, label: name }

    const belief = beliefNamed(edition, id)
    if (belief) return { kind: 'unknown', label: belief }

    const place = placeOf(edition, id)
    return place ? { kind: 'entity', id, label: `on ${place}` } : { kind: 'unknown', label: id }
}

/**
 * What a meaning comprehension of a selected item reads, by id: of a
 * writing its transcription, of a patch the transcriptions of what is
 * written on it, and of anything else the thing itself. A date written
 * on the paper is read in its words, which `comprehendedOf` then shows
 * with the place they stand at.
 */
export const readOf = (item: WithId): string[] => {
    if (!isRollFeature(item)) return [item.id]

    const texts = withBorneFeatures(item)
        .flatMap(feature => feature.type === 'Writing' && feature.transcription ? [feature.transcription.id] : [])
    return texts.length > 0 ? texts : [item.id]
}

/** What a meaning comprehension reads, as far as the edition holds it. */
export interface Comprehended {
    /** The words read, where what is read is a text. */
    text?: string
    /** A picture of what is read, taken from the scan. */
    depiction?: string
    /** How far the picture is turned, in degrees clockwise, to be looked at: see `turnOf`. */
    turn?: number
    /** The feature the copy draws for what is read, by id, which a link brings into view. */
    drawnAs?: string
}

const isFeature = (entity: unknown): entity is NestedFeature =>
    typeof entity === 'object' && entity !== null && isRollFeature(entity)

/** As the desk shows the roll, along it to the right: the scan is stored on its side, a quarter turn from that. */
const asOnTheDesk = 270

/**
 * How far a picture cut from the scan is turned, in degrees clockwise,
 * for what it shows to be looked at. A writing, or a patch that bears
 * one, is turned until it reads upright: unturned it reads across the
 * roll, upside down in the scan as it is stored, and its rotation turns
 * it on from there. Anything else is shown as the desk shows it.
 */
export const turnOf = (features: readonly NestedFeature[]): number => {
    const read = features.find(feature => feature.type === 'Writing' || feature.type === 'Patch')
    const rotation = features.map(feature => 'rotation' in feature ? feature.rotation?.value : undefined).find(value => value !== undefined)
    return read ? (((180 - Number(rotation ?? 0)) % 360) + 360) % 360 : asOnTheDesk
}

/**
 * What a meaning comprehension reads under the id: a text in its words,
 * and a picture of it where a feature shows it. A transcription is shown
 * by the writing it transcribes. A writing on a patch is drawn as the
 * patch, having no place of its own, and shown by the patch where it has
 * no picture of its own. A text a version inserts stands on no feature.
 * Nothing where the edition holds no such entity.
 */
export const comprehendedOf = (edition: Edition, id: string): Comprehended | undefined => {
    const path = pathIn(edition, id)
    const entity = path && getAt<object>(path, edition)
    if (!path || !entity) return undefined

    // The entity and everything it stands in, nearest first.
    const bearers = path.map((_, depth) => getAt<unknown>(path.slice(0, path.length - depth), edition))
    const features = bearers.filter(isFeature)

    const depiction = features.find(feature => feature.depiction)?.depiction

    return {
        text: isSymbol(entity) && entity.type === 'text' ? entity.text : undefined,
        depiction,
        ...(depiction && { turn: turnOf(features) }),
        drawnAs: features.find(isPlaced)?.id
    }
}
