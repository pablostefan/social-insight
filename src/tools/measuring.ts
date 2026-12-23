/** Lê no Zernio o número que cada objetivo olha, um post por vez. Nada é guardado. */
import { GOAL_METRIC, MIN_AGE_DAYS } from "../domain/comparison";
import type { Goal } from "../domain/experiment";
import { type SavedPost, timeOf } from "../domain/posts";
import { ZernioError } from "../zernio/api";
import { type Context, firstRow, zernio } from "./shared";

const DAY_MS = 86_400_000;

export const isOld = (post: SavedPost) => Date.now() - timeOf(post) >= MIN_AGE_DAYS * DAY_MS;

type Reading = { values: Map<string, number>; missing: string[]; stopped: string | null };

/**
 * Um post que o Zernio não conhece não derruba os outros. Se a leitura parar no meio (limite por hora),
 * vale o que já veio.
 */
export async function measure(context: Context, posts: SavedPost[], goal: Goal): Promise<Reading> {
  const reading: Reading = { values: new Map(), missing: [], stopped: null };
  if (!posts.length) return reading;
  const metric = GOAL_METRIC[goal];
  const { api, accountId } = await zernio(context);
  for (const post of posts) {
    try {
      const totals = await api.postTotals(accountId, post.urn);
      const value = totals.unavailable.includes(metric) ? null : firstRow(totals)[metric];
      if (typeof value === "number") reading.values.set(post.urn, value);
      else reading.missing.push(post.nickname ?? post.urn);
    } catch (error) {
      if (!(error instanceof ZernioError)) throw error;
      if (error.message.includes("post_not_found")) reading.missing.push(post.nickname ?? post.urn);
      else if (!reading.values.size) throw error;
      else return { ...reading, stopped: error.message };
    }
  }
  return reading;
}
