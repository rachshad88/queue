import { useState } from 'react';
import { query } from '../api';
import { BASE } from '../base';
import { DateRangeFields } from '../components/DateRangeFields';
import { Layout } from '../components/Layout';
import { CategoryBadge, Pagination, useApi } from '../components/ui';
import { formatDateTime } from '../format';

const BLANK = { department: '', sid: '', from: '', to: '', q: '', sort: '', dir: 'asc', page: 1 };
/** What the page asks for when first opened (prefetched after sign-in). */
export const SERVER_HISTORY_PATH = `/server-history${query(BLANK)}`;
const COLUMNS: [string, string][] = [['num', 'Queue number'], ['server', 'Served by'], ['department', 'Department'], ['category', 'Type'], ['status', 'Outcome'], ['datetime', 'Served']];
/** What happened after the serve, in plain words, with the badge style of the matching ticket state. */
const OUTCOMES: Record<string, { label: string; badge: string }> = {
  done: { label: 'finished', badge: 'state-done' },
  transferred: { label: 'transferred', badge: 'outcome-moved' },
  hold: { label: 'on hold', badge: 'status-hold' },
  returned: { label: 'back in queue', badge: '' },
  taken_over: { label: 'taken over', badge: 'outcome-moved' },
  removed: { label: 'removed', badge: 'status-removed' },
  serving: { label: 'serving now', badge: 'status-serving' },
};

/** Every serve: who served which ticket, where, and what happened next. */
export function ServerHistory() {
  const [filters, setFilters] = useState(BLANK);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const { data, loading } = useApi(`/server-history${query(filters)}`);
  const change = (patch: Partial<typeof BLANK>): void => setFilters((f) => ({ ...f, ...patch, page: 1 }));
  const sortBy = (key: string): void => setFilters((f) => ({ ...f, sort: key, dir: f.sort === key && f.dir === 'asc' ? 'desc' : 'asc', page: 1 }));
  const exportUrl = (extra: Record<string, string | number>): string => `${BASE}/api/server-history${query({ ...filters, export: 'csv', ...extra })}`;

  return (
    <Layout
      title="Queue list"
      actions={
        <>
          <a className="btn btn-sm" href={exportUrl({})} style={{ textDecoration: 'none' }}>Export all (CSV)</a>
          <a className="btn btn-sm" href={exportUrl({ scope: 'page' })} style={{ textDecoration: 'none' }}>Export this page</a>
          {selected.length > 0 && <a className="btn btn-sm" href={exportUrl({ scope: 'selected', ids: selected.join(',') })} style={{ textDecoration: 'none' }}>Export {selected.length} selected</a>}
        </>
      }
    >
      <div className="stack">
        <form
          className="filters"
          onSubmit={(e) => {
            e.preventDefault();
            change({ q: search });
          }}
        >
          <label className="field">
            <span>Department</span>
            <select value={filters.department} onChange={(e) => change({ department: e.target.value, sid: '' })}>
              <option value="">All</option>
              {(data?.departments ?? []).map((d: { id: number; name: string }) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Served by</span>
            <select value={filters.sid} onChange={(e) => change({ sid: e.target.value })}>
              <option value="">Anyone</option>
              {(data?.servers ?? []).map((s: { id: number; name: string }) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <DateRangeFields from={filters.from || data?.from || ''} to={filters.to || data?.to || ''} today={data?.today} onChange={(range) => change(range)} />
          <label className="field"><span>Queue number</span><input value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          <button className="btn">Search</button>
          <button type="button" className="btn" onClick={() => { setSearch(''); setFilters(BLANK); }}>Today only</button>
        </form>
        {data?.last_served_at && <p className="muted">Last serve was at {formatDateTime(data.last_served_at)}.</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th></th>
                {COLUMNS.map(([key, label]) => (
                  <th key={key} aria-sort={filters.sort === key ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button onClick={() => sortBy(key)}>{label}{filters.sort === key ? (filters.dir === 'asc' ? ' (A to Z)' : ' (Z to A)') : ''}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!loading && (data?.records ?? []).length === 0 && <tr><td colSpan={7} className="empty">No serves for this filter.</td></tr>}
              {(data?.records ?? []).map((r: Record<string, any>) => (
                <tr key={r.id}>
                  <td><input type="checkbox" aria-label={`Select ${r.queue_number}`} checked={selected.includes(r.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, r.id] : s.filter((id) => id !== r.id)))} /></td>
                  <td><strong>{r.queue_number}</strong></td>
                  <td>{r.server_name}</td>
                  <td>{r.department}</td>
                  <td><CategoryBadge category={r.category} /></td>
                  <td>
                    <span className={`badge ${OUTCOMES[r.outcome]?.badge ?? ''}`}>{OUTCOMES[r.outcome]?.label ?? r.outcome}</span>
                    {r.transferred_to && <span className="muted nowrap"> to {r.transferred_to}</span>}
                  </td>
                  <td className="nowrap">{formatDateTime(r.served_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.paging && <Pagination paging={data.paging} onPage={(page) => setFilters((f) => ({ ...f, page }))} />}
      </div>
    </Layout>
  );
}
