import React, { createContext, useContext, ReactNode, useMemo, RefObject } from 'react';
import { Millimeters, mm, TrackerBar, welteT100 } from 'linked-rolls';
import { Compass, LaneHeights, lanesOf, RollGeometry, rollGeometry } from './rollGeometry';
import { drawnAt, Svg, svg, SvgPerMm, svgPerMm } from './units';

export interface PinchZoomContextProps extends RollGeometry {
    translateX: (x: Millimeters) => Svg

    /** How far the roll runs. */
    rollLength: Millimeters

    trackHeight: LaneHeights

    /** The gap left between the blocks of the bar, so a second bar can be laid out the same way. */
    spacing: Svg

    /** The notes the keyboard is cut to, if any, so a second bar can be cut to the same keys. */
    compass?: Compass

    /** What the view draws beyond the bar, above and below it. */
    room: Room

    zoom: SvgPerMm
    setZoom: (zoom: SvgPerMm) => void

    /**
     * The element the roll is scrolled in, once it is in the document, and
     * whether a zoom gesture is running. Together they say which part of
     * the roll is on screen, see `useVisibleSpan`.
     */
    viewport: HTMLDivElement | null
    gesturing: RefObject<boolean>
}

/** Space taken beyond the bar, above it and below it. */
export interface Room {
    above: Svg
    below: Svg
}

const noRoom: Room = { above: svg(0), below: svg(0) }

const noLanes = lanesOf(svg(0), svg(0))

const emptyGeometry = rollGeometry(noLanes, svg(0), welteT100)

const atRest: RefObject<boolean> = { current: false }

const PinchZoomContext = createContext<PinchZoomContextProps>({
    ...emptyGeometry,
    trackHeight: noLanes,
    spacing: svg(0),
    room: noRoom,
    translateX: () => svg(0),
    rollLength: mm(0),
    zoom: svgPerMm(0),
    setZoom: () => { },
    viewport: null,
    gesturing: atRest
});

interface PinchZoomProviderProps {
    /**
     * The bar the roll on the desk is read by: the current version's
     * system, or the current copy's. Everything drawn follows it, so a
     * green version is laid out in 98 lanes and a red one in 100.
     */
    bar: TrackerBar
    spacing?: Svg
    /** The notes the keyboard is cut to; the whole keyboard where left out. */
    compass?: Compass
    room?: Room
    zoom: SvgPerMm
    rollLength: Millimeters
    /** How tall a lane is drawn in each block of the bar. */
    lanes: LaneHeights
    setZoom: (zoom: SvgPerMm) => void
    viewport?: HTMLDivElement | null
    gesturing?: RefObject<boolean>
    children: ReactNode;
}

export const PinchZoomProvider: React.FC<PinchZoomProviderProps> = ({
    bar,
    zoom,
    rollLength,
    lanes: trackHeight,
    children,
    spacing = svg(40),
    compass,
    room = noRoom,
    setZoom,
    viewport = null,
    gesturing = atRest
}) => {
    const geometry = useMemo(
        () => rollGeometry(trackHeight, spacing, bar, compass),
        [trackHeight, spacing, bar, compass]
    )

    const value = useMemo(() => ({
        ...geometry,
        trackHeight,
        spacing,
        compass,
        room,
        translateX: (x: Millimeters) => drawnAt(x, zoom),
        rollLength,
        zoom,
        setZoom,
        viewport,
        gesturing
    }), [geometry, trackHeight, spacing, compass, room, rollLength, zoom, setZoom, viewport, gesturing])

    return (
        <PinchZoomContext.Provider value={value}>
            {children}
        </PinchZoomContext.Provider>
    );
};

/**
 * Draws its children on the same roll laid out otherwise across it, as
 * `geometry` has it; along the roll nothing changes.
 */
export const Relaid = ({ geometry, children }: { geometry: RollGeometry, children: ReactNode }) => {
    const outer = useContext(PinchZoomContext)
    const value = useMemo(() => ({ ...outer, ...geometry }), [outer, geometry])

    return (
        <PinchZoomContext.Provider value={value}>
            {children}
        </PinchZoomContext.Provider>
    )
}

export const usePinchZoom = () => {
    const context = useContext(PinchZoomContext);
    if (!context) {
        throw new Error('usePinchZoom must be used within a PinchZoomProvider');
    }
    return context;
};
