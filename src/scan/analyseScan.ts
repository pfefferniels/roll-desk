import type { HoleAnalysis } from 'linked-rolls'
import type { CisOrientation } from './cis'
import type { AnalysisProgress } from './rollImageParser'

export type ScanSource =
    | { kind: 'tiff', file: Blob }
    | { kind: 'mrs', file: Blob }
    | { kind: 'cis', file: Blob, orientation?: CisOrientation }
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
 * for a long roll, and takes a minute or so on it. Aborting `signal`
 * stops the work and rejects with an AbortError.
 */
export const analyseScan = (
    request: ScanAnalysisRequest,
    onProgress?: (progress: AnalysisProgress) => void,
    signal?: AbortSignal
): Promise<ScanAnalysis> => new Promise((resolve, reject) => {
    if (signal?.aborted) {
        reject(new DOMException('The analysis was stopped.', 'AbortError'))
        return
    }
    const worker = new Worker(new URL('./analyseScan.worker.ts', import.meta.url), { type: 'module' })
    const stop = () => {
        worker.terminate()
        reject(new DOMException('The analysis was stopped.', 'AbortError'))
    }
    signal?.addEventListener('abort', stop, { once: true })
    const finish = () => {
        signal?.removeEventListener('abort', stop)
        worker.terminate()
    }
    worker.onmessage = ({ data: reply }: MessageEvent<ScanAnalysisReply>) => {
        if (reply.type === 'progress') {
            onProgress?.(reply.progress)
            return
        }
        finish()
        if (reply.type === 'done') resolve({ analysis: reply.analysis, seconds: reply.seconds })
        else reject(new Error(reply.message))
    }
    worker.onerror = event => {
        finish()
        reject(new Error(event.message || 'The analysis stopped.'))
    }
    worker.postMessage(request)
})
