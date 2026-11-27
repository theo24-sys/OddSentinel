export default function Loading() {
  return (
    <div aria-label="Loading ODDSINTEL" className="space-y-5" role="status">
      <span className="sr-only">Loading analysis data…</span>
      <div className="skeleton h-7 w-48" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="skeleton h-24" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="skeleton h-64" />
        ))}
      </div>
    </div>
  );
}
