// How the browser talks to the API in api/v1/API.md. entries-client.ts and
// photos-client.ts are what screens use.

import type { Entry } from "@/core/entry";
import type { Photo } from "@/core/photo";

/** What the client says when the server could not. */
const COPY = {
  unreachable: "Could not reach Kairoscope. You can try again.",
  unavailable: "Kairoscope is not working right now. You can try again.",
};

/** `error` is a code from API.md, or "unreachable" when no answer came. `message` can be shown as it is. */
export interface Failure {
  ok: false;
  error: string;
  message: string;
  /** With "changed_elsewhere": what the server has now. */
  entry?: Entry;
  photo?: Photo;
  /** With "deleted", for a photo: what is deleted, which is the photo or its entry. */
  id?: string;
}
export type Answer<T> = ({ ok: true } & T) | Failure;
export type Send = (path: string, init: RequestInit) => Promise<Response>;

export const refusal = (error: string, message: string): Failure => ({ ok: false, error, message });
export const unreachable = () => refusal("unreachable", COPY.unreachable);
export const unavailable = () => refusal("unavailable", COPY.unavailable);

/** Longest to wait for an answer, in ms. */
const WAIT = 20_000;

/** Makes the function that asks the API, for the person whose entries these are. */
export const createAsk = (userId: string, send: Send = (path, init) => window.fetch(path, init)) =>
  /** `part` is what a good answer must hold. Without it nothing counts as saved. */
  async function ask<T>(method: string, path: string, part: keyof T & string, body?: object): Promise<Answer<T>> {
    let response: Response;
    let answer: unknown;
    try {
      response = await send(path, {
        method,
        headers: { "Kairoscope-User": userId, ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(WAIT),
      });
      const text = await response.text();
      try {
        answer = JSON.parse(text);
      } catch {}
    } catch {
      return unreachable();
    }
    if (typeof answer === "object" && answer !== null) {
      if (response.ok && part in answer) return { ok: true, ...(answer as T) };
      const { error, message, entry, photo, id } = answer as Partial<Failure>;
      if (error && message) return { ...refusal(error, message), ...(entry && { entry }), ...(photo && { photo }), ...(id && { id }) };
    }
    // Not our server's words, such as a page from the host.
    return unavailable();
  };
