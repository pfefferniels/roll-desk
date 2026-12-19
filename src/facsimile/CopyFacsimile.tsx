import {
    featuresMadeBy, featuresOf, FeatureOrPatch, mm, Patch, Path, RollCopy, WithId, Writing, pathIn
} from "linked-rolls";
import { Relaid, usePinchZoom } from "../canvas/usePinchZoom.tsx";
import { Box, boxOf, stretchedAcross } from "../canvas/rollGeometry.ts";
import { OnTop } from "../canvas/OnTop.tsx";
import { FeatureRings } from "../canvas/Selection.tsx";
import { useContext, useMemo, useRef } from "react";
import { RollGrid } from "./RollGrid.tsx";
import { Cursor } from "../canvas/Cursor.tsx";
import { useRollDrag } from "../canvas/useRollDrag.ts";
import { EventDimension } from "../desk/RollDesk.tsx";
import { Arguable } from "../accounts/Arguable.tsx";
import { EditionContext } from "../edition/EditionContext.tsx";
import { Modifications } from "./Modifications.tsx";
import { Facsimile, useImageService } from "./Facsimile.tsx";
import { handOn, showingThrough, white } from "./laterHand.ts";
import { usePaperColour } from "./usePaperColour.ts";
import { FacsimileBlend, transcriptionTakesPointer } from "./facsimileBlend.ts";
import { scanLayoutOf, stretchOf } from "./scanStrips.ts";
import { WrittenText } from "./WrittenText.tsx";
import { enclosedBy, featureAt } from "../copy/picking.ts";

interface CopyFacsimileProps {
    copy: RollCopy;
    active: boolean;
    /** A feature was clicked, adding to the selection where Shift, Ctrl or ⌘ was held. */
    onPick: (feature: FeatureOrPatch, additive: boolean) => void;
    /** A band was drawn, with the features it takes in. */
    onBand: (band: EventDimension & WithId, enclosed: FeatureOrPatch[], additive: boolean) => void;
    /** The paper was clicked where no feature lies. */
    onClear: () => void;
    color: string;
    blend: FacsimileBlend;
}

/**
 * The order features are drawn in: patches at the bottom, then what is
 * written or drawn, then the chains of holes on top, so that a hole under
 * a label patch stays to be clicked.
 */
const layerOrder: Record<FeatureOrPatch['type'], number> = { Patch: 0, Writing: 1, Mark: 2, HoleChain: 3 }

export const CopyFacsimile = ({
    copy,
    active,
    color,
    onPick,
    onBand,
    onClear,
    blend,
}: CopyFacsimileProps) => {
    const { edition } = useContext(EditionContext);
    const geometry = usePinchZoom();
    const pixelsPerMillimetre = geometry.translateX(mm(1)) - geometry.translateX(mm(0));
    const svgRef = useRef<SVGGElement>(null);
    const surface = useRef<SVGGElement>(null);
    const drag = useRollDrag(svgRef);

    const madeLater = useMemo(
        () => new Set(copy.modifications.flatMap(featuresMadeBy).map(feature => feature.id)),
        [copy.modifications]
    )

    // A later hand is drawn in the colour that stands out most from what
    // lies under it: the paper as far as the scan shows, else the page.
    const service = useImageService(copy.scan, blend.facsimile > 0)
    const paper = usePaperColour(service)
    const hand = useMemo(
        () => handOn(paper ? showingThrough(paper, blend.facsimile) : white),
        [paper, blend.facsimile]
    )

    const scanLayout = useMemo(
        () => service && scanLayoutOf(copy, service, geometry, blend.layout),
        [copy, service, geometry, blend.layout]
    )

    // Until the scan is wholly cut into the lanes, what is drawn over it
    // is moved with it, block by block, so that each hole stays on the
    // hole the scan shows.
    const laid = useMemo(() => {
        if (!scanLayout || blend.layout === 1) return geometry
        const stretches = new Map(scanLayout.strips.map(strip => [strip.area.role, stretchOf(strip)]))
        return stretchedAcross(geometry, area => stretches.get(area.role))
    }, [scanLayout, geometry, blend.layout])

    const features = useMemo(
        () => featuresOf(copy).toSorted((a, b) => layerOrder[a.type] - layerOrder[b.type]),
        [copy]
    )

    if (!edition) return null

    return (
        <g className="roll-copy" ref={svgRef}>
            <defs>
                <filter id="contrast-brightness">
                    <feComponentTransfer>
                        <feFuncR type="linear" slope="1.5" intercept="0.1" />
                        <feFuncG type="linear" slope="1.5" intercept="0.1" />
                        <feFuncB type="linear" slope="1.5" intercept="0.1" />
                    </feComponentTransfer>
                </filter>
                <filter id="contrast">
                    <feComponentTransfer>
                        <feFuncR type="linear" slope="1.5" intercept="-0.25" />
                        <feFuncG type="linear" slope="1.5" intercept="-0.25" />
                        <feFuncB type="linear" slope="1.5" intercept="-0.25" />
                    </feComponentTransfer>
                </filter>
                <filter id="invert">
                    <feComponentTransfer>
                        <feFuncR type="table" tableValues="1 0" />
                        <feFuncG type="table" tableValues="1 0" />
                        <feFuncB type="table" tableValues="1 0" />
                    </feComponentTransfer>
                </filter>
            </defs>

            <Facsimile copy={copy} service={service} layout={scanLayout} opacity={blend.facsimile} />

            {drag && <Cursor at={drag.to} />}

            <Relaid geometry={laid}>
                <g
                    className="transcription"
                    ref={surface}
                    opacity={blend.transcription}
                    pointerEvents={transcriptionTakesPointer(blend) ? 'auto' : 'none'}
                >
                    {active && (
                        <RollGrid
                            selectionMode={active}
                            surface={surface}
                            onBand={(band, additive) => onBand(band, enclosedBy(band, features), additive)}
                            onPoint={(place, additive) => {
                                // A press anywhere on the copy may become a band, so
                                // what a click lands on is found here, a short hole
                                // within a few pixels.
                                const hit = featureAt(place, features, mm(hitHeight / pixelsPerMillimetre))
                                if (hit) onPick(hit, additive)
                                else if (!additive) onClear()
                            }}
                            width={geometry.translateX(geometry.rollLength)}
                        />
                    )}

                    {features.map(feature => {
                        const path = edition && pathIn(edition, feature.id)
                        const later = madeLater.has(feature.id)
                        return (
                            <Feature
                                key={feature.id}
                                feature={feature}
                                conditionPath={path && [...path, 'condition']}
                                color={later ? hand.colour : color}
                                outline={later ? hand.colour : outlineColour}
                                punches={blend.punches}
                                halo={later ? hand.halo : undefined}
                            />
                        )
                    })}

                    <Modifications copy={copy} hand={hand} />

                    <KeyboardDivision />
                </g>

                <OnTop>
                    <FeatureRings />
                </OnTop>
            </Relaid>
        </g>
    );
};

/**
 * The colour a hole of the punching is outlined in over the scan: light,
 * round the dark the scan shows through the hole.
 */
const outlineColour = 'white'

/** How wide the line round a hole is, in screen pixels. */
const outlineWidth = 1

/**
 * Welte divides the keyboard between f♯ and g (Betriebsanleitung p. 7),
 * so the first treble note is MIDI 67. Both emulators put their default
 * division there: track 54 on the T-100 and 52 on the T-98.
 */
const LOWEST_TREBLE_PITCH = 67

const KeyboardDivision = () => {
    const { trackToY, translateX, rollLength, bar } = usePinchZoom();

    const division = bar.positionOf({ type: 'note', pitch: LOWEST_TREBLE_PITCH })
    if (division === undefined) return null

    const y = trackToY(division);

    return (
        <line
            x1={0}
            y1={y}
            x2={translateX(rollLength)}
            y2={y}
            stroke="black"
            strokeWidth={1}
            strokeDasharray={"5 5"}
        />
    );
};

interface FeatureProps<FeatureType extends FeatureOrPatch = FeatureOrPatch> {
    feature: FeatureType;
    conditionPath?: Path
    /** Clicks on the copy are found by where they land, see `featureAt`; a feature takes none itself. */
    onClick?: React.MouseEventHandler;
    color: string;
    /** The colour a hole is outlined in, where the scan shows it. */
    outline: string;
    /** How far a hole is drawn as punched rather than outlined, see `FacsimileBlend`. */
    punches: number;
    /** The edge set round what is written, where it must read on any ground. */
    halo?: string;
}

const Feature = ({ feature, conditionPath, onClick, color, outline, punches, halo }: FeatureProps) => {
    const { x, y } = boxOf(feature, usePinchZoom());

    return (
        <g className="feature">
            {(feature.type === 'Patch') && <PatchFeature feature={feature} color={color} halo={halo} onClick={onClick} />}
            {feature.type === 'Writing' && <WritingFeature feature={feature} color={color} halo={halo} onClick={onClick} />}
            {(feature.type === 'HoleChain') && <HoleChainFeature feature={feature} color={color} outline={outline} punches={punches} onClick={onClick} />}
            {(feature.type === 'Mark') && <MarkFeature feature={feature} onClick={onClick} />}

            {(feature.condition && conditionPath) && (
                <foreignObject
                    x={x + 10}
                    y={y - 10}
                    width={200}
                    height={40}
                    fontSize={10}
                    transform={`rotate(-90 ${x} ${y})`}
                >
                    <Arguable
                        path={conditionPath}
                    >
                        {feature.condition.conditionType.replaceAll('-', ' ')}
                    </Arguable>
                </foreignObject>
            )}
        </g>
    );
}

type DrawnProps<FeatureType extends FeatureOrPatch = FeatureOrPatch> =
    Pick<FeatureProps<FeatureType>, 'feature' | 'onClick' | 'color' | 'halo'>

const PatchFeature = ({ feature, color, halo }: DrawnProps<Patch>) => {
    const { x, y, width, height } = boxOf(feature, usePinchZoom());

    return (
        <>
            <rect
                fill={color}
                fillOpacity={0.2}
                strokeWidth={0}
                x={x}
                y={y}
                width={width}
                height={height}
                data-id={feature.id}
                id={feature.id}
                filter="url(#spray)"
                pointerEvents="none"
            />

            {feature.features?.map((borne, index) => borne.type === 'Writing' && (
                <WrittenText
                    key={borne.id ?? index}
                    box={{ x, y, width, height }}
                    lines={borne.transcription.text.split('\n')}
                    angle={angleOf(borne)}
                    color={color}
                    halo={halo}
                />
            ))}
        </>
    );
};

/**
 * How far a writing is turned on the drawing. At zero it reads across the
 * roll from the treble side towards the bass, which with the bass laid out
 * below is downwards, a right angle from a line of text; its rotation
 * turns it from there towards the beginning of the roll, which with the
 * roll running from left to right is clockwise, so the angle is added.
 */
const angleOf = (writing: Pick<Writing, 'rotation'>) =>
    90 + Number(writing.rotation?.value ?? 0)

const WritingFeature = ({ feature, color, halo }: DrawnProps<Writing>) => (
    <WrittenText
        id={feature.id}
        box={boxOf(feature, usePinchZoom())}
        lines={feature.transcription.text.split('\n')}
        angle={angleOf(feature)}
        color={color}
        halo={halo}
    />
);

/** How high the area that answers a click on a chain of holes is at least, in screen pixels. */
const hitHeight = 8

/**
 * A line round a hole, just outside it, so that the hole the scan shows
 * stays whole within it; its ends are as round as a hole's.
 */
const HoleOutline = ({ x, y, width, height, color, opacity }: Box & { color: string, opacity: number }) => {
    const box = {
        x: x - outlineWidth / 2,
        y: y - outlineWidth / 2,
        width: width + outlineWidth,
        height: height + outlineWidth
    }
    return (
        <rect
            {...box}
            rx={Math.min(box.width, box.height) / 2}
            fill='none'
            stroke={color}
            strokeWidth={outlineWidth}
            opacity={opacity}
            pointerEvents='none'
        />
    )
}

/**
 * A hole, or a chain of them, outlined over the scan and drawn as
 * punched once the scan is gone, the one fading into the other.
 */
const HoleChainFeature = ({ feature, onClick, color, outline, punches }: Omit<FeatureProps, 'halo'>) => {
    const geometry = usePinchZoom();

    const isExpression = geometry.roleOf(feature.vertical.from)?.includes('expression')
    const box = boxOf(feature, geometry);
    const { x, y, width, height } = box;

    const outlined = punches < 1 && <HoleOutline {...box} color={outline} opacity={1 - punches} />

    if (isExpression) {
        // A short hole is a few pixels wide; a clear box round it answers a click as well.
        const wide = Math.max(width, hitHeight)
        return (
            <g id={feature.id}>
                {outlined}
                {punches > 0 && (
                    <rect className='selectable' x={x} y={y} width={width} height={height} fill={color} opacity={punches} onClick={onClick} />
                )}
                <rect
                    className='hitArea'
                    x={x + width / 2 - wide / 2}
                    y={y}
                    width={wide}
                    height={height}
                    fill='transparent'
                    pointerEvents='all'
                    style={{ cursor: 'pointer' }}
                    data-hit={feature.id}
                    onClick={onClick}
                />
            </g>
        )
    }
    // The dashes are thin and the gaps between them let a click through,
    // so a clear box round the chain, a track or more high, answers it.
    const reach = Math.max(height, hitHeight)
    return (
        <g id={feature.id}>
            {outlined}
            {punches > 0 && (
                <line
                    className='selectable'
                    x1={x + height / 2}
                    y1={y + height / 2}
                    x2={x + width - height / 2}
                    y2={y + height / 2}
                    stroke={color}
                    strokeWidth={height}
                    strokeLinecap="round"
                    strokeDasharray={`2 4`}
                    opacity={punches}
                    onClick={onClick}
                />
            )}
            <rect
                className='hitArea'
                x={x}
                y={y + height / 2 - reach / 2}
                width={Math.max(width, hitHeight)}
                height={reach}
                fill='transparent'
                pointerEvents='all'
                style={{ cursor: 'pointer' }}
                data-hit={feature.id}
                onClick={onClick}
            />
        </g>
    );
}

const MarkFeature = ({ feature, onClick }: Pick<FeatureProps, 'feature' | 'onClick'>) => {
    const { x, y, width } = boxOf(feature, usePinchZoom());

    if (!feature.depiction) return null;

    return (
        <image
            className='selectable'
            xlinkHref={feature.depiction.replace('default.jpg', 'gray.jpg')}
            x={x}
            y={y}
            width={width}
            data-id={feature.id}
            id={feature.id}
            onClick={onClick}
            filter={"url(#contrast-brightness)"}
        />
    );
}

