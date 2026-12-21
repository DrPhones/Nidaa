/**
 * One-series bar chart in plain HTML: brand-colored bars with rounded data
 * ends and a 2px gap, a tooltip on every bar, and the same numbers as a table
 * for screen readers and anyone who prefers figures. Bars run right to left,
 * like the page: the first bar (the earliest hour or day) is on the right.
 */
export function BarChart({
  title,
  bars,
  unit,
  labelEvery = 1,
}: {
  title: string;
  bars: { label: string; value: number }[];
  unit: string;
  labelEvery?: number;
}) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      <div className="flex h-36 items-end gap-0.5 border-b border-zinc-300" aria-hidden="true">
        {bars.map((b) => (
          <div key={b.label} className="group relative flex h-full max-w-12 flex-1 items-end" title={`${b.label}: ${b.value} ${unit}`}>
            <div
              className="w-full rounded-t-[4px] bg-brand group-hover:bg-brand-dark"
              style={{ height: b.value ? `${Math.max(2, (b.value / max) * 100)}%` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-0.5 text-[10px] text-zinc-600" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={b.label} className="max-w-12 flex-1 text-center" dir="ltr">
            {i % labelEvery === 0 ? b.label : ""}
          </span>
        ))}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer py-3 text-zinc-600">عرض الأرقام</summary>
        <table className="mt-2 w-full text-start">
          <thead>
            <tr className="text-zinc-500">
              <th className="text-start font-medium">البند</th>
              <th className="text-start font-medium">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.label}>
                <td dir="ltr" className="text-start">
                  {b.label}
                </td>
                <td>{b.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
