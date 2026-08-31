/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Drawer } from "./drawer";

describe("Drawer", () => {
  it("renders nothing when closed", () => {
    render(
      <Drawer open={false} onClose={() => {}} title="Create box">
        Body
      </Drawer>,
    );
    expect(screen.queryByText("Create box")).not.toBeInTheDocument();
  });

  it("renders the title, subtitle, and children when open", () => {
    render(
      <Drawer open title="Create box" subtitle="Add a new financial box" onClose={() => {}}>
        <p>Form goes here</p>
      </Drawer>,
    );
    expect(screen.getByText("Create box")).toBeInTheDocument();
    expect(screen.getByText("Add a new financial box")).toBeInTheDocument();
    expect(screen.getByText("Form goes here")).toBeInTheDocument();
  });

  it("calls onClose when the close button is clicked", async () => {
    const onClose = vi.fn();
    render(
      <Drawer open title="Create box" onClose={onClose}>
        Body
      </Drawer>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
