import { Fragment, useState } from 'react';
import { query } from '../api';
import { JourneyModal, stepLabel } from '../components/Journey';
import { Layout } from '../components/Layout';
import { Pagination, useApi } from '../components/ui';
import { formatDay, formatTimeWithSeconds, manilaDayKey } from '../format';

const DEFAULT_FILTERS = { department: '', search: '', page: 1 };
/** What the page asks for when first opened (prefetched after sign-in). */
export const AUDIT_TRAIL_PATH = `/audit-trail${query(DEFAULT_FILTERS)}`;

interface TrailRow {
  id: string;
  queue_id: number | null;
  queue_number: string;
  action: string;
  department: string;
  operator: string;
  approved_by: string | null;
  created_at: string;
}

/**
 * Follow one queue number through every action taken on it. Staff see their
 * own department; the superadmin picks one, or all. Rows are grouped by day,
 * since the same number is issued again every day.
 */
export function AuditTrail() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [draft, setDraft] = useState(filters);
  const [journeyFor, setJourneyFor] = useState<number | null>(null);
  const { data, loading } = useApi(`/audit-trail${query(filters)}`);
  const rows: TrailRow[] = data?.rows ?? [];

  return (
    <Layout title="Audit trail">
      <div className="stack">
        <form
          className="filters"
          onSubmit={(e) => {
            e.preventDefault();
            setFilters({ ...draft, page: 1 });
          }}
        >
          {data?.can_pick ? (
            <label className="field">
              <span>Department</span>
              <select value={draft.department} onChange={(e) => setDraft((d) => ({ ...d, department: e.target.value }))}>
                <option value="">Choose</option>
                <option value="all">All departments</option>
                {(data?.departments ?? []).map((d: { id: number; name: string }) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          ) : (
            data?.department_name && (
              <div className="field">
                <span>Department</span>
                <strong className="field-static">{data.department_name}</strong>
              </div>
            )
          )}
          <label className="field"><span>Queue number</span><input value={draft.search} onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))} placeholder="e.g. R-012" /></label>
          <button className="btn btn-primary">Show trail</button>
        </form>
        {!data?.has_filter ? (
          <p className="card muted">Choose a department or type a queue number to see its history.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Queue number</th><th>Action</th><th>Department</th><th>Operator</th><th>Time</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={5} className="empty">{loading ? 'Loading' : !data?.can_pick && filters.search === '' ? `Nothing recorded in ${data?.department_name || 'your department'} yet.` : 'Nothing recorded for that filter.'}</td></tr>}
                {rows.map((r, i) => {
                  const day = manilaDayKey(r.created_at);
                  const newDay = i === 0 || day !== manilaDayKey(rows[i - 1].created_at);
                  return (
                    <Fragment key={r.id}>
                      {newDay && (
                        <tr className="day-row"><th colSpan={5} scope="colgroup">{formatDay(r.created_at)}</th></tr>
                      )}
                      <tr>
                        <td>
                          {r.queue_id ? (
                            <button type="button" className="ticket-link" title="See where this ticket has been" onClick={() => setJourneyFor(r.queue_id)}>{r.queue_number}</button>
                          ) : (
                            <strong>{r.queue_number}</strong>
                          )}
                        </td>
                        <td>{stepLabel(r.action)}</td>
                        <td>{r.department}</td>
                        <td>{r.operator || <span className="muted">System</span>}{r.approved_by && <div className="muted" style={{ fontSize: '0.8rem' }}>Approved by {r.approved_by}</div>}</td>
                        <td className="nowrap">{formatTimeWithSeconds(r.created_at)}</td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {journeyFor !== null && <JourneyModal queueId={journeyFor} onClose={() => setJourneyFor(null)} />}
        {data?.has_filter && data.paging?.total_pages > 1 && <Pagination paging={data.paging} onPage={(page) => setFilters((f) => ({ ...f, page }))} />}
      </div>
    </Layout>
  );
}
