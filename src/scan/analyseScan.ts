import type { HoleAnalysis } from 'linked-rolls'
import type { AnalysisProgress } from './rollImageParser'

export type ScanSource =
    | { kind: 'tiff', file: Blob }
    | { kind: 'iiif', url: string }

export interface ScanAnalysisRequest {
    source: ScanSource
    /** The id of the tracker bar the roll was cut for. */
    system: string
    threshold?: number
    aspect?: number
    dpi?: number
}

export type ScanAnalysisReply =
    | { type: 'progress', progress: AnalysisProgress }
    | { type: 'done', analysis: HoleAnalysis, seconds: number }
    | { type: 'error', message: string }

export interface ScanAnalysis {
    /** What the parser found, as `readFromHoleAnalysis` reads it. */
    analysis: HoleAnalysis
    seconds: number
}

/**
 * Finds the holes in a scan of a roll, off the page's thread: the
 * parser holds a byte for every pixel of the scan, most of a gigabyte
 * for a long roll, and takes a minute or so on it.
 */
export const analyseScan = (
    request: ScanAnalysisRequest,
    onProgress?: (progress: AnalysisProgress) => void
): Promise<ScanAnalysis> => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./analyseScan.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: reply }: MessageEvent<ScanAnalysisReply>) => {
        if (reply.type === 'progress') {
            onProgress?.(reply.progress)
            return
        }
        worker.terminate()
        if (reply.type === 'done') resolve({ analysis: reply.analysis, seconds: reply.seconds })
        else reject(new Error(reply.message))
    }
    worker.onerror = event => {
        worker.terminate()
        reject(new Error(event.message || 'The analysis stopped.'))
    }
    worker.postMessage(request)
})
