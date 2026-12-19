/**
 * Rows of a scan's green channel, one byte a pixel, `cols` bytes a row.
 * The green channel is what roll-image-parser reads: the backlight
 * shows through the holes brightest there.
 */
export interface RowBand {
    /** The first row of the band. */
    row: number
    height: number
    data: Uint8Array
}

/**
 * A scan as the parser takes it: its size, and its rows handed over a
 * band at a time from the top, so that the whole image never has to be
 * held twice. A scan of a roll runs to some hundred thousand rows. The
 * bands are waited for where they are read from a file or fetched.
 */
export interface GreenChannel {
    rows: number
    cols: number
    bands: () => AsyncIterable<RowBand> | Iterable<RowBand>
}

/** The green byte of every pixel of RGB(A) or grey samples, packed `samples` to a pixel. */
export const greenOf = (samples: Uint8Array, samplesPerPixel: number, pixels: number, into: Uint8Array, at = 0) => {
    const green = samplesPerPixel >= 3 ? 1 : 0
    for (let i = 0; i < pixels; i++) {
        into[at + i] = samples[i * samplesPerPixel + green]!
    }
}
