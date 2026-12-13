import { useRef, useState } from 'react'
import { ArrowUpRight, Check, Clock3, Copy, FileUp, Link2, RotateCcw, Upload, X } from 'lucide-react'
import { api, auth, binary, bytes, message, type Ready, type Settings } from '../api'
import { Expiry, FileInfo, Progress, Spinner, useRemaining } from './FileInfo'

function readTransfer(): Ready | null {
  try {
    const value = JSON.parse(sessionStorage.getItem('share.transfer') || 'null')
    if (value && /^\d{6}$/.test(value.code) && Date.parse(value.expiresAt) > Date.now()) return value
  } catch { /* Storage can be disabled in private browsing. */ }
  return null
}
export default function Send({ settings }: { settings: Settings }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [ready, setReady] = useState<Ready | null>(readTransfer)
  const [phase, setPhase] = useState('')
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const [progress, setProgress] = useState(0)
  const [copied, setCopied] = useState('')
  const seconds = useRemaining(ready?.expiresAt)
  function remember(value: Ready | null) {
    setReady(value)
    try { if (value) sessionStorage.setItem('share.transfer', JSON.stringify(value)); else sessionStorage.removeItem('share.transfer') } catch { /* Keep current session in memory. */ }
  }
  function select(items: FileList | null) {
    if (!items?.length) return
    setError('')
    if (items.length !== 1) { setError('Choose one file per transfer.'); return }
    const next = items[0]
    if (next.size > settings.maxBytes) { setError('Choose a file up to ' + bytes(settings.maxBytes) + '.'); return }
    setFile(next)
  }
  async function create() {
    if (!file || phase) return
    setPhase('Preparing transfer'); setError(''); setProgress(0)
    let pending: Pick<Ready, 'id' | 'ownerToken'> | undefined
    try {
      const reservation = await api<Pick<Ready, 'id' | 'ownerToken'>>('/transfers', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, size: file.size, mime: file.type || 'application/octet-stream' }) })
      pending = reservation
      const path = '/transfers/' + reservation.id
      setPhase('Uploading file')
      await binary(path + '/content', file, reservation.ownerToken, setProgress)
      setPhase('Verifying file')
      const active = await api<Pick<Ready, 'code' | 'expiresAt'>>(path + '/complete', { method: 'POST', headers: auth(reservation.ownerToken) })
      remember({ ...reservation, ...active, filename: file.name })
      setFile(null)
    } catch (e) {
      setError(message(e))
      if (pending) void api('/transfers/' + pending.id, { method: 'DELETE', headers: auth(pending.ownerToken) }).catch(() => {})
    } finally { setPhase('') }
  }
  async function cancel() {
    if (!ready) return
    setPhase('Cancelling'); setError('')
    try { await api('/transfers/' + ready.id, { method: 'DELETE', headers: auth(ready.ownerToken) }); remember(null); setCopied(''); setError('Transfer cancelled.') }
    catch (e) { setError(message(e)) } finally { setPhase('') }
  }
  async function copy(link: boolean) {
    if (!ready) return
    const url = new URL(location.pathname, location.origin)
    url.hash = 'receive=' + ready.code
    try { await navigator.clipboard.writeText(link ? url.href : ready.code); setCopied(link ? 'link' : 'code'); setError('') }
    catch { setError('Copy unavailable. Select the six-digit code and copy it manually.') }
  }
  if (ready) return <section className="result">
    <span className="success-icon"><Check size={23}/></span><h2>Your transfer code</h2><p className="result-name">{ready.filename}</p>
    <div className="display-code">{ready.code.slice(0,3)} {ready.code.slice(3)}</div><Expiry seconds={seconds}/>
    <div className="two-actions"><button disabled={!seconds} onClick={() => copy(false)}><Copy/>{copied === 'code' ? 'Copied' : 'Copy code'}</button><button disabled={!seconds} onClick={() => copy(true)}><Link2/>{copied === 'link' ? 'Copied' : 'Copy receive link'}</button></div>
    <div className="result-actions"><button disabled={!!phase} onClick={() => { remember(null); setError(''); setCopied('') }}><RotateCcw/>New transfer</button><button disabled={!seconds || !!phase} onClick={cancel}>{phase || 'Cancel transfer'}</button></div>
    {error && <p role="status" className="notice">{error}</p>}
  </section>
  return <section>
    <input className="sr-only" type="file" ref={input} aria-label="Choose file" tabIndex={-1} onChange={e => { select(e.target.files); e.target.value = '' }}/>
    <div className={'drop-area' + (drag ? ' dragging' : '')} onDragOver={e => { e.preventDefault(); if (!phase) setDrag(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }}
      onDrop={e => { e.preventDefault(); setDrag(false); if (!phase) select(e.dataTransfer.files) }}>
      {file ? <><FileInfo name={file.name} size={file.size} mime={file.type}/><div className="file-actions"><button disabled={!!phase} onClick={() => input.current?.click()}>Replace file</button><button disabled={!!phase} onClick={() => { setFile(null); setError('') }}><X size={13}/>Remove</button></div></> :
      <><div className="paper-icon" aria-hidden><span/><i/><b><FileUp size={34} strokeWidth={1.45}/></b></div>
      <h2>Drop your file here</h2><p>or <button className="browse" onClick={() => input.current?.click()}>browse files</button></p>
      <small>Up to {bytes(settings.maxBytes)} per file</small></>}
    </div>
    {phase && <Progress label={phase} value={progress}/>}
    {error && <p role="status" className="notice">{error}</p>}
    <button className="primary" disabled={!!phase} onClick={file ? create : () => input.current?.click()}>{phase ? <Spinner/> : <Upload size={17}/>}<span>{phase || 'Create transfer'}</span><ArrowUpRight size={17}/></button>
    <p className="hint"><Clock3 size={14}/>Transfers expire after {settings.ttlMinutes} minutes</p>
  </section>
}
