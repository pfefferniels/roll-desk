import { describe, expect, it } from 'vitest'
import { degrees, Edition, Writing } from 'linked-rolls'
import { actorOf, citationOf, comprehendedOf, readOf, reasonLabels, turnOf } from './reasons'
import { fixtureEdition, hole, ids } from './editionFixture'

describe('what a reason is introduced as', () => {
    it('names an inference and an adopted belief, and leaves a plain argument unnamed', () => {
        expect(reasonLabels.inference).toBe('Inference')
        expect(reasonLabels.beliefAdoption).toBe('Adopted from')
        expect(reasonLabels.simpleArgumentation).toBeUndefined()
    })

    it('names a measurement', () => {
        expect(reasonLabels.measurement).toBe('Measurement')
    })
})

describe('who gave a reason', () => {
    it('is the name given, and nobody where the name is blank', () => {
        expect(actorOf({ type: 'simpleArgumentation', actor: { name: 'Lawson', sameAs: [] } })).toBe('Lawson')
        expect(actorOf({ type: 'simpleArgumentation', actor: { name: ' ', sameAs: [] } })).toBeUndefined()
        expect(actorOf({ type: 'simpleArgumentation' })).toBeUndefined()
    })
})

describe('what a reason cites', () => {
    const edition = fixtureEdition()

    it('names a file on the web by the last segment of its path', () => {
        const href = 'https://welte225.org/schmitz-225/trans/report_data.json'
        expect(citationOf(edition, href)).toEqual({ kind: 'web', href, label: 'report_data.json' })
    })

    it('names a version or a copy as a reader calls it', () => {
        expect(citationOf(edition, ids.b)).toEqual({ kind: 'entity', id: ids.b, label: 'r2' })
        expect(citationOf(edition, 'copy')).toEqual({ kind: 'entity', id: 'copy', label: 'Test' })
    })

    it('names anything else by the version it lies on', () => {
        expect(citationOf(edition, ids.note)).toEqual({ kind: 'entity', id: ids.note, label: 'on R1' })
    })

    it('gives back an id the edition lacks as it stands', () => {
        expect(citationOf(edition, 'missing')).toEqual({ kind: 'unknown', label: 'missing' })
    })
})

describe('what a meaning comprehension reads', () => {
    const { horizontal, vertical } = hole('place', 2000, 2010, 80)

    /** A writing as a patch bears it, stating no place of its own. */
    const borne = (id: string, text: string, depiction?: string): Omit<Writing, 'horizontal' | 'vertical'> => ({
        type: 'Writing',
        id: `${id}-writing`,
        technique: 'handwriting',
        transcription: { type: 'text', id, text },
        ...(depiction ? { depiction } : {})
    })

    const writing = (id: string, text: string, depiction?: string): Writing =>
        ({ ...borne(id, text, depiction), horizontal, vertical })

    /** The fixture with a date written on its copy, and a label glued on whose title has no picture of its own. */
    const withWritings = (): Edition => {
        const edition = fixtureEdition()
        return {
            ...edition,
            copies: edition.copies.map(copy => ({
                ...copy,
                modifications: [
                    { type: 'Alteration', produced: [writing('date', '225. Fritz. 18 Jan 09.', 'https://example.org/date.jpg')] },
                    {
                        type: 'Attachment',
                        added: [{
                            type: 'Patch',
                            id: 'patch',
                            material: 'paper',
                            horizontal,
                            vertical,
                            depiction: 'https://example.org/patch.jpg',
                            features: [borne('title', 'Träumerei\nR. Schumann')]
                        }]
                    }
                ]
            }))
        }
    }

    const edition = withWritings()

    it('reads a transcription in its words, with the picture of the writing it transcribes and leading to it', () => {
        expect(comprehendedOf(edition, 'date')).toEqual({
            text: '225. Fritz. 18 Jan 09.',
            depiction: 'https://example.org/date.jpg',
            turn: 180,
            drawnAs: 'date-writing'
        })
    })

    it('shows a writing on a patch by the patch, which the copy draws for it', () => {
        expect(comprehendedOf(edition, 'title')).toEqual({
            text: 'Träumerei\nR. Schumann',
            depiction: 'https://example.org/patch.jpg',
            turn: 180,
            drawnAs: 'patch'
        })
    })

    it('reads a text a version inserts in its words, on no feature', () => {
        expect(comprehendedOf(edition, ids.label)).toEqual({ text: 'WM 225', depiction: undefined, drawnAs: undefined })
    })

    it('shows a feature by its picture, with no words, and leads to the feature itself', () => {
        expect(comprehendedOf(edition, 'date-writing')).toEqual({
            text: undefined,
            depiction: 'https://example.org/date.jpg',
            turn: 180,
            drawnAs: 'date-writing'
        })
    })

    it('turns the picture of a writing until it reads upright, and shows anything else as the desk does', () => {
        const turned = (rotation: number): Writing => ({ ...writing('w', 'x'), rotation: { value: degrees(rotation), unit: 'deg' } })

        // Across the roll, as a label reads; along it from beginning to end, as the day a copy was punched on does.
        expect(turnOf([writing('w', 'x')])).toBe(180)
        expect(turnOf([turned(270)])).toBe(270)
        expect(turnOf([turned(90)])).toBe(90)
        expect(turnOf([turned(180)])).toBe(0)
        expect(turnOf([hole('bare', 10, 20, 50)])).toBe(270)
    })

    it('reads a selected writing in its transcription, a patch in what is written on it, anything else as itself', () => {
        const [copy] = edition.copies
        const [alteration, attachment] = copy?.modifications ?? []
        const date = alteration?.type === 'Alteration' ? alteration.produced[0] : undefined
        const patch = attachment?.type === 'Attachment' ? attachment.added[0] : undefined
        if (!date || !patch) throw new Error('the fixture has a date and a label')

        expect(readOf(date)).toEqual(['date'])
        expect(readOf(patch)).toEqual(['title'])
        expect(readOf(hole('bare', 10, 20, 50))).toEqual(['bare'])
        expect(readOf({ id: 'edit' })).toEqual(['edit'])
    })

    it('reads nothing under an id the edition lacks', () => {
        expect(comprehendedOf(edition, 'missing')).toBeUndefined()
    })
})
