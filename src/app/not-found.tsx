import styles from "./not-found.module.css";

// Also answers addresses outside /app, so it leads to "/", not to the
// unfinished app. A plain link, because "/" is not a page of this app yet.
export default function NotFound() {
  return (
    <main className={styles.page}>
      <h1 className={styles.line}>There is nothing at this address.</h1>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className={styles.link} href="/">
        Return to Kairoscope
      </a>
    </main>
  );
}
