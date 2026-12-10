import { useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { confirmDialog, toast } from './ui/Feedback.jsx';

const SCOPE_NOTE = { 'institutes:read': 'Look up institutes', 'nstb:write': 'Add and update NSTB skill-test results', 'experience:write': 'Add and update experience (past assignments)' };
const when = (d) => d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never';

/**
 * Keys for software agents that feed data in through /api/agent, for the superadmin. A new key is
 * shown once, here; only its hash is kept. A revoked key stops working at once.
 */
export default function AgentKeysCard({ token }) {
  const [keys, setKeys] = useState(null);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState(Object.keys(SCOPE_NOTE));
  const [shown, setShown] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => { try { setKeys(await api('GET', '/agent/keys', null, token)); } catch (e) { setErr(e.message || 'Could not load the keys.'); } };
  useEffect(() => { load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    setBusy(true); setErr(''); setShown('');
    try {
      const r = await api('POST', '/agent/keys', { name, scopes }, token);
      setShown(r.key); setName(''); await load();
    } catch (e) { setErr(e.message || 'Could not make the key.'); } finally { setBusy(false); }
  };
  const revoke = async (k) => {
    const ok = await confirmDialog({ title: `Revoke “${k.name}”?`, message: 'Any agent using this key stops working at once. This cannot be undone; make a new key if it is needed again.', confirmLabel: 'Revoke', danger: true });
    if (!ok) return;
    try { await api('DELETE', `/agent/keys/${k.id}`, null, token); toast('Key revoked.'); setShown(''); await load(); }
    catch (e) { setErr(e.message || 'Could not revoke the key.'); }
  };
  const toggleScope = (s) => setScopes(x => x.includes(s) ? x.filter(y => y !== s) : [...x, s]);

  if (!keys) return err ? <div className="mt-admin"><div className="mt-err">{err}</div></div> : null;
  return (
    <section className="mt-admin" aria-label="Agent keys">
      <div className="mt-admin-head"><div>
        <div className="mt-admin-title">Agent keys</div>
        <div className="mt-admin-sub">Let software agents feed data in directly. An agent sends its key in the X-API-Key header and can do only what its key allows.</div>
      </div></div>
      <div className="mt-admin-body">
        <div className="mt-code-line" style={{ flexWrap: 'wrap' }}>
          <input className="tw-in" style={{ maxWidth: 240 }} value={name} maxLength={80} placeholder="Name, e.g. NSTB results agent" aria-label="Name of the new key" onChange={e => setName(e.target.value)} />
          {Object.entries(SCOPE_NOTE).map(([s, note]) => (
            <label key={s} className="tw-hint" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={scopes.includes(s)} onChange={() => toggleScope(s)} /> {note}</label>))}
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !name.trim() || !scopes.length} onClick={create}>Create key</button>
        </div>
        {shown && (
          <div className="mt-shown" role="status">
            <span className="mt-shown-code" style={{ wordBreak: 'break-all' }}>{shown}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard?.writeText(shown); toast('Copied.'); }}>Copy</button>
            <span className="mt-shown-note">Shown once. Copy it now and give it only to the agent that needs it.</span>
          </div>
        )}
        <div className="mt-admin-rule" />
        {keys.length === 0 ? <div className="tw-hint">No keys yet.</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl" style={{ width: '100%' }}>
              <thead><tr><th>Name</th><th>Key</th><th>Allowed</th><th>Last used</th><th>Status</th><th /></tr></thead>
              <tbody>{keys.map(k => (
                <tr key={k.id}>
                  <td>{k.name}</td>
                  <td><code>{k.key_prefix}…</code></td>
                  <td>{(k.scopes || []).map(s => SCOPE_NOTE[s] || s).join(', ')}</td>
                  <td>{when(k.last_used_at)}</td>
                  <td>{k.revoked_at ? `Revoked ${when(k.revoked_at)}` : 'Active'}</td>
                  <td>{!k.revoked_at && <button type="button" className="tw-link tw-link-danger" onClick={() => revoke(k)}>Revoke</button>}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
        {err && <div className="mt-err" role="alert">{err}</div>}
      </div>
    </section>
  );
}
