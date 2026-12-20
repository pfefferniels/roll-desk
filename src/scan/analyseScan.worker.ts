/// <reference lib="webworker" />
import { greenChannelOfCis } from './cis'
import type { GreenChannel } from './greenChannel'
import { greenChannelOfImageService } from './iiif'
import { greenChannelOfMrs } from './mrs'
import { greenChannelOfTiff } from './tiff'
import { analyseGreenChannel, CreateRollImageParser } from './rollImageParser'
import { trackPitchMmOf } from './trackGrid'
import type { ScanAnalysisReply, ScanAnalysisRequest } from './analyseScan'

declare const self: DedicatedWorkerGlobalScope

/** Where parser/build.sh puts the parser, served beside the desk as the facsimiles are. */
const parserUrl = new URL('/roll-image-parser/roll-image-parser.mjs', self.location.origin).href

const greenChannelOf = ({ source, system }: ScanAnalysisRequest): Promise<GreenChannel> => {
    switch (source.kind) {
        case 'tiff': return greenChannelOfTiff(source.file)
        case 'mrs': return greenChannelOfMrs(source.file, trackPitchMmOf(system))
        case 'cis': return greenChannelOfCis(source.file, source.orientation)
        case 'iiif': return greenChannelOfImageService(source.url)
    }
}

self.onmessage = async ({ data: request }: MessageEvent<ScanAnalysisRequest>) => {
    const reply = (message: ScanAnalysisReply) => self.postMessage(message)
    try {
        const { default: create } = await (import(/* @vite-ignore */ parserUrl) as Promise<{ default: CreateRollImageParser }>)
            .catch(() => { throw new Error('The scan parser is not there to load: it is built by parser/build.sh.') })
        const channel = await greenChannelOf(request)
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
