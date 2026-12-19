import { useCallback, useEffect, useRef, useState } from "react"
import { add, inMilliseconds, inSeconds, Milliseconds, milliseconds, Seconds, seconds, subtract } from "linked-rolls"
import { MIDIControlEvents, type MidiFile } from "midifile-ts"
import { usePiano, type AbsoluteEvent, type Schedule } from "react-pianosound"

const isNote = (event: AbsoluteEvent) =>
    event.type === 'channel' && (event.subtype === 'noteOn' || event.subtype === 'noteOff')

const isSustain = (event: AbsoluteEvent) =>
    event.type === 'channel' && event.subtype === 'controller' && event.controllerType === MIDIControlEvents.SUSTAIN

/** Whether a sustain step holds the dampers off, read as react-pianosound reads it: past the halfway point. */
const holds = (event: AbsoluteEvent) =>
    event.type === 'channel' && event.subtype === 'controller' && event.value > 63

/**
 * The transport second at which a schedule has done sounding: where its
 * last note is released, or, where the sustain pedal holds that note on,
 * where the pedal next lets go.
 *
 * A range narrows the notes while the expression commands of the whole roll
 * are emulated anyway, so the last event of the schedule is a silent one and can
 * lie minutes behind the last note. A whole roll, on the other hand, holds its
 * final chord on the pedal for some seconds after the last note is released.
 */
export const endOf = (schedule: Schedule): Seconds => {
    const { events } = schedule
    const lastNote = events.findLastIndex(isNote)
    const note = events[lastNote]
    if (!note) return seconds(schedule.from)

    const pedal = events.slice(0, lastNote + 1).findLast(isSustain)
    const end = pedal && holds(pedal)
        // A pedal that never lets go holds the note to the end of the schedule.
        ? events.slice(lastNote + 1).find(event => isSustain(event) && !holds(event)) ?? events.at(-1) ?? note
        : note

    return add(inSeconds(milliseconds(end.abs)), seconds(schedule.offset))
}

/**
 * How long the transport waits, once it is asked to start, before it does:
 * Tone starts it a look-ahead past the present of the audio clock, a tenth
 * of a second, so that the first events are still scheduled ahead of time.
 */
const transportLead = milliseconds(100)

/**
 * How long a schedule sounds for, counted from the moment the transport is
 * asked to start it.
 */
export const soundingTimeOf = (schedule: Schedule): Milliseconds =>
    add(inMilliseconds(subtract(endOf(schedule), seconds(schedule.from))), transportLead)

/**
 * Sets the piano playing and says what was scheduled, or nothing where
 * nothing was.
 */
export type Begin = () => Schedule | null

/**
 * A second of the transport clock no rendering reaches: a day in.
 */
const aside = seconds(86400)

/** The text of the one event of the rendering the transport is parked on. */
const parkedMark = 'roll-desk: parked'

/**
 * A rendering of nothing: one silent mark, a moment past the second the
 * transport is parked at, which the transport reports when it gets there.
 * A tick is a millisecond of it.
 */
const parking: MidiFile = {
    header: { formatType: 0, trackCount: 1, ticksPerBeat: 1000 },
    tracks: [[
        { type: 'meta', subtype: 'setTempo', microsecondsPerBeat: 1000000, deltaTime: 0 },
        { type: 'meta', subtype: 'text', text: parkedMark, deltaTime: add(inMilliseconds(aside), milliseconds(10)) }
    ]]
}

/**
 * How long a parked transport is waited for at most. One whose clock stands
 * still, as that of a suspended audio context does, never reports.
 */
const parkingTime = milliseconds(250)

/** How long Tone takes at most to come round to the clock again, with some to spare. */
const turn = milliseconds(60)

/**
 * What the piano is playing, if anything, of the version or copy `shown`.
 *
 * The transport is silenced from here and nowhere else, so that the emulation
 * cannot go on sounding under a desk that has turned to something else.
 *
 * The piano is set playing only once the desk has drawn that it plays. The
 * transport schedules a note a tenth of a second ahead and needs a turn of
 * its own to do so. Drawing the desk takes longer than that, and started
 * before it the first note sounded late by the difference, while those
 * after it kept their time.
 *
 * A transport that has been stopped is parked, and nothing is played before
 * it has reported from there. Tone works through the ticks of the clock in
 * turns, some hundredths of a second behind what has been asked of it, and
 * takes a stop asked of a stopped transport to mean that it ran until then.
 * react-pianosound stops the transport whenever it sets it playing, so the
 * ticks still owed from the last rendering, counted on from where that one
 * stood, were worked off on the next: its notes of that moment, some seconds
 * in, sounded at once and out of turn. Parked on a rendering of nothing, a
 * day aside, the transport works them off where there is nothing to sound,
 * and whatever it owes from then on lies where no rendering reaches.
 *
 * react-pianosound reports no end of its own and leaves the transport running
 * past the last event, so the end is read off the schedule, waited for, and
 * the transport silenced there. Left running, it would go on moving the pedals
 * through whatever the schedule holds beyond the end.
 */
export const usePlayback = (shown: string | undefined) => {
    const piano = usePiano()
    const [playing, setPlaying] = useState<{ begin: Begin } | null>(null)

    // usePiano hands out fresh functions per render, which no effect may re-run for.
    const latest = useRef(piano)
    useEffect(() => { latest.current = piano })

    /** Whether the piano has been set playing and not been silenced since. */
    const sounding = useRef(false)

    /** Settled once the transport, where it has been parked, has reported from there. */
    const parked = useRef(Promise.resolve())

    const park = useCallback(() => {
        parked.current = new Promise<void>(reported => {
            const { play, jumpTo } = latest.current
            const idling = play(parking, event => {
                if (event.type === 'meta' && event.subtype === 'text' && event.text === parkedMark) reported()
            })
            // Without a piano there is no transport to wait for.
            if (!idling) {
                reported()
                return
            }

            jumpTo(aside)
            // The wait is over a turn after its time has passed, and not at once:
            // a desk held up for longer than that still lets the transport report first.
            window.setTimeout(() => window.setTimeout(reported, turn), parkingTime)
        })
    }, [])

    const stop = useCallback(() => {
        if (sounding.current) {
            sounding.current = false
            latest.current.stop()
            park()
        }
        setPlaying(null)
    }, [park])

    useEffect(() => {
        if (!playing) return

        let called = true
        let timer: number | undefined
        void parked.current.then(() => {
            if (!called) return

            const schedule = playing.begin()
            sounding.current = schedule !== null
            // Where nothing was scheduled, nothing plays.
            timer = window.setTimeout(stop, schedule ? soundingTimeOf(schedule) : 0)
        })

        return () => {
            called = false
            window.clearTimeout(timer)
        }
    }, [playing, stop])

    // An emulation is of one version or copy, and is silenced when the desk leaves it.
    useEffect(() => stop, [shown, stop])

    return {
        isPlaying: playing !== null,
        /** Has the piano set playing by `begin`, once the desk shows that it plays. */
        start: (begin: Begin) => {
            stop()
            setPlaying({ begin })
        },
        stop
    }
}
