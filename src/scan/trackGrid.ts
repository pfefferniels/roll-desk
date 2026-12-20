import { rint } from './resample'

/**
 * The tracker grid of a roll, measured off its own holes as
 * rollscan2image's mrs2roll.py does: a scan that states no resolution
 * across the roll has no other ruler. What is measured on is a
 * histogram of how often a hole's centre falls in each column.
 */

/** Holes below which a column of the histogram is dust, not a track. */
const MIN_CELL_MASS = 200
/** Empty tracks that may interrupt the compass a roll plays. */
const MAX_UNUSED_RUN = 6
/** Passes of fit, reassign indices, fit again. */
const GRID_REFINEMENTS = 3

/**
 * The spacing of the tracks in mm, by the id of the tracker bar: what
 * a scan is measured by that names no roll type. The red Welte's is the
 * MRS scanner's own, a hundred tracks from 6.5 mm to 322 mm; the others
 * lie nine to the inch.
 */
const TRACK_PITCH_MM: Record<string, number> = {
    'welte-t100': (322 - 6.5) / 99,
    'welte-green': 25.4 / 9,
    'welte-licensee': 25.4 / 9
}

export const trackPitchMmOf = (system: string): number | undefined => TRACK_PITCH_MM[system]

/** The columns the paper lies on. */
export interface PaperBand {
    left: number
    right: number
}

/**
 * The pitch at which the hole centres line up best, with the column of
 * a grid line. Every hole counts, not a handful of peaks, and which
 * tracks the roll uses need not be known.
 */
export const combFit = (hist: Float64Array, [from, to]: readonly [number, number]): { pitch: number, phase: number } => {
    const columns: number[] = []
    const weights: number[] = []
    let total = 0
    hist.forEach((weight, column) => {
        if (weight <= 0) return
        columns.push(column)
        weights.push(weight)
        total += weight
    })
    if (total < 1000) throw new Error('The scan shows too few holes to measure its tracker grid by.')

    const sumAt = (period: number): [re: number, im: number] => {
        let re = 0
        let im = 0
        for (let i = 0; i < columns.length; i++) {
            const angle = 2 * Math.PI * columns[i]! / period
            re += weights[i]! * Math.cos(angle)
            im += weights[i]! * Math.sin(angle)
        }
        return [re, im]
    }
    // The periods numpy's arange gives from `start` up to `stop`.
    const best = (start: number, stop: number, step: number): number => {
        const delta = (start + step) - start
        let pitch = start
        let highest = -1
        for (let i = 0, count = Math.ceil((stop - start) / step); i < count; i++) {
            const period = start + i * delta
            const coherence = Math.hypot(...sumAt(period))
            if (coherence > highest) [pitch, highest] = [period, coherence]
        }
        return pitch
    }

    const coarse = best(from, to, 0.002)
    const pitch = best(coarse - 0.02, coarse + 0.02, 0.00005)
    const [re, im] = sumAt(pitch)
    const phase = -Math.atan2(im, re) / (2 * Math.PI) * pitch % pitch
    return { pitch, phase: phase < 0 ? phase + pitch : phase }
}

/** The holes in track cell `k`, or 0 where the cell falls outside the sensor or holds dust only. */
const cellMass = (hist: Float64Array, pitch: number, phase: number, k: number): number => {
    const centre = phase + pitch * k
    const lo = Math.trunc(centre - pitch / 2)
    const hi = Math.trunc(centre + pitch / 2) + 1
    if (lo < 0 || hi > hist.length) return 0
    let total = 0
    for (let column = lo; column < hi; column++) total += hist[column]!
    return total >= MIN_CELL_MASS ? total : 0
}

/**
 * The columns of the longest unbroken run of tracks the roll plays. A
 * roll pins the grid down only where it uses it, and a straight comb
 * over the whole paper reads low, the camera bending the columns
 * inwards at both edges.
 */
const playedCompass = (hist: Float64Array, pitch: number, phase: number): [number, number] => {
    const cells: number[] = []
    for (let k = -4; k < Math.trunc(hist.length / pitch) + 4; k++) {
        if (cellMass(hist, pitch, phase, k)) cells.push(k)
    }
    if (cells.length < 4) return [0, hist.length]

    let best: number[] = []
    let heaviest = -1
    let run: number[] = []
    const close = () => {
        const mass = run.reduce((sum, k) => sum + cellMass(hist, pitch, phase, k), 0)
        if (mass > heaviest) [best, heaviest] = [run, mass]
    }
    for (const k of cells) {
        if (run.length > 0 && k - run[run.length - 1]! > MAX_UNUSED_RUN + 1) {
            close()
            run = []
        }
        run.push(k)
    }
    close()
    const lo = Math.trunc(phase + pitch * (best[0]! - 0.5))
    const hi = Math.trunc(phase + pitch * (best[best.length - 1]! + 0.5)) + 1
    return [Math.max(0, lo), Math.min(hist.length, hi)]
}

/** The pitch of the tracker grid in columns, measured over the compass the roll plays. */
export const trackPitchOf = (hist: Float64Array, search: readonly [number, number]): number => {
    const whole = combFit(hist, search)
    const [lo, hi] = playedCompass(hist, whole.pitch, whole.phase)
    const trimmed = new Float64Array(hist.length)
    trimmed.set(hist.subarray(lo, hi), lo)
    return combFit(trimmed, search).pitch
}

/** The histogram's peaks, one to a tracker column: where its centre is, and how many holes it holds. */
const holeColumns = (hist: Float64Array, gap = 3): { centre: number, mass: number }[] => {
    const peaks: { centre: number, mass: number }[] = []
    let weighted = 0
    let mass = 0
    let last = -Infinity
    const close = () => {
        if (mass >= MIN_CELL_MASS) peaks.push({ centre: weighted / mass, mass })
        weighted = mass = 0
    }
    hist.forEach((weight, column) => {
        if (weight === 0) return
        if (column - last > gap) close()
        weighted += column * weight
        mass += weight
        last = column
    })
    close()
    return peaks
}

/** Solves three equations in three unknowns, or gives nothing where they do not determine them. */
export const solve3 = (matrix: number[][], vector: number[]): [number, number, number] | undefined => {
    const m = matrix.map((row, i) => [...row, vector[i]!])
    for (let column = 0; column < 3; column++) {
        let pivot = column
        for (let row = column + 1; row < 3; row++) {
            if (Math.abs(m[row]![column]!) > Math.abs(m[pivot]![column]!)) pivot = row
        }
        if (m[pivot]![column] === 0) return undefined;
        [m[column], m[pivot]] = [m[pivot]!, m[column]!]
        for (let row = 0; row < 3; row++) {
            if (row === column) continue
            const factor = m[row]![column]! / m[column]![column]!
            for (let k = column; k < 4; k++) m[row]![k]! -= factor * m[column]![k]!
        }
    }
    return [m[0]![3]! / m[0]![0]!, m[1]![3]! / m[1]![1]!, m[2]![3]! / m[2]![2]!]
}

/** The weighted least-squares fit of `base + slope x + cubic x³`, x = index − origin. */
const cubicGrid = (
    index: number[],
    peaks: { centre: number, mass: number }[],
    origin: number
): [base: number, slope: number, cubic: number] | undefined => {
    // Fitted on x scaled to ±1, where the three terms are of a size.
    const reach = Math.max(...index.map(i => Math.abs(i - origin))) || 1
    const normal = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    const moment = [0, 0, 0]
    peaks.forEach(({ centre, mass }, i) => {
        const x = (index[i]! - origin) / reach
        const terms = [1, x, x ** 3]
        for (let a = 0; a < 3; a++) {
            moment[a]! += mass * terms[a]! * centre
            for (let b = 0; b < 3; b++) normal[a]![b]! += mass * terms[a]! * terms[b]!
        }
    })
    const fit = solve3(normal, moment)
    return fit && [fit[0], fit[1] / reach, fit[2] / reach ** 3]
}

/** The track index of each column centre, read off the fitted grid; nothing for a grid that doubles back. */
const trackIndices = (
    peaks: { centre: number }[],
    [base, slope, cubic]: readonly [number, number, number],
    origin: number,
    [first, last]: readonly [number, number]
): number[] | undefined => {
    const count = 8000
    const step = (last - first + 6) / (count - 1)
    const index = Array.from({ length: count }, (_, i) => i * step + (first - 3))
    const model = index.map(i => base + slope * (i - origin) + cubic * (i - origin) ** 3)
    if (model.some((value, i) => i > 0 && value <= model[i - 1]!)) return undefined
    return peaks.map(({ centre }) => {
        if (centre <= model[0]!) return rint(index[0]!)
        if (centre >= model[count - 1]!) return rint(index[count - 1]!)
        let lo = 0
        let hi = count - 1
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1
            if (model[mid]! <= centre) lo = mid
            else hi = mid
        }
        return rint((index[hi]! - index[lo]!) / (model[hi]! - model[lo]!) * (centre - model[lo]!) + index[lo]!)
    })
}

/**
 * The cubic distortion of the axis across the roll, odd about the
 * middle of the sensor: a track that belongs `p` columns from `centre`
 * is imaged at `p + k3 p³`.
 */
export interface Barrel {
    centre: number
    k3: number
    /** The track pitch at the centre, in columns. */
    pitch: number
}

/** Where the camera puts what belongs at `column`. */
export const imageOf = (barrel: Barrel, column: number): number => {
    const offset = column - barrel.centre
    return barrel.centre + offset + barrel.k3 * offset ** 3
}

/**
 * The cubic the tracker columns lie on. roll-image-parser takes the
 * grid for straight; this camera images the tracks about half a pitch
 * in from where a straight grid puts them at either paper edge, enough
 * to read an expression track as its neighbour.
 *
 * A roll is its own and only ruler, so nothing is measured unless it
 * punches near both paper edges: one that keeps to the middle cannot
 * measure the ends, and a cubic drawn out from the middle would do harm.
 */
export const measureBarrel = (hist: Float64Array, band: PaperBand, pitch: number): Barrel | undefined => {
    const peaks = holeColumns(hist)
    const reach = (band.right - band.left) / 4
    if (peaks.length < 8
        || peaks[0]!.centre > band.left + reach
        || peaks[peaks.length - 1]!.centre < band.right - reach) return undefined

    let index = [0]
    for (let i = 1; i < peaks.length; i++) {
        index.push(index[i - 1]! + rint((peaks[i]!.centre - peaks[i - 1]!.centre) / pitch))
    }
    const mass = peaks.reduce((sum, peak) => sum + peak.mass, 0)
    const origin = peaks.reduce((sum, peak, i) => sum + peak.mass * index[i]!, 0) / mass
    for (let pass = 0; pass < GRID_REFINEMENTS; pass++) {
        const grid = cubicGrid(index, peaks, origin)
        const refined = grid && trackIndices(peaks, grid, origin, [Math.min(...index), Math.max(...index)])
        if (!refined) return undefined
        index = refined
    }
    const grid = cubicGrid(index, peaks, origin)
    if (!grid) return undefined
    const [base, slope, cubic] = grid
    return { centre: base, k3: cubic / slope ** 3, pitch: slope }
}
