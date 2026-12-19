/**
 * How the copy view divides itself between the scan and the reading of
 * it. At one end the scan lies whole and alone, at the other only the
 * transcription is left.
 */
export interface FacsimileBlend {
    /** Opacity of the scan. */
    facsimile: number

    /** Opacity of the features drawn over it. */
    transcription: number

    /** How far the scan is cut into the lanes of the tracker bar. */
    layout: number

    /**
     * How far the holes are drawn as the punches that made them rather
     * than outlined. A drawn punch would cover the hole the scan shows,
     * so the punches come in only as the scan goes.
     */
    punches: number
}

/**
 * The position at which the scan lies cut into its lanes, at full
 * strength, under the whole transcription: the view the copy is read in.
 */
export const workingPosition = 0.5

const clamped = (position: number) => Math.min(1, Math.max(0, position))

/**
 * The first half cuts the scan into its lanes and brings the
 * transcription in over it, the second half fades the scan away from
 * under it, so that the working view lies in the middle of the range.
 */
export const blendAt = (position: number): FacsimileBlend => {
    const t = clamped(position)
    const facsimile = Math.min(1, 2 * (1 - t))

    return {
        facsimile,
        transcription: Math.min(1, 2 * t),
        layout: Math.min(1, 2 * t),
        punches: 1 - facsimile
    }
}

/**
 * Whether the transcription is there to be pointed at. Where it has
 * faded out the scan lies whole and uncut under it, so a click there
 * would answer to a picture that shows nothing of what it selects.
 */
export const transcriptionTakesPointer = (blend: FacsimileBlend) =>
    blend.transcription > 0
