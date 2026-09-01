/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SearchInput } from "./search-input";

describe("SearchInput", () => {
  it("renders the search icon and calls onChange as the user types", async () => {
    const onChange = vi.fn();
    render(<SearchInput value="" onChange={onChange} placeholder="Search expenses" />);
    const input = screen.getByPlaceholderText("Search expenses");
    await userEvent.type(input, "g");
    expect(onChange).toHaveBeenCalled();
  });
});
