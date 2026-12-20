import { describe, expect, it } from 'vitest'
import { assignReference, Motivation, siglaOf, systemOf, TrackerBar, Version, welteLicensee, welteT100, welteT98 } from 'linked-rolls'
import { calculatePositions, clashesOf, fitOf, graphOf, inDrawingOrder, laidOut, Node, radiusOf, shiftIntoView, spokenNameOf, spreadVersions } from './Stemma'
import { point } from '../geometry/drawing'
import { svg } from '../canvas/units'

const version = (
    siglum: string,
    bar: TrackerBar,
    generation: number,
    basedOn?: string
): Version & { generation: number } => ({
    id: siglum,
    system: systemOf(bar),
    ...(basedOn && { basedOn: [assignReference(basedOn)] }),
    edits: [],
    generation
})

/** The graph of a stemma whose versions are all shown by a copy. */
const graphFor = (versions: (Version & { generation: number })[], motivations: Motivation[] = []) =>
    graphOf(versions, [], {
        sigla: siglaOf({ versions }),
        attested: new Set(versions.map(version => version.id))
    }, motivations)

const captionOf = (nodes: Node[], siglum: string) => {
    const node = nodes.find(n => n.id === siglum)!
    return node.namesSystem ? node.system : undefined
}

describe('which version names its system', () => {
    const chain = [
        version('A', welteT100, 0),
        version('B', welteT100, 1, 'A'),
        version('C', welteLicensee, 2, 'B')
    ]

    it('names the system of the version everything descends from', () => {
        expect(captionOf(graphFor(chain).nodes, 'A')).toBe('Welte-Mignon T100')
    })

    it('says nothing where a version stays on the system it was based on', () => {
        expect(captionOf(graphFor(chain).nodes, 'B')).toBeUndefined()
    })

    it('names the system a transfer arrives in', () => {
        expect(captionOf(graphFor(chain).nodes, 'C')).toBe('Welte-Mignon (Licensee)')
    })

    it('marks the derivation that crosses systems as a transfer', () => {
        const links = graphFor(chain).links

        expect(links.map(link => link.transfer)).toEqual([false, true])
    })

    it('leaves a derivation dangling where the version it names is missing', () => {
        const orphan = [version('B', welteT100, 1, 'A')]

        expect(graphFor(orphan).links).toHaveLength(0)
    })
})

describe('which node is drawn open', () => {
    const chain = [
        version('A', welteT100, 0),
        version('B', welteT100, 1, 'A')
    ]

    it('marks the versions no copy shows at first hand', () => {
        const { nodes } = graphOf(chain, [], { sigla: siglaOf({ versions: chain }), attested: new Set(['B']) })

        expect(nodes.map(node => node.inferred)).toEqual([true, false])
    })
})

describe('what a node is called where it is not seen', () => {
    const chain = [
        version('A', welteT100, 0),
        version('B', welteT100, 1, 'A')
    ]
    const nodeOf = (id: string, attested: string[]) =>
        graphOf(chain, [], { sigla: new Map([['A', 'a'], ['B', 'B']]), attested: new Set(attested) })
            .nodes.find(node => node.id === id)!

    it('names the version by its siglum and the system it is coded for', () => {
        expect(spokenNameOf(nodeOf('B', ['B']))).toBe('Version B, Welte-Mignon T100')
    })

    it('names the system where the drawing leaves it to be inherited', () => {
        expect(nodeOf('B', ['B']).namesSystem).toBe(false)
        expect(spokenNameOf(nodeOf('B', ['B']))).toContain('Welte-Mignon T100')
    })

    it('calls an open node an inferred version, as the legend does', () => {
        expect(spokenNameOf(nodeOf('A', ['B']))).toBe('Inferred version a, Welte-Mignon T100')
    })

    it('counts the problems a version has, and says nothing where it has none', () => {
        expect(spokenNameOf({ ...nodeOf('B', ['B']), troubles: 2 })).toBe('Version B, Welte-Mignon T100, 2 constraint problems')
        expect(spokenNameOf({ ...nodeOf('B', ['B']), troubles: 0 })).toBe('Version B, Welte-Mignon T100')
    })
})

describe('derivations held as hypotheses', () => {
    const possibly = {
        ...assignReference('B'),
        '@annotation': { id: 'annotation', belief: { type: 'belief' as const, id: 'belief', certainty: 'possible' as const, reasons: [] } }
    }
    const contaminated = [
        version('A', welteT100, 0),
        version('B', welteT100, 0),
        { ...version('S', welteT100, 1, 'A'), basedOn: [assignReference('A'), possibly] }
    ]

    it('draws every derivation and tells the one the text is read against apart', () => {
        expect(graphFor(contaminated).links.map(link => [(link.target as Node).id, link.principal, link.certainty]))
            .toEqual([['A', true, 'true'], ['B', false, 'possible']])
    })

    it('draws a hypothesis beneath every balloon, keeping where each link stands', () => {
        const links = graphFor([...contaminated, version('T', welteT100, 2, 'S')]).links

        expect(inDrawingOrder(links).map(({ link, i }) => [(link.source as Node).id, (link.target as Node).id, i]))
            .toEqual([['S', 'B', 1], ['S', 'A', 0], ['T', 'S', 2]])
    })
})

describe('fitting the stemma into its drawing', () => {
    it('scales by whichever side leaves less room, about the middle of the nodes', () => {
        const nodes = [
            { id: 'A', label: 'A', generation: 0, x: 0, y: 0 },
            { id: 'B', label: 'B', generation: 1, x: 100, y: 2000 }
        ]

        expect(fitOf(nodes, 300, 600)).toEqual({ scale: 0.26, midX: 50, midY: 1000, height: 600 })
    })

    it('draws a small stemma no larger than it was laid out, in no more room than it needs', () => {
        const nodes = [
            { id: 'A', label: 'A', generation: 0, x: 0, y: 0 },
            { id: 'B', label: 'B', generation: 1, x: 100, y: 200 }
        ]

        expect(fitOf(nodes, 300, 600)).toEqual({ scale: 1, midX: 50, midY: 100, height: 280 })
    })

    /**
     * The drawing is scaled as a whole, discs and captions with it. Two
     * versions below a lost one, as nearly every pair of copies gives,
     * were fitted by their middles and cut off at either edge of the
     * panel.
     */
    it('keeps the discs and captions of a small stemma inside the drawing', () => {
        const { nodes, links } = graphFor([
            version('r1', welteT100, 0),
            version('R2', welteT100, 1, 'r1'),
            version('L1', welteLicensee, 1, 'r1')
        ])
        const [width, height] = [340, 660]
        const positioned = calculatePositions(nodes, links, width, height)
        const { fit } = laidOut(positioned, links, width, height)

        // Where a place of the stemma comes to lie in the drawing, which is as high as the stemma needs.
        const across = (x: number) => width / 2 + (x - fit.midX) * fit.scale
        const down = (y: number) => fit.height / 2 + (y - fit.midY) * fit.scale
        for (const node of positioned) {
            const half = Math.max(radiusOf(node), node.namesSystem && node.system ? node.system.length * 2.9 + 4 : 0)
            expect(across(node.x! - half)).toBeGreaterThanOrEqual(0)
            expect(across(node.x! + half)).toBeLessThanOrEqual(width)
            expect(down(node.y! - radiusOf(node))).toBeGreaterThanOrEqual(0)
            expect(down(node.y! + radiusOf(node))).toBeLessThanOrEqual(fit.height)
        }
    })

    it('leaves a drawing without nodes as it is', () => {
        expect(fitOf([], 300, 600)).toEqual({ scale: 1, midX: 0, midY: 0, height: 600 })
    })

    it('lays out a stemma without versions, as a new edition has', () => {
        expect(laidOut([], [], 300, 600)).toEqual({ routes: new Map(), fit: { scale: 1, midX: 0, midY: 0, height: 600 } })
    })
})

describe('moving a place into view', () => {
    const viewport = { width: svg(300), height: svg(600) }

    it('leaves the drawing alone where the place is already in view', () => {
        expect(shiftIntoView(point(svg(150), svg(300)), viewport, svg(40))).toBeUndefined()
    })

    it('leaves it alone where the place is just inside the margin', () => {
        expect(shiftIntoView(point(svg(40), svg(560)), viewport, svg(40))).toBeUndefined()
    })

    it('brings a place off the near edge in as far as the margin, and no further', () => {
        expect(shiftIntoView(point(svg(-10), svg(300)), viewport, svg(40))).toEqual(point(svg(50), svg(0)))
    })

    it('brings a place off the far edge in the other way', () => {
        expect(shiftIntoView(point(svg(150), svg(700)), viewport, svg(40))).toEqual(point(svg(0), svg(-140)))
    })
})

describe('the room a node takes in its row', () => {
    const siblings = [
        version('C', welteT100, 0),
        version('D1', welteLicensee, 1, 'C'),
        version('D2', welteT98, 1, 'C')
    ]

    it('keeps two captioned siblings clear of each other', () => {
        const { nodes, links } = graphFor(siblings)
        const positioned = calculatePositions(nodes, links, 300, 600)

        const [d1, d2] = ['D1', 'D2'].map(id => {
            const found = positioned.find(n => n.id === id)
            if (!found) throw new Error(`the stemma has no node ${id}`)
            return found
        })
        if (!d1 || !d2) throw new Error('both siblings should be placed')
        // as Firefox measures the two captions at font-size 10
        const captionWidth = (node: Node) => node.system!.length * 5.8

        expect(Math.abs(d1.x! - d2.x!))
            .toBeGreaterThan((captionWidth(d1) + captionWidth(d2)) / 2)
    })

    /**
     * A selected disc draws a ring 6 px beyond itself. Two versions of
     * one row that only just do not overlap, as the lost r2 and R1.1 of
     * WM 570 came out, read as one shape.
     */
    it('leaves a gap between the discs of a row', () => {
        const { nodes, links } = graphFor([
            version('r1', welteT100, 0),
            version('r2', welteT100, 1, 'r1'),
            version('R1.1', welteT100, 1, 'r1'),
            version('R2.1', welteT100, 2, 'r2'),
            version('R3', welteT100, 2, 'r2')
        ])
        const positioned = calculatePositions(nodes, links, 340, 760)
        const rows = Map.groupBy(positioned, node => node.y)

        for (const row of rows.values()) {
            for (const [i, one] of row.entries()) {
                for (const other of row.slice(i + 1)) {
                    expect(Math.abs(one.x! - other.x!)).toBeGreaterThan(radiusOf(one) + radiusOf(other) + 8)
                }
            }
        }
    })

    it('takes the radius a node was given over the one its type implies', () => {
        const [node] = graphFor(siblings).nodes
        if (!node) throw new Error('the graph should have a node')
        expect(radiusOf({ ...node, radius: 17.5 })).toBe(17.5)
    })
})

describe('keeping an opened balloon clear', () => {
    /** A version whose one edit names a motivation of the edition's. */
    const motivated = (siglum: string, generation: number, basedOn?: string) => ({
        ...version(siglum, welteT100, generation, basedOn),
        edits: [{ type: 'edit' as const, id: `${siglum}-e`, motivation: `${siglum}-m` }]
    })
    const siblings = [version('A', welteT100, 0), motivated('B', 1, 'A'), motivated('C', 1, 'A')]
    const motivations: Motivation[] = [{ type: 'motivation', id: 'B-m' }, { type: 'motivation', id: 'C-m' }]

    /** The siblings drawn close beneath their parent, as the force layout may leave them. */
    const crowded = () => {
        const { nodes, links } = graphFor(siblings, motivations)
        const place = (id: string, x: number, y: number) => Object.assign(nodes.find(n => n.id === id) ?? {}, { x, y })
        place('A', 0, 50)
        place('B', -40, 250)
        place('C', 40, 250)
        return { nodes, links }
    }

    it('finds the balloon of one sibling opened across the other', () => {
        const { nodes, links } = crowded()

        expect(clashesOf(nodes, links).map(clash => clash.movers)).toContainEqual(['B', 'C'])
    })

    it('spreads the siblings apart until neither opened balloon reaches the other, keeping their order', () => {
        const { nodes, links } = crowded()

        expect(spreadVersions(nodes, links)).toBe(true)
        expect(clashesOf(nodes, links)).toEqual([])

        const [, b, c] = nodes
        expect(b?.x).toBeLessThan(c?.x ?? 0)
    })

    it('leaves them where they are once they are clear', () => {
        const { nodes, links } = crowded()
        spreadVersions(nodes, links)
        const spread = nodes.map(node => node.x)

        expect(spreadVersions(nodes, links)).toBe(false)
        expect(nodes.map(node => node.x)).toEqual(spread)
    })
})
