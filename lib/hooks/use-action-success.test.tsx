/** @vitest-environment jsdom */
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useActionSuccess } from "./use-action-success";

describe("useActionSuccess", () => {
  it("fires onSuccess when pending transitions from true to false with no error", () => {
    const onSuccess = vi.fn();
    const { rerender } = renderHook(
      ({ pending, hasError }) => useActionSuccess(pending, hasError, onSuccess),
      { initialProps: { pending: false, hasError: false } },
    );

    rerender({ pending: true, hasError: false });
    expect(onSuccess).not.toHaveBeenCalled();

    rerender({ pending: false, hasError: false });
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it("does not fire onSuccess if the action ended with an error", () => {
    const onSuccess = vi.fn();
    const { rerender } = renderHook(
      ({ pending, hasError }) => useActionSuccess(pending, hasError, onSuccess),
      { initialProps: { pending: false, hasError: false } },
    );

    rerender({ pending: true, hasError: false });
    rerender({ pending: false, hasError: true });
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("does not fire onSuccess on the initial mount", () => {
    const onSuccess = vi.fn();
    renderHook(() => useActionSuccess(false, false, onSuccess));
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
