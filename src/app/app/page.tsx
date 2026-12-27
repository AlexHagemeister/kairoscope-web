import { Account } from "./account";
import styles from "./page.module.css";

// A quiet stand-in until the line is built: the nameplate and the present.
export default function AppPage() {
  return (
    <main>
      <h1 className={styles.wordmark}>Kairoscope</h1>
      <div className={styles.dot} aria-hidden="true" />
      <Account />
    </main>
  );
}
