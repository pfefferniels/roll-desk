/**
 * Pillow's resizing of an eight-bit image along one axis, weight for
 * weight and rounding for rounding. rollscan2image prepares a scan for
 * roll-image-parser with it, and the desk prepares the same scan to the
 * same pixels.
 */

/** A resampling filter: how far it reaches to either side at a scale of one, and its weight there. */
export interface Filter {
    support: number
    weight: (distance: number) => number
}

/** Averages the pixels an output pixel covers; enlarging, takes the nearest. */
export const box: Filter = { support: 0.5, weight: x => x > -0.5 && x <= 0.5 ? 1 : 0 }

export const bilinear: Filter = { support: 1, weight: x => Math.abs(x) < 1 ? 1 - Math.abs(x) : 0 }

/** The input pixels each output pixel is weighed from, and their weights in fixed point. */
export interface Kernel {
    size: number
    /** The most pixels an output pixel takes. */
    taps: number
    first: Int32Array
    count: Int32Array
    weights: Int32Array
}

const PRECISION_BITS = 22

/**
 * The kernel that resizes the stretch `from`..`to` of `inSize` pixels
 * to `outSize`. Pillow takes the stretch as single-precision floats.
 */
export const kernelOf = (inSize: number, from: number, to: number, outSize: number, filter: Filter): Kernel => {
    const start = Math.fround(from)
    const scale = Math.fround(Math.fround(to) - start) / outSize
    const filterScale = Math.max(scale, 1)
    const support = filter.support * filterScale
    const taps = Math.ceil(support) * 2 + 1
    const kernel: Kernel = {
        size: outSize,
        taps,
        first: new Int32Array(outSize),
        count: new Int32Array(outSize),
        weights: new Int32Array(outSize * taps)
    }
    const raw = new Float64Array(taps)
    for (let i = 0; i < outSize; i++) {
        const centre = start + (i + 0.5) * scale
        const first = Math.max(0, Math.trunc(centre - support + 0.5))
        const count = Math.max(0, Math.min(inSize, Math.trunc(centre + support + 0.5)) - first)
        let sum = 0
        for (let x = 0; x < count; x++) {
            raw[x] = filter.weight((x + first - centre + 0.5) * (1 / filterScale))
            sum += raw[x]!
        }
        for (let x = 0; x < count; x++) {
            kernel.weights[i * taps + x] = Math.trunc(0.5 + (sum === 0 ? raw[x]! : raw[x]! / sum) * (1 << PRECISION_BITS))
        }
        kernel.first[i] = first
        kernel.count[i] = count
    }
    return kernel
}

const rounded = (sum: number) => Math.min(255, Math.max(0, sum >> PRECISION_BITS))

/** The rows of an image `cols` wide resized to as many as the kernel gives. */
export const resizeRows = (source: Uint8Array, cols: number, kernel: Kernel): Uint8Array => {
    const out = new Uint8Array(kernel.size * cols)
    for (let r = 0; r < kernel.size; r++) {
        const first = kernel.first[r]!
        const count = kernel.count[r]!
        for (let c = 0; c < cols; c++) {
            let sum = 1 << (PRECISION_BITS - 1)
            for (let k = 0; k < count; k++) {
                sum += source[(first + k) * cols + c]! * kernel.weights[r * kernel.taps + k]!
            }
            out[r * cols + c] = rounded(sum)
        }
    }
    return out
}

/** The columns of an image `cols` wide resized to as many as the kernel gives. */
export const resizeColumns = (source: Uint8Array, cols: number, kernel: Kernel): Uint8Array => {
    const rows = source.length / cols
    const out = new Uint8Array(rows * kernel.size)
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < kernel.size; c++) {
            const first = r * cols + kernel.first[c]!
            const count = kernel.count[c]!
            let sum = 1 << (PRECISION_BITS - 1)
            for (let k = 0; k < count; k++) {
                sum += source[first + k]! * kernel.weights[c * kernel.taps + k]!
            }
            out[r * kernel.size + c] = rounded(sum)
        }
    }
    return out
}

/** Rounds to the nearest whole number, a half to the even one, as numpy and Python do. */
export const rint = (value: number): number => {
    const up = Math.round(value)
    return up - value === 0.5 && up % 2 !== 0 ? up - 1 : up
}
