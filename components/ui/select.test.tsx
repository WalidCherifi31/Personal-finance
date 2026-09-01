/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select } from "./select";

describe("Select", () => {
  const options = [
    { value: "a", label: "Box A" },
    { value: "b", label: "Box B" },
  ];

  it("renders every option plus a disabled placeholder", () => {
    render(<Select options={options} placeholder="Choose a box" onChange={() => {}} />);
    expect(screen.getByRole("option", { name: "Choose a box" })).toBeDisabled();
    expect(screen.getByRole("option", { name: "Box A" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Box B" })).toBeInTheDocument();
  });

  it("renders a non-disabled placeholder when clearable", () => {
    render(<Select options={options} placeholder="All boxes" clearable onChange={() => {}} />);
    expect(screen.getByRole("option", { name: "All boxes" })).not.toBeDisabled();
  });

  it("calls onChange with the selected value", async () => {
    const onChange = vi.fn();
    render(<Select options={options} value="a" onChange={onChange} />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "b");
    expect(onChange).toHaveBeenCalled();
  });

  it("renders no placeholder option when none is given", () => {
    render(<Select options={options} value="a" onChange={() => {}} />);
    expect(screen.queryAllByRole("option")).toHaveLength(2);
  });
});
