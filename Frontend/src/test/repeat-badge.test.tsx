import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RepeatBadge } from "@/components/chapters-b";
import { TooltipProvider } from "@/components/ui/tooltip";

describe("RepeatBadge", () => {
  it("spells out the streak counts when focused or hovered", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <RepeatBadge loops={12} best={13} />
      </TooltipProvider>,
    );

    const badge = screen.getByText("12× · best 13");
    await act(async () => badge.focus());

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Played back-to-back 12 separate times. Longest streak: 13 in a row.",
    );
  });
});
