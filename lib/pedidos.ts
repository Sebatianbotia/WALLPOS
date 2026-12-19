/** Huella de los productos de un pedido: cambia si alguien agrega, quita o cambia cantidades. */
export function versionItems(
  items: { itemId: string; cantidad: number; estadoCocina?: string }[]
): string {
  return items
    .filter((i) => i.estadoCocina !== "cancelado")
    .map((i) => `${i.itemId}:${i.cantidad}`)
    .join(",");
}
