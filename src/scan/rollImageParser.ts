import type { GreenChannel } from './greenChannel'

/**
 * roll-image-parser compiled to WebAssembly by parser/build.sh, with
 * parser/analyse.cpp as its way in. It is not bundled with the desk: it
 * is licensed apart from it and fetched from where the build put it.
 */
export interface RollImageParser {
    HEAPU8: Uint8Array
    UTF8ToString: (pointer: number) => string
    _rip_begin: (rows: number, cols: number) => number
    _rip_row: (row: number) => number
    _rip_analyse: (rollType: number, threshold: number, aspect: number) => number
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
    onProgress?: (progress: AnalysisProgress) => void
}

export type AnalysisProgress =
    | { stage: 'reading', rows: number, of: number }
    | { stage: 'analysing', step: string }

/**
 * The analysis tiff2holes would print for the scan: Stanford's ATON
 * text, as `readFromStanfordAton` reads it.
 */
export const analyseGreenChannel = async (
    channel: GreenChannel,
    create: CreateRollImageParser,
    { system, threshold = 249, aspect = 1.25, onProgress }: AnalysisOptions
): Promise<string> => {
    const rollType = ROLL_TYPES[system]
    if (rollType === undefined) throw new Error(`The parser reads no rolls cut for ${system}.`)

    const parser = await create({
        print: () => undefined,
        printErr: line => {
            const step = /^STEP \d+: (.*)$/.exec(line)
            if (step?.[1]) onProgress?.({ stage: 'analysing', step: step[1] })
        }
    })

    parser._rip_begin(channel.rows, channel.cols)
    try {
        for await (const band of channel.bands()) {
            for (let r = 0; r < band.height; r++) {
                // The heap is looked up afresh each row: it is replaced when memory grows.
                parser.HEAPU8.set(
                    band.data.subarray(r * channel.cols, (r + 1) * channel.cols),
                    parser._rip_row(band.row + r)
                )
            }
            onProgress?.({ stage: 'reading', rows: band.row + band.height, of: channel.rows })
        }
        return parser.UTF8ToString(parser._rip_analyse(rollType, threshold, aspect))
    }
    finally {
        parser._rip_end()
    }
}
