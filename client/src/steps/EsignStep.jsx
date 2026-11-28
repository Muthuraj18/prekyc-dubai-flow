import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRightIcon, CheckIcon, InfoIcon, MailIcon, PenIcon } from '../components/icons.jsx'
import { getEsignStatus, startEsign } from '../lib/api.js'

const POLL_MS = 4000
const POLL_LIMIT_MS = 4 * 60 * 1000

const PRIMARY_BTN =
  'group flex w-full items-center justify-center gap-2 rounded-xl bg-brand-bright py-3.5 font-display text-sm font-bold tracking-wide text-white shadow-[0_16px_40px_-12px_rgba(0,35,255,0.32)] transition-[transform,background] hover:brightness-110 active:scale-[0.99]'
const SECONDARY_BTN =
  'w-full rounded-xl fill py-3 font-display text-sm font-semibold text-ink-muted transition-colors hover:text-ink'

// Best-effort browser location for the eSign audit trail. The server falls
// back to the IPV location when this is refused or slow.
function currentLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({})
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve({}),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    )
  })
}

/**
 * Optional Aadhaar eSign after Video IPV.
 *  - choice:   ask the client whether to eSign now
 *  - Yes  ->   start Setu eSign and redirect to Setu's signing page
 *  - Setu sends the client back with ?esign_return=1 -> poll the status
 *  - completed: the signed PDF is emailed to the registered email (server side)
 *  - No   ->   straight to the congratulations screen
 */
export default function EsignStep({ applicationId, email, returning, onDone }) {
  // choice | starting | polling | completed | failed
  const [phase, setPhase] = useState(returning ? 'polling' : 'choice')
  const [message, setMessage] = useState('')
  const pollStart = useRef(0)

  const begin = useCallback(async () => {
    setMessage('')
    setPhase('starting')
    try {
      const location = await currentLocation()
      const result = await startEsign(applicationId, location)
      if (result.status === 'completed') {
        setPhase('completed')
        return
      }
      if (!result.signingUrl) throw new Error('Could not open the eSign page. Please try again.')
      window.location.href = result.signingUrl
    } catch (err) {
      setMessage(err.message)
      setPhase('failed')
    }
  }, [applicationId])

  // Poll after returning from Setu until the eSign is finalised.
  useEffect(() => {
    if (phase !== 'polling') return undefined
    let cancelled = false
    let timer
    pollStart.current = Date.now()

    const check = async () => {
      try {
        const result = await getEsignStatus(applicationId)
        if (cancelled) return
        if (result.status === 'completed') return setPhase('completed')
        if (['failed', 'name_mismatch', 'not_started'].includes(result.status)) {
          setMessage(
            result.message ||
              (result.status === 'not_started'
                ? 'The eSign has not been started yet.'
                : 'The eSign was not completed.'),
          )
          return setPhase('failed')
        }
      } catch (err) {
        if (cancelled) return
        // transient errors: keep polling until the time limit
        console.warn('eSign status check failed:', err.message)
      }
      if (Date.now() - pollStart.current > POLL_LIMIT_MS) {
        setMessage('We are still waiting for confirmation from the eSign provider. If you completed the eSign, the signed copy will reach your email shortly.')
        return setPhase('failed')
      }
      timer = setTimeout(check, POLL_MS)
    }
    check()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [phase, applicationId])

  if (phase === 'starting' || phase === 'polling') {
    return (
      <div className="animate-step flex flex-col items-center py-12 text-center">
        <span className="spinner spinner-lg h-14 w-14" />
        <p className="mt-6 font-display text-base font-semibold text-ink">
          {phase === 'starting' ? 'Preparing your application for eSign' : 'Confirming your eSign'}
        </p>
        <p className="mt-2 max-w-xs text-xs text-ink-muted">
          {phase === 'starting'
            ? 'You will be taken to the Aadhaar eSign page in a moment.'
            : 'This usually takes a few seconds. Please keep this page open.'}
        </p>
      </div>
    )
  }

  if (phase === 'completed') {
    return (
      <div className="animate-step flex flex-col items-center text-center">
        <div className="animate-pop flex h-16 w-16 items-center justify-center rounded-full bg-good/15 text-good ring-1 ring-good/40">
          <CheckIcon className="h-8 w-8" animate />
        </div>
        <h1 className="mt-5 font-display text-xl font-bold tracking-tight text-ink">eSign completed</h1>
        <div className="mt-4 flex w-full items-start gap-2 rounded-xl panel p-3 text-left text-[0.76rem] leading-snug text-ink-muted">
          <MailIcon className="mt-0.5 h-4 w-4 shrink-0 text-brand-blue" />
          <span>
            Your signed account opening form has been emailed to{' '}
            <span className="font-semibold text-ink">{email || 'your registered email'}</span>.
          </span>
        </div>
        <button type="button" onClick={() => onDone(true)} className={`${PRIMARY_BTN} mt-6`}>
          Continue
          <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    )
  }

  if (phase === 'failed') {
    return (
      <div className="animate-step flex flex-col items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-bad/12 text-bad ring-1 ring-bad/40">
          <InfoIcon className="h-8 w-8" />
        </div>
        <h1 className="mt-5 font-display text-xl font-bold tracking-tight text-ink">eSign not completed</h1>
        {message && <p className="mt-2 max-w-sm text-[0.8rem] leading-relaxed text-ink-muted">{message}</p>}
        <div className="mt-6 w-full space-y-2">
          <button type="button" onClick={begin} className={PRIMARY_BTN}>
            Try eSign again
          </button>
          <button type="button" onClick={() => setPhase('polling')} className={SECONDARY_BTN}>
            Check status again
          </button>
          <button type="button" onClick={() => onDone(false)} className={SECONDARY_BTN}>
            Skip for now
          </button>
        </div>
      </div>
    )
  }

  // choice
  return (
    <div className="animate-step flex flex-col items-center text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-bright/15 text-brand-blue ring-1 ring-brand-bright/40">
        <PenIcon className="h-8 w-8" />
      </div>
      <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand-bright/12 px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-[0.1em] text-brand-blue ring-1 ring-brand-blue/45">
        Step 4 · eSign
      </span>
      <h1 className="mt-3 font-display text-xl font-bold tracking-tight text-ink">
        Do you want to continue with eSign?
      </h1>
      <p className="mt-2 max-w-sm text-[0.82rem] leading-relaxed text-ink-muted">
        Sign your account opening form now with your Aadhaar OTP. Keep your Aadhaar-linked mobile
        handy. Once signed, a copy is emailed to{' '}
        <span className="font-semibold text-ink">{email || 'your registered email'}</span>.
      </p>
      <div className="mt-6 w-full space-y-2">
        <button type="button" onClick={begin} className={PRIMARY_BTN}>
          Yes, eSign now
          <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </button>
        <button type="button" onClick={() => onDone(false)} className={SECONDARY_BTN}>
          No, I&apos;ll do it later
        </button>
      </div>
    </div>
  )
}
