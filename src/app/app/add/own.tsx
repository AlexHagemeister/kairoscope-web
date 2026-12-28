import { useEffect, useRef, useState } from "react";
import type { Entry } from "@/core/entry";
import { takeIn, useAlbum, usePerson } from "../person";
import { Deliberate } from "./deliberate";
import styles from "./own.module.css";
import { Strip } from "./photos";

const COPY = {
  change: "change",
  delete: "delete",
  erases: "This erases it for good. Nobody can open it any more.",
  erasesPhotos: "This erases it and its photos for good. Nobody can open them any more.",
  erase: "erase",
  erasing: "erasing",
  keep: "keep it",
};

/** What only the person's own things have when they are open: photos, and a way to change or delete them. */
export function Own({ entry, onChange, onOpenPhoto }: { entry: Entry; onChange(): void; onOpenPhoto(id: string): void }) {
  const { mine } = usePerson();
  const album = useAlbum(mine?.album);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const actions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asking) actions.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asking]);
  if (!mine) return null;
  const photos = album.photos.get(entry.id) ?? [];

  async function erase() {
    if (!mine || busy) return;
    setBusy(true);
    setProblem(null);
    const answer = await mine.entries.remove(entry.id);
    setBusy(false);
    // It leaves the line, and this closes with it.
    if (answer.ok) takeIn(mine, { deleted: answer.deleted });
    else setProblem(answer.message);
  }

  return (
    <div className={styles.own} onClick={(event) => event.stopPropagation()}>
      <Strip
        photos={photos}
        sending={album.sending.filter(({ entryId }) => entryId === entry.id)}
        album={mine.album}
        client={mine.photos}
        onOpen={onOpenPhoto}
      />
      <p role="status">{problem ?? (asking ? (photos.length > 0 ? COPY.erasesPhotos : COPY.erases) : "")}</p>
      <div ref={actions} className={`${styles.actions} ${asking ? styles.sure : ""}`}>
        {asking ? (
          <>
            <Deliberate key="erase" aria-disabled={busy} onClick={() => void erase()}><span>{busy ? COPY.erasing : COPY.erase}</span></Deliberate>
            <button key="keep" type="button" autoFocus onClick={() => { setAsking(false); setProblem(null); }}><span>{COPY.keep}</span></button>
          </>
        ) : (
          <>
            <button key="change" type="button" onClick={onChange}><span>{COPY.change}</span></button>
            <button key="delete" type="button" onClick={() => setAsking(true)}><span>{COPY.delete}</span></button>
          </>
        )}
      </div>
    </div>
  );
}
