import { isRollFeature } from "linked-rolls";
import { useSelection } from "../desk/SelectionContext";
import { UserSelection } from "../desk/RollDesk";
import { usePinchZoom } from "./usePinchZoom";
import { atLeastVisible, boxOf } from "./rollGeometry";

/** How far the ring round a selected feature keeps from it, in screen pixels. */
const ringGap = 3

/** The colour of the selection, as the glow has it. */
const selected = '#7d26cd'

/**
 * A ring round each feature of a copy that is selected. A glow alone is
 * lost on a dark scan: a ring, white under the colour, reads on any
 * ground. It is drawn by the copy, in the layout its features are drawn
 * in, which follows the scan while the scan is not yet cut into lanes.
 *
 * A feature answers a click itself, Shift, Ctrl or ⌘ taking it out of
 * the selection, so its ring lets the pointer through to it.
 */
export const FeatureRings = () => {
    const { selection } = useSelection();
    const translation = usePinchZoom();

    return (
        <g className="selection">
            {selection.filter(isRollFeature).map(feature => {
                const { x, y, width, height } = atLeastVisible(boxOf(feature, translation))
                const ring = {
                    x: x - ringGap,
                    y: y - ringGap,
                    width: width + 2 * ringGap,
                    height: height + 2 * ringGap,
                    rx: ringGap,
                    fill: 'none',
                    pointerEvents: 'none'
                } as const
                return (
                    <g key={`selected_${feature.id}`} className="selectedFeature" data-selected={feature.id}>
                        <rect {...ring} stroke="white" strokeWidth={3.5} />
                        <rect {...ring} stroke={selected} strokeWidth={1.75} />
                    </g>
                )
            })}
        </g>
    )
}

/**
 * A glow over each symbol of a version that is selected, taken out of
 * the selection by a click on it. Features of a copy are ringed by the
 * copy, see `FeatureRings`.
 */
export const SelectionFilter = () => {
    const { selection, setSelection } = useSelection();

    const remove = (item: UserSelection) => {
        setSelection(selection.filter(x => x !== item));
    }

    return (
        <g className="selection">
            {selection.map((item, i) => {
                if (isRollFeature(item)) return null
                const id = 'id' in item ? item.id : `selection_${i}`;
                return (
                    <use
                        key={`selected_${id}`}
                        filter="url(#purple-glow)"
                        href={'#' + id}
                        onClick={() => remove(item)} />
                )
            })}
        </g>
    )
}
