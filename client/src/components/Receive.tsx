import { useState } from 'react'
import { ArrowDownToLine, ArrowRight, Clock3, Hash, Search } from 'lucide-react'
import { api, binary, message, type PublicFile } from '../api'
import { Expiry, FileInfo, Progress, Spinner, useRemaining } from './FileInfo'

export default function Receive({ initial, ttl }: { initial: string; ttl: number }) {
  const [code, setCode] = useState(initial)
  const [file, setFile] = useState<PublicFile | null>(null)
  const [phase, setPhase] = useState('')
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState(0)
  const seconds = useRemaining(file?.expiresAt)
  async function find() {
    setNotice(''); setFile(null)
    if (code.length !== 6) { setNotice('Enter all six digits of the transfer code.'); return }
    setPhase('Finding file')
    try { setFile(await api<PublicFile>('/transfers/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })) }
    catch (e) { setNotice(message(e)) } finally { setPhase('') }
  }
  async function download() {
    if (!file) return
    setPhase('Downloading'); setProgress(0); setNotice('')
    try {
      const blob = await binary('/transfers/download', null, null, setProgress, code)
      if (blob.size !== file.size) throw new Error('Download interrupted. Please try again.')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = file.filename; document.body.append(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setNotice('File downloaded.')
    } catch (e) { setNotice(message(e)) } finally { setPhase('') }
  }
  if (file) return <section className="result"><span className="success-icon"><ArrowDownToLine size={23}/></span><h2>Ready to download</h2>
    <FileInfo name={file.filename} size={file.size} mime={file.mime}/><Expiry seconds={seconds}/>
    {phase && <Progress value={progress} label={phase}/>}
    <button className="primary" disabled={!seconds || !!phase} onClick={download}>{phase ? <Spinner/> : <ArrowDownToLine/>}<span>{phase || 'Download file'}</span><ArrowRight/></button>
    <button className="text-action" disabled={!!phase} onClick={() => { setFile(null); setCode(''); setNotice('') }}>Enter another code</button>
    {notice && <p role="status" className="notice">{notice}</p>}</section>
  return <form onSubmit={e => { e.preventDefault(); void find() }}><div className="receive-area">
    <span className="file-icon"><Hash size={22}/></span><h2><label htmlFor="code">Enter transfer code</label></h2>
    <p>Use the six digits from the sender.</p><input id="code" className="code-input" inputMode="numeric" autoComplete="off"
      placeholder="000 000" disabled={!!phase} value={code.slice(0,3) + (code.length > 3 ? ' ' + code.slice(3) : '')}
      onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0,6)); setNotice('') }}/></div>
    {notice && <p role="status" className="notice">{notice}</p>}
    <button className="primary" disabled={!!phase}>{phase ? <Spinner/> : <Search size={17}/>}<span>{phase || 'Find file'}</span><ArrowRight size={17}/></button>
    <p className="hint"><Clock3 size={14}/>Transfers expire after {ttl} minutes</p></form>
}
