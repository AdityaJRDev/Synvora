import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Globe, Network, Radio, Users, Wifi, X } from 'lucide-react'
import './Team.css'

function Panel({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => { ref.current.showModal() }, [])
  return <dialog className="teamPanel" ref={ref} onCancel={close} aria-label={title}>
    <div className="row"><div className="eyebrow"><Network/> PRIVATE SESSION</div>
      <button onClick={close} title="Close"><X/></button></div>
    <h2>{title}</h2>
    {children}
  </dialog>
}

export function JoinTeam({ close, open }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const parts = code.trim().split('~')
  const [version, address, port] = parts
  const internet = version === 'synvora7'
  const valid = parts.length === 5 && (internet
    ? /^(wss:\/\/[a-z0-9.-]+|ws:\/\/127\.0\.0\.1:\d{4,5})$/.test(address) && /^[\w-]{43}$/.test(port)
    : version === 'synvora6' && /^[\d.]{7,15}$/.test(address) && /^\d{4,5}$/.test(port))
  function join(e) {
    e.preventDefault()
    if (version === 'synvora5') return setError('Ask the host to upgrade to the same Synvora version and send a new code.')
    if (!valid) return setError('Paste the full Synvora invite code.')
    if (!/^[\p{L}\p{M}\p{N} ._-]{1,32}$/u.test(name.trim())) return setError('Use letters, numbers, spaces, dots, dashes or underscores.')
    open({ name: 'Team session', displayName: name.trim(), invite: code.trim() })
  }
  return <Panel title="Join team" close={close}>
    <form className="stack" onSubmit={join}>
      <p>Use a private invite from a trusted host. Internet invites include the relay address. Network invites need the same Wi-Fi or VPN.</p>
      <label>Display name<input required maxLength="32" value={name} placeholder="How teammates will see you" onChange={e => setName(e.target.value)}/></label>
      <label>Invite code<textarea required rows="3" maxLength="2500" autoComplete="off" spellCheck="false"
        placeholder="Paste your one-time code" value={code} onChange={e => setCode(e.target.value)}/></label>
      {valid && (internet ? <div className="relayInfo"><p className="teamAddress">Internet · {address}</p>
        <p>Check this address with the host. The relay can see your IP address and connection times. Compare the six digits before approval.</p>
      </div> : <p className="teamAddress">Host · {address}:{port}</p>)}
      <p>The host stores your saves and messages. Leaving or reloading requires a new invite.</p>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!name.trim() || !code.trim()}><Users/> Request access</button>
    </form>
  </Panel>
}

export function ShareTeam({ state, close, code, setCode }) {
  const { sharing, connection } = state
  const [networks, setNetworks] = useState(null)
  const [address, setAddress] = useState('')
  const [internet, setInternet] = useState(false)
  const [relay, setRelay] = useState('')
  const [preset, setPreset] = useState('')
  const [community, setCommunity] = useState('')
  const [custom, setCustom] = useState(false)
  const [role, setRole] = useState('viewer')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const field = useRef(null)
  useEffect(() => {
    if (!connection) return
    connection.timeout(5000).emitWithAck('share-control', { action: 'options' }).then(result => {
      setNetworks(result.networks)
      setCommunity(result.community)
      setCustom(!result.relay)
      setPreset(result.relay || '')
      setRelay(result.relay || '')
      setAddress(result.networks[0]?.address || '')
    }).catch(() => setError('Cannot load available networks. Reopen Share.'))
  }, [connection])
  async function act(action, id) {
    setBusy(true)
    setError('')
    setNotice('')
    const route = internet ? { mode: 'internet', relay: relay.trim().toLowerCase().replace(/\/$/, '') } : { address }
    const result = await state.send('share-control', { action, id, role, ...route }, setError)
    if (result?.invitation) setCode(result.invitation)
    if (result && action === 'stop') { setCode(''); close() }
    setBusy(false)
  }
  async function copy() {
    field.current.select()
    try {
      await navigator.clipboard.writeText(code)
      setNotice('Copied. Send the code privately to one teammate.')
    } catch { setNotice('Code selected. Press Ctrl+C to copy.') }
  }
  return <Panel title={sharing ? 'Manage team' : 'Share workspace'} close={close}>
    <div className="stack">
      {!sharing ? <>
        <div className="teamRoutes" role="group" aria-label="Connection">
          <button disabled={busy} aria-pressed={!internet} onClick={() => { setInternet(false); setError('') }}><Wifi/> Wi-Fi / VPN</button>
          <button disabled={busy} aria-pressed={internet} onClick={() => { setInternet(true); setError('') }}><Globe/> Internet</button>
        </div>
        {internet ? <>
          <p>Invite teammates on other networks. Your computer keeps the project. Guests connect using your invite.</p>
          {custom ? <>
            <label>Synvora Relay address<input autoComplete="off" autoCapitalize="off" spellCheck="false" maxLength={256}
              placeholder="wss://relay.example.org" disabled={busy} value={relay} onChange={e => setRelay(e.target.value)}/></label>
            <p>Use a trusted Synvora Relay v1 server. Your provider’s hosting limits and charges apply.</p>
            {preset && <button disabled={busy} onClick={() => { setRelay(preset); setCustom(false); setError('') }}>Use default relay</button>}
          </> : <div className="relayInfo">
            <div className="row"><strong>{preset === community ? 'Synvora Community' : 'Your configured relay'}</strong>
              {preset === community && <span className="guestRole">Free beta</span>}</div>
            <span className="teamAddress">{preset}</span>
            <p>{preset === community ? 'Shared capacity. If full, try later or use your own relay.' : 'Your provider’s hosting limits apply.'}</p>
            <button disabled={busy} onClick={() => { setCustom(true); setRelay(''); setError('') }}>Use another relay</button>
          </div>}
          <p>Traffic is encrypted between teammates. The relay sees IP addresses and connection times.</p>
        </> : <>
        <p>On campus, choose the Wi-Fi adapter. From home, connect both devices to a private VPN first, then choose its adapter.</p>
        {networks?.length === 0 ? <p role="alert">No private IPv4 address found. Connect to Wi-Fi or a private VPN and reopen Share.</p> :
          <label>Network<select value={address} onChange={e => setAddress(e.target.value)}>
            {networks?.map(n => <option key={n.address} value={n.address}>{n.label} · {n.address}</option>)}
          </select></label>}
        </>}
        <p>Up to four approved guests can read active files, chat history, member names and shared console output. Keep this window open. Sharing ends after 8 hours or when you leave.</p>
        <button className="primary" disabled={busy || !(internet ? relay.trim() : address)} onClick={() => act('start')}><Radio/> {busy ? 'Connecting…' : 'Start sharing'}</button>
      </> : <>
        <div className="row"><span className="teamAddress">{sharing.relay ? 'Internet · ' + sharing.relay : sharing.address + ':' + sharing.port}</span>
          <button className="stopTeam" disabled={busy} onClick={() => act('stop')}>Stop sharing</button></div>
        {sharing.relay && <p role="status">{sharing.relayStatus === 'reconnecting'
          ? 'Reconnecting to relay… Keep this window open.' : 'Relay connected. Keep this project open and your computer awake.'}</p>}
        {sharing.guests.length > 0 && <section className="guestList">
          <h3>Guests · {sharing.guests.length}/4</h3>
          {sharing.guests.map(g => <div key={g.id} className="row">
            <div><strong>{g.name}</strong><p>{g.role} · {g.check || g.status}</p></div>
            <div className="spacer"/>
            {g.status === 'pending' && <button className="primary" disabled={busy} onClick={() => act('approve', g.id)}><Check/>Approve</button>}
            <button disabled={busy} onClick={() => act('remove', g.id)}>{g.status === 'pending' ? 'Decline' : 'Remove'}</button>
          </div>)}
          {sharing.guests.some(g => g.status === 'pending') && <p>Ask your teammate to read out their six digits. Approve only if the numbers match.</p>}
        </section>}
        {sharing.expires && code ? <>
          <label>One-time {sharing.role} invite · expires at {new Date(sharing.expires).toLocaleTimeString()}
            <textarea ref={field} rows="2" readOnly value={code} onFocus={e => e.target.select()}/></label>
          <div className="row"><button onClick={() => act('cancel')}>Cancel invite</button>
            <button className="primary" onClick={copy}><Copy/>Copy invite</button></div>
          <p role="status">{notice || 'Ask your teammate to choose Join team in Synvora and paste the code.'}</p>
        </> : sharing.guests.length < 4 && <>
          <label>Guest role<select value={role} onChange={e => setRole(e.target.value)}>
            <option value="viewer">Viewer · read and chat</option>
            <option value="editor">Editor · create, edit and run saved JavaScript, TypeScript, Python or SQL</option>
          </select></label>
          <button className="primary" disabled={busy || sharing.relayStatus === 'reconnecting'} onClick={() => act('invite')}><Users/> Create invite</button>
          <p>Each code works once for 10 minutes. You approve each request here. Close this panel to keep working.</p>
        </>}
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </Panel>
}
