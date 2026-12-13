import { useEffect, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Github, LaptopMinimal, Moon, Smartphone, Sun } from 'lucide-react'
import { api, type Settings } from './api'
import Send from './components/Send'
import Receive from './components/Receive'

const repo = 'https://github.com/parthgupta-5/share-files'
const sharedCode = /^#receive=(\d{6})$/.exec(location.hash)?.[1] || ''
const modes = ['send', 'receive'] as const
type Mode = typeof modes[number]
function initialDark() {
  try {
    const saved = localStorage.getItem('share.theme')
    if (saved) return saved === 'dark'
  } catch { /* Follow the system preference if storage is unavailable. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches
}

export default function App() {
  const [tab, setTab] = useState<Mode>(sharedCode ? 'receive' : 'send')
  const [dark, setDark] = useState(initialDark)
  const [settings, setSettings] = useState<Settings>({ maxBytes: 50_000_000, ttlMinutes: 30 })
  const [offline, setOffline] = useState(false)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  function refreshSettings() {
    api<Settings>('/config').then(value => { setSettings(value); setOffline(false) }).catch(() => setOffline(true))
  }
  useEffect(() => {
    if (sharedCode) history.replaceState(null, '', location.pathname + location.search)
    refreshSettings()
    window.addEventListener('online', refreshSettings)
    return () => window.removeEventListener('online', refreshSettings)
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  function theme() {
    setDark(!dark)
    try { localStorage.setItem('share.theme', dark ? 'light' : 'dark') } catch { /* Apply theme for this visit. */ }
  }
  return <div className="site"><header className="mast"><nav className="frame flex items-center justify-between" aria-label="Main navigation">
    <a className="brand" href="./" aria-label="Share home"><span className="mark"><ArrowLeftRight size={19}/></span>Share.</a>
    <div className="nav-tools"><a href={repo} target="_blank" rel="noreferrer"><Github size={16}/>GitHub<ArrowUpRight size={13}/></a><i/><button className="theme" onClick={theme} aria-label={'Switch to ' + (dark ? 'light' : 'dark') + ' mode'}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button></div>
  </nav></header>
  <main className="frame main-grid"><div className="hero">
    <div className="route" aria-hidden><LaptopMinimal size={21} strokeWidth={1.5}/><span/><ArrowRight size={13}/><Smartphone size={17} strokeWidth={1.6}/></div>
    <h1>Files.<br/><span>From here to <br/>anywhere.</span></h1>
    <p>Send files between devices with a simple code. No accounts. No complications.</p>
  </div>
  <div className="transfer-card"><div className="tabs" role="tablist" aria-label="Transfer direction">{modes.map((mode, i) =>
    <button key={mode} ref={el => { tabs.current[i] = el }} id={'tab-' + mode} role="tab" aria-selected={tab === mode} aria-controls={'panel-' + mode}
      tabIndex={tab === mode ? 0 : -1} onClick={() => setTab(mode)} onKeyDown={e => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
        e.preventDefault()
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : 1 - i
        setTab(modes[next]); tabs.current[next]?.focus()
      }}>{mode === 'send' ? <ArrowUpRight/> : <ArrowDownLeft/>}{mode === 'send' ? 'Send Files' : 'Receive Files'}</button>)}</div>
    {offline && <p role="status" className="notice">Could not load transfer settings. <button className="browse" onClick={refreshSettings}>Try again</button></p>}
    <div id="panel-send" role="tabpanel" aria-labelledby="tab-send" hidden={tab !== 'send'}><Send settings={settings}/></div>
    <div id="panel-receive" role="tabpanel" aria-labelledby="tab-receive" hidden={tab !== 'receive'}><Receive initial={sharedCode} ttl={settings.ttlMinutes}/></div>
  </div></main>
  <footer className="frame"><div><span className="footer-mark"><ArrowLeftRight size={14}/></span>Simple. Private. Temporary.</div><a href={repo} target="_blank" rel="noreferrer">GitHub repository <ArrowUpRight size={13}/></a></footer></div>
}
