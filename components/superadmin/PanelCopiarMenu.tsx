"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, BookCopy, Loader2 } from "lucide-react";
import { copiarMenu, listarSedesAdmin, type ResultadoCopia, type Sede } from "@/lib/sedesCliente";

/** Pestaña Copiar menú: categorías, productos y acompañantes de una sede a otra. */
export default function PanelCopiarMenu() {
  const [sedes, setSedes] = useState<Sede[] | null>(null);
  const [origen, setOrigen] = useState("");
  const [destino, setDestino] = useState("");
  const [reemplazar, setReemplazar] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [copiando, setCopiando] = useState(false);
  const [error, setError] = useState("");
  const [resultado, setResultado] = useState<{ texto: string; r: ResultadoCopia } | null>(null);

  useEffect(() => {
    let vivo = true;
    listarSedesAdmin()
      .then((l) => vivo && setSedes(l))
      .catch((e) => {
        if (!vivo) return;
        setSedes([]);
        setError(e instanceof Error ? e.message : "No se pudieron cargar las sedes.");
      });
    return () => {
      vivo = false;
    };
  }, []);

  const nombre = (id: string) => sedes?.find((s) => s._id === id)?.nombre || "";
  const listo = Boolean(origen && destino && origen !== destino);

  async function copiar() {
    setError("");
    setCopiando(true);
    try {
      const r = await copiarMenu(origen, destino, reemplazar);
      setResultado({ texto: `Menú copiado de ${nombre(origen)} a ${nombre(destino)}.`, r });
      setConfirmando(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo copiar el menú.");
    } finally {
      setCopiando(false);
    }
  }

  const selector = (valor: string, cambiar: (v: string) => void, label: string, id: string, excluir?: string) => (
    <label className="space-y-1 block flex-1 min-w-0" htmlFor={id}>
      <span className="text-[11px] font-medium text-zinc-400 block">{label}</span>
      <select
        id={id}
        value={valor}
        onChange={(e) => {
          cambiar(e.target.value);
          setConfirmando(false);
          setResultado(null);
        }}
        className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-sm md:text-xs text-zinc-100 focus:outline-none focus:border-zinc-500"
      >
        <option value="">Elige una sede</option>
        {(sedes || []).map((s) => (
          <option key={s._id} value={s._id} disabled={s._id === excluir}>
            {s.nombre}
            {!s.activa ? " (inactiva)" : ""}
          </option>
        ))}
      </select>
    </label>
  );

  if (sedes === null) {
    return (
      <div className="py-10 flex justify-center text-zinc-500">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-sm font-semibold text-zinc-100">Copiar menú entre sedes</h2>
        <p className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
          Copia categorías, productos y acompañantes. Después puedes cambiar los precios en la sede destino sin
          afectar la de origen.
        </p>
      </div>

      {error && <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-300">{error}</div>}
      {resultado && (
        <div className="border-l-2 border-emerald-500 pl-3 py-1 text-xs text-emerald-300 space-y-0.5">
          <p>{resultado.texto}</p>
          {(resultado.r.categorias !== undefined || resultado.r.productos !== undefined) && (
            <p className="text-emerald-400/80">
              {[
                resultado.r.categorias !== undefined && `${resultado.r.categorias} categorías`,
                resultado.r.productos !== undefined && `${resultado.r.productos} productos`,
                resultado.r.acompanantes !== undefined && `${resultado.r.acompanantes} grupos de acompañantes`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      )}

      {sedes.length < 2 ? (
        <p className="text-xs text-zinc-500">Necesitas al menos dos sedes para copiar el menú. Crea otra en la pestaña Sedes.</p>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            {selector(origen, setOrigen, "Copiar desde", "copiar-origen", destino)}
            <ArrowRight className="hidden sm:block w-4 h-4 text-zinc-600 mb-3 shrink-0" />
            {selector(destino, setDestino, "Hacia", "copiar-destino", origen)}
          </div>

          <fieldset className="space-y-2">
            <legend className="text-[11px] font-medium text-zinc-400 mb-2">¿Qué pasa con el menú que ya tiene la sede destino?</legend>
            {[
              { v: false, t: "Agregar", d: "Se suman los productos copiados a los que ya tiene." },
              { v: true, t: "Reemplazar", d: "Se borra el menú de la sede destino y queda igual al de origen." },
            ].map((o) => (
              <label
                key={o.t}
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${
                  reemplazar === o.v ? "border-indigo-500/50 bg-indigo-500/10" : "border-zinc-800 hover:bg-zinc-900/60"
                }`}
              >
                <input
                  type="radio"
                  name="modo-copia"
                  checked={reemplazar === o.v}
                  onChange={() => {
                    setReemplazar(o.v);
                    setConfirmando(false);
                  }}
                  className="mt-0.5 accent-indigo-500"
                />
                <span>
                  <span className="block text-xs font-semibold text-zinc-100">{o.t}</span>
                  <span className="block text-[11px] text-zinc-500">{o.d}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {!confirmando ? (
            <button
              type="button"
              disabled={!listo}
              onClick={() => {
                setResultado(null);
                setConfirmando(true);
              }}
              className="w-full sm:w-auto h-10 px-4 bg-zinc-100 hover:bg-white disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5"
            >
              <BookCopy className="w-4 h-4" />
              <span>Revisar y copiar</span>
            </button>
          ) : (
            <div role="alertdialog" aria-labelledby="confirmar-copia" className={`rounded-xl border p-4 space-y-3 ${reemplazar ? "border-red-500/40 bg-red-500/5" : "border-amber-500/30 bg-amber-500/5"}`}>
              <div className="flex items-start gap-2.5">
                <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${reemplazar ? "text-red-400" : "text-amber-400"}`} />
                <div className="space-y-1.5 text-xs">
                  <p id="confirmar-copia" className="font-semibold text-zinc-100">
                    Vas a copiar el menú de «{nombre(origen)}» a «{nombre(destino)}»
                  </p>
                  <ul className="text-zinc-400 list-disc pl-4 space-y-0.5">
                    <li>Se copian todas las categorías, productos (con sus precios actuales) y acompañantes.</li>
                    {reemplazar ? (
                      <li className="text-red-300">
                        El menú actual de «{nombre(destino)}» se borra. Esto no se puede deshacer.
                      </li>
                    ) : (
                      <li>Lo que ya tiene «{nombre(destino)}» se conserva y se le agregan los copiados.</li>
                    )}
                    <li>«{nombre(origen)}» no cambia. Las ventas y cuentas de ninguna sede se tocan.</li>
                  </ul>
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  disabled={copiando}
                  onClick={() => setConfirmando(false)}
                  className="h-10 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={copiando}
                  onClick={copiar}
                  className={`h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                    reemplazar ? "bg-red-500 hover:bg-red-400 text-white" : "bg-zinc-100 hover:bg-white text-zinc-950"
                  }`}
                >
                  {copiando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{reemplazar ? "Reemplazar menú" : "Copiar menú"}</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
