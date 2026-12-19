import { readFromHoleAnalysis, RollCopy, TrackerBar } from 'linked-rolls'
import { analyseScan, ScanSource } from './analyseScan'
import { AnalysisProgress, parsesRollsFor } from './rollImageParser'

/** Whether a file is a scan the desk analyses itself: an uncompressed TIFF, as Stanford's are. */
export const isScanFile = (file: Pick<File, 'name'>): boolean => /\.tiff?$/i.test(file.name)

/**
 * The image service a URL names, by its base: the URL as given, or as
 * copied from the address bar with its `info.json`.
 */
export const imageServiceOf = (url: string): string =>
    url.trim().replace(/\/info\.json$/, '').replace(/\/+$/, '')

/** What the analysis is doing, in a line, with how far it has got where that can be told. */
export const progressLabel = (progress: AnalysisProgress): string =>
    progress.stage === 'reading'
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
    const { analysis } = await analyseScan({ source: scanned, system: system.id }, onProgress, signal)
    return readFromHoleAnalysis(analysis, { system, ...(scanned.kind === 'iiif' && { scan: scanned.url }) })
}
