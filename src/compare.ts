import { DECODABLE } from "./thumb";
import type { Row } from "./state";

/** True when a finished row can be shown as before/after: input and output both display in an <img>. */
export function comparable(row: Row): boolean {
  return row.status === "done" && row.result?.ok === true && row.src !== undefined && DECODABLE.has(row.src) && DECODABLE.has(row.target);
}
