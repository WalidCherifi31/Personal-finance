/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}));

import { AppHeader } from "./app-header";

describe("AppHeader", () => {
  it("shows the wordmark, every tab, the formatted total balance, and the user's initials", () => {
    render(<AppHeader userName="Noura Al-Sabah" totalBalance={1234.5} />);

    expect(screen.getByText("boxes")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("1,234.500 KWD")).toBeInTheDocument();
    expect(screen.getByText("NA")).toBeInTheDocument();
  });
});
