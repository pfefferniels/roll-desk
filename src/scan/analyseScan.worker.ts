/// <reference lib="webworker" />
import { greenChannelOfImageService } from './iiif'
import { greenChannelOfTiff } from './tiff'
import { analyseGreenChannel, CreateRollImageParser } from './rollImageParser'
import type { ScanAnalysisReply, ScanAnalysisRequest } from './analyseScan'

declare const self: DedicatedWorkerGlobalScope

/** Where parser/build.sh puts the parser, served beside the desk as the facsimiles are. */
const parserUrl = new URL('/roll-image-parser/roll-image-parser.mjs', self.location.origin).href

self.onmessage = async ({ data: request }: MessageEvent<ScanAnalysisRequest>) => {
    const reply = (message: ScanAnalysisReply) => self.postMessage(message)
    try {
        const { default: create } = await (import(/* @vite-ignore */ parserUrl) as Promise<{ default: CreateRollImageParser }>)
            .catch(() => { throw new Error('The scan parser is not there to load: it is built by parser/build.sh.') })
        const channel = request.source.kind === 'tiff'
            ? await greenChannelOfTiff(request.source.file)
            : await greenChannelOfImageService(request.source.url)
        const started = performance.now()
        const analysis = await analyseGreenChannel(channel, create, {
            system: request.system,
            threshold: request.threshold,
            aspect: request.aspect,
            dpi: request.dpi,
            onProgress: progress => reply({ type: 'progress', progress })
        })
        reply({ type: 'done', analysis, seconds: (performance.now() - started) / 1000 })
    }
    catch (e) {
        reply({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    }
}
