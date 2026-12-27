import { Card } from "./ui";

function MetricsPreview() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="cc-chart-head h-10">
        <span className="cc-placeholder h-5 w-24" />
        <span className="cc-placeholder h-8 w-28" />
      </div>
      <div className="cc-stats">
        {["w-1/2", "w-3/5", "w-2/3", "w-1/2"].map((width, index) => (
          <Card key={index} className="p-5">
            <div className="flex items-center justify-between">
              <span className={`cc-placeholder h-4 ${width}`} />
              <span className="cc-placeholder size-5" />
            </div>
            <span className="cc-placeholder my-3 h-7 w-2/5" />
            <span className="cc-placeholder h-3 w-4/5" />
          </Card>
        ))}
      </div>
      <div className="cc-insights">
        <Card className="p-5">
          <span className="cc-placeholder h-5 w-2/5" />
          <div className="mt-6 flex h-44 items-end gap-3">
            {[40, 65, 50, 75, 55, 85, 70].map(height => (
              <span key={height} className="cc-placeholder flex-1" style={{ height: height + "%" }} />
            ))}
          </div>
        </Card>
        <Card className="p-5">
          <span className="cc-placeholder mx-auto h-5 w-3/5" />
          <div className="cc-ring" style={{ background: "none", border: "11px solid var(--cc-raised)" }} />
          <span className="cc-placeholder mx-auto h-4 w-2/3" />
          <span className="cc-placeholder mx-auto mt-2 h-3 w-1/2" />
        </Card>
      </div>
      <Card className="space-y-5 p-5">
        <span className="cc-placeholder h-5 w-2/5" />
        <span className="cc-placeholder h-3 w-full" />
      </Card>
    </div>
  );
}

export function OverviewSkeleton({ toolbar = false }: { toolbar?: boolean }) {
  return (
    <div role="status" className="space-y-5">
      <span className="sr-only">{toolbar ? "Loading agent workspace" : "Loading usage"}</span>
      {toolbar && (
        <div className="cc-toolbar space-y-4" aria-hidden="true">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-auto items-center gap-3">
              <span className="cc-placeholder h-10 w-56 max-w-full" />
              <span className="cc-placeholder hidden h-8 w-36 sm:block" />
            </div>
            <div className="flex gap-2">
              <span className="cc-placeholder h-10 w-24" />
              <span className="cc-placeholder h-10 w-28" />
            </div>
          </div>
          <div className="cc-tabs h-13 items-center! overflow-hidden!">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} className="cc-placeholder h-4 w-24 shrink-0" />
            ))}
          </div>
        </div>
      )}
      <MetricsPreview />
    </div>
  );
}
