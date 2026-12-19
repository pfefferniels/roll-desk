import type { AnalysedBox, HoleAnalysis } from 'linked-rolls'
import type { GreenChannel } from './greenChannel'

/**
 * roll-image-parser compiled to WebAssembly by parser/build.sh, with the
 * parser's wasm/rip.cpp as its way in. It is not bundled with the desk:
 * it is licensed apart from it and fetched from where the build put it.
 */
export interface RollImageParser {
    HEAPU8: Uint8Array
    UTF8ToString: (pointer: number) => string
    /** Where to write each row's green values, or 0 if the image cannot be had. */
    _rip_begin: (rows: number, cols: number, threshold: number) => number
    /** 1 once the row written is taken, 0 if not. */
    _rip_load_row: (row: number) => number
    /** The analysis as JSON, or 0 if it failed. */
    _rip_analyse: (rollType: number, aspect: number, dpi: number) => number
    /** The holes the rows loaded since the last call complete, as JSON. */
    _rip_take_holes: () => number
    _rip_error: () => number
    _rip_end: () => void
}

export type CreateRollImageParser = (module?: {
    printErr?: (line: string) => void
    print?: (line: string) => void
    locateFile?: (path: string, prefix: string) => string
}) => Promise<RollImageParser>

/** The roll types the parser knows, by the id of the bar that reads them. */
const ROLL_TYPES: Record<string, number> = {
    'welte-t100': 0,
    'welte-green': 1,
    'welte-licensee': 2,
}

export const parsesRollsFor = (systemId: string): boolean => systemId in ROLL_TYPES

export interface AnalysisOptions {
    /** The id of the tracker bar the roll was cut for. */
    system: string
    /** The green value from which a pixel counts as light through a hole, as tiff2holes's -t. */
    threshold?: number
    /** The widest a hole may be against its length before it is torn paper, as tiff2holes's --aspect. */
    aspect?: number
    /** The resolution of the scan along the roll, as tiff2holes's --dpi; Stanford's scanner gives 300.25. */
    dpi?: number
    onProgress?: (progress: AnalysisProgress) => void
}

export type AnalysisProgress =
    /**
     * The scan is being found and opened, and nothing is read of it yet:
     * the parser loads, and an image service is asked what it offers.
     */
    | { stage: 'opening' }
    /**
     * How many rows of how many are read, how wide they are, and the holes
     * those read since the last report complete: a first sight of them,
     * which the analysis that follows decides on.
     */
    | { stage: 'reading', rows: number, of: number, cols: number, holes: AnalysedBox[] }
    | { stage: 'analysing', step: string }

/**
 * The analysis of the scan: what `tiff2holes --json` prints for the
 * same pixels.
 */
export const analyseGreenChannel = async (
    channel: GreenChannel,
    create: CreateRollImageParser,
    { system, threshold = 249, aspect = 1.25, dpi = 300.25, onProgress }: AnalysisOptions
): Promise<HoleAnalysis> => {
    const rollType = ROLL_TYPES[system]
    if (rollType === undefined) throw new Error(`The parser reads no rolls cut for ${system}.`)

    const parser = await create({
        print: () => undefined,
        printErr: line => {
            const step = /^STEP \d+: (.*)$/.exec(line)
            if (step?.[1]) onProgress?.({ stage: 'analysing', step: step[1] })
        }
    })
    const failed = (): never => { throw new Error(parser.UTF8ToString(parser._rip_error())) }

    try {
        const row = parser._rip_begin(channel.rows, channel.cols, threshold) || failed()
        for await (const band of channel.bands()) {
            for (let r = 0; r < band.height; r++) {
                // The heap is looked up afresh each row: it is replaced when memory grows.
                parser.HEAPU8.set(band.data.subarray(r * channel.cols, (r + 1) * channel.cols), row)
                if (!parser._rip_load_row(band.row + r)) failed()
            }
            const holes = JSON.parse(parser.UTF8ToString(parser._rip_take_holes())) as AnalysedBox[]
            onProgress?.({ stage: 'reading', rows: band.row + band.height, of: channel.rows, cols: channel.cols, holes })
        }
        return JSON.parse(parser.UTF8ToString(parser._rip_analyse(rollType, aspect, dpi) || failed())) as HoleAnalysis
    }
    finally {
        parser._rip_end()
    }
}
