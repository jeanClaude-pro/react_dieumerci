/**
 * Guidance shown while typing a new password. The server applies the real
 * policy (jean-server/utils/passwords.js), including the list of common
 * passwords; nothing here can accept a password the server refuses.
 */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

const simplify = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s._+-]/g, "");

type Owner = { username?: string; email?: string; phone?: string | null } | null;

function identifiers(user?: Owner): string[] {
  const parts = [user?.username ?? "", (user?.email ?? "").split("@")[0], (user?.phone ?? "").slice(-9)];
  return parts.flatMap((part) => [part, ...part.split(/[\s._+-]+/)]).map(simplify).filter((value) => value.length >= 4);
}

export interface PasswordChecks {
  length: boolean;
  notIdentifier: boolean;
  different: boolean;
  matches: boolean;
}

export function checkPassword(next: string, confirm: string, current: string, user?: Owner): PasswordChecks {
  const compact = simplify(next);
  return {
    length: [...next].length >= PASSWORD_MIN && next.length <= PASSWORD_MAX,
    notIdentifier: next !== "" && !identifiers(user).some((value) => compact.includes(value)),
    different: next !== "" && next !== current,
    matches: next !== "" && next === confirm,
  };
}

/** 0 (nothing typed) to 4 (strong). Length counts more than symbols. */
export function passwordStrength(value: string): 0 | 1 | 2 | 3 | 4 {
  if (!value) return 0;
  const length = [...value].length;
  const distinct = new Set(value.toLowerCase()).size;
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\d/, /[^\p{L}\d]/u].filter((kind) => kind.test(value)).length;
  if (length < PASSWORD_MIN || distinct < 6) return 1;
  const points = (length >= 12 ? 1 : 0) + (length >= 16 ? 1 : 0) + (kinds >= 3 ? 1 : 0) + (distinct >= 10 ? 1 : 0);
  return points >= 3 ? 4 : points >= 2 ? 3 : 2;
}
