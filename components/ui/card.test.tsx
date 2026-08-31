/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card } from "./card";

describe("Card", () => {
  it("renders children inside a rounded, bordered container", () => {
    render(<Card data-testid="card">Sign in</Card>);
    const card = screen.getByTestId("card");
    expect(card).toHaveTextContent("Sign in");
    expect(card).toHaveClass("rounded-3xl");
  });
});
