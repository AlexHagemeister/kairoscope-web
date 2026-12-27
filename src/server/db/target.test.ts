import { expect, test } from "bun:test";
import { databaseName, databaseRefusal } from "./target";

const DEV = "postgresql://user:hunter2@host.example/kairoscope_dev?sslmode=require";
const PROD = "postgresql://user:hunter2@host.example/neondb?sslmode=require";

test("reads the database name", () => {
  expect(databaseName(DEV)).toBe("kairoscope_dev");
  expect(databaseName(PROD)).toBe("neondb");
  for (const url of [undefined, "", "kairoscope_dev", "postgresql:kairoscope_dev", "postgresql://h/", "https://h/kairoscope_dev"]) {
    expect(databaseName(url)).toBeNull();
  }
});

test("only the live site opens anything but the development database", () => {
  expect(databaseRefusal(PROD, "production")).toBeNull();
  expect(databaseRefusal("user:hunter2@host/neondb", "production")).toBe(
    "DATABASE_URL is not a Postgres address with a database name.",
  );
  for (const vercelEnv of [undefined, "", "preview", "development"]) {
    expect(databaseRefusal(DEV, vercelEnv)).toBeNull();
    const refusal = databaseRefusal(PROD, vercelEnv);
    expect(refusal).toContain("Refusing");
    expect(refusal).not.toContain("hunter2");
  }
});
