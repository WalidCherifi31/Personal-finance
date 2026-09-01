/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SegmentedTabs } from "./segmented-tabs";

describe("SegmentedTabs", () => {
  it("renders a tab per entry, marks the active one, and calls onChange when clicked", async () => {
    const onChange = vi.fn();
    render(
      <SegmentedTabs
        tabs={[
          { value: "upcoming", label: "This month & upcoming" },
          { value: "history", label: "Payment history" },
        ]}
        value="upcoming"
        onChange={onChange}
      />,
    );

    const upcomingTab = screen.getByRole("tab", { name: "This month & upcoming" });
    const historyTab = screen.getByRole("tab", { name: "Payment history" });
    expect(upcomingTab).toHaveAttribute("aria-selected", "true");
    expect(historyTab).toHaveAttribute("aria-selected", "false");

    await userEvent.click(historyTab);
    expect(onChange).toHaveBeenCalledWith("history");
  });
});
