import "@testing-library/jest-dom/vitest";
import { config } from "dotenv";

// override: true is required — dotenv's default behavior does NOT override a
// DATABASE_URL already present in process.env (e.g. exported in a developer's
// shell), which would otherwise let resetDb() TRUNCATE a real database instead
// of the test one.
config({ path: ".env.test", override: true });
