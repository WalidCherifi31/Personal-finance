import "dotenv/config";
import { defineConfig, env } from "@prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
  // Prisma 7's CLI reads the seed command from here, not from package.json's
  // legacy "prisma": { "seed": ... } block (which it silently ignores).
  migrations: {
    seed: "tsx prisma/seed.ts",
  },
});
