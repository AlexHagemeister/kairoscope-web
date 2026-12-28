# The Kairoscope API, version 1

Everything an app reads or saves goes through here. Base address: `https://kairoscope.alexhagemeister.dev/api/v1`. All bodies are JSON.

- **Who is asking.** Every request needs a signed-in person. Today that is the session cookie from `/api/auth`. A native app will send its own token, which is not built yet. A person can reach only their own entries.
- **Who you think is asking.** Send the person's user ID in a `Kairoscope-User` header (`user.id` in the answer of `/api/auth/get-session`). If someone else has signed in since, you get `another_person` and nothing is read or saved. Without it, a page left open could put one person's words in another's account. An app whose token belongs to one person can leave it out.
- **Changes to this version** only add things. Ignore fields and error codes you don't know. Anything else gets a new version in the address.

## An entry

```json
{
  "id": "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11",
  "name": "The house by the river",
  "timing": {
    "start": { "v": 1, "from": { "year": 2009, "month": 6 }, "about": true },
    "end": "unknown"
  },
  "words": "Everything smelled of rain.",
  "version": 41,
  "changedAt": "2026-12-27T18:04:05.123Z"
}
```

- `id`: a UUID your device makes. Uppercase is accepted, and answers are lowercase.
- `name`: required, up to 200 characters, with something visible in it.
- `words`: up to 50,000 characters. Absent when there are none. Leave it out, or send null or blank text, for none.
- `version`: a whole number that goes up with each save. It can skip.
- `changedAt`: when the server saved the last change, by its own clock, in UTC with milliseconds (`ISO8601DateFormatter` needs `.withFractionalSeconds`). It is for showing. Never compare it to a device's clock or use it to decide which copy is newer.

Lengths count UTF-16 units: `text.utf16.count` in Swift.

### Timing

`start` is a date or `"unknown"`. `end` is a date, `"ongoing"`, `"unknown"`, or `null`. A null `end` is an event, and anything else is a span. An unknown start needs an end that is a date or `"ongoing"`. Send both keys every time, `null` included. (Swift's `Codable` leaves a nil out unless you encode it yourself.)

A date is what the person gave and no more:

| Field | |
|---|---|
| `v` | Always `1`. |
| `from` | `year`, then as many of `month`, `day`, `hour`, `minute`, `second`, `ms` as they gave, with no gaps. Year 0 is 1 BC and -1 is 2 BC. With an `hour` it may also have `offsetMin` (minutes east of UTC) and `tz` (such as `"Pacific/Auckland"`). |
| `to` | Optional, the same shape. The far end of a range, which it includes. The 90s are 1990 to 1999. |
| `about` | `true` for "around". Required. |
| `said` | Optional. The person's own words for it, up to 200 characters. |

Never fill in a field the person did not give. `src/core/time/index.ts` says where a date falls on the line.

A stored timing comes back as it was saved, with its keys in any order. If your app cannot make sense of one, show the entry without a place and keep the timing as it is.

## Reading: `GET /entries?since=…`

```json
{ "entries": [], "deleted": [{ "id": "…", "deletedAt": "…" }], "next": "57", "more": false }
```

1. The first time, leave `since` out. You get everything.
2. While `more` is true, ask again with `since` set to `next`.
3. Keep the last `next`. Later, send it as `since` to get only what changed, deletions included.

`next` is a string to hand back, not a number to work with. Changes arrive oldest first. Nothing is missed, even if it is saved while you read, and an entry that changes meanwhile comes again on a later page. Drop what is in `deleted`, for good. For the rest, keep whichever copy has the higher `version`: an answer that was on its way while you saved can hold an older one than you have.

On `bad_since`, read from the beginning again. After that, an entry you have that did not come back is no longer on the server. Do not discard anything your device has not managed to save.

## Saving: `PUT /entries/{id}`

Creates and edits, with `Content-Type: application/json`. Send these four fields and no others. `id` and `changedAt` are refused, and so is a body over 1,000,000 characters.

```json
{ "name": "…", "timing": { "start": { "v": 1, "from": { "year": 2009 }, "about": false }, "end": null }, "words": "…", "version": 41 }
```

`version` is the version the person was editing. Leave it out for a new entry. If the server has no entry with this ID, the save creates one, whatever `version` says. The save replaces everything, so words you leave out are erased. The answer is `{ "entry": … }` with its new version.

- **The same request again, `version` included, changes nothing** and answers with the entry. If no answer came, send it again.
- **Always use the newest version you were given.** A save made from the current version always gets a new one, even if the content is the same. That is what stops an older save of yours that is still on its way.
- **A save made from an old version, or with none for an entry that exists, is refused** with `changed_elsewhere`, and `entry` in the answer is what the server has now. Nothing is overwritten. To put the person's text on top of it, save again with that entry's version. Clocks play no part, so a wrong one does no harm.
- **After a lost answer, a newer save can meet your own older one.** If the `entry` in a `changed_elsewhere` holds what you sent earlier and heard nothing about, nobody else changed it. Save again with its version.
- **A deleted entry stays deleted.** Saving it answers `deleted`. To keep the text, save it under a new ID.

Dates must not be in the future. The server allows 14 hours, since it does not know the person's time zone, so check against the device's own clock first. A timing that has not changed is not checked again.

## Deleting: `DELETE /entries/{id}`

Erases the name, words, and timing for good, and answers `{ "deleted": { "id": "…", "deletedAt": "…" } }`. The ID and the time stay, so other devices hear of it. It needs no version: deleting wins over an edit made elsewhere. Deleting twice, or deleting an ID the server never had, answers the same way, and a save that arrives late is then refused.

## Errors

Every error is `{ "error": code, "message": sentence }`. The sentence can be shown to a person. Codes do not change, and sentences may.

| Status | Code | |
|---|---|---|
| 400 | `invalid_request` | Not JSON, an ID that is not a UUID, a field of the wrong kind, or one this version does not know. A bug in the app. |
| 400 | `bad_since` | Read from the beginning. |
| 401 | `signed_out` | |
| 403 | `another_site` | A browser sent this from another site's page. |
| 403 | `another_person` | The `Kairoscope-User` header names someone other than who is signed in. |
| 409 | `changed_elsewhere` | Comes with `entry`. |
| 410 | `deleted` | |
| 422 | `name_missing` | |
| 422 | `name_too_long` | |
| 422 | `words_too_long` | |
| 422 | `text_unreadable` | A null character or half an emoji. |
| 422 | `date_missing` | No timing, or neither end says where it goes. |
| 422 | `date_invalid` | Such as February 30, a day with no month, or `said` that is too long. |
| 422 | `date_in_future` | |
| 422 | `ends_before_start` | |
| 503 | `unavailable` | Try again later. The save may or may not have happened, and sending it again is safe. |

An answer that is not JSON came from the host, not from Kairoscope. Treat it as `unavailable`.
