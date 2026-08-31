// components/ui/empty-state.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./empty-state";

describe("EmptyState", () => {
  it("renders the icon, message, and optional action", () => {
    render(
      <EmptyState
        icon="package"
        message="No boxes yet"
        action={<button>Create your first box</button>}
      />,
    );
    expect(screen.getByText("No boxes yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create your first box" })).toBeInTheDocument();
  });

  it("renders without an action", () => {
    render(<EmptyState icon="package" message="No boxes yet" />);
    expect(screen.getByText("No boxes yet")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
