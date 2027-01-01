import { useState } from "react";
import { isBare, type Entry } from "@/core/entry";
import { erasing, useErasing } from "../erasing";
import { takeIn, useAlbum, usePerson } from "../person";
import { Deliberate, isRepeat } from "./deliberate";
import styles from "./own.module.css";
import { erasesWords } from "./photo-words";
import { Strip } from "./photos";

const COPY = {
  change: "change",
  say: "add words",
  delete: "delete",
  erase: "erase",
  erasing: "erasing",
  keep: "keep it",
};

/** The photos of one of the person's own things, under its words. */
export function OwnPhotos({ entry, chosen, onOpenPhoto }: { entry: Entry; chosen?: string; onOpenPhoto(id: string): void }) {
  const { mine } = usePerson();
  const album = useAlbum(mine?.album);
  if (!mine) return null;
  return (
    <Strip
      photos={album.photos.get(entry.id) ?? []}
      sending={album.sending.filter(({ entryId }) => entryId === entry.id)}
      progress={album.progress}
      album={mine.album}
      client={mine.photos}
      chosen={chosen}
      large={isBare(entry)}
      onOpen={onOpenPhoto}
    />
  );
}

/** A way to change or delete it, always in reach below whatever there is to read. */
export function OwnActions({ entry, onChange }: { entry: Entry; onChange(): void }) {
  const { mine } = usePerson();
  const album = useAlbum(mine?.album);
  const [asking, setAsking] = useState(false);
  const { busy, problem } = useErasing()(entry.id);
  // A photo by itself is on the line before its entry is saved.
  if (!mine || entry.version === 0) return null;
  const erases = erasesWords(album.photos.get(entry.id) ?? [], isBare(entry));

  function erase() {
    if (!mine) return;
    setAsking(false);
    void erasing.run(entry.id, async () => {
      const answer = await mine.entries.remove(entry.id);
      // It leaves the line, and this closes with it.
      if (answer.ok) takeIn(mine, { deleted: answer.deleted, wasErasedHere: true });
      return answer;
    });
  }

  function change({ nativeEvent }: { nativeEvent: MouseEvent }) {
    // It comes to stand where "erase" was when that failed at once.
    if (isRepeat(nativeEvent)) return;
    erasing.clear(entry.id);
    onChange();
  }

  return (
    <div className={styles.own}>
      <p role="status">{problem ?? (asking || busy ? erases : "")}</p>
      <div className={`${styles.actions} ${asking ? styles.sure : ""}`}>
        {asking || busy ? (
          <>
            <Deliberate key="erase" aria-disabled={busy} onClick={erase}><span>{busy ? COPY.erasing : COPY.erase}</span></Deliberate>
            {/* It cannot be stopped any more. */}
            {!busy && <button key="keep" type="button" autoFocus onClick={() => setAsking(false)}><span>{COPY.keep}</span></button>}
          </>
        ) : (
          <>
            <button key="change" type="button" onClick={change}><span>{isBare(entry) ? COPY.say : COPY.change}</span></button>
            <button key="delete" type="button" onClick={() => { erasing.clear(entry.id); setAsking(true); }}><span>{COPY.delete}</span></button>
          </>
        )}
      </div>
    </div>
  );
}
