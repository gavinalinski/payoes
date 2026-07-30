import { createHash, randomBytes } from "node:crypto";

export const DEMO_SEED_MARKER = "demo_seed:2026-07-30";

export type Rng = () => number;

export function createRng(seed?: number): Rng {
  if (seed === undefined) {
    return Math.random;
  }

  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

export function pickMany<T>(rng: Rng, items: readonly T[], count: number): T[] {
  const pool = [...items];
  const result: T[] = [];

  while (result.length < count && pool.length > 0) {
    const index = Math.floor(rng() * pool.length);
    result.push(pool.splice(index, 1)[0]!);
  }

  return result;
}

export function chance(rng: Rng, probability: number) {
  return rng() < probability;
}

export function intBetween(rng: Rng, min: number, max: number) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

export function floatBetween(rng: Rng, min: number, max: number, decimals = 2) {
  const value = min + rng() * (max - min);
  return value.toFixed(decimals);
}

export function createPublicId(prefix: string) {
  return `${prefix}_${randomBytes(12).toString("base64url")}`;
}

export function createStellarAddress(seed: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = Buffer.from(seed);
  let output = "G";

  for (let i = 0; i < 55; i += 1) {
    output += alphabet[bytes[i % bytes.length]! % alphabet.length]!;
  }

  return output;
}

export function createTxHash(seed: string) {
  return createHash("sha256")
    .update(`${seed}:${randomBytes(16).toString("hex")}`)
    .digest("hex");
}

export function randomDateInRange(rng: Rng, from: Date, to: Date) {
  const start = from.getTime();
  const end = to.getTime();
  const timestamp = start + Math.floor(rng() * (end - start));
  return new Date(timestamp);
}

export function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export function demoMetadata(extra?: Record<string, string>) {
  return {
    demo_seed: DEMO_SEED_MARKER,
    ...extra,
  };
}
