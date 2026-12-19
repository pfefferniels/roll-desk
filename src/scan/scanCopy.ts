import { readFromHoleAnalysis, RollCopy, TrackerBar } from 'linked-rolls'
import { analyseScan, ScanSource } from './analyseScan'
import type { CisOrientation } from './cis'
import { AnalysisProgress, parsesRollsFor } from './rollImageParser'

/**
 * The scans the desk analyses itself, by the endings of their names:
 * an uncompressed TIFF, as Stanford's are, the two scans of the Berner
 * Fachhochschule's scanner, in transmitted and in reflected light, and
 * a scan of the rollscanners group's. All but the TIFF are first put
 * onto the parser's grid, as rollscan2image does it.
 */
const SCAN_KINDS = { tif: 'tiff', tiff: 'tiff', mrs: 'mrs', mrsc: 'mrs', cis: 'cis' } as const

type ScanKind = typeof SCAN_KINDS[keyof typeof SCAN_KINDS]

export const scanKindOf = (file: Pick<File, 'name'>): ScanKind | undefined => {
    const ending = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase()
    return ending !== undefined && ending in SCAN_KINDS ? SCAN_KINDS[ending as keyof typeof SCAN_KINDS] : undefined
}

export const isScanFile = (file: Pick<File, 'name'>): boolean => scanKindOf(file) !== undefined

/**
 * The scan among the files chosen. Of the two an MRS scanner writes it
 * is the .mrs: in transmitted light a hole is plainly a hole.
 */
export const scanFileOf = <F extends Pick<File, 'name'>>(files: readonly F[]): F | undefined =>
    files.find(file => isScanFile(file) && !/\.mrsc$/i.test(file.name)) ?? files.find(isScanFile)

/** A scan file as the analysis takes it; `orientation` says which way a CIS scan was made. */
export const scanSourceOf = (file: File, orientation: CisOrientation = {}): ScanSource => {
    const kind = scanKindOf(file) ?? 'tiff'
    return kind === 'cis' ? { kind, file, orientation } : { kind, file }
}

/** The resolution of a scan put onto the parser's grid; a TIFF or an image service is taken as Stanford's. */
const PREPARED_DPI = 300

/**
 * The image service a URL names, by its base: the URL as given, or as
 * copied from the address bar with its `info.json`.
 */
export const imageServiceOf = (url: string): string =>
    url.trim().replace(/\/info\.json$/, '').replace(/\/+$/, '')

/** What the analysis is doing, in a line, with how far it has got where that can be told. */
export const progressLabel = (progress: AnalysisProgress): string =>
    progress.stage === 'opening'
        ? 'Opening the scan'
        : progress.stage === 'reading'
            ? `Reading the scan: ${Math.floor(100 * progress.rows / Math.max(progress.of, 1))} %`
            : `Finding the holes: ${progress.step}`

/**
 * The copy a scan shows: its holes found by roll-image-parser in the
 * browser and read as on `system`. A scan from an image service is
 * kept as the copy's scan. Refuses a bar the parser knows no rolls for.
 */
export const readScan = async (
    source: ScanSource,
    system: TrackerBar,
    onProgress?: (progress: AnalysisProgress) => void,
    signal?: AbortSignal
): Promise<RollCopy> => {
    if (!parsesRollsFor(system.id)) {
        throw new Error(`The scan parser reads red and green Welte and Welte Licensee rolls, not rolls for ${system.id}.`)
    }
    const scanned: ScanSource = source.kind === 'iiif' ? { kind: 'iiif', url: imageServiceOf(source.url) } : source
    const prepared = scanned.kind === 'mrs' || scanned.kind === 'cis'
    const { analysis } = await analyseScan(
        { source: scanned, system: system.id, ...(prepared && { dpi: PREPARED_DPI }) }, onProgress, signal)
    return readFromHoleAnalysis(analysis, { system, ...(scanned.kind === 'iiif' && { scan: scanned.url }) })
}
