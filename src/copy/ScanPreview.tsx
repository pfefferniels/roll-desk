import { Box, IconButton, Slider, Stack, Tooltip } from "@mui/material"
import { Brightness6, Contrast, RestartAlt, RotateLeft, RotateRight, ZoomIn, ZoomOut } from "@mui/icons-material"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { svgPerScanPixel } from "../canvas/units"
import { useImageService } from "../facsimile/Facsimile"
import { ImageService, scaleFactorFor, tilesWithin } from "../facsimile/IIIF"
import type { ScanRegion } from "../facsimile/RollGrid"
import {
    ScanView, asOnTheDesk, filterOf, fittingScale, isAsOnTheDesk, turned, turnedBy, zoomed, leastZoom, mostZoom
} from "./scanView"

/** The tallest and shortest the preview grows before it zooms. */
const tallest = 320
const shortest = 96

/** Kept from one preview to the next: stamps on one copy want much the same light. */
let remembered: ScanView = asOnTheDesk

const useWidthOf = (element: React.RefObject<HTMLElement | null>) => {
    const [width, setWidth] = useState(0)
    useLayoutEffect(() => {
        const current = element.current
        if (!current) return
        const measure = () => setWidth(current.clientWidth)
        measure()
        const sizes = new ResizeObserver(measure)
        sizes.observe(current)
        return () => sizes.disconnect()
    }, [element])
    return width
}

interface ScanPreviewProps {
    scan: string
    region: ScanRegion
}

/**
 * A part of the scan, to be read rather than glanced at: it turns,
 * zooms (double click, or the buttons; drag to move about) and takes
 * more light or contrast where a stamp or a pencilled note has faded.
 */
export const ScanPreview = ({ scan, region }: ScanPreviewProps) => {
    const service = useImageService(scan, true)
    const [view, setView] = useState<ScanView>(remembered)
    const viewport = useRef<HTMLDivElement>(null)
    const width = useWidthOf(viewport)

    // Where to look once a zoom has been drawn, as a share of the whole.
    const centre = useRef<{ x: number, y: number }>(undefined)
    const drag = useRef<{ x: number, y: number, left: number, top: number }>(undefined)

    const change = (more: Partial<ScanView>) => setView(current => ({ ...current, ...more }))
    useEffect(() => { remembered = { ...view, zoom: 1 } }, [view])

    const shown = turned(region, view.turns)
    const fit = fittingScale(shown, { width: Math.max(1, width), height: tallest })
    const height = Math.max(shortest, Math.min(tallest, shown.height * fit))
    const scale = fit * view.zoom
    const content = { width: shown.width * scale, height: shown.height * scale }

    const zoomTo = (zoom: number, at?: { x: number, y: number }) => {
        const element = viewport.current
        if (element) {
            const box = element.getBoundingClientRect()
            const x = at ? at.x - box.left : element.clientWidth / 2
            const y = at ? at.y - box.top : element.clientHeight / 2
            centre.current = {
                x: (element.scrollLeft + x) / element.scrollWidth,
                y: (element.scrollTop + y) / element.scrollHeight
            }
        }
        change({ zoom })
    }

    useLayoutEffect(() => {
        const element = viewport.current
        const at = centre.current
        if (!element || !at) return
        element.scrollLeft = at.x * element.scrollWidth - element.clientWidth / 2
        element.scrollTop = at.y * element.scrollHeight - element.clientHeight / 2
        centre.current = undefined
    }, [view.zoom])

    const movable = content.width > width + 1 || content.height > height + 1

    const press = (event: React.PointerEvent<HTMLDivElement>) => {
        const element = viewport.current
        if (!element || !movable || event.button !== 0) return
        element.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop }
    }
    const move = (event: React.PointerEvent<HTMLDivElement>) => {
        const element = viewport.current
        const from = drag.current
        if (!element || !from) return
        element.scrollLeft = from.left - (event.clientX - from.x)
        element.scrollTop = from.top - (event.clientY - from.y)
    }
    const release = () => { drag.current = undefined }

    return (
        <Stack spacing={0.5}>
            <Box
                ref={viewport}
                role='img'
                aria-label='The area on the scan'
                onPointerDown={press}
                onPointerMove={move}
                onPointerUp={release}
                onPointerCancel={release}
                onDoubleClick={event => zoomTo(
                    view.zoom === mostZoom ? leastZoom : zoomed(view.zoom, 1),
                    { x: event.clientX, y: event.clientY }
                )}
                sx={{
                    height,
                    overflow: 'auto',
                    bgcolor: 'grey.900',
                    borderRadius: 1,
                    cursor: movable ? 'grab' : 'zoom-in',
                    '&:active': movable ? { cursor: 'grabbing' } : undefined,
                    userSelect: 'none',
                    touchAction: 'none'
                }}
            >
                <Box sx={{
                    position: 'relative',
                    width: Math.max(width, content.width),
                    height: Math.max(height, content.height)
                }}>
                    {service && width > 0 && (
                        <Turned region={region} view={view} scale={scale}>
                            {/* The coarse tiles stay underneath while the sharper ones load. */}
                            {[...new Set([factorAt(service, fit), factorAt(service, scale)])]
                                .sort((a, b) => b - a)
                                .map(factor => (
                                    <Tiles key={factor} service={service} factor={factor} region={region} scale={scale} />
                                ))}
                        </Turned>
                    )}
                </Box>
            </Box>

            <Stack direction='row' alignItems='center' spacing={0.5}>
                <Tooltip title='Turn left'>
                    <IconButton size='small' onClick={() => change({ turns: turnedBy(view.turns, -1) })}>
                        <RotateLeft fontSize='small' />
                    </IconButton>
                </Tooltip>
                <Tooltip title='Turn right'>
                    <IconButton size='small' onClick={() => change({ turns: turnedBy(view.turns, 1) })}>
                        <RotateRight fontSize='small' />
                    </IconButton>
                </Tooltip>
                <Tooltip title='Zoom out'>
                    <span>
                        <IconButton size='small' aria-label='Zoom out' disabled={view.zoom === leastZoom} onClick={() => zoomTo(zoomed(view.zoom, -1))}>
                            <ZoomOut fontSize='small' />
                        </IconButton>
                    </span>
                </Tooltip>
                <Tooltip title='Zoom in'>
                    <span>
                        <IconButton size='small' aria-label='Zoom in' disabled={view.zoom === mostZoom} onClick={() => zoomTo(zoomed(view.zoom, 1))}>
                            <ZoomIn fontSize='small' />
                        </IconButton>
                    </span>
                </Tooltip>
                <Adjustment
                    label='Brightness'
                    icon={<Brightness6 fontSize='small' />}
                    value={view.brightness}
                    max={300}
                    onChange={brightness => change({ brightness })}
                />
                <Adjustment
                    label='Contrast'
                    icon={<Contrast fontSize='small' />}
                    value={view.contrast}
                    max={400}
                    onChange={contrast => change({ contrast })}
                />
                <Tooltip title='As on the desk'>
                    <span>
                        <IconButton size='small' aria-label='As on the desk' disabled={isAsOnTheDesk(view)} onClick={() => setView(asOnTheDesk)}>
                            <RestartAlt fontSize='small' />
                        </IconButton>
                    </span>
                </Tooltip>
            </Stack>
        </Stack>
    )
}

const factorAt = (service: ImageService, scale: number) =>
    scaleFactorFor(service, svgPerScanPixel(scale * (window.devicePixelRatio || 1)))

/** The region, cut out of the scan and turned about its middle. */
const Turned = ({ region, view, scale, children }: {
    region: ScanRegion, view: ScanView, scale: number, children: React.ReactNode
}) => (
    <Box sx={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: region.width * scale,
        height: region.height * scale,
        overflow: 'hidden',
        transform: `translate(-50%, -50%) rotate(${view.turns * 90}deg)`,
        filter: filterOf(view),
        pointerEvents: 'none'
    }}>
        {children}
    </Box>
)

const Tiles = ({ service, factor, region, scale }: {
    service: ImageService, factor: number, region: ScanRegion, scale: number
}) => (
    <>
        {tilesWithin(service, factor, region).map(tile => (
            <img
                key={tile.url}
                src={tile.url}
                alt=''
                draggable={false}
                style={{
                    position: 'absolute',
                    left: (tile.x - region.x) * scale,
                    top: (tile.y - region.y) * scale,
                    width: tile.width * scale,
                    height: tile.height * scale
                }}
            />
        ))}
    </>
)

const Adjustment = ({ label, icon, value, max, onChange }: {
    label: string, icon: React.ReactElement, value: number, max: number, onChange: (value: number) => void
}) => (
    <Stack direction='row' alignItems='center' spacing={1} sx={{ pl: 1, color: 'action.active', flex: 1, maxWidth: '10rem' }}>
        <Tooltip title={label}>{icon}</Tooltip>
        <Slider
            size='small'
            aria-label={label}
            min={25}
            max={max}
            step={5}
            value={value}
            valueLabelDisplay='auto'
            valueLabelFormat={value => `${value}%`}
            onChange={(_, value) => onChange(value)}
            onDoubleClick={() => onChange(100)}
        />
    </Stack>
)
