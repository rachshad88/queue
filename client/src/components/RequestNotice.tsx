import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { alertChime } from '../sfx';

export type PendingRequest = { id: string; firstname: string; lastname: string };

/** Kept outside the component: every page mounts its own layout. */
let closed = new Set<string>();
/** Requests already seen since sign-in; null until the first list arrives. */
let seen: Set<string> | null = null;

/** A fresh sign-in is told about waiting requests again. */
export function resetRequestNotice(): void {
  closed = new Set();
  seen = null;
}

/** Tells an admin that account requests are waiting; chimes when a new one arrives. */
export function RequestNotice({ requests }: { requests: PendingRequest[] | undefined }) {
  const navigate = useNavigate();
  const onUsers = useLocation().pathname === '/users';
  const [, setClosedCount] = useState(0);

  useEffect(() => {
    if (!requests) {
      return;
    }
    if (seen && requests.some((r) => !seen!.has(r.id))) {
      alertChime();
    }
    seen = new Set([...(seen ?? []), ...requests.map((r) => r.id)]);
  }, [requests]);

  // The Users page lists the requests itself.
  const unseen = requests?.filter((r) => !closed.has(r.id)) ?? [];
  if (!requests || unseen.length === 0 || onUsers) {
    return null;
  }

  const close = (): void => {
    requests.forEach((r) => closed.add(r.id));
    setClosedCount(closed.size);
  };

  return (
    <aside className="request-notice" role="status">
      <p>
        {requests.length === 1
          ? `${requests[0].firstname} ${requests[0].lastname} is asking for an account.`
          : `${requests.length} account requests are waiting for approval.`}
      </p>
      <div>
        <button type="button" className="btn" onClick={close}>Close</button>
        <button type="button" className="btn btn-primary" onClick={() => { close(); navigate('/users'); }}>Review</button>
      </div>
    </aside>
  );
}
