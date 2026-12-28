import { expect, test } from "bun:test";
import { createErasing } from "./erasing";

function slow() {
  let answer!: (value: { ok: true } | { ok: false; message: string }) => void;
  const asked = new Promise<{ ok: true } | { ok: false; message: string }>((resolve) => (answer = resolve));
  let times = 0;
  return { answer, erase: () => (times++, asked), times: () => times };
}

test("what is being erased says so until it is gone, and is asked for once", async () => {
  const erasing = createErasing();
  const { answer, erase, times } = slow();
  const done = erasing.run("a", erase);
  void erasing.run("a", erase);
  expect([erasing.get("a"), erasing.get("b"), times()]).toEqual([{ busy: true, problem: null }, { busy: false, problem: null }, 1]);
  // Nothing said meanwhile makes it look kept.
  erasing.clear("a");
  expect(erasing.get("a").busy).toBe(true);
  answer({ ok: true });
  await done;
  // Nor does it look kept while it fades from the screen.
  expect(erasing.get("a").busy).toBe(true);
});

test("a failure is said until it is cleared, or tried again", async () => {
  const erasing = createErasing();
  const failed = { ok: false as const, message: "No." };
  await erasing.run("a", async () => failed);
  expect(erasing.get("a")).toEqual({ busy: false, problem: "No." });
  erasing.clear("a");
  expect(erasing.get("a").problem).toBeNull();
  await erasing.run("a", async () => failed);
  const again = slow();
  void erasing.run("a", again.erase);
  expect(erasing.get("a")).toEqual({ busy: true, problem: null });
});
