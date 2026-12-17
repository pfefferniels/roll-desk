import { MouseEvent, useMemo } from "react"
import { Millimeters, subtract } from "linked-rolls"
import { Room, usePinchZoom } from "./usePinchZoom"
import { useVisibleSpan } from "./useVisibleSpan"
import { LabelledTick, ruler } from "./scale"
import { Svg, svg } from "./units"
import { rollPointAt } from "./pointer"
import { useSelection } from "../desk/SelectionContext"
import { onRoll } from "../playback/playbackScope"

/** Where the scale's baseline runs, in the clear above the tracker bar and whatever the view draws over it. */
export const rulerBaselineOf = (room: Room): Svg => subtract(svg(-40), room.above)

const look = { stroke: '#9ca3af', strokeWidth: 0.5 }

const labelledTick = 7
const plainTick = 3

/** How far above and below its baseline the scale answers a click, taking in its readings. */
const reach = { above: 14, below: 10 }

/** The colour of where playback begins, which it shares with the range playback is held to. */
const playheadColour = '#ea580c'

const Reading = ({ at, label }: LabelledTick) => {
    const { translateX, room } = usePinchZoom()

    const x = translateX(at)
    const rulerBaseline = rulerBaselineOf(room)

    return (
        <>
            <line x1={x} y1={rulerBaseline} x2={x} y2={rulerBaseline + labelledTick} {...look} />
            <text
                x={x}
                y={rulerBaseline - 4}
                fontSize={8}
                fill={look.stroke}
                textAnchor={at === 0 ? 'start' : 'middle'}
            >
                {label}
            </text>
        </>
    )
}

/** Where playback begins, marked on the scale and carried down across the roll. */
const Playhead = ({ at }: { at: Millimeters }) => {
    const { translateX, height, room } = usePinchZoom()

    const x = translateX(at)
    const rulerBaseline = rulerBaselineOf(room)
    const tip = rulerBaseline + labelledTick

    return (
        <g className='playhead' pointerEvents='none'>
            <path
                d={`M ${x - 4} ${rulerBaseline} L ${x + 4} ${rulerBaseline} L ${x} ${tip} Z`}
                fill={playheadColour}
            />
            <line
                x1={x}
                y1={tip}
                x2={x}
                y2={height}
                stroke={playheadColour}
                strokeWidth={1}
                strokeDasharray='3 2'
            />
        </g>
    )
}

/**
 * A scale along the roll, stepping as finely as the zoom allows. Its ticks
 * are cut to the stretch on screen, so that their number follows the
 * viewport rather than the length of the roll. A click on it places where
 * playback begins.
 */
export const Ruler = () => {
    const { translateX, rollLength, zoom, room } = usePinchZoom()
    const { position, setPosition } = useSelection()
    const over = useVisibleSpan()
    const rulerBaseline = rulerBaselineOf(room)

    const { labelled, plain } = useMemo(
        () => ruler({ length: rollLength, zoom, over }),
        [rollLength, zoom, over]
    )

    const placePlayback = (event: MouseEvent<SVGRectElement>) => {
        const point = rollPointAt(event.currentTarget, event, zoom)
        if (point) setPosition(onRoll(point.x, rollLength))
    }

    return (
        <g className='ruler' pointerEvents='none'>
            {/* The scale is drawn thin, so it answers a click over a band around it. */}
            <rect
                x={0}
                y={rulerBaseline - reach.above}
                width={translateX(rollLength)}
                height={reach.above + reach.below}
                fill='transparent'
                pointerEvents='all'
                cursor='pointer'
                onClick={placePlayback}
            >
                <title>Play from here</title>
            </rect>

            <line
                x1={0}
                y1={rulerBaseline}
                x2={translateX(rollLength)}
                y2={rulerBaseline}
                {...look}
            />

            {plain.map(at => (
                <line
                    key={`plain_${at}`}
                    x1={translateX(at)}
                    y1={rulerBaseline}
                    x2={translateX(at)}
                    y2={rulerBaseline + plainTick}
                    {...look}
                />
            ))}

            {labelled.map(tick => (
                <Reading key={`reading_${tick.at}`} {...tick} />
            ))}

            {position !== undefined && <Playhead at={position} />}
        </g>
    )
}
