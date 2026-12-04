/**
 * From and To date pickers for a report. Neither goes past today, and the
 * range never runs backwards: moving one past the other brings the other along.
 */
export function DateRangeFields({ from, to, today, onChange }: { from: string; to: string; today?: string; onChange: (range: { from: string; to: string }) => void }) {
  return (
    <>
      <label className="field">
        <span>From</span>
        <input
          type="date"
          value={from}
          max={to || today}
          onChange={(e) => {
            const value = e.target.value;
            onChange({ from: value, to: value !== '' && to !== '' && value > to ? value : to });
          }}
        />
      </label>
      <label className="field">
        <span>To</span>
        <input
          type="date"
          value={to}
          min={from || undefined}
          max={today}
          onChange={(e) => {
            const value = e.target.value;
            onChange({ from: value !== '' && from !== '' && value < from ? value : from, to: value });
          }}
        />
      </label>
    </>
  );
}
