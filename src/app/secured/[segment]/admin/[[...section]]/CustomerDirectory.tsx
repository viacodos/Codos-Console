import type { Dispatch, SetStateAction } from "react";
import { Search, X } from "lucide-react";
import { AdminSelect } from "../AdminSelect";
import { CustomerDirectorySkeleton } from "../AdminSkeletons";

export type DirectoryCustomer = {
  id: string;
  full_name: string;
  email: string;
  account_status: string;
  services: { service_type: string; plan: string; status: string }[];
  balances: Record<string, number | null>;
};

type Filters = { service: string; plan: string; status: string };

type Props = {
  people: DirectoryCustomer[];
  query: string;
  setQuery: (value: string) => void;
  filters: Filters;
  setFilters: Dispatch<SetStateAction<Filters>>;
  services: Record<string, string>;
  page: number;
  setPage: (value: number) => void;
  more: boolean;
  listState: string;
  retry: () => void;
  onSelect: (customer: DirectoryCustomer) => void;
};

const FILTER_LABELS: Record<keyof Filters, string> = {
  service: "Service",
  plan: "Plan",
  status: "Status",
};

function statusTone(status: string) {
  if (status === "active") return "good";
  if (status === "suspended") return "bad";
  return "neutral";
}

export default function CustomerDirectory({
  people,
  query,
  setQuery,
  filters,
  setFilters,
  services,
  page,
  setPage,
  more,
  listState,
  retry,
  onSelect,
}: Props) {
  const hasFilters = Boolean(query || Object.values(filters).some(Boolean));

  return (
    <section>
      <h3>Customer directory</h3>

      <div className="ops-dir-toolbar">
        <label className="ops-search-field">
          Search
          <div className="ops-search-wrap">
            <Search size={15} aria-hidden="true" />
            <input
              aria-label="Search customers"
              type="search"
              placeholder="Search name or email"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </label>

        {(["service", "plan", "status"] as const).map((key) => {
          const opts =
            key === "service"
              ? Object.keys(services)
                  .filter((k) => k !== "shared")
                  .map((v) => ({ value: v, label: services[v] || v }))
              : key === "plan"
              ? [
                  { value: "starter", label: "Starter" },
                  { value: "pro", label: "Pro" },
                  { value: "enterprise", label: "Enterprise" },
                ]
              : [
                  { value: "active", label: "Active" },
                  { value: "suspended", label: "Suspended" },
                ];

          return (
            <div key={key} style={{ display: "grid", gap: "6px" }}>
              <span className="ops-kpi-label">{FILTER_LABELS[key]}</span>
              <AdminSelect
                ariaLabel={`Filter by ${FILTER_LABELS[key]}`}
                value={filters[key]}
                options={[{ value: "", label: "All" }, ...opts]}
                onChange={(val) => {
                  setFilters({ ...filters, [key]: val });
                  setPage(1);
                }}
              />
            </div>
          );
        })}

        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setFilters({ service: "", plan: "", status: "" });
              setPage(1);
            }}
          >
            <X size={14} aria-hidden="true" />
            Clear
          </button>
        )}
      </div>

      {listState === "loading" ? (
        <CustomerDirectorySkeleton rows={5} />
      ) : listState === "error" ? (
        <div role="alert" className="ops-row">
          <span>Customer directory unavailable.</span>
          <button type="button" onClick={() => retry()}>
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="ops-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Services &amp; plans</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {people.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <button
                        type="button"
                        className="ops-link-btn"
                        onClick={() => onSelect(c)}
                      >
                        {c.full_name}
                      </button>
                      <small style={{ display: "block", marginTop: "2px" }}>
                        {c.email}
                      </small>
                    </td>
                    <td>
                      {c.services?.length ? (
                        <div className="ops-chip-list">
                          {c.services.map((s) => (
                            <span key={s.service_type} className="ops-chip">
                              {services[s.service_type] || s.service_type} ·{" "}
                              {s.plan}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span style={{ color: "var(--sub)" }}>—</span>
                      )}
                    </td>
                    <td>
                      <span
                        className="ops-pill"
                        data-tone={statusTone(c.account_status)}
                      >
                        {c.account_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!people.length && (
              <p className="ops-table-empty" role="status">
                No matching customers.
              </p>
            )}
          </div>

          <div className="ops-pagination">
            <span>Page {page}</span>
            <div className="ops-pagination-btns">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!more}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
