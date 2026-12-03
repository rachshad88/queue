import { BASE } from '../base';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { beginSession, useSession, type SessionUser } from '../auth';
import { prefetchFor } from '../prefetch';
import { OfflineBanner } from '../components/OfflineBanner';
import { Sparkle } from '../components/Broadcast';
import { Letters, useActiveSection, useScrollScenes } from '../components/ScrollScenes';
import { LandingJourney, SoundToggle } from './LoginJourney';
import { play } from '../sfx';

const REASONS: Record<string, string> = {
  another_device: 'You were signed out because this account signed in on another device.',
  inactive: 'You were signed out after 30 minutes without activity.',
  revoked: 'You were signed out because an administrator changed or deactivated your account.',
};

type LiveConfig = { departments?: { id: number; name: string }[]; admission_sections?: string[]; waiting_sections?: string[] };

/** The page's sections as TV channels: the number flashes up in the corner when one comes on. */
const CHANNELS: { id: string; label: string }[] = [
  { id: 'top', label: 'Sign in' },
  { id: 'how', label: 'How it works' },
  { id: 'tickets', label: 'Tickets' },
  { id: 'join', label: 'New staff' },
  { id: 'live-end', label: 'Live monitor' },
];
const CHANNEL_IDS = CHANNELS.map((c) => c.id);

/** A TV on-screen display: "CH 02 How it works", shown for a moment after each channel change. */
function ChannelDisplay({ active }: { active: string }) {
  const [shown, setShown] = useState<string | null>(null);
  // Nothing on first load: the display only answers a channel change.
  const initial = useRef<string | null>(active);
  useEffect(() => {
    if (active === initial.current) {
      return;
    }
    initial.current = null;
    setShown(active);
  }, [active]);
  const index = CHANNELS.findIndex((c) => c.id === shown);
  if (index < 0) {
    return null;
  }
  return (
    <div className="osd" key={shown} aria-hidden="true">
      <b>CH {String(index + 1).padStart(2, '0')}</b>
      <span>{CHANNELS[index].label}</span>
    </div>
  );
}

const scrollToId = (id: string): void => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

const manilaClock = (): { time: string; date: string } => {
  const now = new Date();
  return {
    time: now.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
    date: now.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase(),
  };
};

function useManilaClock(): { time: string; date: string } {
  const [clock, setClock] = useState(manilaClock);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(manilaClock()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return clock;
}

/** Shown while the console loads after a successful sign-in: a black screen counting up to 100%. */
function Loader({ duration }: { duration: number }) {
  const [percent, setPercent] = useState(1);
  useEffect(() => {
    let frame = 0;
    const started = performance.now();
    const tick = (now: number): void => {
      const progress = Math.min(1, (now - started) / duration);
      // Quick at first, slowing near the end.
      setPercent(Math.max(1, Math.round((1 - (1 - progress) ** 3) * 100)));
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [duration]);
  return (
    <div className="loader" role="status">
      <span className="loader-num" aria-hidden="true">{percent}%</span>
      <p className="loader-note">Opening your console</p>
    </div>
  );
}

export function Login() {
  const clock = useManilaClock();
  const usernameRef = useRef<HTMLInputElement>(null);
  const [services, setServices] = useState<LiveConfig | null>(null);
  useEffect(() => {
    void api<LiveConfig>('/live-config').then((config) => setServices(config)).catch(() => setServices(null));
  }, []);
  const siteRef = useRef<HTMLDivElement>(null);
  useScrollScenes(siteRef);
  const channel = useActiveSection(CHANNEL_IDS);
  const { user, refresh } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [destination, setDestination] = useState<string | null>(null);
  /** How long the loader runs after a successful sign-in, in ms; null while signed out. */
  const [loading, setLoading] = useState<number | null>(null);

  if (user && !busy) {
    return <Navigate to={destination ?? '/'} replace />;
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError('');
    play('start');
    const result = await api('/login', { body: { username, password }, quiet401: true });
    if (!result.success) {
      setError(result.message ?? 'Could not sign in.');
      play('error');
      setBusy(false);
      return;
    }
    setDestination(result.destination ?? '/');
    // Load the console and the other pages while the loader counts up.
    if (result.user) {
      beginSession(result.user as SessionUser, result.config);
      prefetchFor(result.user as SessionUser, { now: true });
    }
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));
    if (reducedMotion) {
      setLoading(700);
      play('arrive');
      await wait(700);
    } else {
      setLoading(3000);
      play('boost');
      await wait(1200);
      play('arrive');
      await wait(1800);
    }
    await refresh();
    setBusy(false);
    navigate(result.destination ?? '/', { replace: true });
  };

  const reason = REASONS[params.get('reason') ?? ''];
  const goToSignIn = (): void => {
    scrollToId('sign-in');
    usernameRef.current?.focus({ preventScroll: true });
  };
  const departmentNames = (services?.departments ?? []).map((d) => d.name).filter((name) => name !== 'WAITING AREA');
  const tickerItems = ['Take a number', 'Watch the wall', 'Hear your number', 'Proceed to your window', ...departmentNames];

  return (
    <div className="site landing" ref={siteRef}>
      <OfflineBanner detail="Cannot reach the queue server. Sign-in will work again once it is back." />
      {loading !== null && <Loader duration={loading} />}
      <ChannelDisplay active={channel} />

      <header className="site-nav">
        <div className="site-brand">
          <img src={`${BASE}/img/logo.jpg`} alt="" />
          <span>RHU Queue</span>
        </div>
        <nav className="site-menu" aria-label="On this page">
          {CHANNELS.slice(1, 4).map((c) => (
            <button key={c.id} type="button" className={channel === c.id ? 'on' : undefined} aria-current={channel === c.id ? 'location' : undefined} onClick={() => scrollToId(c.id)}>
              {c.label}
            </button>
          ))}
          <Link to="/manual">Manual</Link>
        </nav>
        <div className="site-actions">
          <SoundToggle />
          <a className="site-btn site-btn-ghost" href={`${BASE}/live`}>Live</a>
          <Link className="site-btn site-btn-ghost" to="/request-account">Request account</Link>
          <button type="button" className="site-btn" onClick={goToSignIn}>Sign in</button>
        </div>
      </header>

      <section className="hero sky" id="top" data-scene="exit">
        <div className="site-wrap hero-inner">
          <div className="hero-head">
            <p className="on-air" aria-hidden="true">
              <span className="on-air-dot" />
              On air <b>{clock.time}</b> <span>{clock.date}</span>
            </p>
            <h1 className="hero-title">
              <span className="poster"><Letters text="RHU Queueing" /></span>
              <span className="poster poster-white hero-subtitle">Management System v2</span>
            </h1>
          </div>

          <div className="hero-deck">
            <div className="hero-copy">
              <p className="hero-lede">
                Tickets from the kiosk, fair lanes at every window, and a live wall that tells patients exactly where to go.
              </p>
              <div className="hero-actions">
                <button type="button" className="site-btn site-btn-big" onClick={() => scrollToId('how')}>How it works</button>
                <a className="site-btn site-btn-ghost site-btn-big" href={`${BASE}/live`}>Live monitor</a>
                <Link className="site-btn site-btn-ghost site-btn-big" to="/manual">Staff manual</Link>
              </div>
            </div>

            <form className="signin" id="sign-in" onSubmit={submit}>
              <div className="signin-top">
                <h2>Staff sign in</h2>
                <p>For Rural Health Unit staff</p>
              </div>
              {reason && <p className="site-alert">{reason}</p>}
              {error && <p className="site-alert site-alert-error" role="alert">{error}</p>}
              <div className="signin-fields">
                <label className="site-field">
                  <span>Username</span>
                  <input ref={usernameRef} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
                </label>
                <label className="site-field">
                  <span>Password</span>
                  <input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
                </label>
              </div>
              <div className="signin-foot">
                <label className="site-check">
                  <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
                </label>
                <button className="site-btn site-btn-big signin-submit" disabled={busy}>
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
              </div>
              <Link className="signin-request" to="/request-account">New staff? Request an account</Link>
            </form>
          </div>
        </div>
      </section>

      <div className="crawl" aria-hidden="true">
        <div className="crawl-track" data-crawl>
          {[0, 1].map((copy) => (
            <span key={copy}>
              {tickerItems.map((item) => (
                <span key={`${copy}-${item}`} className="crawl-item">{item}<Sparkle /></span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <LandingJourney onSignIn={goToSignIn} />

      <footer className="site-footer">
        <div className="site-wrap site-footer-inner">
          <div className="site-brand">
            <img src={`${BASE}/img/logo.jpg`} alt="" />
            <span>RHU Queue</span>
          </div>
          <div className="site-footer-links">
            <a href={`${BASE}/live`}>Live monitor</a>
            <Link to="/manual">User manual</Link>
            <button type="button" onClick={goToSignIn}>Staff sign in</button>
            <Link to="/request-account">Request an account</Link>
          </div>
          <p>© {new Date().getFullYear()} Rural Health Unit</p>
        </div>
      </footer>
    </div>
  );
}
