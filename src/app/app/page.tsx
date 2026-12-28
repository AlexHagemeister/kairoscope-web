import { Account } from "./account";
import { Line } from "./line/line";

export default function AppPage() {
  return (
    <main>
      <Line>
        <Account />
      </Line>
    </main>
  );
}
