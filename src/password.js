// Parolele: scrypt cu salt propriu fiecărui cont. Parametrii stau lângă hash, deci pot crește fără să strice conturile vechi.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Una dintre configurațiile recomandate de OWASP; 16 MB încap în limita de memorie a unui Worker.
const COST = { N: 2 ** 14, r: 8, p: 5 };
const SIZE = 32;

const derive = (password, salt, cost) => new Promise((resolve, reject) =>
  scrypt(password.normalize("NFKC"), salt, SIZE, cost, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password, stored) {
  const [, N, r, p, salt, hash] = stored.split("$");
  const key = await derive(password, Buffer.from(salt, "base64"), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(key, Buffer.from(hash, "base64"));
}

/** Pentru un username inexistent verificăm acest hash, ca răspunsul să dureze la fel. Nicio parolă nu îi corespunde. */
export const NOBODY = `scrypt$${COST.N}$${COST.r}$${COST.p}$${"A".repeat(22)}==$${"A".repeat(43)}=`;
