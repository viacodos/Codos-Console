import "./[[...section]]/operations.css";

const LINE_WIDTHS = ["72%", "58%", "84%", "64%", "78%", "52%"];
const KV_WIDTHS = ["120px", "150px", "105px", "140px", "130px"];
const CUST_NAME_WIDTHS = ["155px", "132px", "174px", "146px", "162px"];
const CUST_EMAIL_WIDTHS = ["198px", "174px", "214px", "184px", "192px"];
const CHIP_WIDTHS: [string, string][] = [
  ["96px", "78px"],
  ["84px", "90px"],
  ["104px", "72px"],
  ["92px", "82px"],
  ["88px", "76px"],
];
const REV_LABEL_WIDTHS = ["108px", "86px", "124px", "76px"];

export function KpiGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="ops-grid" aria-busy="true" aria-label="Loading metrics">
      {Array.from({ length: count }, (_, i) => (
        <section key={i} className="ops-kpi-card" aria-hidden="true">
          <span className="ops-skel ops-skel-sm" style={{ width: "48%" }} />
          <span className="ops-skel ops-skel-value" />
          <span className="ops-skel ops-skel-sm" style={{ width: "70%" }} />
        </section>
      ))}
    </div>
  );
}

export function KvListSkeleton({
  rows = 3,
  withPill = false,
}: {
  rows?: number;
  withPill?: boolean;
}) {
  return (
    <div className="ops-kv-list" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ops-kv-row" aria-hidden="true">
          <span
            className="ops-skel ops-skel-line"
            style={{ width: KV_WIDTHS[i % KV_WIDTHS.length] }}
          />
          {withPill ? (
            <span className="ops-skel ops-skel-pill" />
          ) : (
            <span className="ops-skel ops-skel-line" style={{ width: "76px" }} />
          )}
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({
  headers,
  rows = 5,
  hasFooter = false,
  label = "Loading table…",
}: {
  headers: { label: string; numeric?: boolean }[];
  rows?: number;
  hasFooter?: boolean;
  label?: string;
}) {
  return (
    <div className="ops-table-wrap" aria-busy="true">
      <span className="ops-sr-only" role="status">
        {label}
      </span>
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h.label} className={h.numeric ? "ops-num" : undefined}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="ops-tbody-skel" aria-hidden="true">
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              {headers.map((h, c) => (
                <td key={h.label} className={h.numeric ? "ops-num" : undefined}>
                  <span
                    className="ops-skel ops-skel-line"
                    style={{
                      width: h.numeric
                        ? "64px"
                        : LINE_WIDTHS[(r + c) % LINE_WIDTHS.length],
                      marginLeft: h.numeric ? "auto" : undefined,
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {hasFooter && (
          <tfoot aria-hidden="true">
            <tr>
              {headers.map((h) => (
                <td key={h.label} className={h.numeric ? "ops-num" : undefined}>
                  <span
                    className="ops-skel ops-skel-line"
                    style={{
                      width: h.numeric ? "72px" : "60px",
                      marginLeft: h.numeric ? "auto" : undefined,
                    }}
                  />
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function CustomerDirectorySkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true">
      <span className="ops-sr-only" role="status">
        Loading customers…
      </span>
      <div className="ops-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Services &amp; plans</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="ops-tbody-skel" aria-hidden="true">
            {Array.from({ length: rows }, (_, i) => {
              const [chipA, chipB] = CHIP_WIDTHS[i % CHIP_WIDTHS.length];
              return (
                <tr key={i}>
                  <td>
                    <span
                      className="ops-skel ops-skel-line"
                      style={{
                        width: CUST_NAME_WIDTHS[i % CUST_NAME_WIDTHS.length],
                      }}
                    />
                    <span
                      className="ops-skel ops-skel-sm"
                      style={{
                        width: CUST_EMAIL_WIDTHS[i % CUST_EMAIL_WIDTHS.length],
                        marginTop: "6px",
                      }}
                    />
                  </td>
                  <td>
                    <div className="ops-chip-list">
                      <span
                        className="ops-skel ops-skel-chip"
                        style={{ width: chipA }}
                      />
                      <span
                        className="ops-skel ops-skel-chip"
                        style={{ width: chipB }}
                      />
                    </div>
                  </td>
                  <td>
                    <span className="ops-skel ops-skel-pill" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="ops-pagination" aria-hidden="true">
        <span className="ops-skel ops-skel-sm" style={{ width: "48px" }} />
        <div className="ops-pagination-btns">
          <span
            className="ops-skel"
            style={{ width: "78px", height: "38px", borderRadius: "10px" }}
          />
          <span
            className="ops-skel"
            style={{ width: "58px", height: "38px", borderRadius: "10px" }}
          />
        </div>
      </div>
    </div>
  );
}

export function RevenueBreakdownSkeleton() {
  return (
    <section
      className="ops-revenue"
      aria-busy="true"
      aria-label="Loading earned revenue"
    >
      <div className="rev-header">
        <h3>Earned revenue by service</h3>
        <span>USD</span>
      </div>
      <div className="rev-body" aria-hidden="true">
        <div className="rev-summary">
          <div className="rev-ring ops-skel" />
          <div className="rev-value" style={{ justifyItems: "center" }}>
            <small>Total earned</small>
            <span
              className="ops-skel ops-skel-line"
              style={{ width: "72px", marginTop: "4px" }}
            />
          </div>
        </div>
        <ul>
          {REV_LABEL_WIDTHS.map((width, i) => (
            <li key={i}>
              <span className="ops-skel ops-skel-icon" />
              <span className="ops-skel ops-skel-line" style={{ width }} />
              <span
                className="ops-skel ops-skel-line"
                style={{ width: "68px", justifySelf: "end" }}
              />
              <span
                className="ops-skel ops-skel-sm"
                style={{ width: "40px", justifySelf: "end" }}
              />
            </li>
          ))}
        </ul>
      </div>
      <p aria-hidden="true">
        <span className="ops-skel ops-skel-sm" style={{ width: "65%" }} />
      </p>
    </section>
  );
}

export function AdminSectionSkeleton({
  label = "Loading section…",
}: {
  label?: string;
}) {
  return (
    <div style={{ display: "grid", gap: "20px" }} aria-busy="true">
      <span className="ops-sr-only" role="status">
        {label}
      </span>
      <KpiGridSkeleton count={3} />
      <section aria-hidden="true">
        <span
          className="ops-skel ops-skel-line"
          style={{ width: "180px", marginBottom: "14px" }}
        />
        <KvListSkeleton rows={4} />
      </section>
    </div>
  );
}

export function AdminShellSkeleton({
  includeHeader = false,
  label = "Checking access…",
}: {
  includeHeader?: boolean;
  label?: string;
}) {
  const shell = (
    <div className="ops-shell">
      <aside aria-hidden="true">
        <div className="ops-aside-head">
          <span
            className="ops-skel ops-skel-sm"
            style={{ width: "68px", height: "10px" }}
          />
          <span
            className="ops-skel"
            style={{ width: "26px", height: "26px", borderRadius: "7px" }}
          />
        </div>
        <div className="ops-aside-scroll">
          <div className="ops-aside-nav">
            {[1, 3, 2, 1].map((count, groupIdx) => (
              <div key={groupIdx} className="ops-nav-group">
                <span
                  className="ops-skel ops-skel-sm"
                  style={{ width: "58px", height: "9px", margin: "0 10px 4px" }}
                />
                {Array.from({ length: count }, (_, i) => (
                  <span key={i} className="ops-skel ops-skel-nav" />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="ops-aside-foot">
          <div className="ops-operator-card">
            <span
              className="ops-skel"
              style={{ width: "32px", height: "32px", borderRadius: "9px", flexShrink: 0 }}
            />
            <div style={{ display: "grid", gap: "5px", flex: 1 }}>
              <span className="ops-skel ops-skel-sm" style={{ width: "54%" }} />
              <span className="ops-skel ops-skel-sm" style={{ width: "86%" }} />
            </div>
          </div>
        </div>
      </aside>
      <article aria-busy="true">
        <span className="ops-sr-only" role="status">
          {label}
        </span>
        <div className="ops-title" aria-hidden="true">
          <span className="ops-skel ops-skel-title-icon" />
          <div style={{ display: "grid", gap: "6px" }}>
            <span
              className="ops-skel"
              style={{ width: "156px", height: "22px", borderRadius: "7px" }}
            />
            <span className="ops-skel ops-skel-sm" style={{ width: "196px" }} />
          </div>
        </div>
        <div className="ops-skel-tab-bar" aria-hidden="true">
          <span className="ops-skel ops-skel-line" style={{ width: "92px" }} />
          <span className="ops-skel ops-skel-line" style={{ width: "78px" }} />
          <span className="ops-skel ops-skel-line" style={{ width: "104px" }} />
        </div>
        <KpiGridSkeleton count={3} />
        <section aria-hidden="true">
          <span
            className="ops-skel ops-skel-line"
            style={{ width: "180px", marginBottom: "14px" }}
          />
          <KvListSkeleton rows={4} />
        </section>
      </article>
    </div>
  );

  if (!includeHeader) return shell;

  return (
    <main className="ops antialiased">
      <header className="ops-bar" aria-hidden="true">
        <span
          className="ops-skel"
          style={{ width: "124px", height: "28px", borderRadius: "8px" }}
        />
        <div className="ops-tools">
          <span
            className="ops-skel"
            style={{ width: "88px", height: "32px", borderRadius: "999px" }}
          />
        </div>
      </header>
      {shell}
    </main>
  );
}
