import { describe, expect, it } from 'vitest'
import { produce } from 'immer'
import { Edition, FeatureOrPatch, HoleChain, isAuthorised, mm, Patch, RollCopy, track, Writing } from 'linked-rolls'
import { emptyEdition } from '../edition/EditionContext'
import { hole } from '../edition/editionFixture'
import type { EventDimension, UserSelection } from '../desk/RollDesk'
import { banded, enclosedBy, featureAt, isBand, picked } from './picking'
import { actNamedBy, actorStated, authorisationWords, authorisingAgentOf, featureActFor, layerOf, layersFor, stateWhoAndWhen } from './layers'
import { describeBand, describeFeature, trackWords } from './describe'
import { addingTo, featureFrom, FeatureFields, movingTo } from './newFeature'

const span = (from: number, to: number, lowest: number, highest = lowest): Pick<EventDimension, 'horizontal' | 'vertical'> => ({
    horizontal: { unit: 'mm', from: mm(from), to: mm(to) },
    vertical: { unit: 'track', from: track(lowest), to: track(highest) }
})

const band = (from: number, to: number, lowest: number, highest = lowest): EventDimension =>
    span(from, to, lowest, highest)

const patch = (id: string, from: number, to: number, lowest: number, highest = lowest): Patch => ({
    type: 'Patch', id, material: 'paper', ...span(from, to, lowest, highest)
})

const writing = (id: string, from: number, to: number, lowest: number, highest = lowest): Writing => ({
    type: 'Writing', id, technique: 'handwriting', transcription: { type: 'text', id: `${id}-text`, text: 'ff' },
    ...span(from, to, lowest, highest)
})

const copyWith = (produced: HoleChain[], modifications: RollCopy['modifications'] = []): RollCopy => ({
    type: 'RollCopy',
    id: 'copy',
    measurements: {},
    conditions: [],
    modifications,
    keeper: { name: 'Test', sameAs: [] },
    production: { produced }
})

const editionOf = (copy: RollCopy): Edition => ({ ...emptyEdition(), copies: [copy] })

describe('picking', () => {
    const a = hole('a', 100, 120, 50)
    const b = hole('b', 200, 220, 51)

    it('replaces the selection on a plain click', () => {
        expect(picked([a], b, false)).toEqual([b])
    })

    it('adds and takes away with a modifier held', () => {
        expect(picked([a], b, true)).toEqual([a, b])
        expect(picked([a, b], a, true)).toEqual([b])
    })

    it('keeps one band at most, and what was selected when adding', () => {
        const first = band(0, 10, 1)
        const second = band(90, 130, 49, 52)
        const selection: UserSelection[] = [first, b]
        expect(banded(selection, second, [a, b], true)).toEqual([b, second, a])
        expect(banded(selection, second, [a], false)).toEqual([second, a])
    })

    it('tells a band from a feature', () => {
        expect(isBand(band(0, 1, 1))).toBe(true)
        expect(isBand(a)).toBe(false)
    })

    it('takes a chain the band touches, but a patch or writing only where it encloses it', () => {
        const label = writing('label', 80, 300, 40, 60)
        const small = patch('small', 105, 115, 50)
        expect(enclosedBy(band(110, 130, 49, 51), [a, label, small]).map(f => f.id)).toEqual(['a'])
        expect(enclosedBy(band(100, 120, 49, 51), [a, label, small]).map(f => f.id)).toEqual(['a', 'small'])
    })

    it('finds the smallest feature at a click, a hole on a patch before the patch', () => {
        const label = writing('label', 80, 300, 40, 60)
        const small = patch('small', 105, 115, 50)
        const short = hole('short', 112, 113, 50)
        expect(featureAt({ x: mm(110), track: track(50) }, [a, label, small])?.id).toBe('small')
        expect(featureAt({ x: mm(112.5), track: track(50) }, [a, label, small, short])?.id).toBe('short')
        expect(featureAt({ x: mm(200), track: track(50) }, [a, label, small])?.id).toBe('label')
        expect(featureAt({ x: mm(110), track: track(70) }, [a, label, small])).toBeUndefined()
    })

    it('reaches a short hole from a little way off', () => {
        const short = hole('short', 112, 113, 50)
        expect(featureAt({ x: mm(114), track: track(50) }, [short])).toBeUndefined()
        expect(featureAt({ x: mm(114), track: track(50) }, [short], 1.5)?.id).toBe('short')
    })
})

describe('layers', () => {
    const chain = hole('chain', 100, 140, 50)
    const glued = { ...patch('glued', 120, 150, 50), features: [{ type: 'Writing' as const, id: 'on-patch', technique: 'print' as const }] }
    const added = hole('added', 300, 320, 52)
    const copy = copyWith([chain], [
        { type: 'Attachment', added: [glued as Patch] },
        { type: 'Alteration', produced: [added], purpose: 'technical-improvement' }
    ])

    it('names the layer a feature stands in, a borne one in its patch\'s', () => {
        expect(layerOf(copy, 'chain')).toBe('punched')
        expect(layerOf(copy, 'glued')).toBe(0)
        expect(layerOf(copy, 'on-patch')).toBe(0)
        expect(layerOf(copy, 'added')).toBe(1)
        expect(layerOf(copy, 'nothing')).toBeUndefined()
    })

    it('offers patches the attachments and the rest the alterations', () => {
        expect(layersFor(copy, 'Patch').map(layer => layer.index)).toEqual([0])
        expect(layersFor(copy, 'HoleChain').map(layer => layer.index)).toEqual([1])
        expect(layersFor(copy, 'HoleChain')[0]?.label).toBe('Layer 2: technical improvement (1 hole chain)')
    })

    it('names an existing layer by a feature it holds', () => {
        expect(featureActFor(copy, { kind: 'existing', index: 1 })).toEqual({ beside: 'added' })
        expect(featureActFor(copy, { kind: 'punched' })).toEqual({ punched: true })
        expect(featureActFor(copy, { kind: 'new', purpose: 'glossing' })).toEqual({ purpose: 'glossing' })
    })

    it('says by whom an act is authorised, how certainly, and whether the text follows it', () => {
        const welte = { name: 'Welte', sameAs: [] }
        const held = (certainty: 'likely' | 'possible') =>
            ({ ...welte, '@annotation': { id: 'n', belief: { type: 'belief' as const, id: 'b', certainty, reasons: [] } } })
        expect(authorisationWords({})).toBe('authorisation not stated: not in the text')
        expect(authorisationWords({ authorisedBy: welte })).toBe('authorised by Welte')
        expect(authorisationWords({ authorisedBy: held('likely') })).toBe('authorised by Welte, held likely')
        expect(authorisationWords({ authorisedBy: held('possible') })).toBe('authorised by Welte, held possible: not in the text')
    })

    it('names an act by a feature it made, a removal by one it took off', () => {
        const removing = copyWith([chain], [...copy.modifications, { type: 'Removal', removed: ['label'] }])
        expect(actNamedBy(removing, 'glued')).toBe(0)
        expect(actNamedBy(removing, 'added')).toBe(1)
        expect(actNamedBy(removing, 'label')).toBe(2)
        expect(actNamedBy(removing, 'chain')).toBeUndefined()
    })

    it('states a person by name and record, keeping the belief held of an earlier statement', () => {
        expect(actorStated('  ', 'https://d-nb.info/gnd/1')).toBeUndefined()
        expect(actorStated(' Peter Phillips ', '')).toEqual({ name: 'Peter Phillips', sameAs: [] })
        expect(actorStated('Peter Phillips', ' https://d-nb.info/gnd/1 ')).toEqual({ name: 'Peter Phillips', sameAs: ['https://d-nb.info/gnd/1'] })

        const annotation = { id: 'n', belief: { type: 'belief' as const, id: 'b', certainty: 'likely' as const, reasons: [] } }
        const before = { name: 'P. Phillips', sameAs: [], '@annotation': annotation }
        expect(actorStated('Peter Phillips', '', before)).toEqual({ name: 'Peter Phillips', sameAs: [], '@annotation': annotation })
    })

    it('states who carried a later act out and when, and takes back what is no longer given', () => {
        const phillips = { name: 'Peter Phillips', sameAs: [] }
        const date = { within: new Date('1976-10-06') }
        const edition = editionOf(copy)

        const stated = produce(edition, stateWhoAndWhen('copy', 'added', { actor: phillips, date }))
        expect(stated.copies[0]?.modifications[1]).toMatchObject({ actor: phillips, date, purpose: 'technical-improvement' })
        expect(stated.copies[0]?.modifications[0]).toEqual(copy.modifications[0])

        const dated = produce(stated, stateWhoAndWhen('copy', 'added', { date }))
        expect(dated.copies[0]?.modifications[1]).not.toHaveProperty('actor')
        expect(dated.copies[0]?.modifications[1]).toMatchObject({ date })

        // The punching, and a feature the copy does not bear, name no later act.
        expect(produce(edition, stateWhoAndWhen('copy', 'chain', { actor: phillips }))).toEqual(edition)
        expect(produce(edition, stateWhoAndWhen('other', 'added', { actor: phillips }))).toEqual(edition)
    })

    it('takes the authorising agent from the copy, else from most copies', () => {
        const welte = { name: 'Welte', sameAs: [] }
        const own = { ...copyWith([]), production: { produced: [], company: welte } }
        expect(authorisingAgentOf(editionOf(own), own)).toEqual(welte)

        const bare = copyWith([])
        expect(authorisingAgentOf({ copies: [own, own, bare] }, bare).name).toBe('Welte')
        expect(authorisingAgentOf({ copies: [bare] }, bare).name).toBe('Manufacturer')
    })
})

describe('describing', () => {
    it('says what tracks and stretch an area covers', () => {
        expect(trackWords({ unit: 'track', from: track(57), to: track(39) })).toBe('tracks 39–57')
    })

    it('says the margin where an area lies beyond the bar', () => {
        const across = (from: number, to: number) => ({ unit: 'track' as const, from: track(from), to: track(to) })
        expect(trackWords(across(101, 102), 100)).toBe('treble margin')
        expect(trackWords(across(99, 102), 100)).toBe('tracks 99–100 + treble margin')
        expect(trackWords(across(100, 101), 100)).toBe('track 100 + treble margin')
        expect(trackWords(across(-1, 0), 100)).toBe('bass margin')
        expect(trackWords(across(0, 3), 100)).toBe('bass margin + tracks 1–3')
        expect(trackWords(across(0, 101), 100)).toBe('bass margin + tracks 1–100 + treble margin')
        // What the bar counts is not known without it.
        expect(trackWords(across(99, 102))).toBe('tracks 99–102')
    })

    it('says what an area is', () => {
        expect(describeBand(band(100, 140, 50))).toEqual({ title: 'Area', lines: ['track 50 · 100.0–140.0 mm (40.0)'] })
    })

    it('tells of a writing what it says', () => {
        const copy = copyWith([])
        const account = describeFeature(editionOf(copy), copy, writing('w', 10, 20, 5))
        expect(account.title).toBe('Writing (handwriting)')
        expect(account.readings).toEqual([{ id: 'w-text', text: 'ff' }])
    })
})

describe('adding to a layer', () => {
    const fields = (type: FeatureFields['type'], text = ''): FeatureFields =>
        ({ type, technique: 'handwriting', material: 'paper', rotation: 0, text })

    it('builds a patch bearing the text given', () => {
        const made = featureFrom(fields('Patch', 'Fehler'), band(120, 150, 50))
        expect(made.type).toBe('Patch')
        expect((made as Patch).features?.[0]).toMatchObject({ type: 'Writing', transcription: { text: 'Fehler' } })
        expect((featureFrom(fields('Patch'), band(120, 150, 50)) as Patch).features).toBeUndefined()
    })

    it('reads a chain shortened once an authorised patch is glued over its end', () => {
        const chain = hole('chain', 100, 140, 50)
        const copy = copyWith([chain])
        const edition = editionOf(copy)
        const glued = featureFrom(fields('Patch'), band(120, 150, 50))

        const unstated = produce(edition, addingTo(edition, copy, glued, { kind: 'new' }, { purpose: 'technical-improvement', authorised: false }))
        expect(describeFeature(unstated, unstated.copies[0]!, chain).notice).toBeUndefined()

        const authorised = produce(edition, addingTo(edition, copy, glued, { kind: 'new' }, { purpose: 'technical-improvement', authorised: true }))
        const [act] = authorised.copies[0]!.modifications
        expect(act && isAuthorised(act)).toBe(true)
        expect(describeFeature(authorised, authorised.copies[0]!, chain).notice)
            .toBe('read as 100.0–120.0 mm (20.0): shortened by an authorised patch')
    })

    it('adds to an existing layer without making another', () => {
        const added = hole('added', 300, 320, 52)
        const copy = copyWith([], [{ type: 'Alteration', produced: [added] }])
        const edition = editionOf(copy)
        const next = hole('next', 400, 420, 52)
        const after = produce(edition, addingTo(edition, copy, next, { kind: 'existing', index: 0 }, { purpose: 'technical-improvement', authorised: false }))
        expect(after.copies[0]!.modifications).toHaveLength(1)
        expect(layerOf(after.copies[0]!, 'next')).toBe(0)
    })

    it('moves features into a new authorised layer, patches and the rest each into their own', () => {
        const chain = hole('chain', 100, 140, 50)
        const glued = patch('glued', 120, 150, 50)
        const copy = copyWith([chain], [{ type: 'Attachment', added: [glued] }])
        const edition = editionOf(copy)
        const moved: FeatureOrPatch[] = [chain, glued]
        const after = produce(edition, movingTo(edition, copy, moved, { kind: 'new' }, { purpose: 'repair', authorised: true }))
        const acts = after.copies[0]!.modifications
        expect(acts.map(act => act.type).sort()).toEqual(['Alteration', 'Attachment'])
        expect(acts.every(isAuthorised)).toBe(true)
        expect(layerOf(after.copies[0]!, 'chain')).not.toBe('punched')
    })
})
