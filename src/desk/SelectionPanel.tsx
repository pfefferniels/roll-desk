import { Box, Chip, Divider, Paper, Stack, Tooltip, Typography } from "@mui/material"
import { Clear } from "@mui/icons-material"
import { FeatureOrPatch, RollCopy, isAuthorised, isRollFeature, pathIn } from "linked-rolls"
import { ReactNode, useContext } from "react"
import { EditionContext } from "../edition/EditionContext"
import { isHeldMotivation } from "../edition/motivation"
import { contentsOf, purposeOf, shortened } from "../facsimile/modificationLayout"
import { describeBand, describeFeature, ItemAccount, Reading } from "../copy/describe"
import { Arguable } from "../accounts/Arguable"
import { layerLabel, layerOf } from "../copy/layers"
import { isBand } from "../copy/picking"
import { LayerAuthorisation } from "../copy/AuthorisationField"
import { LayerWhoAndWhen, WhoAndWhenButton } from "../copy/WhoAndWhen"
import { FeatureActions } from "../copy/FeatureActions"
import { ToolButton } from "./ToolButton"
import type { UserSelection } from "./RollDesk"

/** How many items are told of one by one; the rest are counted. */
const shownAtMost = 4

interface SelectionPanelProps {
    selection: readonly UserSelection[]
    onClear: () => void
    /** The copy open on the desk, whose features the selection may hold. */
    copy?: RollCopy
    /** Whatever the open view has to say of the selection besides, such as the constraints on a command. */
    children?: ReactNode
    cite?: ReactNode
}

/** The later layer a feature stands in, as a chip: its number, ticked where it is authorised. */
const LayerChip = ({ copy, feature }: { copy: RollCopy, feature: FeatureOrPatch }) => {
    const layer = layerOf(copy, feature.id)
    const act = typeof layer === 'number' ? copy.modifications[layer] : undefined
    if (typeof layer !== 'number' || !act) return null
    return (
        <Tooltip title={layerLabel(act, layer)}>
            <Chip
                size='small'
                variant='outlined'
                color={isAuthorised(act) ? 'success' : 'default'}
                label={`${isAuthorised(act) ? '✓ ' : ''}Layer ${layer + 1}`}
                sx={{ height: 20, fontSize: 11 }}
            />
        </Tooltip>
    )
}

/**
 * What a writing says, and how certainly it is read so: a hand leaves a
 * figure open often enough, and what is concluded from the text is no
 * surer than its reading.
 */
const ReadingLine = ({ reading }: { reading: Reading }) => {
    const { edition } = useContext(EditionContext)
    const path = edition && pathIn(edition, reading.id)
    const words = `“${shortened(reading.text, 48)}”`

    return (
        <Typography variant='caption' component='div' color='text.secondary'>
            {path ? <Arguable path={path}>{words}</Arguable> : words}
        </Typography>
    )
}

const Item = ({ account, chip, untitled }: { account: ItemAccount, chip?: ReactNode, untitled?: boolean }) => (
    <Box>
        {!untitled && (
            <Stack direction='row' spacing={1} alignItems='center'>
                <Typography variant='body2' fontWeight='bold' sx={{ flexGrow: 1 }} noWrap>{account.title}</Typography>
                {chip}
            </Stack>
        )}
        {account.lines.map(line => (
            <Typography key={line} variant='caption' component='div' color='text.secondary' noWrap>{line}</Typography>
        ))}
        {account.readings?.map(reading => <ReadingLine key={reading.id} reading={reading} />)}
        {account.notice && (
            <Typography variant='caption' component='div' color='warning.dark'>{account.notice}</Typography>
        )}
    </Box>
)

/** What a selected item that is no part of a copy is called, as before: by its id. */
const idWords = (item: UserSelection): string => {
    if (isHeldMotivation(item)) return item.motivation.id.slice(0, 15)
    return 'id' in item ? item.id.slice(0, 15) : '[unnamed]'
}

/**
 * What is selected, told item by item: on a copy, what each feature is,
 * where it lies, what the bar reads of it and which later layer it
 * belongs to, with who carried those layers out, when, and whether they
 * are authorised to be stated in place, and what can be done with it next.
 */
export const SelectionPanel = ({ selection, onClear, copy, children, cite }: SelectionPanelProps) => {
    const { edition, viewOnly } = useContext(EditionContext)

    if (selection.length === 0 || !edition) return null

    const band = copy ? selection.find(isBand) : undefined
    const features = copy ? selection.filter(isRollFeature) : []
    const others = selection.filter(item => item !== band && !(isRollFeature(item) && features.includes(item)))
    const shown = features.slice(0, shownAtMost)
    const rest = features.slice(shownAtMost)

    const laterLayers = copy
        ? [...new Set(features.map(feature => layerOf(copy, feature.id)))]
            .filter((layer): layer is number => typeof layer === 'number')
            .sort((a, b) => a - b)
            .flatMap(index => {
                const act = copy.modifications[index]
                return act ? [{ index, act }] : []
            })
        : []

    return (
        <Paper
            component='aside'
            aria-label='Selection'
            sx={{
                position: 'absolute',
                margin: 1,
                backdropFilter: 'blur(17px)',
                background: 'rgba(255, 255, 255, 0.9)',
                px: 1.5,
                py: 1,
                bottom: 1,
                width: '20rem',
                maxWidth: 'calc(100vw - 2rem)',
                maxHeight: '45vh',
                overflow: 'auto'
            }}
        >
            <Stack direction='row' alignItems='center'>
                <Typography variant='body2' sx={{ flexGrow: 1 }}>
                    {features.length > 0
                        ? <><b>{contentsOf(features)}</b>{band && ' + area'}</>
                        : band && others.length === 0
                            ? <b>Area</b>
                            : <><b>{selection.length}</b> selected</>}
                </Typography>
                {cite}
                <ToolButton
                    label='Clear the selection'
                    hint='Clear the selection (Escape)'
                    aria-keyshortcuts='Escape'
                    onClick={onClear}
                >
                    <Clear />
                </ToolButton>
            </Stack>

            <Stack spacing={0.75} divider={<Divider flexItem />}>
                {band && <Item account={describeBand(band, copy)} untitled={features.length === 0 && others.length === 0} />}
                {copy && shown.map(feature => (
                    <Item
                        key={feature.id}
                        account={describeFeature(edition, copy, feature)}
                        chip={<LayerChip copy={copy} feature={feature} />}
                    />
                ))}
                {rest.length > 0 && (
                    <Typography variant='caption' color='text.secondary'>+ {contentsOf(rest)}</Typography>
                )}
                {others.length > 0 && others.length < 10 && (
                    <Typography variant='caption' color='text.secondary'>{others.map(idWords).join(', ')}</Typography>
                )}
                {children}
            </Stack>

            {copy && !viewOnly && laterLayers.length > 0 && (
                <Stack spacing={1} sx={{ mt: 1.5 }}>
                    {laterLayers.map(({ index, act }) => (
                        <Box key={index}>
                            <Stack direction='row' alignItems='center'>
                                <Typography variant='caption' fontWeight='bold' component='div' noWrap sx={{ flexGrow: 1 }}>
                                    Layer {index + 1}: {purposeOf(act)}
                                </Typography>
                                <WhoAndWhenButton copy={copy} index={index} />
                            </Stack>
                            <LayerWhoAndWhen copy={copy} index={index} />
                            <LayerAuthorisation copy={copy} index={index} />
                        </Box>
                    ))}
                </Stack>
            )}

            {copy && !viewOnly && (band || features.length > 0) && (
                <Box sx={{ mt: 1 }}>
                    <FeatureActions copy={copy} band={band} features={features} />
                </Box>
            )}
        </Paper>
    )
}
