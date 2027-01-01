# The Kairoscope API, version 1

Everything an app reads or saves goes through here. Base address: `https://kairoscope.alexhagemeister.dev/api/v1`. All bodies are JSON.

- **Who is asking.** Every request needs a signed-in person: the web sends its session cookie, and a native app sends `Authorization: Bearer` with its token. Both are answered the same. A person can reach only their own entries and photos.
- **A request has one or the other.** With a token, the cookie is not read, not even when the token is no good.
- **Only `GET /api/auth/get-session` renews a session.** A session ends 60 days after it was last renewed, and no request to this API renews it, however often the app is used. So ask `get-session` each time the app opens or comes back to the front. At most once a day that renews it. For the web the answer then carries a new `Set-Cookie`. A token stays the same. `null` means nobody is signed in. After `signed_out`, have the person sign in again, and keep everything they typed that is not saved.
- **Who you think is asking.** Send the person's user ID in a `Kairoscope-User` header (`user.id` in the answer of `/api/auth/get-session`). If someone else has signed in since, you get `another_person` and nothing is read or saved. Without it, a page left open could put one person's words in another's account. An app whose token belongs to one person can leave it out.
- **Changes to this version** only add things. Ignore fields and error codes you don't know. Anything else gets a new version in the address.

## Signing in from a native app

The app opens one address in the system's sign-in sheet, the person picks their Google account there, and the sheet hands the app a code. The app trades the code for a token. There is no Google library and no Google client of the app's own.

These addresses are beside the API, not under `/v1`: `https://kairoscope.alexhagemeister.dev/api/auth/…`.

### 1. Make two secrets

New ones for every try, each 32 random bytes from `SecRandomCopyBytes`, written in base64url with no `=` (43 characters):

- `verifier` stays in the app.
- `state` comes back unchanged, so that the app knows the answer is to its own question.

Then `challenge` is the SHA-256 of the verifier's 43 ASCII characters (not of the 32 bytes), in base64url with no `=`.

```swift
func base64url(_ data: Data) -> String {
  data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
}
let challenge = base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
```

To check yours: the verifier `dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` gives `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`.

### 2. Open the sheet

`ASWebAuthenticationSession` with

- the address `/api/auth/native/start?challenge=…&state=…`
- the callback scheme `dev.alexhagemeister.kairoscope`
- `prefersEphemeralWebBrowserSession` left `false`, so that Google knows the accounts that are in Safari already

The sheet has to open the address itself. Reached from a page, it answers 403.

**Do not register that scheme in `Info.plist`.** The sheet does not need it, and without it no link from outside can open the app with a code.

The person sees only Google's pages. Google asks for the account every time, whoever is signed in to Kairoscope in Safari, and that stays as it was.

### 3. Read what comes back

The sheet closes with `dev.alexhagemeister.kairoscope:/signed-in?code=…&state=…`, or with `error=…` in place of `code`. **If `state` is not the one you made, drop the answer.**

| `error` | What happened | What the web says |
|---|---|---|
| `cancelled` | They pressed Cancel at Google. | nothing |
| `not_invited` | The account is not on the list. | "Kairoscope is not open to this account yet." |
| `different_google_account` | The address belongs to another Google account here. | the same |
| `not_finished` | It took too long, or Google's answer was no good. | "Signing in did not finish. You can try again." |
| `unavailable` | Something failed on the server, or there were too many tries at once. Wait a few seconds before the next. | "Signing in is not working right now." |

Treat a code you don't know as `not_finished`. A person can also close the sheet themselves (`canceledLogin`), which needs no words. In rare cases, after more than ten minutes at Google or when the database is down, the sheet shows the web app instead of closing. Closing it is then all there is to do.

### 4. Trade the code

Right away: a code lasts one minute and works once.

`POST /api/auth/native/token`, `Content-Type: application/json`:

```json
{ "code": "…", "verifier": "…" }
```

```json
{ "token": "…", "user": { "id": "…", "name": "…", "email": "…" } }
```

| Status | `error` | |
|---|---|---|
| 400 | `invalid_code` | Unknown, used, too old, or not for this verifier. A wrong verifier uses the code up. Begin again at 1. |
| 400 | `invalid_request` | The body is not as above. |
| 403 | `not_invited` | They were taken off the list in between. |
| 503 | `unavailable` | It did not work. Wait a few seconds, then begin again at 1. |

Errors here hold only `error`, with no `message`. If no answer comes, begin again at 1: the code may be used.

### 5. Use the token

Send `Authorization: Bearer <token>` with every request, exactly as you got it. Keep it in the Keychain and nowhere else (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), and never in a log or an address. Use a `URLSession` with `httpCookieStorage = nil`. No answer to a token sets a cookie.

- **Who is signed in, and renewing:** `GET /api/auth/get-session` answers `{ "session": { "expiresAt": "…", … }, "user": { "id", "name", "email", … } }`, or `null` with status 200 when the token is no longer good. Use nothing else in it. **Only 200 with `null` means signed out.** No answer, or any other status, says nothing about it: keep the token and ask again later. 429 is too many requests in a few seconds, here and when signing out.
- **Signing out:** `POST /api/auth/sign-out` with no body. On 200 the session is over on the server: delete the token. Anything else means it may still work, so say so and keep the token to try again. The web stays signed in.
- The token also ends after 60 days without renewing, and as soon as the person is off the list.

### In development

`next dev` has no Google. Open `http://localhost:<port>/api/dev/login?as=<slug>&challenge=…&state=…` in the sheet in place of the address in 2, where `<slug>` is your own test user (1 to 24 lowercase letters, digits, and inner dashes). That is for the Simulator only, since on a phone `localhost` is the phone. It comes back with a code at once, and everything else is the same. It exists nowhere else.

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
- `name`: up to 200 characters, and empty when the person gave none. Always send it, as `""` for none. Blank text counts as none.
- `words`: up to 50,000 characters. Absent when there are none. Leave it out, or send null or blank text, for none.
- `version`: a whole number that goes up with each save. It can skip.
- `changedAt`: when the server saved the last change, by its own clock, in UTC with milliseconds (`ISO8601DateFormatter` needs `.withFractionalSeconds`). It is for showing. Never compare it to a device's clock or use it to decide which copy is newer.

A person can give a name, words, photos, or any of these together, and any one is enough. So `name` can come back empty, and your app has to cope with that:

- **With words and no name,** show how the words begin. That is only for showing: never save it as the name.
- **With neither, its photos are all there is of it.** Show them, and no name. While you have no photo for it, do not show the entry at all.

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

- **An entry with no photo cannot lose the last of what it says.** That save answers `name_missing`. A new entry that says nothing is accepted, since its photo can only follow it.

Dates must not be in the future. The server allows 14 hours, since it does not know the person's time zone, so check against the device's own clock first. A timing that has not changed is not checked again.

## Deleting: `DELETE /entries/{id}`

Erases the name, words, and timing for good, deletes the entry's photos, and answers `{ "deleted": { "id": "…", "deletedAt": "…" } }`. The ID and the time stay, so other devices hear of it. Without a version, deleting wins over an edit made elsewhere. Deleting twice, or deleting an ID the server never had, answers the same way, and a save that arrives late is then refused.

**`DELETE /entries/{id}?version=41`** deletes the entry only while it has that version, so that words the person has not seen are not lost. If it has another one, nothing is deleted, its photos included, and the answer is `changed_elsewhere` with the `entry` as it is now, as for a save. Ask again with that version if it should go all the same.

- If you were never given a version, such as after a save whose answer got lost, send `0`. No entry has that one.
- An entry that is deleted already, or that the server never had, answers as it does without a version.
- A photo that is added or deleted does not change the entry's version. So read the photos first.
- **While a photo is on its way to the entry, nothing is deleted** and the answer is `photo_expected`, since nobody here can have seen it. That counts for as long as a url for its files works, which is up to an hour after it was last asked for. Wait, longer each time, and ask again. If the photo arrived, you read it first. An upload that your own app began and the person does not want any more would hold it up too, so end that one first.

## Deleting an entry only if it is empty: `DELETE /entries/{id}/if-empty`

For clearing up after a photo that was all an entry had, such as one that was deleted or never arrived. The entry is deleted only while it has no name, no words, and no photo, kept or on its way. The server looks at that itself, so nothing another device has added since can be lost. Do not decide it from what you have read, and never use `DELETE /entries/{id}` for this.

- **It was empty:** `{ "deleted": { "id": "…", "deletedAt": "…" } }`, as when deleting an entry. An ID the server never had answers the same, and a save that arrives late is then refused.
- **It was not:** `{ "deleted": null, "entry": { … } }`, with the entry as it is now. Nothing has changed.

A photo whose upload was cut off counts as on its way for about a day. So when the entry comes back with no name and no words, and you know of no photo for it, ask again another day. The server never deletes an entry by itself.

## A photo

```json
{
  "id": "7f0c1d8e-93f7-4a7b-8f41-1c4a5b6d7e8f",
  "entryId": "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11",
  "place": 1,
  "taken": { "v": 1, "from": { "year": 2009, "month": 6, "day": 14, "hour": 15, "minute": 32, "second": 10 }, "about": false },
  "type": "image/heic",
  "bytes": 2481913,
  "width": 4032,
  "height": 3024,
  "fullKept": true,
  "version": 57,
  "changedAt": "2026-12-27T18:04:05.123Z"
}
```

- `id`: a UUID your device works out from the file and the entry, so that the same photo sent twice stays one photo, also from another device. See [the ID of a photo](#the-id-of-a-photo).
- `place`: any number up to a billion either way. An entry's photos go from the lowest to the highest, and two with the same place go by `id`. To put one between two others, give it a number between theirs.
- `taken`: when the file says it was taken, as a given date. Absent when the file does not say.
- `type`, `bytes`: of the full-size file. When it is kept, it is kept exactly as you send it.
- `width`, `height`: of the full-size photo, the right way up.
- `fullKept`: whether the full-size file is kept here. When it is `false` the photo is [a link](#a-photo-that-stays-in-the-persons-library).
- `libraryId`: what the person's own photo library calls it. Absent when nobody has said.
- `version`, `changedAt`: as for an entry. Entries and photos share one count, and are read separately.

Only `place` and `libraryId` can change.

### A photo that stays in the person's library

A native app can leave the photo where it is and send only the small copy, with `"fullKept": false`. Kairoscope then never has the full-size file, never asks for it, and never offers it. `type`, `bytes`, `width`, `height`, `taken`, and the ID still come from the full-size file, so that the same photo is known again wherever it is picked.

`libraryId` is how your app finds it again: on an iPhone, the `stringValue` of its `PHCloudIdentifier`, which is the same on all of a person's devices. A `localIdentifier` is not. It is text that is not blank, up to 500 characters, and the server never looks into it. It is as private as the rest, so do not log it. It can come later, with `PATCH`, and a photo whose full-size file is kept can have one too.

If the person deletes the photo from their library, the small copy is all there is.

### What your app works out from the file

Read both from the original, before anything converts it. `src/core/photo` has the exact rules, with tests.

- **`taken`** is EXIF's `DateTimeOriginal`, with `SubSecTimeOriginal` as `ms` and `OffsetTimeOriginal` as `offsetMin` when the file has them. In Swift: `CGImageSourceCopyPropertiesAtIndex`, then `kCGImagePropertyExifDictionary`. Split the text into its parts yourself. A `Date` or `PHAsset.creationDate` would need a time zone the file did not give. Never add a zone, and never use the time of the upload or the file's own date. If the file has no `DateTimeOriginal`, leave `taken` out. The one exception is a photo your app knows was taken this moment: then it is that time, with `offsetMin`. The web app needs it, because Safari hands over a photo from its camera without a date (`justTaken` in `src/core/photo/file.ts`).
- **`type`** goes by the bytes of the file, not its name. One of `image/jpeg`, `image/heic`, `image/heif`, `image/png`, `image/webp`, `image/avif`, `image/gif`. At most 100,000,000 bytes.

### The ID of a photo

Every app has to work it out in the same way, or a photo picked again stands on the line twice. The server takes any UUID, and the first photos here have random ones (version 4). `src/core/photo/identity.ts` is the rule, and `identity.test.ts` beside it has IDs to check yours against. Hashes are SHA-256, written as 64 lowercase hex digits. The texts are ASCII.

1. **The hash of the file.** Cut the file into pieces of 4,000,000 bytes, the last one shorter. Hash each piece. Put the 32-byte digests one after another, in order, and hash that. So no large file is ever in memory whole. A small file is one piece, and is hashed twice too.
2. **The seed** is `photo {person} {entry} {hash} {n}`, with one space between: the person's user ID, the entry's ID in lowercase, the hash in hex, and a count that starts at 0.
3. **The ID** is the first 16 bytes of the seed's SHA-256, with the first four bits of the 7th byte set to 8 and the first two of the 9th to binary 10. That is a UUID of version 8.

A deleted ID stays deleted. So when a person adds a photo again that was deleted, count `n` up to the first ID that is not deleted. You know the deleted ones from `GET /photos`. When you have not heard yet, the `PUT` answers `deleted` with the photo's ID as `id`, and you try the next.

**The entry of a photo that stands by itself** is worked out too, from the head of the file only, so that hundreds are quick:

1. **The print** is the file's size in bytes, a space, and a hash in hex. This is a plain SHA-256, hashed once, and not the hash of the file from above. For a file of up to 98,304 bytes it is over all of its bytes. For a larger one it is over three parts, one after another: the first 32,768 bytes, the 32,768 that begin at (size − 32,768) ÷ 2, rounded down, and the last 32,768.
2. The seed is `alone {person} {print} {n}`, and the ID comes from it as above.

Count `n` up while the entry is deleted, says something by now, or has a photo already. One that says nothing and has no photo is what an earlier try left: use it. If its date is not the one the person gives now, read the photos first, and if it still has none, save it with the new date.

**A photo with a random ID** can only be recognised by what is known of it: the same `type`, `bytes`, `width`, `height` and `taken`. Without a `taken` in both, add it as a new photo: one that is there twice can be deleted, and one wrongly refused may never be missed.

### The small copy

Your device makes a small copy, and it is all the line ever loads: a JPEG, quality 0.8, 640 pixels on its longest side or the photo's own size if that is less, turned the right way up, on white if the photo has clear parts, with nothing copied over from the original's EXIF. At most 1,000,000 bytes. In Swift, `CGImageSourceCreateThumbnailAtIndex` with `kCGImageSourceCreateThumbnailWithTransform` does it without opening the full-size photo in memory. If you cannot make one, the photo cannot be added.

## Adding a photo: `PUT /photos/{id}`

The entry must be saved first. For a photo that stands by itself, save an entry with `"name": ""`, no words, and the photo's time. Give each such photo an entry of its own.

- Make the entry right before you send the photo. If no answer came, send the same save again. If it answers `changed_elsewhere`, the entry is there and may say something by now: go on with the photo.
- **If the photo never arrives, your app clears up the entry it made,** once it knows that the person gave up on the photo or the upload was cut off. Give up on the photo first, as below, and then ask with `DELETE /entries/{id}/if-empty`, and let the server decide. It never deletes the entry by itself, and until your app asks, the rule above keeps it out of sight.

```json
{ "entryId": "…", "place": 1, "taken": { }, "type": "image/heic", "bytes": 2481913, "width": 4032, "height": 3024, "smallBytes": 74210 }
```

`smallBytes` is the size of the small copy. Leave `taken` out, or send null, when there is none. Two more fields are optional: `fullKept`, which is `true` when you leave it out, and `libraryId`, which can be left out or null. The answer is what is left to do:

```json
{ "uploads": [{ "copy": "full", "method": "PUT", "url": "https://…", "headers": { "Content-Type": "image/heic", "If-None-Match": "*" } }] }
```

1. Send each file to its `url`, with that `method` and exactly those `headers`. `copy` is `full` or `small`. In Swift, `uploadTask(with:fromFile:)` works, in a background session too.
2. Send the same `PUT /photos/{id}` again. When both files are there, the answer has the `photo`, and `uploads` is empty. Only then does it exist for anyone. With `"fullKept": false` only the small copy is asked for and waited for.

**Whatever goes wrong, start again from the `PUT`.** It asks only for what is missing, so nothing that arrived is sent twice.

- A url works for an hour, for that one file, at the size and type you gave. Any other answers 403. Ask again for a new one.
- 412 from a url means the file is there already, from an earlier try. Go on.
- The url is the key to the file. Do not log it, and do not send your session or token with it.
- `deleted` comes with the `id` of what is deleted: the photo, or the entry it was for.
- The same ID for a different photo is refused with `photo_differs`. A different `place`, `smallBytes` or `libraryId` is fine, and once the photo exists its `place` and `libraryId` change only with `PATCH`.
- **The same photo can come from two devices, and only one may send the full-size file.** Once it exists, the answer is the photo as it is, whatever `fullKept` you sent, so read `fullKept` in it. Before that, a request that sends the full-size file turns a link into a whole photo. The other way round is refused with `full_expected`, since that file may be on its way. Then wait, and send the same `PUT` again later. It answers with the photo once it exists. If that upload was never finished it is cleaned up, as below, and your request then goes on as if it were the first. Never end an upload that another device began.
- An upload nobody finishes is erased between one and two days after its last url ran out. The ID can then be used again.

## Showing photos: `POST /photos/links`

```json
{ "copy": "small", "ids": ["7f0c1d8e-93f7-4a7b-8f41-1c4a5b6d7e8f"] }
```

Up to 100 IDs. The answer is `{ "links": { "7f0c…": { "url": "https://…", "until": "2026-12-27T19:00:00.000Z" } } }`. A photo that is deleted, not finished, or not this person's is left out. So is a photo with `"fullKept": false` when you ask for `full`.

- **`small` is for the line. Ask for `full` only when someone opens a photo.** There is a monthly limit on what can be sent to everyone together, and past it the whole app stops.
- A photo's files never change, so keep the small copies on the device, by ID, and ask only for those you do not have. Erase yours when a photo is deleted.
- A `full` url works for five minutes. A `small` one works for at least half an hour and stays the same for a while, so a browser can use what it has loaded.

## Reading photos: `GET /photos?since=…`

```json
{ "photos": [], "deleted": [{ "id": "…", "deletedAt": "…" }], "next": "57", "more": false }
```

It works like `GET /entries`, with a `next` of its own. Never use one's `next` for the other. The two are read separately, so a photo can come before its entry does, and an entry can go before its photos do. Show a photo only when you have its entry.

## Moving or linking a photo: `PATCH /photos/{id}`

`{ "place": 1.5, "version": 57 }`, where `version` is the one you have. Or `libraryId` in place of `place`, or both. What you leave out stays. Answers `{ "photo": … }`. If someone changed it since, the answer is `changed_elsewhere` with the `photo` as it is now.

## Deleting a photo: `DELETE /photos/{id}`

Answers `{ "deleted": { "id": "…", "deletedAt": "…" } }`. Its entry stays, also when that was all it had. To clear such an entry up, ask for `DELETE /entries/{id}/if-empty` next.

Like an entry: it needs no version, twice is the same as once, and a request to add it that arrives late is refused.

This is for a person who deletes a photo, and for nothing else. To give up on an upload, use the next one.

From that moment no url is given out for it. Its files are deleted from storage at once, and a `libraryId` is erased. A photo in the person's own library is not touched. If storage fails, or an upload is still under way, a daily run deletes them. Deleting an entry does the same for all of its photos.

The storage company marks a deleted file as deleted and stops serving it. It does not say when the bytes leave its disks, so do not promise a person that.

## Giving up on an upload: `DELETE /photos/{id}/if-unfinished`

For a photo that never arrived and is not wanted any more. An ID is worked out from the file, so the photo may be on the line already, from another device or from a try whose last answer was lost. The server looks at that itself, and a photo that is kept is never deleted here. It cannot see who began an upload, so give up only on your own, and never because of `full_expected`.

- **It was not finished:** `{ "deleted": { "id": "…", "deletedAt": "…" } }`, as when deleting a photo, and what had arrived is erased. An ID the server never had answers the same, and a request that arrives late is then refused.
- **It is kept:** `{ "deleted": null, "photo": { … } }`. Nothing has changed, and it is on the line.

If the person has picked the same photo again meanwhile, it goes up under the next ID.

## Errors

Every error is `{ "error": code, "message": sentence }`. The sentence can be shown to a person. Codes do not change, and sentences may.

| Status | Code | |
|---|---|---|
| 400 | `invalid_request` | Not JSON, an ID that is not a UUID, a field of the wrong kind, or one this version does not know. A bug in the app. |
| 400 | `bad_since` | Read from the beginning. |
| 401 | `signed_out` | |
| 403 | `another_site` | A browser sent this from another site's page. |
| 403 | `another_person` | The `Kairoscope-User` header names someone other than who is signed in. |
| 404 | `no_entry` | There is no entry with the photo's `entryId`. Save it first. |
| 404 | `no_photo` | |
| 409 | `changed_elsewhere` | Comes with `entry`, or with `photo`. |
| 409 | `photo_differs` | This ID is already a different photo. A bug in the app. |
| 409 | `full_expected` | You sent `"fullKept": false`, and another request began to send the full-size file under this ID. Send yours again later. |
| 409 | `photo_expected` | Only when deleting an entry by its version: a photo is on its way to it. Ask again later. |
| 410 | `deleted` | For a photo it comes with the `id` of what is deleted: the photo or its entry. |
| 422 | `name_missing` | `name` was not sent, or the save would leave an entry with no name, no words, and no photo. |
| 422 | `name_too_long` | |
| 422 | `words_too_long` | |
| 422 | `text_unreadable` | A null character or half an emoji. |
| 422 | `date_missing` | No timing, or neither end says where it goes. |
| 422 | `date_invalid` | Such as February 30, a day with no month, or `said` that is too long. |
| 422 | `date_in_future` | |
| 422 | `ends_before_start` | |
| 422 | `photo_type_unknown` | |
| 422 | `photo_too_large` | |
| 503 | `unavailable` | Try again later. The save may or may not have happened, and sending it again is safe. |

An answer that is not JSON came from the host, not from Kairoscope. Treat it as `unavailable`.
