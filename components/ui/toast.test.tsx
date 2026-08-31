/** @vitest-environment jsdom */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "./toast";

function TestButton() {
  const { show } = useToast();
  return <button onClick={() => show("Box created")}>Trigger</button>;
}

describe("Toast", () => {
  it("shows a message after show() is called, and hides it after the auto-dismiss delay", async () => {
    render(
      <ToastProvider>
        <TestButton />
      </ToastProvider>,
    );

    expect(screen.queryByText("Box created")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Trigger" }));
    expect(screen.getByText("Box created")).toBeInTheDocument();

    await waitFor(
      () => expect(screen.queryByText("Box created")).not.toBeInTheDocument(),
      { timeout: 3500 },
    );
  });

  it("throws when useToast is called outside a ToastProvider", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    function Broken() {
      useToast();
      return null;
    }
    expect(() => render(<Broken />)).toThrow("useToast must be used within a ToastProvider");
    consoleError.mockRestore();
  });
});
