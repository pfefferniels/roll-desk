import { Delete } from "@mui/icons-material"
import { Link, List, ListItem, Stack, Typography } from "@mui/material"
import { ToolButton } from "../desk/ToolButton"
import { AnyArgumentation, Belief, MeaningComprehension, TimeSpan } from "linked-rolls"
import { ReactNode, useContext, useState } from "react"
import { EditionContext } from "../edition/EditionContext"
import { actorOf, Citation, citationOf, comprehendedOf, reasonLabels } from "../edition/reasons"
import { appliedBy, ruleLabel, useRules } from "../edition/rules"
import { CertaintyIcon } from "./CertaintyIcon"
import { EntityLink } from "./EntityLink"
import { Name } from "./Name"
import { NoteText } from "./NoteText"

const CitationLink = ({ citation }: { citation: Citation }) => {
    if (citation.kind === 'web') {
        return <Link href={citation.href} target='_blank' rel='noreferrer'>{citation.label}</Link>
    }
    if (citation.kind === 'entity') {
        return <EntityLink id={citation.id} label={citation.label} />
    }
    return <span>{citation.label}</span>
}

/** What a reason cites, under a heading, or nothing where it cites none. */
const Cited = ({ heading, ids }: { heading: string, ids: readonly string[] }) => {
    const { edition } = useContext(EditionContext)
    if (!edition || ids.length === 0) return null

    return (
        <Typography variant='caption' component='div' color='text.secondary' sx={{ overflowWrap: 'anywhere' }}>
            {heading}:{' '}
            {ids.map((id, index) => (
                <span key={id}>
                    {index > 0 && ', '}
                    <CitationLink citation={citationOf(edition, id)} />
                </span>
            ))}
        </Typography>
    )
}

/** The editorial principles an inference applies, each by its name and leading to where it is stated, or nothing where it names none. */
const Applied = ({ reason }: { reason: AnyArgumentation }) => {
    const { edition } = useContext(EditionContext)
    const rules = useRules(edition ? appliedBy(reason, edition.base) : [])
    if (rules.length === 0) return null

    return (
        <Typography variant='caption' component='div' color='text.secondary' sx={{ overflowWrap: 'anywhere' }}>
            Principles:{' '}
            {rules.map((rule, index) => (
                <span key={rule.iri}>
                    {index > 0 && ', '}
                    <Link href={rule.iri} target='_blank' rel='noreferrer' title={rule.text}>{ruleLabel(rule)}</Link>
                </span>
            ))}
        </Typography>
    )
}

/** "12 October 2026" */
const day = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** When something happened, as far as it is stated: the day, or the bounds of it. */
export const spanWords = (span: TimeSpan): string => {
    if ('within' in span) return day(span.within)
    if (span.after && span.before) return `between ${day(span.after)} and ${day(span.before)}`
    return span.after ? `not before ${day(span.after)}` : `not after ${day(span.before!)}`
}

/**
 * The programs that took a measurement, each in its release, and when,
 * or nothing where the measurement names neither. A value a program
 * took can be taken again by the same release.
 */
const Ran = ({ reason }: { reason: AnyArgumentation }) => {
    if (reason.type !== 'measurement') return null
    const software = reason.software ?? []
    if (software.length === 0 && !reason.date) return null

    return (
        <Typography variant='caption' component='div' color='text.secondary' sx={{ overflowWrap: 'anywhere' }}>
            {software.length > 0 && <>Program: {software.map(program => program.version ? `${program.name} ${program.version}` : program.name).join(', ')}</>}
            {software.length > 0 && reason.date && ', '}
            {reason.date && <>{software.length > 0 ? 'run on' : 'On'} {spanWords(reason.date)}</>}
        </Typography>
    )
}

/** The longest side a picture from the scan is shown at beside a reason. */
const depictionSide = 380

/**
 * A picture cut from the scan, turned to be looked at. It is sized once
 * it has come, since only then is it known how it stands turned.
 */
const Depiction = ({ src, alt, turn }: { src: string, alt: string, turn: number }) => {
    const [natural, setNatural] = useState<{ width: number, height: number }>()
    const onItsSide = Math.round(turn / 90) % 2 !== 0
    const shown = natural && (onItsSide ? { width: natural.height, height: natural.width } : natural)
    const scale = shown ? Math.min(1, depictionSide / shown.width, depictionSide / shown.height) : 1

    return (
        <span style={{
            display: 'block',
            position: 'relative',
            overflow: 'hidden',
            marginTop: 4,
            width: shown ? shown.width * scale : 0,
            height: shown ? shown.height * scale : 0
        }}>
            <img
                src={src}
                alt={alt}
                onLoad={event => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
                style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    width: natural ? natural.width * scale : undefined,
                    maxWidth: 'none',
                    transform: `translate(-50%, -50%) rotate(${turn}deg)`
                }}
            />
        </span>
    )
}

/**
 * What a meaning comprehension reads: a text in its words and a picture
 * of it from the scan, together leading to where the copy draws it.
 * Anything with neither is cited as a premise is.
 */
const Comprehended = ({ reason }: { reason: MeaningComprehension }) => {
    const { edition } = useContext(EditionContext)
    if (!edition) return null

    return reason.comprehends.map(id => {
        const { text, depiction, turn, drawnAs } = comprehendedOf(edition, id) ?? {}

        if (!text && !depiction) {
            return (
                <Typography key={id} variant='body2' sx={{ overflowWrap: 'anywhere' }}>
                    <CitationLink citation={citationOf(edition, id)} />
                </Typography>
            )
        }

        return (
            <Stack key={id} alignItems='flex-start'>
                <EntityLink id={drawnAs ?? id}>
                    {text && (
                        <Typography component='span' variant='body2' sx={{ display: 'block', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                            “{text}”
                        </Typography>
                    )}
                    {depiction && <Depiction src={depiction} alt={text ? '' : 'On the scan'} turn={turn ?? 0} />}
                </EntityLink>
            </Stack>
        )
    })
}

const Reason = ({ reason }: { reason: AnyArgumentation }) => {
    const label = reasonLabels[reason.type]
    // The editor writes an actor nobody named as a blank name.
    const actor = actorOf(reason) ? reason.actor : undefined

    return (
        <Stack spacing={0.25} sx={{ minWidth: 0 }}>
            {(label || actor) && (
                <Typography variant='caption' color='text.secondary'>
                    {label}
                    {label && actor && ' '}
                    {/* A belief is adopted from whoever held it, which says who already. */}
                    {actor && <>{reason.type !== 'beliefAdoption' && 'by '}<Name named={actor} /></>}
                </Typography>
            )}
            {reason.note && (
                <Typography variant='body2' sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                    <NoteText note={reason.note} />
                </Typography>
            )}
            {reason.type === 'meaningComprehension' && <Comprehended reason={reason} />}
            {(reason.type === 'inference' || reason.type === 'measurement') && <Cited heading='Used' ids={reason.used ?? []} />}
            {reason.type === 'inference' && <Cited heading='Premises' ids={reason.premises} />}
            <Applied reason={reason} />
            <Ran reason={reason} />
        </Stack>
    )
}

interface ReasonsProps {
    reasons: readonly AnyArgumentation[]
    /** Where given, each reason can be taken back. */
    onRemove?: (index: number) => void
}

/** A belief's reasons, each written out with what it cites. */
export const Reasons = ({ reasons, onRemove }: ReasonsProps) => (
    <List dense disablePadding>
        {reasons.map((reason, index) => (
            <ListItem
                key={`reason_${index}`}
                disableGutters
                alignItems='flex-start'
                secondaryAction={onRemove && (
                    <ToolButton label='Remove the reason' size='small' onClick={() => onRemove(index)}>
                        <Delete />
                    </ToolButton>
                )}
            >
                <Reason reason={reason} />
            </ListItem>
        ))}
    </List>
)

interface BeliefAccountProps {
    belief: Belief
    /** Where given, each reason can be taken back. */
    onRemove?: (index: number) => void
    /** What can be done to the belief, set beside how certainly it is held. */
    actions?: ReactNode
}

/** How certainly a statement is held and why, written out in full for reading. */
export const BeliefAccount = ({ belief, onRemove, actions }: BeliefAccountProps) => (
    <Stack spacing={0.25}>
        <Stack direction='row' spacing={0.5} alignItems='center' color='text.secondary'>
            <CertaintyIcon certainty={belief.certainty} />
            <Typography variant='caption'>held {belief.certainty}</Typography>
            {actions}
        </Stack>
        <Reasons reasons={belief.reasons} onRemove={onRemove} />
    </Stack>
)
