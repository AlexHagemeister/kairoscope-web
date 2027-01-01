// Takes the place of src/app/app/line/beginning.ts (build.mjs): this try-out has a plain line there, without its light.

import { BIG_BANG, type View } from "@/core/time";
import { xOf } from "@/core/view";

export const beginningOf = (view: View) => ({ x: xOf(BIG_BANG, view), shape: "opening", fogAt: () => 0, litAt: () => 0, openAt: () => Infinity });
export const drawBeginning = () => {};
