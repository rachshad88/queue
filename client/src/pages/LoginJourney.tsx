import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { BASE } from '../base';
import { Icon } from '../components/ui';
import { Mark } from '../components/Broadcast';
import { Words } from '../components/ScrollScenes';
import { play, setSoundEnabled, useSoundEnabled, type SoundName } from '../sfx';

/*
 * The landing page below the hero, set like a TV broadcast:
 *  1. How a visit works: four stops on a route, pinned and slid past sideways as you scroll; a ticket rides the line.
 *  2. Ticket types: pick one to see who it is for and which windows call it.
 *  3. New staff: one TV beside the steps, changing channel to act out the step you are reading.
 *  4. End card: open the live monitor, or sign in. The section is pinned while the screen zooms in to fill the view.
 *
 * Sections marked `data-scene` are driven by the scroll (see components/ScrollScenes).
 */

export const STEPS = [
  { title: 'Take a number', text: 'Tap Regular, Priority or Emergency at the kiosk. Your ticket prints right away.' },
  { title: 'Wait and watch', text: 'Sit in the waiting area. The wall monitor shows every window and who it is serving.' },
  { title: 'Hear your number', text: 'Your number is shown and called aloud with the window you should go to.' },
  { title: 'Next service', text: 'Staff pass you to the clinic, laboratory or pharmacy with the same ticket until you are done.' },
];

const PRIORITY_WINDOWS = ['Waiting Area 1', 'Waiting Area 2', 'Admission 3', 'Admission 4'];
/** Which ticket letters each window calls. */
const LANES: { name: string; calls: string[] }[] = [...PRIORITY_WINDOWS.map((name) => ({ name, calls: ['R', 'P', 'E'] })), { name: 'Other windows', calls: ['R'] }];

const pad = (value: number): string => String(value).padStart(2, '0');
type Vars = CSSProperties & Record<`--${string}`, string | number>;

// ---- Shared hooks ---------------------------------------------------------------

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = (): void => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return reduced;
}

function useInView(ref: RefObject<HTMLElement | null>, threshold = 0.25): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || !('IntersectionObserver' in window)) {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, threshold]);
  return inView;
}

// ---- 1. How a visit works ----------------------------------------------------------

/** Kiosk prints, waiting-area chime, the call, the clinic door. */
const STEP_SOUNDS: SoundName[] = ['print', 'level', 'call', 'door'];
/** Where each step happens: the stations on the route line. */
const PLACES = ['Kiosk', 'Waiting area', 'Your window', 'Next service'];

/** The stop in view is lit: worked out from how far the pinned route has slid, or, with reduced motion
 *  (the stops simply stacked), from the stop crossing the middle of the screen. */
function useRouteStop(routeRef: RefObject<HTMLElement | null>, listRef: RefObject<HTMLOListElement | null>, reduced: boolean): [number, (index: number) => void] {
  const [active, setActive] = useState(-1);
  useEffect(() => {
    const route = routeRef.current;
    if (!route) {
      return;
    }
    if (reduced) {
      const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-step]');
      if (!rows || !('IntersectionObserver' in window)) {
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              setActive(Number((entry.target as HTMLElement).dataset.step));
            }
          }
        },
        { rootMargin: '-45% 0px -45% 0px' },
      );
      rows.forEach((row) => observer.observe(row));
      return () => observer.disconnect();
    }
    let frame = 0;
    const update = (): void => {
      frame = 0;
      const rect = route.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.5) {
        return;
      }
      const nav = parseFloat(getComputedStyle(route).getPropertyValue('--nav-h')) || 0;
      const travel = Math.max(1, rect.height - (window.innerHeight - nav));
      const progress = Math.min(1, Math.max(0, (nav - rect.top) / travel));
      setActive(Math.round(progress * (STEPS.length - 1)));
    };
    const schedule = (): void => {
      if (!frame) {
        frame = requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [routeRef, listRef, reduced]);
  return [active, setActive];
}

function VisitSteps() {
  const reduced = useReducedMotion();
  const routeRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [active, setActive] = useRouteStop(routeRef, listRef, reduced);
  const heard = useRef(-1);

  // Each step plays its sound once, on the way down only.
  useEffect(() => {
    if (active > heard.current) {
      play(STEP_SOUNDS[active], 200);
      heard.current = active;
    }
  }, [active]);

  return (
    <section className="process-section" id="how">
      <div className="site-wrap process-head" data-scene="enter">
        <h2 className="poster section-title"><Words text="Door to doctor in four steps" /></h2>
        <p className="section-lede">What a patient does from the moment they arrive.</p>
      </div>
      {/* Pinned while you scroll: the stops slide past sideways and the ticket rides the line below them. */}
      <div className="route" ref={routeRef} data-scene="pin">
        <div className="route-stage">
          <ol className="route-track" ref={listRef}>
            {STEPS.map((step, index) => (
              <li key={step.title} data-step={index} className={`route-stop${active === index ? ' on' : ''}`} style={{ '--i': index } as Vars} onPointerEnter={() => setActive(index)}>
                <span className="route-ghost" aria-hidden="true">{PLACES[index]}</span>
                <Mark on={active === index}>{pad(index + 1)}</Mark>
                <h3 className="route-title">{step.title}</h3>
                <p className="route-desc">{step.text}</p>
              </li>
            ))}
          </ol>
          <div className="site-wrap route-map" aria-hidden="true">
            <div className="route-line">
              <span className="route-fill" />
              <span className="route-token">R-001</span>
            </div>
            <ol className="route-stations">
              {PLACES.map((place, index) => <li key={place} className={index <= active ? 'on' : undefined} style={{ '--i': index } as Vars}>{place}</li>)}
            </ol>
          </div>
        </div>
      </div>
      <div className="site-wrap">
        <p className="process-after">After the doctor, the same ticket takes you to the laboratory, pharmacy or any other service.</p>
      </div>
    </section>
  );
}

// ---- 2. Ticket types ------------------------------------------------------------------

const TICKETS = [
  { kind: 'regular', name: 'Regular', code: 'R', who: 'Everyone else', called: 'In order of arrival', rank: 1, windows: 'Every window', reach: 3, text: 'Served in order of arrival at every window.' },
  { kind: 'priority', name: 'Priority', code: 'P', who: 'Senior citizens, PWD, pregnant women', called: 'Ahead of regular', rank: 2, windows: `${PRIORITY_WINDOWS.length} priority windows`, reach: 1, text: 'Called ahead of regular patients at the priority windows.' },
  { kind: 'emergency', name: 'Emergency', code: 'E', who: 'Patients needing urgent care', called: 'First of all', rank: 3, windows: `${PRIORITY_WINDOWS.length} priority windows`, reach: 1, text: 'Called first at the priority windows.' },
] as const;

function Meter({ filled }: { filled: number }) {
  return (
    <span className="meter" aria-hidden="true">
      {[0, 1, 2].map((i) => <i key={i} className={i < filled ? 'on' : ''} />)}
    </span>
  );
}

function TicketTypes() {
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const inView = useInView(sectionRef);
  const [picked, setPicked] = useState(0);
  const [demo, setDemo] = useState(true);

  // Cycle through the tickets on its own until someone picks one.
  useEffect(() => {
    if (!demo || !inView || reduced) {
      return;
    }
    const timer = window.setInterval(() => setPicked((i) => (i + 1) % TICKETS.length), 3200);
    return () => window.clearInterval(timer);
  }, [demo, inView, reduced]);

  const choose = (index: number): void => {
    play(index === picked ? 'confirm' : 'select');
    setDemo(false);
    setPicked(index);
  };
  const onKey = (event: KeyboardEvent): void => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      const next = (picked + step + TICKETS.length) % TICKETS.length;
      choose(next);
      tabsRef.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
    }
  };
  const ticket = TICKETS[picked];

  return (
    <section className="tickets-section sky" id="tickets" ref={sectionRef} data-scene="enter">
      <div className="site-wrap">
        <h2 className="poster section-title"><Words text="Which ticket is yours?" /></h2>
        <div className="ticket-pick">
          <div className="ticket-tabs" ref={tabsRef} role="group" aria-label="Ticket types" onKeyDown={onKey}>
            {TICKETS.map((t, index) => (
              <button key={t.kind} type="button" className={`ticket-tab${index === picked ? ' on' : ''}`} style={{ '--i': index } as Vars} aria-pressed={index === picked} onClick={() => choose(index)}>
                <span className="poster">{t.name}</span>
                <small>{t.code}-001</small>
              </button>
            ))}
          </div>
          <div className="ticket-show" aria-live="polite">
            <div className="ticket-slot" aria-hidden="true">
              <div className="ticket-feed">
                <div className={`paper-ticket ${ticket.kind}`} key={`ticket-${picked}`}>
                  <small>RHU Queue</small>
                  <b>{ticket.code}-001</b>
                  <span>{ticket.name}</span>
                </div>
              </div>
            </div>
            <div className="ticket-info" key={`info-${picked}`}>
              <p className="ticket-who">{ticket.who}</p>
              <dl className="ticket-facts">
                <div><dt>Called</dt><dd><Meter filled={ticket.rank} /></dd><dd>{ticket.called}</dd></div>
                <div><dt>Windows</dt><dd><Meter filled={ticket.reach} /></dd><dd>{ticket.windows}</dd></div>
              </dl>
              <p className="ticket-text">{ticket.text}</p>
            </div>
          </div>
        </div>
        <div className="lanes">
          <h3>The lane rule</h3>
          <ul className="lane-row">
            {LANES.map((lane) => {
              const calls = TICKETS.filter((t) => lane.calls.includes(t.code));
              return (
                <li key={lane.name} className={`lane${lane.calls.includes(ticket.code) ? '' : ' off'}`}>
                  <b className="lane-name">{lane.name}</b>
                  <span className="lane-calls" aria-hidden="true">
                    {TICKETS.map((t) => <i key={t.kind} className={`${t.kind}${lane.calls.includes(t.code) ? ' on' : ''}`}>{t.code}</i>)}
                  </span>
                  <span className="sr-only">Calls {calls.map((t) => t.name.toLowerCase()).join(', ')} tickets</span>
                </li>
              );
            })}
          </ul>
          <p className="lane-note">The first four windows call every ticket type. The other windows call regular tickets only, so regular patients keep moving even on busy days.</p>
        </div>
      </div>
    </section>
  );
}

// ---- 3. New staff: how the sign-up page works -----------------------------------------

const JOIN_STEPS: { title: string; text: string }[] = [
  { title: 'Fill the form', text: 'Open Request account and enter your username, department, name and position.' },
  { title: 'Keep your code', text: 'You get a 6-letter request code. With your username it lets you check your request.' },
  { title: 'Admin approves', text: 'An admin confirms your department and role, or tells you why it was not approved.' },
  { title: 'Sign in', text: 'Sign in with the password 12345, then choose your own password.' },
];
const SAMPLE_CODE = 'K7Q2MX';

/** Step 1: the request form filling itself in. */
function FormScreen() {
  return (
    <div className="js-form">
      {[['User', 'maria.santos'], ['Dept', 'Laboratory'], ['Name', 'Maria Santos']].map(([label, value], line) => (
        <div key={label} className="js-line" style={{ '--l': line } as Vars}>
          <span>{label}</span>
          <b><i>{value}</i></b>
        </div>
      ))}
      <span className="js-send">Send</span>
    </div>
  );
}

/** Step 2: the request code appearing letter by letter. */
function CodeScreen() {
  return (
    <div className="js-code">
      <span className="js-caption">Your code</span>
      <p className="js-plate">{SAMPLE_CODE.split('').map((ch, n) => <b key={n} style={{ '--n': n } as Vars}>{ch}</b>)}</p>
      <span className="js-caption">Write it down</span>
    </div>
  );
}

/** Step 3: an admin stamps the request. */
function ApproveScreen() {
  return (
    <div className="js-approve">
      <div className="js-request">
        <span>Account request</span>
        <b>maria.santos</b>
        <small>Laboratory, staff</small>
      </div>
      <span className="js-stamp">Approved</span>
    </div>
  );
}

/** Step 4: signing in with the starting password. */
function SignInScreen() {
  return (
    <div className="js-signin">
      <div className="js-line"><span>User</span><b>maria.santos</b></div>
      <div className="js-line"><span>Pass</span><b className="js-dots">{[0, 1, 2, 3, 4].map((n) => <i key={n} style={{ '--n': n } as Vars}>●</i>)}</b></div>
      <span className="js-start">Sign in</span>
      <span className="js-welcome">Welcome!</span>
    </div>
  );
}

const JOIN_SCREENS = [FormScreen, CodeScreen, ApproveScreen, SignInScreen];

function JoinSteps() {
  const sectionRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const inView = useInView(sectionRef, 0.15);
  const [seen, setSeen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (inView) {
      setSeen(true);
    }
  }, [inView]);

  // The step crossing the middle of the screen is the channel the TV shows.
  useEffect(() => {
    const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-join]');
    if (!rows || !('IntersectionObserver' in window)) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActive(Number((entry.target as HTMLElement).dataset.join));
          }
        }
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    rows.forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, []);

  const Screen = JOIN_SCREENS[active];
  return (
    <section className={`join-section${seen ? ' play' : ''}`} id="join" ref={sectionRef} data-scene="enter">
      <div className="site-wrap">
        <h2 className="poster section-title"><Words text="New here? Get a staff account" /></h2>
        <p className="section-lede">No account yet? Ask for one yourself. An admin checks it and you are on the team.</p>
        <div className="join-show">
          <div className="join-tv" aria-hidden="true">
            <div className="crt join-screen">
              <div className="join-picture" key={active}><Screen /></div>
            </div>
            <div className="join-dial">
              {JOIN_STEPS.map((step, index) => <span key={step.title} className={index === active ? 'on' : undefined}>{index + 1}</span>)}
            </div>
          </div>
          <ol className="join-steps" ref={listRef}>
            {JOIN_STEPS.map((step, index) => (
              <li key={step.title} data-join={index} className={`join-step${index === active ? ' on' : ''}`} onPointerEnter={() => setActive(index)}>
                <span className="join-num" aria-hidden="true">{pad(index + 1)}</span>
                <b className="join-title">{step.title}</b>
                <span className="join-text">{step.text}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="join-actions">
          <a className="site-btn site-btn-big" href={`${BASE}/request-account`}>Request an account</a>
          <a className="site-btn site-btn-ghost site-btn-big" href={`${BASE}/request-account`}>Check my request</a>
        </div>
      </div>
    </section>
  );
}

// ---- 4. End card -----------------------------------------------------------------------

function EndCard({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section className="finale" id="live-end" data-scene="pin">
      <div className="finale-stage">
        <div className="crt finale-screen">
          <div className="finale-inner">
            <p className="poster poster-white finale-small">Click to open the</p>
            <a className="poster finale-big" href={`${BASE}/live`}>Live monitor</a>
            <p className="poster poster-white finale-note">Every window on one screen. Every number called aloud.</p>
            <div className="finale-or">
              <span className="poster">Or</span>
              <button type="button" className="site-btn site-btn-big" onClick={onSignIn}>Staff sign in</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Sound on/off for the landing page. Turning it on is the click browsers need before any audio can play. */
export function SoundToggle() {
  const on = useSoundEnabled();
  return (
    <button
      type="button"
      className={`site-sound${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={on ? 'Sound effects on' : 'Sound effects off'}
      title={on ? 'Sound on' : 'Sound off'}
      onClick={() => {
        setSoundEnabled(!on);
        if (!on) {
          play('confirm');
        }
      }}
    >
      <Icon name="speaker" size={16} />
      <span aria-hidden="true">{on ? 'Sound on' : 'Sound off'}</span>
    </button>
  );
}

/** Everything below the hero and the news crawl. */
export function LandingJourney({ onSignIn }: { onSignIn: () => void }) {
  return (
    <>
      <VisitSteps />
      <TicketTypes />
      <JoinSteps />
      <EndCard onSignIn={onSignIn} />
    </>
  );
}
