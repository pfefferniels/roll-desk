import { isRollFeature } from "linked-rolls";
import { useSelection } from "../desk/SelectionContext";
import { UserSelection } from "../desk/RollDesk";
import { usePinchZoom } from "./usePinchZoom";
import { atLeastVisible, boxOf } from "./rollGeometry";

/** How far the ring round a selected feature keeps from it, in screen pixels. */
const ringGap = 3

/** The colour of the selection, as the glow has it. */
const selected = '#7d26cd'

export const SelectionFilter = () => {
    const { selection, setSelection } = useSelection();
    const translation = usePinchZoom();

    const remove = (item: UserSelection) => {
        setSelection(selection.filter(x => x !== item));
    }

    return (
        <g className="selection">
            {selection.map((item, i) => {
                const id = 'id' in item ? item.id : `selection_${i}`;
                // A feature of a copy answers a click itself, Shift, Ctrl or ⌘
                // taking it out of the selection, so its ring lets the pointer
                // through to it; a symbol of a version is taken out by a click
                // on its glow.
                if (isRollFeature(item)) {
                    // A glow alone is lost on a dark scan: a ring, white under
                    // the colour, reads on any ground.
                    const { x, y, width, height } = atLeastVisible(boxOf(item, translation))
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
                        <g key={`selected_${id}`} className="selectedFeature" data-selected={id}>
                            <rect {...ring} stroke="white" strokeWidth={3.5} />
                            <rect {...ring} stroke={selected} strokeWidth={1.75} />
                        </g>
                    )
                }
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
