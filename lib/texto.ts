/**
 * Corta un texto a `max` caracteres contados por code points: nunca parte un emoji en dos
 * mitades (surrogates UTF-16). Una mitad suelta rompe el guardado en PostgreSQL (jsonb la
 * rechaza).
 */
export function cortarTexto(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  return Array.from(texto).slice(0, max).join("");
}
