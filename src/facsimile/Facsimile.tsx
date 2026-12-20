import { RollCopy } from "linked-rolls"
import { useEffect, useRef, useState } from "react"
import useIsVisible from "./useIsVisible"
import { tilePlacement, TilePlacement } from "./scanPlacement"
import { ScanLayout } from "./scanStrips"
import { fetchImageService, ImageService, levelsFor, overviewFactorOf, scaleFactorFor, Tile, tilesOf } from "./IIIF"

interface FacsimileTileProps {
    tile: Tile
    placement: TilePlacement
    /** Whether the tile is fetched without waiting to come into view, as the overview is. */
    eager?: boolean
}

/** How far beyond the view a tile is fetched ahead: half a screen along the roll to either side. */
const fetchAhead = '0px 50% 0px 50%'

/**
 * Fetched once it comes near the view, and kept from then on, so that
 * panning back does not have to wait for it again.
 */
const FacsimileTile = ({ tile, placement, eager }: FacsimileTileProps) => {
    const ref = useRef<SVGRectElement>(null)
    const visible = useIsVisible(ref, fetchAhead)
    const [wanted, setWanted] = useState(false)
    if (visible && !wanted) setWanted(true)

    return (
        <>
            <rect ref={ref} {...placement.box} fill='none' pointerEvents='none' />
            {(wanted || eager) && (
                <image
                    href={tile.url}
                    width={tile.tileWidth}
                    height={tile.tileHeight}
                    transform={placement.transform}
                    preserveAspectRatio='none'
                />
            )}
        </>
    )
}

/** One request a scan, shared by all that show it; one that failed is made again. */
const services = new Map<string, Promise<ImageService>>()

const serviceOf = (scan: string): Promise<ImageService> => {
    const known = services.get(scan)
    if (known) return known
    const asked = fetchImageService(scan)
    asked.catch(() => services.delete(scan))
    services.set(scan, asked)
    return asked
}

/**
 * What the scan's image service says of itself, fetched once the scan
 * is wanted. Nothing while it is not known, or where it cannot be had.
 */
export const useImageService = (scan: string | undefined, wanted: boolean) => {
    const [loaded, setLoaded] = useState<{ scan: string, service: ImageService }>()

    useEffect(() => {
        if (!scan || !wanted) return

        let stale = false
        serviceOf(scan)
            .then(service => { if (!stale) setLoaded({ scan, service }) })
            .catch((error: unknown) => console.warn(`no image service behind ${scan}:`, error))
        return () => { stale = true }
    }, [scan, wanted])

    // A service fetched for the scan of another copy is not this one's.
    return loaded && loaded.scan === scan ? loaded.service : undefined
}

interface FacsimileProps {
    copy: RollCopy
    /** The scan's image service, once it is known. */
    service?: ImageService
    /** How the scan lies, see `scanLayoutOf`. */
    layout?: ScanLayout
    opacity: number
}

/**
 * The scan of a copy, laid under its features: one strip per block of
 * the tracker bar, so that the gaps the drawing leaves between the
 * blocks are not filled with paper that is not there.
 *
 * The strips only part as far as the layout asks. Until then they lie
 * on top of one another, each drawing its share of the whole scan.
 *
 * The scan is drawn coarse first and sharpens: see `levelsFor`.
 */
export const Facsimile = ({ copy, service, layout, opacity }: FacsimileProps) => {
    if (!service || !layout || opacity === 0) return null

    const levels = levelsFor(service, scaleFactorFor(service, layout.perRow))
    const overview = overviewFactorOf(service)

    return (
        <g className='facsimile' opacity={opacity}>
            {layout.strips.map(({ area, source, placement, clip }) => {
                const clipId = `facsimile-${copy.id}-${area.role}`
                return (
                    <g key={area.role}>
                        <clipPath id={clipId}>
                            <rect {...clip} />
                        </clipPath>
                        <g clipPath={`url(#${clipId})`}>
                            {/* Coarsest first, so that each finer level covers the one under it as it comes. */}
                            {levels.map(scaleFactor => (
                                <g key={scaleFactor}>
                                    {tilesOf(service, scaleFactor, source).map(tile => (
                                        <FacsimileTile
                                            key={tile.url}
                                            tile={tile}
                                            placement={tilePlacement(placement, tile, scaleFactor)}
                                            eager={scaleFactor === overview}
                                        />
                                    ))}
                                </g>
                            ))}
                        </g>
                    </g>
                )
            })}
        </g>
    )
}
