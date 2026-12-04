import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, query } from '../api';
import { useSession } from '../auth';
import { OfflineBanner } from '../components/OfflineBanner';
import { formatDateTime } from '../format';
import { useServerOnline } from '../socket';

type Category = 'regular' | 'priority' | 'emergency';

function useIssue(endpoint: string, back: string) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Ticket numbers come from the server, so the kiosk cannot issue any while offline. */
  const online = useServerOnline();
  const issue = async (body: Record<string, unknown>): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError('');
    const result = await api(endpoint, { body });
    setBusy(false);
    if (!result.success) {
      setError(result.message ?? 'Failed to issue ticket. Please try again.');
      return;
    }
    // The return code travels in history state, not the address, so it never shows up in the browser's history list.
    navigate(`/ticket${query({ department_id: result.department_id, queue_number: result.queue_number, back })}`, { state: { code: result.code } });
  };
  return { busy: busy || !online, error, issue };
}

function KioskFrame({ title, subtitle, error, children }: { title: string; subtitle: string; error: string; children: React.ReactNode }) {
  const { user, logout } = useSession();
  return (
    <div className="kiosk">
      <OfflineBanner detail="Tickets cannot be issued right now. Please ask the staff at the counter." />
      <div className="kiosk-card">
        <h1>{title}</h1>
        <p className="muted">{subtitle}</p>
        {error && <p className="notice notice-error" style={{ marginTop: '1rem' }}>{error}</p>}
        {children}
        {user && (
          <p className="muted" style={{ marginTop: '1.5rem', fontSize: '0.85rem' }}>
            Signed in as {user.username}.{' '}
            {user.view_mode === 'for_customer' ? (
              <button className="btn btn-sm" onClick={() => void logout()}>Logout</button>
            ) : (
              <Link to="/">Back to the console</Link>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

const LABELS: Record<Category, [string, string]> = {
  regular: ['Regular', 'General patients'],
  priority: ['Priority', 'Senior, PWD, pregnant'],
  emergency: ['Emergency', 'Needs urgent care'],
};

function Buttons({ categories, busy, onPick }: { categories: Category[]; busy: boolean; onPick: (category: Category) => void }) {
  return (
    <div className="kiosk-buttons">
      {categories.map((category) => (
        <button key={category} className={`kiosk-btn ${category}`} disabled={busy} onClick={() => onPick(category)}>
          {LABELS[category][0]}
          <small>{LABELS[category][1]}</small>
        </button>
      ))}
    </div>
  );
}

/** Public Waiting Area ticket machine. Dental tickets queue here too, with their own numbers. */
export function KioskWaiting() {
  const { user } = useSession();
  const { busy, error, issue } = useIssue('/kiosk/waiting', '/kiosk/waiting');
  const all: Category[] = ['regular', 'priority', 'emergency'];
  return (
    <KioskFrame title="Take a queue number" subtitle="Tap the button that matches your visit. Your ticket will print next." error={error}>
      <div className="kiosk-group">
        <h2>Consultation (Waiting Area)</h2>
        <Buttons categories={all} busy={busy} onPick={(category) => void issue({ ticket_group: 'waiting', category })} />
      </div>
      <div className="kiosk-group">
        <h2>Dental</h2>
        <Buttons categories={all} busy={busy} onPick={(category) => void issue({ ticket_group: 'dental', category })} />
      </div>
      {user?.is_superadmin && (
        <div className="kiosk-group no-print">
          <button className="btn" disabled={busy} onClick={() => void issue({ ticket_group: 'waiting', category: 'regular', generate_test_number: true })}>
            Generate a test number (superadmin)
          </button>
          <p className="muted" style={{ fontSize: '0.8rem', marginTop: '0.3rem' }}>A test number is a real ticket in the waiting queue.</p>
        </div>
      )}
    </KioskFrame>
  );
}

export function KioskAbtc() {
  const { busy, error, issue } = useIssue('/kiosk/abtc', '/kiosk/abtc');
  return (
    <KioskFrame title="ABTC queue number" subtitle="Animal Bite Treatment Center. Tap to take your number." error={error}>
      <div className="kiosk-group">
        <Buttons categories={['regular', 'priority']} busy={busy} onPick={(category) => void issue({ category })} />
      </div>
    </KioskFrame>
  );
}

/** Seconds the ticket stays on screen after printing before the kiosk is ready for the next patient. */
const RETURN_AFTER_S = 8;
const PRINTED_KEY = 'rhuq-printed-tickets';

/** Tickets this kiosk already printed, so a reload or restored tab never prints a duplicate. */
function printedTickets(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(PRINTED_KEY) ?? '[]');
  } catch {
    return [];
  }
}
function markPrinted(key: string): void {
  try {
    sessionStorage.setItem(PRINTED_KEY, JSON.stringify([...printedTickets().slice(-49), key]));
  } catch {
    // Storage blocked: a reload may print the ticket again.
  }
}

/** Printable ticket. Prints once, then goes back to the kiosk on its own so the next patient never sees it. */
export function Ticket() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [ticket, setTicket] = useState<Record<string, any> | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const back = params.get('back')?.startsWith('/kiosk/') ? params.get('back')! : '/kiosk/waiting';
  // Older links carried the code in the address; new ones in history state.
  const code = (location.state as { code?: string } | null)?.code ?? params.get('code');
  const departmentId = params.get('department_id');
  const queueNumber = params.get('queue_number');

  useEffect(() => {
    void api(`/ticket${query({ department_id: departmentId, queue_number: queueNumber, code })}`).then(setTicket);
  }, [departmentId, queueNumber, code]);
  useEffect(() => {
    if (!ticket) {
      return;
    }
    const startCountdown = (): void => setLeft((current) => current ?? RETURN_AFTER_S);
    const key = `${departmentId}:${ticket.queue_number}:${code ?? ''}`;
    if (!ticket.success || printedTickets().includes(key)) {
      startCountdown();
      return;
    }
    const timer = window.setTimeout(() => {
      // Recorded as it prints, not before, so a cancelled timer never counts as printed.
      markPrinted(key);
      window.print();
      startCountdown();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [ticket]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (left === null) {
      return;
    }
    if (left <= 0) {
      // Replace, so Back cannot bring the ticket (and its return code) up again.
      navigate(back, { replace: true });
      return;
    }
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left, back, navigate]);

  if (!ticket) {
    return <div className="center-screen muted">Preparing your ticket</div>;
  }
  return (
    <div className="kiosk ticket-page">
      <div>
        {ticket.success ? (
          <div className="ticket">
            <strong>RHU Queue Ticket</strong>
            <p className="muted">{ticket.department_name}</p>
            <div className="ticket-number">{ticket.queue_number}</div>
            {ticket.return_code && (
              <>
                <p className="muted">Return code</p>
                <div className="ticket-code">{ticket.return_code}</div>
              </>
            )}
            <p className="muted" style={{ marginTop: '0.75rem', fontSize: '0.8rem' }}>
              {formatDateTime(ticket.printed_at)}
              <br />
              Keep this ticket. Show the return code if you are asked to come back.
            </p>
          </div>
        ) : (
          <p className="notice notice-error">{ticket.message ?? 'Ticket not found.'}</p>
        )}
        <div className="row no-print" style={{ justifyContent: 'center', marginTop: '1rem' }}>
          {ticket.success && <button className="btn" onClick={() => window.print()}>Print again</button>}
          <Link className="btn btn-primary" to={back} replace style={{ textDecoration: 'none' }}>Done</Link>
        </div>
        {left !== null && <p className="ticket-return no-print" role="status">Back to the start in {left}…</p>}
      </div>
    </div>
  );
}
