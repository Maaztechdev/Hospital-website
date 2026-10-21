import { prisma } from "../src/config/prisma";
import { redis } from "../src/config/redis";

afterAll(async () => {
  try {
    await prisma.$disconnect();
  } catch {}
  try {
    redis.disconnect();
  } catch {}
});
