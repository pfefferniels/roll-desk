import {
    Edition, EditionOp, FeatureOrPatch, FeatureType, Medium, NestedFeature, Patch, RollCopy, Technique,
    addFeature, degrees, moveFeatures, stateAuthorisation
} from "linked-rolls"
import { v4 } from "uuid"
import type { EventDimension } from "../desk/RollDesk"
import { LayerChoice, authorisedAs, authorisingAgentOf, featureActFor } from "./layers"
import type { NewLayer } from "./LayerPicker"

/** What the dialog asks of a new feature, whichever kind it is; each kind takes what applies to it. */
export interface FeatureFields {
    type: FeatureType
    /** How a trace or the text a patch bears was put on. */
    technique: Technique
    medium?: Medium
    side?: 'recto' | 'verso'
    material: Patch['material']
    /** In degrees, from square across the roll. */
    rotation: number
    /** What a writing says, or what a patch bears written on it. */
    text: string
    depiction?: string
}

/** A rotation stated only where there is one. */
const turned = (rotation: number) =>
    rotation !== 0 ? { rotation: { value: degrees(rotation), unit: 'deg' as const } } : {}

const transcribed = (text: string) => ({ type: 'text' as const, id: v4(), text })

/**
 * The feature the fields describe, standing where the band was drawn. A
 * patch bears a writing of its own where text is given for it, which
 * states no place, standing where the patch stands.
 */
export const featureFrom = (fields: FeatureFields, band: EventDimension): FeatureOrPatch => {
    const id = v4()
    const place = { horizontal: band.horizontal, vertical: band.vertical }
    const depiction = fields.depiction ? { depiction: fields.depiction } : {}
    const face = fields.side ? { side: fields.side } : {}
    const medium = fields.medium ? { medium: fields.medium } : {}

    switch (fields.type) {
        case 'HoleChain':
            return { type: 'HoleChain', id, ...place, ...depiction }
        case 'Mark':
            return { type: 'Mark', id, ...place, ...depiction, ...face, technique: fields.technique, ...medium }
        case 'Writing':
            return {
                type: 'Writing', id, ...place, ...depiction, ...face, ...medium, ...turned(fields.rotation),
                technique: fields.technique,
                transcription: transcribed(fields.text)
            }
        case 'Patch': {
            const borne: NestedFeature[] = fields.text.trim()
                ? [{ type: 'Writing', id: v4(), technique: fields.technique, ...medium, transcription: transcribed(fields.text) }]
                : []
            return {
                type: 'Patch', id, ...place, ...depiction, ...face, ...turned(fields.rotation),
                material: fields.material,
                ...(borne.length > 0 && { features: borne })
            }
        }
    }
}

/** The ops one after another, as one step to undo. */
const inTurn = (...ops: EditionOp[]): EditionOp => draft => { ops.forEach(op => op(draft)) }

/** Stating how sure it is that the new layer was authorised, for the act the feature names. */
const authorising = (edition: Edition, copy: RollCopy, featureId: string, layer: NewLayer): EditionOp[] => {
    const authorisedBy = authorisedAs(layer.authorisation, authorisingAgentOf(edition, copy))
    return authorisedBy ? [stateAuthorisation(copy.id, featureId, authorisedBy)] : []
}

/** Puts the feature onto the copy in the layer chosen, a new layer with its purpose and authorisation. */
export const addingTo = (
    edition: Edition,
    copy: RollCopy,
    feature: FeatureOrPatch,
    choice: LayerChoice,
    layer: NewLayer
): EditionOp => choice.kind === 'new'
    ? inTurn(
        addFeature(copy.id, feature, { purpose: layer.purpose }),
        ...authorising(edition, copy, feature.id, layer))
    : addFeature(copy.id, feature, featureActFor(copy, choice))

/**
 * Moves the features into the layer chosen. Patches and other features
 * moved to a new layer make two, each authorised as asked.
 */
export const movingTo = (
    edition: Edition,
    copy: RollCopy,
    features: readonly FeatureOrPatch[],
    choice: LayerChoice,
    layer: NewLayer
): EditionOp => {
    const ids = features.map(feature => feature.id)
    if (choice.kind !== 'new') return moveFeatures(copy.id, ids, featureActFor(copy, choice))

    const firstPatch = features.find(feature => feature.type === 'Patch')
    const firstOther = features.find(feature => feature.type !== 'Patch')
    return inTurn(
        moveFeatures(copy.id, ids, { purpose: layer.purpose }),
        ...[firstPatch, firstOther].flatMap(feature => feature ? authorising(edition, copy, feature.id, layer) : []))
}
