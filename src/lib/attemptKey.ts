/**
 * Key sent with a record so that the server saves it once. The same content
 * keeps the same key until it is confirmed: after a lost connection, sending
 * again returns the record already saved instead of creating a second one.
 */
export function createAttemptKey() {
  let key = "";
  let content = "";
  return {
    for(body: unknown): string {
      const next = JSON.stringify(body);
      if (!key || next !== content) { key = crypto.randomUUID(); content = next; }
      return key;
    },
    /** Confirmed by the server: the next record is another one. */
    done() { key = ""; content = ""; },
  };
}
