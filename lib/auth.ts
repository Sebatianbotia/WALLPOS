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
