/** Identificador estable de esta pestaña, usado para la sesión única de Caja y la cola de impresión. */
export function getTabClientId(): string {
  if (typeof window === "undefined") return "";
  let id = sessionStorage.getItem("wallpos_caja_tab_id");
  if (!id) {
    id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem("wallpos_caja_tab_id", id);
  }
  return id;
}
