"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { AddExpenseDrawer } from "./add-expense-drawer";
import { ExpenseCategoryDrawer } from "./expense-category-drawer";

export interface ExpenseListItem {
  id: string;
  date: string;
  categoryId: string;
  categoryName: string;
  financialBoxId: string;
  boxName: string;
  description: string | null;
  amount: string;
}

export interface CategoryListItem {
  id: string;
  name: string;
}

export function ExpensesClient({
  expenses,
  categories,
  activeBoxes,
}: {
  expenses: ExpenseListItem[];
  categories: CategoryListItem[];
  activeBoxes: { id: string; name: string }[];
}) {
  const [search, setSearch] = useState("");
  const [boxFilter, setBoxFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [categoryDrawerOpen, setCategoryDrawerOpen] = useState(false);
  const [expenseDrawerOpen, setExpenseDrawerOpen] = useState(false);

  const filtered = useMemo(() => {
    return expenses.filter((exp) => {
      const matchesSearch =
        search.trim() === "" ||
        (exp.description ?? "").toLowerCase().includes(search.trim().toLowerCase());
      const matchesBox = boxFilter === "" || exp.financialBoxId === boxFilter;
      const matchesCategory = categoryFilter === "" || exp.categoryId === categoryFilter;
      return matchesSearch && matchesBox && matchesCategory;
    });
  }, [expenses, search, boxFilter, categoryFilter]);

  const total = filtered.reduce((sum, exp) => sum + Number(exp.amount), 0);

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const exp of expenses) {
      totals.set(exp.categoryId, (totals.get(exp.categoryId) ?? 0) + Number(exp.amount));
    }
    return totals;
  }, [expenses]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Expenses</h1>
          <p className="mt-1 text-text-secondary">Track spending from your financial boxes.</p>
        </div>
        <Button onClick={() => setExpenseDrawerOpen(true)}>Add expense</Button>
      </div>

      <div className="grid grid-cols-[1fr_300px] gap-4">
        <div className="flex flex-col gap-4">
          <div className="flex gap-3">
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search descriptions"
              aria-label="Search expenses"
            />
            <Select
              size="sm"
              placeholder="All boxes"
              value={boxFilter}
              onChange={(e) => setBoxFilter(e.target.value)}
              options={activeBoxes.map((box) => ({ value: box.id, label: box.name }))}
              aria-label="Filter by box"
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
          </div>

          {expenses.length === 0 ? (
            <EmptyState
              icon="receipt"
              message="No expenses yet"
              action={
                categories.length === 0 ? (
                  <Button onClick={() => setCategoryDrawerOpen(true)}>Add category</Button>
                ) : (
                  <Button onClick={() => setExpenseDrawerOpen(true)}>Add expense</Button>
                )
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState icon="receipt" message="No expenses match these filters" />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border-subtle">
              <div className="grid grid-cols-[110px_1fr_1fr_1.4fr_130px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
                <span>Date</span>
                <span>Category</span>
                <span>Box</span>
                <span>Description</span>
                <span className="text-right">Amount</span>
              </div>
              {filtered.map((exp) => (
                <div
                  key={exp.id}
                  className="grid grid-cols-[110px_1fr_1fr_1.4fr_130px] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
                >
                  <span className="text-text-muted">{formatDate(exp.date, "short")}</span>
                  <span>{exp.categoryName}</span>
                  <span className="text-text-secondary">{exp.boxName}</span>
                  <span className="text-text-secondary">{exp.description ?? "—"}</span>
                  <span className="text-right tabular-nums">{formatAmount(exp.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between bg-surface-sunken px-5 py-3 text-sm font-semibold">
                <span>{filtered.length} expenses</span>
                <span className="tabular-nums">{formatAmount(total)}</span>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-strong">Categories</h3>
            <button className="text-sm text-text-link" onClick={() => setCategoryDrawerOpen(true)}>
              Add
            </button>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {categories.length === 0 ? (
              <p className="text-sm text-text-muted">No categories yet.</p>
            ) : (
              categories.map((cat) => (
                <div key={cat.id} className="flex justify-between text-sm">
                  <span>{cat.name}</span>
                  <span className="tabular-nums text-text-secondary">
                    {formatAmount(categoryTotals.get(cat.id) ?? 0)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <ExpenseCategoryDrawer open={categoryDrawerOpen} onClose={() => setCategoryDrawerOpen(false)} />
      <AddExpenseDrawer
        open={expenseDrawerOpen}
        onClose={() => setExpenseDrawerOpen(false)}
        activeBoxes={activeBoxes}
        categories={categories}
      />
    </div>
  );
}
