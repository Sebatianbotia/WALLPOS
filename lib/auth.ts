import { SignJWT, jwtVerify } from "jose";

function getJwtSecretKey(): Uint8Array {
  const secretKey = process.env.JWT_SECRET;
  if (!secretKey || !secretKey.trim()) {
    throw new Error('La variable de entorno "JWT_SECRET" no está definida.');
  }
  return new TextEncoder().encode(secretKey);
}

export async function signJWT(payload: Record<string, unknown>, expiresIn: string = "24h") {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getJwtSecretKey());
}

export async function verifyJWT(token: string) {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey());
    return payload;
  } catch {
    return null;
  }
}

/**
 * Mismo token con otro rol: conserva el id de sesión (jti), la fecha de emisión y el
 * vencimiento. Sirve para que el middleware (que lee el rol del token) vea el rol vigente
 * sin obligar a cerrar sesión.
 */
export async function reemitirConRol(payload: Record<string, unknown>, rol: string) {
  const { iat, exp, ...resto } = payload;
  const jwt = new SignJWT({ ...resto, rol }).setProtectedHeader({ alg: "HS256" });
  if (typeof iat === "number") jwt.setIssuedAt(iat);
  else jwt.setIssuedAt();
  if (typeof exp === "number") jwt.setExpirationTime(exp);
  else jwt.setExpirationTime("24h");
  return jwt.sign(getJwtSecretKey());
}
