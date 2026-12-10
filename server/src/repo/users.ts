import type { Database } from "bun:sqlite";
import { badRequest, ErrorCode, now } from "../http";

type UserRow = {
  id: number;
  username: string;
  email: string;
  name: string;
  password: string;
  created: string;
  updated: string;
};
export type PublicUser = Omit<UserRow, "password">;

const PUBLIC_COLS = "id, username, email, name, created, updated";

export function getUser(db: Database, id: number): PublicUser | null {
  return db.query<PublicUser, [number]>(`SELECT ${PUBLIC_COLS} FROM users WHERE id = ?`).get(id);
}

export async function createUser(
  db: Database,
  input: { username: string; email: string; password: string },
): Promise<PublicUser> {
  if (db.query("SELECT 1 FROM users WHERE username = ?").get(input.username))
    throw badRequest("A user with this username already exists.", ErrorCode.usernameExists);
  if (db.query("SELECT 1 FROM users WHERE email = ?").get(input.email))
    throw badRequest("A user with this email address already exists.", ErrorCode.emailExists);
  const hash = await Bun.password.hash(input.password, { algorithm: "argon2id" });
  const ts = now();
  try {
    const row = db
      .query<PublicUser, [string, string, string, string, string]>(
        `INSERT INTO users (username, email, password, created, updated) VALUES (?, ?, ?, ?, ?) RETURNING ${PUBLIC_COLS}`,
      )
      .get(input.username, input.email, hash, ts, ts);
    if (!row) throw new Error("insert returned no row");
    return row;
  } catch (e) {
    // Lost a race with a concurrent registration of the same name.
    if (String(e).includes("UNIQUE"))
      throw badRequest("A user with this username or email already exists.", ErrorCode.usernameExists);
    throw e;
  }
}

// argon2id hash of a throwaway password; verified against when the user does not exist so that unknown and
// existing usernames take the same time.
const DUMMY_HASH =
  "$argon2id$v=19$m=65536,t=2,p=1$aWpCfrzwLGpF8+1bj/KYOpxZzW09fs1suogXStHfBOc$O/7EQUT/OEDXldliEE8GnErvylhV+jN2+iOtT0LzNzk";
/** Registration caps passwords at 72 chars, so longer ones can never match and are rejected without hashing. */
export const MAX_PASSWORD_LENGTH = 72;

/** Returns the user when username (or email) and password match, else null. */
export async function verifyCredentials(db: Database, login: string, password: string): Promise<PublicUser | null> {
  if (password.length > MAX_PASSWORD_LENGTH) return null;
  const row = db
    .query<UserRow, [string, string]>("SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1")
    .get(login, login);
  if (!row) {
    await Bun.password.verify(password, DUMMY_HASH);
    return null;
  }
  if (!(await Bun.password.verify(password, row.password))) return null;
  const { password: _omit, ...pub } = row;
  return pub;
}
