"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { TRANSACTION_TYPE_LABELS } from "@/lib/transaction-labels";

export interface HistoryTransactionItem {
  id: string;
  date: string;
  transactionType: string;
  financialBoxId: string;
  boxName: string;
  description: string | null;
  amount: string;
  direction: "IN" | "OUT";
  incomeTypeId: string | null;
  incomeTypeName: string | null;
  categoryId: string | null;
  categoryName: string | null;
}

export function HistoryClient({
  transactions,
  boxes,
  incomeTypes,
  categories,
  totalCount,
}: {
  transactions: HistoryTransactionItem[];
  boxes: { id: string; name: string }[];
  incomeTypes: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  totalCount: number;
}) {
  const [boxFilter, setBoxFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [incomeTypeFilter, setIncomeTypeFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const isTruncated = totalCount > transactions.length;

  const filtered = useMemo(() => {
    return transactions.filter((tx) => {
      if (boxFilter && tx.financialBoxId !== boxFilter) return false;
      if (typeFilter && tx.transactionType !== typeFilter) return false;
      if (incomeTypeFilter && tx.incomeTypeId !== incomeTypeFilter) return false;
      if (categoryFilter && tx.categoryId !== categoryFilter) return false;
      if (fromDate && tx.date.slice(0, 10) < fromDate) return false;
      if (toDate && tx.date.slice(0, 10) > toDate) return false;
      return true;
    });
  }, [transactions, boxFilter, typeFilter, incomeTypeFilter, categoryFilter, fromDate, toDate]);

  const net = filtered.reduce(
    (sum, tx) => sum + (tx.direction === "OUT" ? -Number(tx.amount) : Number(tx.amount)),
    0,
  );

  function clearFilters() {
    setBoxFilter("");
    setTypeFilter("");
    setIncomeTypeFilter("");
    setCategoryFilter("");
    setFromDate("");
    setToDate("");
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-display font-extrabold tracking-tight text-text-strong">Financial history</h1>
        <p className="mt-1 text-text-secondary">
          Every allocation, expense, commitment payment, debt payment and adjustment.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Select
          size="sm"
          placeholder="All boxes"
          value={boxFilter}
          onChange={(e) => setBoxFilter(e.target.value)}
          options={boxes.map((box) => ({ value: box.id, label: box.name }))}
          aria-label="Filter by box"
          clearable
        />
        <Select
          size="sm"
          placeholder="All types"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          options={Object.entries(TRANSACTION_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          aria-label="Filter by type"
          clearable
        />
        <Select
          size="sm"
          placeholder="All income types"
          value={incomeTypeFilter}
          onChange={(e) => setIncomeTypeFilter(e.target.value)}
          options={incomeTypes.map((it) => ({ value: it.id, label: it.name }))}
          aria-label="Filter by income type"
          clearable
        />
        <Select
          size="sm"
          placeholder="All categories"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          options={categories.map((cat) => ({ value: cat.id, label: cat.name }))}
          aria-label="Filter by category"
          clearable
        />
        <div className="ml-auto flex items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-border-default px-3 py-2 text-sm"
            aria-label="From date"
          />
          <span className="text-sm text-text-muted">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-border-default px-3 py-2 text-sm"
            aria-label="To date"
          />
          <Button variant="ghost" onClick={clearFilters}>
            Clear
          </Button>
        </div>
      </div>

      {isTruncated ? (
        <p className="text-sm text-text-muted">
          Showing the most recent {transactions.length} of {totalCount} transactions.
        </p>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon="file-text"
          message={
            isTruncated
              ? "No transactions match these filters within the most recent 500 transactions"
              : "No transactions match these filters"
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[110px_170px_1fr_1.5fr_140px] gap-3 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Date</span>
            <span>Type</span>
            <span>Box</span>
            <span>Description</span>
            <span className="text-right">Amount</span>
          </div>
          {filtered.map((tx) => (
            <div
              key={tx.id}
              className="grid grid-cols-[110px_170px_1fr_1.5fr_140px] gap-3 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
            >
              <span className="text-text-secondary">{formatDate(tx.date, "full")}</span>
              <span className="text-text-body">{TRANSACTION_TYPE_LABELS[tx.transactionType] ?? tx.transactionType}</span>
              <span className="font-semibold text-text-strong">{tx.boxName}</span>
              <span className="truncate text-text-secondary">{tx.description ?? "—"}</span>
              <span className="text-right tabular-nums font-semibold text-text-strong">
                {formatAmount(tx.direction === "OUT" ? `-${tx.amount}` : tx.amount, { signed: true })}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between bg-surface-sunken px-5 py-4 text-sm">
            <span className="text-text-secondary">{filtered.length} transactions</span>
            <span className="text-base font-bold tabular-nums text-text-strong">
              Net {formatAmount(net, { signed: true })}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
