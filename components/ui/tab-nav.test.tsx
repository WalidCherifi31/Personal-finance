/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/boxes",
}));

import { TabNav } from "./tab-nav";

describe("TabNav", () => {
  it("renders a link for every tab and marks the current one active", () => {
    render(
      <TabNav
        tabs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Boxes", href: "/boxes" },
        ]}
      />,
    );

    const dashboardLink = screen.getByRole("link", { name: "Dashboard" });
    const boxesLink = screen.getByRole("link", { name: "Boxes" });

    expect(dashboardLink).toHaveAttribute("aria-current", "false");
    expect(boxesLink).toHaveAttribute("aria-current", "page");
  });
});
