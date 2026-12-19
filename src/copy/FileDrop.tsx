import { useState } from "react"
import { UploadFile } from "@mui/icons-material"
import { Box, Typography } from "@mui/material"

interface FileDropProps {
    files: readonly File[]
    /** The extensions taken, as the file input's `accept` names them. */
    accept: string
    /** What the files may be, said under the prompt. */
    hint: string
    onChange: (files: File[]) => void
}

/** A place to drop files on, or to click to choose them. */
export const FileDrop = ({ files, accept, hint, onChange }: FileDropProps) => {
    const [over, setOver] = useState(false)

    return (
        <Box
            component='label'
            onDragOver={event => {
                event.preventDefault()
                setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={event => {
                event.preventDefault()
                setOver(false)
                onChange(Array.from(event.dataTransfer.files))
            }}
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 0.5,
                p: 2.5,
                border: 1,
                borderStyle: 'dashed',
                borderRadius: 1,
                borderColor: over ? 'primary.main' : 'divider',
                bgcolor: over ? 'action.hover' : undefined,
                cursor: 'pointer',
                textAlign: 'center',
                '&:hover': { borderColor: 'primary.main' }
            }}
        >
            <UploadFile color={files.length > 0 ? 'primary' : 'action'} />
            <Typography variant='body2'>
                {files.length > 0
                    ? files.map(file => file.name).join(', ')
                    : 'Drop or choose a file'}
            </Typography>
            <Typography variant='caption' color='text.secondary'>
                {files.length > 0 ? 'Click or drop to replace' : hint}
            </Typography>
            <input
                type='file'
                hidden
                multiple
                accept={accept}
                onChange={event => onChange(Array.from(event.target.files ?? []))}
            />
        </Box>
    )
}
