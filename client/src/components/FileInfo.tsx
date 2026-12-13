import { Clock3, File, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bytes } from '../api'

export function FileInfo({ name, size, mime }: { name: string; size: number; mime: string }) {
  return <div className="file-info"><span className="file-icon"><File size={23}/></span><div className="min-w-0"><strong>{name}</strong><small>{bytes(size)} · {mime || 'application/octet-stream'}</small></div></div>
}
export function useRemaining(expiresAt?: string) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!expiresAt) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [expiresAt])
  return expiresAt ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000)) : 0
}
export function Expiry({ seconds }: { seconds: number }) {
  return <p className="hint"><Clock3 size={14}/>{seconds ? 'Expires in ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : 'Transfer expired'}</p>
}
export function Progress({ value, label }: { value: number; label: string }) {
  return <div className="progress"><div><span>{label}</span><span>{value}%</span></div><progress aria-label={label} value={value} max={100}/></div>
}
export function Spinner() { return <LoaderCircle className="spin" size={17} aria-hidden/> }
