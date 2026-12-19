import {
    Agent, Certainty, Edition, FeatureAct, FeatureOrPatch, FeatureType, Modification, ModificationPurpose, ObjectAssumption,
    RollCopy, certaintyOf, featuresMadeBy, isAuthorised, withBorneFeatures
} from "linked-rolls"
import { v4 } from "uuid"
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

/** How sure the edition is that an act was authorised, or that nothing is stated of it. */
export type AuthorisationChoice = 'unstated' | Certainty

export const authorisationChoices: readonly { value: AuthorisationChoice, label: string }[] = [
    { value: 'unstated', label: 'Not stated' },
    { value: 'true', label: 'Authorised' },
    { value: 'likely', label: 'Likely authorised' },
    { value: 'possible', label: 'Possibly authorised' },
    { value: 'unlikely', label: 'Unlikely authorised' },
    { value: 'false', label: 'Not authorised' }
]

/** What the act states of its authorisation. */
export const authorisationOf = (act: Pick<Modification, 'authorisedBy'>): AuthorisationChoice =>
    act.authorisedBy ? certaintyOf(act.authorisedBy) : 'unstated'

/** The authorisation in words, and whether the copy's text follows the act. */
export const authorisationWords = (act: Pick<Modification, 'authorisedBy'>): string => {
    const choice = authorisationOf(act)
    if (choice === 'unstated') return 'authorisation not stated, so not in the text'
    const by = act.authorisedBy?.name ? ` by ${act.authorisedBy.name}` : ''
    const label = authorisationChoices.find(option => option.value === choice)?.label.toLowerCase() ?? choice
    return isAuthorised(act as Modification) ? `${label}${by}, so in the text` : `${label}${by}, so not in the text`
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

/**
 * The statement of an authorisation the choice makes, nothing for one not
 * stated. A statement held true needs no belief, unless reasons were given
 * for it, which are kept whatever the certainty becomes.
 */
export const authorisedAs = (
    choice: AuthorisationChoice,
    agent: Agent,
    earlier?: ObjectAssumption<Agent>
): ObjectAssumption<Agent> | undefined => {
    if (choice === 'unstated') return undefined

    const who = earlier ? plain(earlier) : agent
    const annotation = earlier?.['@annotation']
    const reasons = annotation?.belief.reasons ?? []
    if (choice === 'true' && reasons.length === 0) return who

    return {
        ...who,
        '@annotation': {
            id: annotation?.id ?? v4(),
            belief: { type: 'belief', id: annotation?.belief.id ?? v4(), certainty: choice, reasons }
        }
    }
}
