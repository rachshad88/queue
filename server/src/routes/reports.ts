import { Router } from 'express';
import { ObjectId, type Document, type Filter } from 'mongodb';
import { departments, queue, queueLog, type QueueLogDoc } from '../db';
import { requireSuperadmin } from '../middleware/auth';
import { staffNames } from '../services/lookups';
import { routeOf } from '../services/queueLog';
import { addDays, manilaDateStart, manilaDateTimeString, manilaDayString } from '../time';
import { num, paginate, sortDepartments, str, ticketNumberSearch, trimmed } from '../util';

export const reportsRouter = Router();

const departmentOptions = async () => sortDepartments(await departments().find().toArray()).map((d) => ({ id: d._id, name: d.name }));

/** Inclusive Manila-date range as a created_at filter. Defaults to today when neither bound is given. */
function dateRange(fromParam: string, toParam: string): { from: string; to: string; filter: Document } {
  const today = manilaDayString();
  const hasRange = fromParam !== '' || toParam !== '';
  let from = hasRange ? fromParam : today;
  let to = hasRange ? toParam : today;
  // Dates picked the wrong way round mean the same range.
  if (from !== '' && to !== '' && from > to) {
    [from, to] = [to, from];
  }
  const filter: Document = {};
  const start = manilaDateStart(from);
  const end = manilaDateStart(to);
  if (start) {
    filter.$gte = start;
  }
  if (end) {
    filter.$lt = new Date(end.getTime() + 86400000);
  }
  return { from, to, filter };
}

function datePreset(from: string, to: string): 'today' | 'week' | 'month' | null {
  const today = manilaDayString();
  if (from === '' || to !== today) {
    return null;
  }
  if (from === today) {
    return 'today';
  }
  if (from === addDays(today, -6)) {
    return 'week';
  }
  return from === addDays(today, -29) ? 'month' : null;
}

/**
 * Audit trail lookup. Staff see their own department's entries; the
 * superadmin picks a department (or all) and sees nothing until they do.
 * A whole ticket number matches only that number, not DR-001 for R-001.
 */
reportsRouter.get('/audit-trail', async (req, res) => {
  const PAGE_SIZE = 20;
  const s = req.session;
  const canPick = !!s.is_superadmin;
  const selectedDept = canPick ? str(req.query.department) : String(s.department_id ?? '');
  const search = trimmed(req.query.search);
  const hasFilter = selectedDept !== '' && selectedDept !== '0' ? true : canPick && search !== '';
  const rows: Record<string, unknown>[] = [];
  let paging = paginate(0, 1, PAGE_SIZE);

  if (hasFilter) {
    const filter: Filter<QueueLogDoc> = {};
    if (selectedDept !== '' && selectedDept !== 'all') {
      filter.department_id = num(selectedDept);
    }
    if (search !== '') {
      filter.queue_number = ticketNumberSearch(search);
    }
    paging = paginate(await queueLog().countDocuments(filter), num(req.query.page) || 1, PAGE_SIZE);
    const logs = await queueLog().find(filter).sort({ created_at: -1, _id: -1 }).skip(paging.offset).limit(PAGE_SIZE).toArray();
    const names = await staffNames([...logs.map((l) => l.user_id), ...logs.map((l) => l.approved_by ?? null)]);
    const deptNames = new Map((await departments().find().toArray()).map((d) => [d._id, d.name]));
    for (const log of logs) {
      rows.push({
        id: String(log._id),
        queue_id: log.queue_id ?? null,
        queue_number: log.queue_number,
        action: log.action,
        created_at: log.created_at,
        department: deptNames.get(log.department_id) ?? '',
        operator: log.user_id ? (names[log.user_id] ?? '') : '',
        approved_by: log.approved_by ? (names[log.approved_by] ?? 'Deleted user') : null,
      });
    }
  }
  const ownDept = canPick ? null : await departments().findOne({ _id: s.department_id ?? 0 });
  res.json({
    success: true,
    can_pick: canPick,
    department_name: ownDept?.name ?? '',
    departments: canPick ? await departmentOptions() : [],
    has_filter: hasFilter,
    rows,
    paging,
  });
});

/** Full queue audit log with filters (superadmin). */
reportsRouter.get('/queue-logs', requireSuperadmin, async (req, res) => {
  const PAGE_SIZE = 25;
  const selectedDept = trimmed(req.query.department);
  const selectedAction = trimmed(req.query.action);
  const selectedUid = trimmed(req.query.uid);
  const search = trimmed(req.query.q);
  const range = dateRange(trimmed(req.query.from), trimmed(req.query.to));

  const filter: Filter<QueueLogDoc> = {};
  if (selectedDept !== '' && selectedDept !== 'all') {
    filter.department_id = num(selectedDept);
  }
  if (selectedAction !== '') {
    filter.action = selectedAction;
  }
  if (selectedUid !== '') {
    filter.user_id = num(selectedUid);
  }
  if (Object.keys(range.filter).length) {
    filter.created_at = range.filter;
  }
  if (search !== '') {
    filter.queue_number = ticketNumberSearch(search);
  }

  const paging = paginate(await queueLog().countDocuments(filter), num(req.query.page) || 1, PAGE_SIZE);
  const logs = await queueLog().find(filter).sort({ created_at: -1, _id: -1 }).skip(paging.offset).limit(PAGE_SIZE).toArray();
  const operatorIds = (await queueLog().distinct('user_id')).filter((id): id is number => typeof id === 'number');
  const names = await staffNames([...operatorIds, ...logs.map((l) => l.user_id), ...logs.map((l) => l.approved_by ?? null)]);
  const deptNames = new Map((await departments().find().toArray()).map((d) => [d._id, d.name]));

  res.json({
    success: true,
    departments: await departmentOptions(),
    actions: (await queueLog().distinct('action')).sort(),
    operators: operatorIds.filter((id) => names[id]).map((id) => ({ uid: id, name: names[id] })).sort((a, b) => a.name.localeCompare(b.name)),
    from: range.from,
    to: range.to,
    today: manilaDayString(),
    date_preset: datePreset(range.from, range.to),
    records: logs.map((l) => {
      const route = routeOf(l);
      return {
        id: String(l._id),
        queue_number: l.queue_number,
        action: l.action,
        old_status: l.old_status,
        new_status: l.new_status,
        client_ip: l.client_ip,
        created_at: l.created_at,
        department: deptNames.get(l.department_id) ?? '',
        from_department: route ? (deptNames.get(route.from) ?? '') : null,
        to_department: route ? (deptNames.get(route.to) ?? '') : null,
        queue_id: l.queue_id,
        operator_name: l.user_id ? (names[l.user_id] ?? '') : '',
        approved_by: l.approved_by ? (names[l.approved_by] ?? 'Deleted user') : null,
      };
    }),
    paging,
  });
});

/** Log entries that mean a staff member started serving a ticket. */
const SERVE_ACTIONS = ['serving', 'serve', 'taken_over'];

/** What a ticket's next log entry says happened at the desk that served it. */
const OUTCOME_OF: Record<string, string> = {
  finished: 'done',
  transferred_out: 'transferred',
  prioritized_out: 'transferred',
  hold: 'hold',
  returned_to_queue: 'returned',
  taken_over: 'taken_over',
  remove: 'removed',
};

/** Outcomes in the plain words the Queue list page shows. */
const OUTCOME_WORDS: Record<string, string> = { done: 'finished', transferred: 'transferred', hold: 'on hold', returned: 'back in queue', taken_over: 'taken over', removed: 'removed', serving: 'serving now' };

const HISTORY_SORT: Record<string, string> = {
  num: 'queue_number',
  server: 'server_rank',
  staff: 'server_rank',
  department: 'department_rank',
  category: 'category',
  status: 'outcome',
  datetime: 'created_at',
};

const csvCell = (value: unknown): string => {
  let text = value == null ? '' : String(value);
  // Neutralise spreadsheet formulas in exported cells.
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** A serve log entry as the Queue list reads it. */
interface Serve {
  _id: ObjectId;
  queue_id: number;
  queue_number: string;
  department_id: number;
  user_id: number;
  created_at: Date;
}

interface DescribedServe extends Serve {
  category: string;
  outcome: string;
  transferred_to: number | null;
  issued_at: Date | null;
}

const SERVE_FIELDS = { queue_id: 1, queue_number: 1, department_id: 1, user_id: 1, created_at: 1 };

/**
 * Adds each serve's ticket type and issue time, and what happened at that desk:
 * the ticket's next log entry, or the ticket's state while nothing has followed.
 * Read in bulk here: a per-row join in MongoDB 4.4 costs seconds over a year.
 */
async function describeServes(serves: Serve[]): Promise<DescribedServe[]> {
  const ids = [...new Set(serves.map((s) => s.queue_id))];
  const tickets = new Map<number, { category: string; status: string; created_at: Date }>();
  const entries = new Map<number, { _id: ObjectId; action: string; created_at: Date; old_department_id: number | null }[]>();
  for (let i = 0; i < ids.length; i += 20000) {
    const chunk = ids.slice(i, i + 20000);
    const [rows, logs] = await Promise.all([
      queue().find({ _id: { $in: chunk } }, { projection: { category: 1, status: 1, created_at: 1 } }).toArray(),
      queueLog().find({ queue_id: { $in: chunk } }, { projection: { queue_id: 1, action: 1, created_at: 1, old_department_id: 1 } }).toArray(),
    ]);
    rows.forEach((r) => tickets.set(r._id, r));
    for (const entry of logs) {
      const list = entries.get(entry.queue_id) ?? [];
      list.push(entry as never);
      entries.set(entry.queue_id, list);
    }
  }
  for (const list of entries.values()) {
    list.sort((x, y) => x.created_at.getTime() - y.created_at.getTime() || x._id.toHexString().localeCompare(y._id.toHexString()));
  }
  return serves.map((serve) => {
    const ticket = tickets.get(serve.queue_id);
    const list = entries.get(serve.queue_id) ?? [];
    const next = list[list.findIndex((e) => e._id.equals(serve._id)) + 1];
    const outcome = next ? (OUTCOME_OF[next.action] ?? next.action) : (ticket?.status ?? '');
    return { ...serve, category: ticket?.category ?? '', issued_at: ticket?.created_at ?? null, outcome, transferred_to: outcome === 'transferred' ? (next?.old_department_id ?? null) : null };
  });
}

/**
 * Every serve, with who did it and what happened next. Read from the log, one
 * row per serve, because a ticket keeps only its latest server: a transfer,
 * hold or return wipes it. Supports sorting, paging and CSV export.
 */
reportsRouter.get('/server-history', async (req, res) => {
  const PAGE_SIZE = 20;
  const selectedDept = trimmed(req.query.department);
  const selectedSid = trimmed(req.query.sid);
  const search = trimmed(req.query.q);
  const range = dateRange(trimmed(req.query.from), trimmed(req.query.to));
  const sortKey = HISTORY_SORT[trimmed(req.query.sort)] ? trimmed(req.query.sort) : '';
  const sortDir = trimmed(req.query.dir).toLowerCase() === 'desc' ? -1 : 1;

  const match: Filter<QueueLogDoc> = { action: { $in: SERVE_ACTIONS }, user_id: { $ne: null } };
  if (selectedDept !== '' && selectedDept !== 'all') {
    match.department_id = num(selectedDept);
  }
  if (selectedSid !== '') {
    match.user_id = num(selectedSid);
  }
  if (search !== '') {
    match.queue_number = ticketNumberSearch(search);
  }
  if (Object.keys(range.filter).length) {
    match.created_at = range.filter;
  }

  const exporting = req.query.export === 'csv';
  const exportScope = str(req.query.scope);
  if (exporting && exportScope === 'selected') {
    const ids = [...new Set(str(req.query.ids).split(',').map((v) => v.trim()).filter((v) => ObjectId.isValid(v) && v.length === 24))].slice(0, 200);
    for (const key of Object.keys(match)) {
      delete (match as Document)[key];
    }
    Object.assign(match, { action: { $in: SERVE_ACTIONS }, user_id: { $ne: null }, _id: { $in: ids.map((id) => new ObjectId(id)) } });
  }

  const total = await queueLog().countDocuments(match);
  const paging = paginate(total, num(req.query.page) || 1, PAGE_SIZE);
  const allDepartments = await departmentOptions();
  const departmentName = Object.fromEntries(allDepartments.map((d) => [d.id, d.name]));

  // Paging happens before anything is looked up, so a page reads 20 serves.
  // Sorting on type or outcome needs every serve described first.
  const field = HISTORY_SORT[sortKey];
  const newestFirst = { created_at: -1, _id: -1 } as const;
  const paged = !exporting || exportScope === 'page';
  let rows: DescribedServe[];
  if (field === 'category' || field === 'outcome') {
    const all = await describeServes(await queueLog().find(match, { projection: SERVE_FIELDS }).toArray() as Serve[]);
    const key = field as 'category' | 'outcome';
    all.sort((x, y) => sortDir * x[key].localeCompare(y[key]) || y.created_at.getTime() - x.created_at.getTime() || y._id.toHexString().localeCompare(x._id.toHexString()));
    rows = paged ? all.slice(paging.offset, paging.offset + PAGE_SIZE) : all;
  } else {
    const pipeline: Document[] = [{ $match: match }];
    if (field === 'server_rank') {
      const servers = (await queueLog().distinct('user_id', match)).filter((id): id is number => typeof id === 'number');
      const names = await staffNames(servers);
      const ordered = servers.sort((a, b) => (names[a] ?? '').localeCompare(names[b] ?? '') || a - b);
      pipeline.push({ $addFields: { server_rank: { $indexOfArray: [ordered, '$user_id'] } } });
    } else if (field === 'department_rank') {
      pipeline.push({ $addFields: { department_rank: { $indexOfArray: [allDepartments.map((d) => d.id), '$department_id'] } } });
    }
    pipeline.push({ $sort: field ? { [field]: sortDir, ...newestFirst } : newestFirst });
    if (paged) {
      pipeline.push({ $skip: paging.offset }, { $limit: PAGE_SIZE });
    }
    pipeline.push({ $project: SERVE_FIELDS });
    rows = await describeServes(await queueLog().aggregate<Serve>(pipeline, { allowDiskUse: true }).toArray());
  }
  const serverName = await staffNames(rows.map((r) => r.user_id));
  const records = rows.map((r) => ({
    id: String(r._id),
    queue_id: r.queue_id,
    queue_number: r.queue_number,
    server_name: serverName[r.user_id] ?? '',
    department: departmentName[r.department_id] ?? '',
    category: r.category,
    outcome: r.outcome,
    transferred_to: r.transferred_to !== null ? (departmentName[r.transferred_to] ?? '') : '',
    issued_at: r.issued_at ?? null,
    served_at: r.created_at,
  }));

  if (exporting) {
    const when = (value: Date | null): string => (value ? manilaDateTimeString(value) : '');
    const lines = [['#', 'Queue #', 'Served by', 'Department', 'Type', 'Outcome', 'Transferred to', 'Issued', 'Served'].join(',')];
    records.forEach((r, i) => {
      lines.push([i + 1, r.queue_number, r.server_name, r.department, r.category, OUTCOME_WORDS[r.outcome] ?? r.outcome, r.transferred_to, when(r.issued_at), when(r.served_at)].map(csvCell).join(','));
    });
    const stamp = manilaDateTimeString(new Date()).replace(/[- :]/g, '');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="server_history_${stamp}.csv"` });
    res.send(lines.join('\r\n') + '\r\n');
    return;
  }

  // Servers who appear in the history, narrowed by the department filter only.
  const serverFilter: Filter<QueueLogDoc> = { action: { $in: SERVE_ACTIONS }, user_id: { $ne: null } };
  if (selectedDept !== '' && selectedDept !== 'all') {
    serverFilter.department_id = num(selectedDept);
  }
  const serverIds = (await queueLog().distinct('user_id', serverFilter)).filter((id): id is number => typeof id === 'number');
  const names = await staffNames(serverIds);
  const latest = await queueLog().findOne({ action: { $in: SERVE_ACTIONS }, user_id: { $ne: null } }, { sort: { created_at: -1, _id: -1 }, projection: { created_at: 1 } });

  res.json({
    success: true,
    departments: allDepartments,
    servers: serverIds.filter((id) => names[id]).map((id) => ({ id, name: names[id] })).sort((a, b) => a.name.localeCompare(b.name)),
    from: range.from,
    to: range.to,
    today: manilaDayString(),
    date_preset: datePreset(range.from, range.to),
    sort: sortKey,
    dir: sortDir === -1 ? 'desc' : 'asc',
    last_served_at: latest?.created_at ?? null,
    records,
    paging,
  });
});
