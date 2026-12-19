import type { ScanRegion } from '../facsimile/RollGrid'

/** How a part of the scan is looked at: turned, enlarged, lightened, sharpened. */
export interface ScanView {
    /** Quarter turns clockwise, 0 to 3. */
    turns: number
    zoom: number
    /** In percent: 100 leaves the scan as it is. */
    brightness: number
    contrast: number
}

/**
 * As the desk shows the roll: along it to the right, the bass edge at
 * the bottom. The scan is stored on its side, so that is a quarter turn
 * to the left.
 */
export const asOnTheDesk: ScanView = { turns: 3, zoom: 1, brightness: 100, contrast: 100 }

export const zooms = [1, 1.5, 2, 3, 4, 6, 8]
export const leastZoom = 1
export const mostZoom = 8

/** The next zoom in or out, staying where it is at either end. */
export const zoomed = (zoom: number, step: 1 | -1) => {
    const at = zooms.findIndex(level => level >= zoom)
    const index = (at === -1 ? zooms.length - 1 : at) + step
    return zooms[Math.min(zooms.length - 1, Math.max(0, index))] ?? zoom
}

export const turnedBy = (turns: number, by: number) => (((turns + by) % 4) + 4) % 4

/** The width and height a region shows once turned. */
export const turned = ({ width, height }: Pick<ScanRegion, 'width' | 'height'>, turns: number) =>
    turns % 2 === 0 ? { width, height } : { width: height, height: width }

/** Screen pixels per scan pixel at which a region, turned, fits into a box. */
export const fittingScale = (
    shown: { width: number, height: number },
    box: { width: number, height: number }
) => Math.min(box.width / Math.max(1, shown.width), box.height / Math.max(1, shown.height))

export const filterOf = ({ brightness, contrast }: ScanView) =>
    brightness === 100 && contrast === 100 ? undefined : `brightness(${brightness}%) contrast(${contrast}%)`

export const isAsOnTheDesk = (view: ScanView) =>
    view.turns === asOnTheDesk.turns && view.zoom === asOnTheDesk.zoom &&
    view.brightness === asOnTheDesk.brightness && view.contrast === asOnTheDesk.contrast
