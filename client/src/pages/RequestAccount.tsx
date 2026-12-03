import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { BASE } from '../base';
import { formatDateTime } from '../format';
import { Mark, Sparkle } from '../components/Broadcast';

type Department = { id: number; name: string };
type Status = { status: 'pending' | 'approved' | 'rejected'; reason: string | null; username: string; requested_at: string; decided_at: string | null };

const BLANK = { username: '', firstname: '', middlename: '', lastname: '', position: '', department: '' };
const STAGES = ['Fill the form', 'Keep your code', 'Admin approves', 'Sign in'];
const BURST_COLORS = ['#fffd01', '#ffffff', '#e94e1b'];
type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** Sparkles that fall across the screen; remounted by key so they play again. */
function Burst() {
  return (
    <div className="burst" aria-hidden="true">
      {Array.from({ length: 26 }, (_, n) => (
        <span key={n} style={{ '--x': `${(n * 37) % 100}%`, '--d': `${(n % 7) * 90}ms`, '--r': `${(n % 5) * 70 - 140}deg`, '--s': `${14 + (n % 4) * 8}px`, '--c': BURST_COLORS[n % BURST_COLORS.length] } as Vars}>
          <Sparkle />
        </span>
      ))}
    </div>
  );
}

/** Before sign-in: staff ask for an account, then check whether an admin approved it. */
export function RequestAccount() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [defaultPassword, setDefaultPassword] = useState('12345');
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ username: string; code: string } | null>(null);
  const [card, setCard] = useState(BLANK);
  const [check, setCheck] = useState({ username: '', code: '' });
  const [checkError, setCheckError] = useState('');
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    void api('/account-requests/departments').then((r) => {
      if (r.success) {
        setDepartments(r.departments ?? []);
        setDefaultPassword(r.default_password ?? '12345');
      }
    });
  }, []);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const result = await api('/account-requests', { body: form });
    setBusy(false);
    if (!result.success) {
      setError(result.message ?? 'The request could not be sent.');
      return;
    }
    setCard(form);
    setSent({ username: result.username, code: result.code });
    setCheck({ username: result.username, code: result.code });
    setForm(BLANK);
  };

  const lookUp = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setCheckError('');
    setStatus(null);
    const result = await api(`/account-requests/status?username=${encodeURIComponent(check.username)}&code=${encodeURIComponent(check.code)}`);
    if (!result.success) {
      setCheckError(result.message ?? 'No request matches that username and code.');
      return;
    }
    setStatus(result as unknown as Status);
  };

  const field = (key: keyof typeof BLANK, label: string, options: { required?: boolean; max?: number; hint?: string } = {}) => (
    <label className="site-field">
      <span>{label}{options.required ? '' : <small> (optional)</small>}</span>
      <input value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} required={options.required} maxLength={options.max ?? 60} placeholder={options.hint} />
    </label>
  );

  const shown = sent ? card : form;
  const fullName = [shown.firstname, shown.middlename, shown.lastname].map((x) => x.trim()).filter(Boolean).join(' ');
  const initials = [shown.firstname, shown.lastname].map((x) => x.trim().charAt(0).toUpperCase()).join('') || '?';
  const departmentName = departments.find((d) => String(d.id) === shown.department)?.name ?? '';
  const stage = status?.status === 'approved' ? 3 : status ? 2 : sent ? 1 : 0;
  const cardState = status?.status ?? (sent ? 'pending' : 'draft');
  const cardLabel = { draft: 'Not sent yet', pending: 'Waiting for admin', approved: 'Approved', rejected: 'Not approved' }[cardState];
  const celebrate = status?.status === 'approved' ? 'approved' : sent ? `sent-${sent.code}` : '';

  return (
    <div className="site request-page">
      <header className="site-nav">
        <Link to="/login" className="site-brand">
          <img src={`${BASE}/img/logo.jpg`} alt="" />
          <span>RHU Queue</span>
        </Link>
        <div className="site-actions">
          <Link className="site-btn" to="/login">Back to sign in</Link>
        </div>
      </header>

      <section className="request sky">
        {celebrate && <Burst key={celebrate} />}
        <div className="site-wrap">
          <div className="request-intro">
            <h1 className="poster request-title">Join the team</h1>
            <p className="request-lede">Ask for a staff account. An admin checks it, then you sign in with <b>{defaultPassword}</b> and pick your own password.</p>
          </div>

          <ol className="request-track" aria-label="Your progress">
            {STAGES.map((label, index) => (
              <li key={label} className={index < stage ? 'done' : index === stage ? 'here' : ''} aria-current={index === stage ? 'step' : undefined}>
                <Mark on={index === stage}>{index < stage ? '✓' : String(index + 1).padStart(2, '0')}</Mark>
                <span>{label}</span>
              </li>
            ))}
          </ol>

          <div className="request-columns">
            <section className="paper">
              <h2>Request an account</h2>
              {sent ? (
                <div className="request-sent" role="status">
                  <p className="site-alert">Request sent. An admin will review it soon.</p>
                  <p className="request-label">Your request code</p>
                  <p className="poster request-code">{sent.code}</p>
                  <p className="request-note">Write it down. With <b>{sent.username}</b> and this code you can check your request.</p>
                  <p className="request-note">Once approved, sign in as <b>{sent.username}</b> with <b>{defaultPassword}</b>, then change your password.</p>
                  <button type="button" className="site-btn site-btn-ghost" onClick={() => { setSent(null); setCard(BLANK); }}>Send another request</button>
                </div>
              ) : (
                <form onSubmit={(e) => void submit(e)}>
                  {error && <p className="site-alert site-alert-error" role="alert">{error}</p>}
                  <div className="request-grid">
                    <label className="site-field">
                      <span>Username</span>
                      <input value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} required maxLength={50} pattern="[\p{L}\p{N}._@\-]+" title="Letters, numbers and . _ @ - (no spaces)" placeholder="maria.santos" autoComplete="username" autoFocus />
                    </label>
                    <label className="site-field">
                      <span>Department</span>
                      <select value={form.department} onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))} required>
                        <option value="">Choose…</option>
                        {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </label>
                    {field('firstname', 'First name', { required: true })}
                    {field('middlename', 'Middle name')}
                    {field('lastname', 'Last name', { required: true })}
                    {field('position', 'Position', { hint: 'Nurse I' })}
                  </div>
                  <button className="site-btn site-btn-big request-send" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
                </form>
              )}
            </section>

            <div className="request-side">
              <div className={`crt id-card is-${cardState}`} aria-label="Preview of your account">
                <span className="id-card-tag">Staff ID preview</span>
                <div className="id-avatar">{initials}</div>
                <div className="id-info">
                  <b>{fullName || 'Your name'}</b>
                  <span>@{shown.username.trim() || 'username'}</span>
                  <span className="id-chips">
                    <i>{departmentName || 'Department'}</i>
                    {shown.position.trim() && <i>{shown.position.trim()}</i>}
                  </span>
                </div>
                <span className="id-state">{cardLabel}</span>
              </div>

              <section className="paper">
                <h2>Check a request</h2>
                <form onSubmit={(e) => void lookUp(e)}>
                  <label className="site-field"><span>Username</span><input value={check.username} onChange={(e) => setCheck((c) => ({ ...c, username: e.target.value }))} required maxLength={50} /></label>
                  <label className="site-field"><span>Request code</span><input className="request-code-input" value={check.code} onChange={(e) => setCheck((c) => ({ ...c, code: e.target.value.toUpperCase() }))} required maxLength={6} placeholder="ABC123" /></label>
                  <button className="site-btn request-send">Check</button>
                </form>
                {checkError && <p className="site-alert site-alert-error request-result" role="alert">{checkError}</p>}
                {status && (
                  <div className={`request-result request-status is-${status.status}`} role="status">
                    {status.status === 'pending' && <p><b>Waiting for an admin.</b> Sent {formatDateTime(status.requested_at)}.</p>}
                    {status.status === 'approved' && (
                      <>
                        <p><b>Approved.</b> Sign in as <b>{status.username}</b> with <b>{defaultPassword}</b>, then change your password.</p>
                        <Link className="site-btn" to="/login">Go to sign in</Link>
                      </>
                    )}
                    {status.status === 'rejected' && (
                      <p><b>Not approved.</b> {status.reason ? <>Reason: {status.reason}</> : 'No reason was given.'} You can send a new request.</p>
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
