import { useEffect, useRef } from 'react'
import { Stack, Typography, useTheme } from '@mui/material'
import type { AnalysedBox } from 'linked-rolls'
import { holesInView, readFrontIn } from './holeStream'

export interface HoleStreamProps {
    /** The holes found so far, in the order they were found. */
    holes: readonly AnalysedBox[]
    /** How many rows of the scan are read. */
    read: number
    /** How wide the scan is, in pixels across the roll. */
    cols: number
    /** Whether the reading is done: then the whole roll is shown. */
    whole?: boolean
}

/**
 * The holes of a scan as they are found, on the stretch of paper just
 * read, with those found last picked out, and once the reading is done,
 * on the whole roll (see `holesInView`).
 */
export const HoleStream = ({ holes, read, cols, whole = false }: HoleStreamProps) => {
    const canvas = useRef<HTMLCanvasElement>(null)
    const theme = useTheme()
    const count = holes.length

    useEffect(() => {
        const element = canvas.current
        const context = element?.getContext('2d')
        if (!element || !context) return

        const ratio = window.devicePixelRatio || 1
        const width = element.clientWidth
        const height = element.clientHeight
        element.width = Math.round(width * ratio)
        element.height = Math.round(height * ratio)
        context.setTransform(ratio, 0, 0, ratio, 0, 0)
        context.clearRect(0, 0, width, height)

        for (const hole of holesInView(holes, read, cols, width, height, whole)) {
            context.fillStyle = hole.fresh ? theme.palette.primary.main : theme.palette.text.primary
            context.fillRect(hole.x, hole.y, hole.width, hole.height)
        }

        const front = whole ? undefined : readFrontIn(read, width)
        if (front !== undefined) {
            context.fillStyle = theme.palette.divider
            context.fillRect(front, 0, 1, height)
        }
    }, [holes, count, read, cols, whole, theme])

    return (
        <Stack spacing={0.5}>
            <canvas
                ref={canvas}
                aria-label='The holes found so far'
                style={{ width: '100%', height: 160, display: 'block', background: theme.palette.action.hover, borderRadius: theme.shape.borderRadius }}
            />
            <Typography variant='caption' color='text.secondary'>
                {whole
                    ? `${count.toLocaleString('en')} holes, being checked`
                    : `${count.toLocaleString('en')} holes so far`}
            </Typography>
        </Stack>
    )
}
