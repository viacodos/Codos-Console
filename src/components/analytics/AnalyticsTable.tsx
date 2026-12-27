"use client";

import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

export interface AnalyticsColumn<T> {
  key: string;
  label: string;
  align?: "left" | "right";
  sortValue?: (row: T) => string | number | null;
  render: (row: T) => React.ReactNode;
}

interface AnalyticsTableProps<T> {
  title: string;
  subtitle?: string;
  rows: T[];
  rowKey: (row: T) => string;
  columns: AnalyticsColumn<T>[];
  defaultSortKey?: string;
  defaultSortDir?: "asc" | "desc";
  pageSize?: number;
  emptyMessage?: string;
}

export function AnalyticsTable<T>({
  title,
  subtitle,
  rows,
  rowKey,
  columns,
  defaultSortKey,
  defaultSortDir = "desc",
  pageSize = 10,
  emptyMessage = "No records found in this period.",
}: AnalyticsTableProps<T>) {
  const [sortKey, setSortKey] = useState<string>(defaultSortKey || "");
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDir);
  const [page, setPage] = useState(0);

  const sortedRows = useMemo(() => {
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return rows;
    const copy = rows.slice();
    copy.sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [rows, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = sortedRows.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
    setPage(0);
  };

  return (
    <div className="ua-card overflow-hidden">
      <div className="p-5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold" style={{ color: "var(--ua-ink)" }}>
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs mt-0.5" style={{ color: "var(--ua-muted)" }}>
              {subtitle}
            </p>
          )}
        </div>
        <span className="text-xs" style={{ color: "var(--ua-muted)" }}>
          {sortedRows.length} {sortedRows.length === 1 ? "row" : "rows"}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}>
            <tr>
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                const ariaSort = isSorted
                  ? sortDir === "asc"
                    ? "ascending"
                    : "descending"
                  : col.sortValue
                  ? "none"
                  : undefined;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
                      col.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`inline-flex items-center gap-1 cursor-pointer hover:underline ${
                          col.align === "right" ? "flex-row-reverse" : ""
                        }`}
                      >
                        <span>{col.label}</span>
                        {isSorted ? (
                          sortDir === "asc" ? (
                            <ArrowUp className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="w-3 h-3" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr style={{ borderTop: "1px solid var(--ua-line)" }}>
                <td
                  colSpan={columns.length}
                  className="py-8 px-4 text-center"
                  style={{ color: "var(--ua-muted)" }}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr key={rowKey(row)} style={{ borderTop: "1px solid var(--ua-line)" }}>
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`py-3 px-4 whitespace-nowrap ${
                        col.align === "right" ? "text-right" : "text-left"
                      }`}
                      style={{ color: "var(--ua-ink)" }}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div
          className="px-4 py-3 flex items-center justify-between text-xs"
          style={{ borderTop: "1px solid var(--ua-line)", color: "var(--ua-muted)" }}
        >
          <span>
            Page {safePage + 1} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="ua-control-btn text-xs"
              style={{ minHeight: "30px", padding: "0 10px" }}
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="ua-control-btn text-xs"
              style={{ minHeight: "30px", padding: "0 10px" }}
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
