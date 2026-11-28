import { useEffect, useState } from 'react'
import { gstBreakdown, isTamilNadu, money } from '../data/phase1.js'
import { ArrowRightIcon, BankIcon, CheckIcon, InfoIcon, LockIcon } from '../components/icons.jsx'
import { createRazorpayOrder, submitPayment, verifyRazorpayPayment } from '../lib/api.js'

const INPUT_CLASS =
  'w-full rounded-lg fill px-3 py-2.5 text-sm text-ink outline-none ring-1 ring-transparent placeholder:text-ink-faint focus:ring-brand-blue/60'

const PROVIDERS = ['Google Pay', 'PhonePe', 'Paytm', 'BHIM UPI', 'NEFT / IMPS / RTGS', 'Other']

// After a successful payment the client is moved on to the next step automatically.
const AUTO_ADVANCE_MS = 1800

const RAZORPAY_SRC = 'https://checkout.razorpay.com/v1/checkout.js'

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(true)
  return new Promise((resolve) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SRC}"]`)
    const script = existing || document.createElement('script')
    script.addEventListener('load', () => resolve(Boolean(window.Razorpay)))
    script.addEventListener('error', () => resolve(false))
    if (!existing) {
      script.src = RAZORPAY_SRC
      script.async = true
      document.body.appendChild(script)
    }
  })
}

function Row({ label, value, strong }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-0.5">
      <span className={strong ? 'text-sm font-bold text-ink' : 'text-[0.8rem] text-ink-muted'}>
        {label}
      </span>
      <span
        className={[
          'font-display tabular-nums',
          strong ? 'text-base font-bold text-ink' : 'text-[0.82rem] font-semibold text-ink',
        ].join(' ')}
      >
        ₹{value}
      </span>
    </div>
  )
}

function Field({ id, label, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[0.72rem] font-semibold text-ink-muted">
        {label} <span className="text-bad">*</span>
      </label>
      {children}
    </div>
  )
}

function MethodTab({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'flex-1 rounded-lg px-2 py-2 text-[0.74rem] font-bold tracking-wide transition-colors',
        active ? 'bg-brand-bright text-white shadow-[0_6px_18px_-8px_rgba(0,35,255,0.6)]' : 'text-ink-muted hover:text-ink',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

export default function PaymentStep({ applicationId, scheme, placeOfSupply, bank, alreadyPaid, onNext }) {
  // form | submitting | submitted
  const [state, setState] = useState(alreadyPaid ? 'submitted' : 'form')
  const [method, setMethod] = useState('razorpay') // razorpay | manual
  const [provider, setProvider] = useState('')
  const [otherProvider, setOtherProvider] = useState('')
  const [transactionId, setTransactionId] = useState('')
  const [reference, setReference] = useState('')
  const [justPaid, setJustPaid] = useState(false)
  const [error, setError] = useState('')
  const g = gstBreakdown(scheme.opening, placeOfSupply)
  const tn = isTamilNadu(placeOfSupply)
  const providerName = provider === 'Other' ? otherProvider.trim() : provider
  const canSubmit = providerName && transactionId.trim().length >= 6

  // Move on to the next step automatically once this visit's payment succeeds.
  useEffect(() => {
    if (state !== 'submitted' || !justPaid) return undefined
    const timer = setTimeout(onNext, AUTO_ADVANCE_MS)
    return () => clearTimeout(timer)
  }, [state, justPaid, onNext])

  function paid(ref) {
    setReference(ref)
    setJustPaid(true)
    setState('submitted')
  }

  async function submitManual(event) {
    event.preventDefault()
    setError('')
    setState('submitting')
    try {
      await submitPayment(applicationId, {
        providerName,
        transactionId: transactionId.trim(),
      })
      paid(transactionId.trim().toUpperCase())
    } catch (err) {
      setError(err.message)
      setState('form')
    }
  }

  async function payWithRazorpay() {
    setError('')
    setState('submitting')
    try {
      const loaded = await loadRazorpay()
      if (!loaded) throw new Error('Could not load Razorpay. Check your connection and try again.')
      const { data: order } = await createRazorpayOrder(applicationId)

      await new Promise((resolve, reject) => {
        const checkout = new window.Razorpay({
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: order.currency,
          name: order.name,
          description: order.description,
          image: '/aionion-logo.png',
          prefill: order.prefill,
          theme: { color: '#0023ff' },
          handler: async (result) => {
            try {
              await verifyRazorpayPayment(applicationId, result)
              paid(result.razorpay_payment_id)
              resolve()
            } catch (err) {
              reject(err)
            }
          },
          modal: { ondismiss: () => reject(new Error('Payment was cancelled.')) },
        })
        checkout.on('payment.failed', (response) => {
          reject(new Error(response?.error?.description || 'Payment failed. Please try again.'))
        })
        checkout.open()
      })
    } catch (err) {
      setError(err.message)
      setState('form')
    }
  }

  if (state === 'submitting') {
    return (
      <div className="animate-step flex flex-col items-center py-12 text-center">
        <span className="spinner spinner-lg h-14 w-14" />
        <p className="mt-6 font-display text-base font-semibold text-ink">
          {method === 'razorpay' ? 'Completing your payment' : 'Saving payment details'}
        </p>
        {method === 'razorpay' && (
          <p className="mt-2 text-xs text-ink-muted">Finish the payment in the Razorpay window.</p>
        )}
      </div>
    )
  }

  if (state === 'submitted') {
    return (
      <div className="animate-step flex flex-col items-center text-center">
        <div className="animate-pop flex h-16 w-16 items-center justify-center rounded-full bg-good/15 text-good ring-1 ring-good/40">
          <CheckIcon className="h-8 w-8" animate />
        </div>
        <h1 className="mt-5 font-display text-xl font-bold tracking-tight text-ink">
          {justPaid && method === 'razorpay' ? 'Payment successful' : 'Payment details submitted'}
        </h1>
        {reference && (
          <div className="mt-4 rounded-xl fill px-3 py-2 text-xs text-ink-muted">
            {method === 'razorpay' ? 'Payment ID' : 'Transaction ID'}{' '}
            <span className="font-display font-semibold tracking-wide text-ink">{reference}</span>
          </div>
        )}
        {justPaid && <p className="mt-3 text-xs text-ink-muted">Taking you to Video IPV…</p>}
        <button
          type="button"
          onClick={onNext}
          className="group mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-bright py-4 font-display text-sm font-bold tracking-wide text-white shadow-[0_16px_40px_-12px_rgba(0,35,255,0.32)] transition-[transform,background] hover:brightness-110 active:scale-[0.99]"
        >
          Continue to Video IPV
          <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    )
  }

  return (
    <form className="animate-step" onSubmit={submitManual}>
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-bright/12 px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-[0.1em] text-brand-blue ring-1 ring-brand-blue/45">
          Step 2 · Payment
        </span>
        <span className="text-[0.64rem] text-ink-faint">Chosen with your RM</span>
      </div>
      <h1 className="mt-2.5 font-display text-[1.35rem] font-bold leading-tight tracking-tight text-ink">
        Account opening charges
      </h1>

      {/* scheme + breakdown in one card */}
      <div className="mt-2.5 rounded-xl panel p-3">
        <div className="flex items-center justify-between">
          <span className="font-display text-[0.95rem] font-bold text-ink">
            {scheme.label}
            <span className="ml-2 text-[0.7rem] font-medium text-ink-faint">
              {scheme.highlight}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-brand-bright px-2.5 py-1 text-[0.58rem] font-bold uppercase tracking-wide text-white shadow-[0_4px_12px_-4px_rgba(47,61,255,0.9)]">
            Selected
          </span>
        </div>
        <div className="my-1.5 border-t hairline" />
        <Row label="Account opening charge" value={money(scheme.opening)} />
        {g.mode === 'intra' ? (
          <>
            <Row label="CGST @ 9%" value={money(g.cgst)} />
            <Row label="SGST @ 9%" value={money(g.sgst)} />
          </>
        ) : (
          <Row label="IGST @ 18%" value={money(g.igst)} />
        )}
        <div className="my-1.5 border-t hairline" />
        <Row label="Total payable now" value={money(g.total)} strong />
        <p className="mt-1.5 text-[0.66rem] leading-snug text-ink-faint">
          Place of supply <span className="font-semibold text-ink-muted">{placeOfSupply}</span> —{' '}
          {tn ? 'CGST 9% + SGST 9%' : 'IGST 18%'}.
        </p>
      </div>

      {/* bank restriction */}
      {bank && (
        <div className="mt-2.5 rounded-xl panel p-3">
          <div className="flex items-center gap-1.5 text-[0.62rem] font-bold uppercase tracking-[0.1em] text-ink-muted">
            <BankIcon className="h-3.5 w-3.5" />
            Pay only from this account
          </div>
          <p className="mt-2 font-display text-[0.85rem] font-semibold tracking-wide text-ink">
            {bank.name} · A/C ••••••{bank.accountLast4}
          </p>
          <p className="font-display text-[0.78rem] font-semibold tracking-wide text-ink-muted">
            {bank.ifsc} · {bank.holder}
          </p>
          <div className="mt-2 flex gap-1.5 rounded-lg bg-bad/[0.12] p-2 text-[0.68rem] leading-snug text-bad">
            <InfoIcon className="mt-0.5 h-3 w-3 shrink-0" />
            Funds from any other account are not accepted.
          </div>
        </div>
      )}

      {/* payment method */}
      <div className="mt-2.5 flex gap-1 rounded-xl fill p-1">
        <MethodTab active={method === 'razorpay'} onClick={() => { setMethod('razorpay'); setError('') }}>
          Pay online
        </MethodTab>
        <MethodTab active={method === 'manual'} onClick={() => { setMethod('manual'); setError('') }}>
          Already paid
        </MethodTab>
      </div>

      {method === 'razorpay' ? (
        <div className="mt-2.5 rounded-xl panel p-3 text-[0.74rem] leading-snug text-ink-muted">
          Pay <span className="font-semibold text-ink">₹{money(g.total)}</span> securely with UPI,
          net banking or card through Razorpay.
        </div>
      ) : (
        <div className="mt-2.5 space-y-2.5 rounded-xl panel p-3">
          <Field id="payment-provider" label="Provider name">
            <select
              id="payment-provider"
              className={INPUT_CLASS}
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            >
              <option value="">Select provider</option>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
          {provider === 'Other' && (
            <Field id="payment-provider-other" label="Provider">
              <input
                id="payment-provider-other"
                className={INPUT_CLASS}
                value={otherProvider}
                onChange={(e) => setOtherProvider(e.target.value)}
                placeholder="e.g. Amazon Pay"
                maxLength={100}
              />
            </Field>
          )}
          <Field id="payment-transaction" label="Transaction ID">
            <input
              id="payment-transaction"
              className={INPUT_CLASS}
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value.replace(/[^A-Za-z0-9/_-]/g, ''))}
              autoComplete="off"
              placeholder="UTR / UPI reference number"
              maxLength={64}
            />
          </Field>
        </div>
      )}

      {error && <p className="mt-2 text-[0.7rem] text-bad">{error}</p>}

      {method === 'razorpay' ? (
        <button
          type="button"
          onClick={payWithRazorpay}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-bright py-3 font-display text-sm font-bold tracking-wide text-white shadow-[0_14px_34px_-12px_rgba(0,35,255,0.4)] transition-[transform,filter] hover:brightness-110 active:scale-[0.99]"
        >
          <LockIcon className="h-4 w-4" />
          Pay ₹{money(g.total)}
        </button>
      ) : (
        <button
          type="submit"
          disabled={!canSubmit}
          className="mt-3 w-full rounded-xl bg-brand-bright py-3 font-display text-sm font-bold tracking-wide text-white shadow-[0_14px_34px_-12px_rgba(0,35,255,0.4)] transition-[transform,opacity,filter] hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
        >
          Submit
        </button>
      )}
    </form>
  )
}
