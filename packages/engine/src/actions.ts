import { z } from "zod";
import { unique } from "./cards.ts";
import { Chips } from "./rules.ts";

export const Action = z
  .discriminatedUnion("type", [
    z.strictObject({ type: z.enum(["fold", "check", "call", "allIn"]) }),
    z.strictObject({ type: z.enum(["bet", "raise"]), to: Chips.positive() }),
    z.strictObject({
      type: z.literal("draw"),
      discardIndices: z
        .array(z.int().min(0).max(4))
        .max(5)
        .refine(unique)
        .readonly(),
    }),
  ])
  .readonly();
export type Action = z.infer<typeof Action>;
