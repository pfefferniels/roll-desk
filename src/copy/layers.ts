import {
    ActorAssignment, Agent, DateAssignment, Edition, EditionOp, FeatureAct, FeatureOrPatch, FeatureType, Modification,
    ModificationPurpose, ObjectAssumption, RollCopy, certaintyOf, featuresMadeBy, isAsserted, isAuthorised, stateOf,
    withBorneFeatures
} from "linked-rolls"
import { contentsOf, purposeOf } from "../facsimile/modificationLayout"

/**
 * A layer of work on a copy (Bearbeitungsschicht): one later act, as the
 * copy's modifications hold it, or the punching that made the copy.
 */
export type LayerRef = 'punched' | number

/** A later act as a layer to choose: where it stands, and how it reads in a list. */
export interface Layer {
    index: number
    act: Modification
    label: string
}

/** The kind of act a feature of the kind stands in: a patch is glued on, anything else produced. */
const actTypeFor = (type: FeatureType): Modification['type'] => type === 'Patch' ? 'Attachment' : 'Alteration'

/** How a later act reads in a list of layers: its number, purpose, what it made and whether it is authorised. */
export const layerLabel = (act: Modification, index: number): string => {
    const contents = contentsOf(featuresMadeBy(act))
    const authorised = isAuthorised(act) ? ' · authorised' : ''
    return `Layer ${index + 1}: ${purposeOf(act)}${contents ? ` (${contents})` : ''}${authorised}`
}

/** The later acts of the copy a feature of the kind may stand in. */
export const layersFor = (copy: Pick<RollCopy, 'modifications'>, type: FeatureType): Layer[] =>
    copy.modifications.flatMap((act, index) => act.type === actTypeFor(type) && featuresMadeBy(act).length > 0
        ? [{ index, act, label: layerLabel(act, index) }]
        : [])

/** The layer the copy states the feature in, a feature a patch bears in the patch's. */
export const layerOf = (copy: Pick<RollCopy, 'production' | 'modifications'>, featureId: string): LayerRef | undefined => {
    const names = (features: readonly FeatureOrPatch[]) =>
        features.flatMap(withBorneFeatures).some(feature => feature.id === featureId)
    if (names(copy.production?.produced ?? [])) return 'punched'
    const index = copy.modifications.findIndex(act => names(featuresMadeBy(act)))
    return index < 0 ? undefined : index
}

/** Where a feature is to go: a layer the copy has, a new one for a purpose, or the punching. */
export type LayerChoice =
    | { kind: 'punched' }
    | { kind: 'existing', index: number }
    | { kind: 'new', purpose?: ModificationPurpose }

/**
 * The act the choice names, as the library takes it: an existing layer is
 * named by a feature it holds, since its acts carry no id of their own.
 */
export const featureActFor = (copy: Pick<RollCopy, 'modifications'>, choice: LayerChoice): FeatureAct => {
    if (choice.kind === 'punched') return { punched: true }
    if (choice.kind === 'new') return { ...(choice.purpose && { purpose: choice.purpose }) }

    const act = copy.modifications[choice.index]
    const held = act && featuresMadeBy(act)[0]
    return held ? { beside: held.id } : {}
}

/**
 * The authorisation in words: by whom, the certainty a belief holds it
 * with, and where it is not held at least likely, that the copy's text
 * does not follow the act.
 */
export const authorisationWords = (act: Pick<Modification, 'authorisedBy'>): string => {
    const { authorisedBy } = act
    if (!authorisedBy) return 'authorisation not stated: not in the text'
    const belief = authorisedBy['@annotation']?.belief
    const held = belief ? `, held ${belief.certainty}` : ''
    const read = isAsserted(certaintyOf(authorisedBy)) ? '' : ': not in the text'
    return `authorised by ${authorisedBy.name}${held}${read}`
}

/** The agent without the belief it was stated under. */
const plain = (assumption: ObjectAssumption<Agent>): Agent => {
    const agent: Partial<ObjectAssumption<Agent>> = { ...assumption }
    delete agent['@annotation']
    return agent as Agent
}

/**
 * Who authorised a later act on the copy, as far as the edition says who
 * made it: the company that punched the copy, or the one most copies name.
 * The manufacturer is the authorising instance, and a licensee's re-cut
 * is authorised through its licence.
 */
export const authorisingAgentOf = (edition: Pick<Edition, 'copies'>, copy: Pick<RollCopy, 'production'>): Agent => {
    const own = copy.production?.company
    if (own) return plain(own)

    const named = edition.copies.flatMap(other => other.production?.company ? [plain(other.production.company)] : [])
    const counts = new Map<string, { agent: Agent, count: number }>()
    named.forEach(agent => {
        const known = counts.get(agent.name)
        counts.set(agent.name, { agent, count: (known?.count ?? 0) + 1 })
    })
    const [most] = [...counts.values()].sort((a, b) => b.count - a.count)
    return most?.agent ?? { name: 'Manufacturer', sameAs: [] }
}

/** Who carried a later act out and when, as far as the edition states either. */
export interface WhoAndWhen {
    actor?: ActorAssignment
    date?: DateAssignment
}

/**
 * The person a name and an authority record state, or nobody where no
 * name is given. The belief held about an earlier statement stays with
 * the new one, as it does for a date.
 */
export const actorStated = (name: string, authority: string, previous?: ActorAssignment): ActorAssignment | undefined => {
    const named = name.trim()
    if (!named) return undefined

    const record = authority.trim()
    return {
        name: named,
        sameAs: record ? [record] : [],
        ...(previous?.['@annotation'] && { '@annotation': previous['@annotation'] })
    }
}

/** Where the act a feature names stands among the copy's later acts: one that made it, or a removal that took it off. */
export const actNamedBy = (copy: Pick<RollCopy, 'modifications'>, featureId: string): number | undefined => {
    const index = copy.modifications.findIndex(act =>
        featuresMadeBy(act).some(feature => feature.id === featureId)
        || (act.type === 'Removal' && act.removed.includes(featureId)))
    return index < 0 ? undefined : index
}

/**
 * States who carried out the later act a feature names and when, in
 * place of what was stated before: what is not given is stated no
 * longer. The act is named as `stateAuthorisation` names it, and the
 * punching of the copy by nothing here.
 */
export const stateWhoAndWhen = (copyId: string, featureId: string, { actor, date }: WhoAndWhen): EditionOp => draft => {
    // The act is looked for in the plain state, and only what changes is written to the draft.
    const copyAt = stateOf(draft).copies.findIndex(copy => copy.id === copyId)
    const plain = stateOf(draft).copies[copyAt]
    const actAt = plain && actNamedBy(plain, featureId)
    const act = actAt === undefined ? undefined : draft.copies[copyAt]?.modifications[actAt]
    if (!act) return

    if (actor) act.actor = actor
    else delete act.actor
    if (date) act.date = date
    else delete act.date
}
