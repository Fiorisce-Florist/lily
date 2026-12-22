export default function Loading() {
  return (
    <div
      className="mx-auto min-h-[60vh] max-w-7xl animate-pulse px-4 py-12 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-label="Loading page"
    >
      <div className="h-9 w-64 rounded bg-cornsilk-300 dark:bg-neutral-800" />
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="aspect-3/4 rounded-xl bg-cornsilk-200 dark:bg-neutral-900" />
        ))}
      </div>
    </div>
  );
}
