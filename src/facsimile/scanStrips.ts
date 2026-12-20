import { columnsOf, Millimeters, Pixels, px, RollCopy, subtract, toAxis, TrackArea } from "linked-rolls"
import { Svg, svg, svgPerScanPixel, SvgPerScanPixel } from "../canvas/units"
import type { Box, RollGeometry, Stretch } from "../canvas/rollGeometry"
import { drawableCalibrationOf } from "./scanCalibration"
import { onPaper } from "./scanResolution"
import {
    bandOfColumns,
    betweenBoxes,
    betweenColumns,
    betweenPlacements,
    scanBox,
    scanInBand,
    ScanColumns,
    ScanPlacement,
    wholeScan
} from "./scanPlacement"
import type { ImageService } from "./IIIF"

/** One block of the tracker bar's share of a scan. */
export interface ScanStrip {
    area: TrackArea

    /** The columns of the scan the block is drawn with: those it reads, and at either edge of the bar the margin's lanes. */
    columns: ScanColumns

    /** The columns its tiles are taken from: at either edge the paper outside the bar as well. */
    source: ScanColumns

    /** Where the strip lies once wholly cut into the lanes. */
    inLanes: ScanPlacement

    /** Where it lies as far into the lanes as it is cut. */
    placement: ScanPlacement

    /**
     * What of it is shown: its own columns, and no more, wherever it lies,
     * so that the strips never cover one another. Lying whole, the strips
     * at either edge show the paper outside the bar as well.
     */
    clip: Box
}

/** How a copy's scan is laid on the drawing. */
export interface ScanLayout {
    /** Drawing units per scan pixel along the roll. */
    perRow: SvgPerScanPixel

    strips: ScanStrip[]
}

type Drawing = Pick<RollGeometry, 'areas' | 'bandOf' | 'drawnTracks' | 'height'> & {
    translateX: (x: Millimeters) => Svg
    rollLength: Millimeters
}

/** Screen x of a scan row, through whatever alignment the copy was given. */
const rowToXOf = (copy: RollCopy, translateX: (x: Millimeters) => Svg) => {
    const onAxis = toAxis(copy.measurements.alignment)
    return (row: Pixels) => translateX(onAxis(onPaper(row, copy)))
}

/**
 * The scan of a copy, one strip per block of the bar, `layout` of the
 * way from lying whole (see `wholeScan`) to being cut into the lanes, or
 * nothing where the copy's calibration cannot be drawn.
 */
export const scanLayoutOf = (
    copy: RollCopy,
    service: Pick<ImageService, 'width' | 'height'>,
    drawing: Drawing,
    layout: number
): ScanLayout | undefined => {
    const calibration = drawableCalibrationOf(copy)
    if (!calibration) return undefined

    const rowToX = rowToXOf(copy, drawing.translateX)
    const alongRoll = {
        x0: rowToX(px(0)),
        perRow: svgPerScanPixel(subtract(rowToX(px(1)), rowToX(px(0))))
    }
    const rollWidth = drawing.translateX(drawing.rollLength)

    const scan = { rows: service.height, columns: service.width }
    const whole = wholeScan(alongRoll, scan, drawing.height)
    const wholeBox = scanBox(whole, scan)
    const last = drawing.areas.length - 1

    const strips = drawing.areas.map((area, index): ScanStrip => {
        // At either edge of the bar the strip takes the lanes of margin with it, where the paper runs on.
        const drawn = drawing.drawnTracks(area)
        const columns = columnsOf(drawn.from, drawn.to, calibration)
        const band = drawing.bandOf(drawn)
        const inLanes = scanInBand(alongRoll, columns, band)
        const placement = betweenPlacements(whole, inLanes, layout)
        const source = {
            from: index === 0 ? px(0) : columns.from,
            to: index === last ? scan.columns : columns.to
        }
        const along = betweenBoxes(wholeBox, { x: svg(0), width: rollWidth, ...band }, layout)

        return {
            area,
            columns,
            source,
            inLanes,
            placement,
            clip: { ...along, ...bandOfColumns(placement, betweenColumns(source, columns, layout)) }
        }
    })

    return { perRow: alongRoll.perRow, strips }
}

/**
 * How the lanes of a strip's block are to be moved for what is drawn in
 * them to lie over the scan as it is laid: from where the lanes draw a
 * column of the scan to where the strip shows it. Along the roll the two
 * agree already.
 */
export const stretchOf = ({ inLanes, placement }: Pick<ScanStrip, 'inLanes' | 'placement'>): Stretch => {
    const factor = placement.perColumn / inLanes.perColumn
    return { factor, offset: svg(placement.y0 - factor * inLanes.y0) }
}
