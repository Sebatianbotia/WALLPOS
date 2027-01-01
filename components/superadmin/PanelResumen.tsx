"use client";

import { useEffect, useState } from "react";
import { Building2, Layers, Loader2, RefreshCw } from "lucide-react";
import { formatearMoneda, obtenerInfoMetodoPago } from "@/lib/formatters";
import { parseEndOfDay, parseStartOfDay } from "@/lib/dateFilters";
import { obtenerResumen, type RespuestaResumen, type TotalesResumen } from "@/lib/sedesCliente";

type Periodo = "hoy" | "ayer" | "semana" | "mes" | "rango";

const PERIODOS: { id: Periodo; label: string }[] = [
  { id: "hoy", label: "Hoy" },
  { id: "ayer", label: "Ayer" },
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Este mes" },
  { id: "rango", label: "Rango" },
];

/** Inicio y fin del periodo en la hora del equipo (igual que Balance y Caja). */
function limites(periodo: Periodo, inicio: string, fin: string): [Date, Date] | null {
  const ahora = new Date();
  if (periodo === "hoy") return [parseStartOfDay(ahora), parseEndOfDay(ahora)];
  if (periodo === "ayer") {
    const d = new Date(ahora);
    d.setDate(d.getDate() - 1);
    return [parseStartOfDay(d), parseEndOfDay(d)];
  }
  if (periodo === "semana") {
    // Lunes a domingo, como lib/dateFilters
    const dia = ahora.getDay();
    const lunes = new Date(ahora);
    lunes.setDate(ahora.getDate() + (dia === 0 ? -6 : 1 - dia));
    const domingo = new Date(lunes);
    domingo.setDate(lunes.getDate() + 6);
    return [parseStartOfDay(lunes), parseEndOfDay(domingo)];
  }
  if (periodo === "mes") {
    return [
      parseStartOfDay(new Date(ahora.getFullYear(), ahora.getMonth(), 1)),
      parseEndOfDay(new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0)),
    ];
  }
  if (!inicio && !fin) return null;
  const a = inicio || fin;
  const b = fin || inicio;
  const [x, y] = a <= b ? [a, b] : [b, a];
  return [parseStartOfDay(new Date(x + "T00:00:00")), parseEndOfDay(new Date(y + "T00:00:00"))];
}

function Tarjeta({ titulo, t, destacada }: { titulo: string; t: TotalesResumen; destacada?: boolean }) {
  const metodos = Object.entries(t.porMetodoPago).filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  const Icono = destacada ? Layers : Building2;
  return (
    <article
      className={`rounded-xl border p-4 space-y-4 ${
        destacada ? "border-indigo-500/40 bg-indigo-500/5" : "border-zinc-800 bg-zinc-900/30"
      }`}
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2 min-w-0">
          <Icono className={`w-4 h-4 shrink-0 ${destacada ? "text-indigo-300" : "text-indigo-400"}`} />
          <span className="truncate">{titulo}</span>
        </h3>
        <span className="text-[11px] text-zinc-500 shrink-0">
          {t.ventas.cantidad} {t.ventas.cantidad === 1 ? "venta" : "ventas"}
        </span>
      </header>

      <div>
        <p className="text-[11px] uppercase tracking-wider text-zinc-500">Total vendido</p>
        <p className="text-2xl font-semibold tracking-tight text-zinc-50 tabular-nums">{formatearMoneda(t.ventas.total)}</p>
      </div>

      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-zinc-950/60 border border-zinc-800/70 p-2 min-w-0">
          <dt className="text-[10px] text-zinc-500">Propinas</dt>
          <dd className="font-semibold text-zinc-200 tabular-nums truncate">{formatearMoneda(t.propinas)}</dd>
        </div>
        <div className="rounded-lg bg-zinc-950/60 border border-zinc-800/70 p-2 min-w-0">
          <dt className="text-[10px] text-zinc-500">Domicilios ({t.domicilios.cantidad})</dt>
          <dd className="font-semibold text-zinc-200 tabular-nums truncate">{formatearMoneda(t.domicilios.total)}</dd>
          {t.domicilios.valorDomicilio !== undefined && t.domicilios.valorDomicilio > 0 && (
            <dd className="text-[10px] text-zinc-500 tabular-nums truncate">
              envíos {formatearMoneda(t.domicilios.valorDomicilio)}
            </dd>
          )}
        </div>
        <div className="rounded-lg bg-zinc-950/60 border border-zinc-800/70 p-2 min-w-0">
          <dt className="text-[10px] text-zinc-500">Egresos caja</dt>
          <dd className="font-semibold text-red-300 tabular-nums truncate">{formatearMoneda(t.egresos)}</dd>
        </div>
      </dl>

      <div className="space-y-1.5">
        <p className="text-[11px] uppercase tracking-wider text-zinc-500">Por método de pago</p>
        {metodos.length === 0 ? (
          <p className="text-xs text-zinc-600">Sin pagos en este periodo</p>
        ) : (
          <ul className="space-y-1">
            {metodos.map(([m, v]) => {
              const info = obtenerInfoMetodoPago(m);
              return (
                <li key={m} className="flex items-center justify-between gap-2 text-xs">
                  <span className={`px-1.5 py-0.5 rounded border text-[10px] ${info.colorClass}`}>{info.label}</span>
                  <span className="tabular-nums text-zinc-200">{formatearMoneda(v)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </article>
  );
}

/** Pestaña Resumen: cifras por sede y el consolidado, con filtro de fechas. */
export default function PanelResumen() {
  const [periodo, setPeriodo] = useState<Periodo>("hoy");
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");
  const [datos, setDatos] = useState<RespuestaResumen | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [recarga, setRecarga] = useState(0);

  const rango = limites(periodo, inicio, fin);
  const desdeMs = rango?.[0].getTime();
  const hastaMs = rango?.[1].getTime();

  useEffect(() => {
    if (desdeMs === undefined || hastaMs === undefined) return;
    let vivo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- indicador de carga mientras llega el resumen
    setCargando(true);
    obtenerResumen(new Date(desdeMs), new Date(hastaMs))
      .then((r) => {
        if (!vivo) return;
        setDatos(r);
        setError("");
      })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudo cargar el resumen."))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [desdeMs, hastaMs, recarga]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] -mx-1 px-1">
          {PERIODOS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodo(p.id)}
              className={`h-9 px-3.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                periodo === p.id
                  ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                  : "border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
              }`}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRecarga((n) => n + 1)}
            title="Actualizar"
            aria-label="Actualizar resumen"
            className="ml-auto h-9 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-zinc-300 inline-flex items-center shrink-0"
          >
            {cargando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          </button>
        </div>

        {periodo === "rango" && (
          <div className="grid grid-cols-2 gap-2 max-w-md">
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400 block">Desde</span>
              <input
                type="date"
                value={inicio}
                onChange={(e) => setInicio(e.target.value)}
                className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-lg px-2 text-sm md:text-xs text-zinc-100 [color-scheme:dark]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400 block">Hasta</span>
              <input
                type="date"
                value={fin}
                onChange={(e) => setFin(e.target.value)}
                className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-lg px-2 text-sm md:text-xs text-zinc-100 [color-scheme:dark]"
              />
            </label>
          </div>
        )}
      </div>

      {error && <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-300">{error}</div>}

      {!rango ? (
        <p className="text-xs text-zinc-500">Elige al menos una fecha.</p>
      ) : !datos ? (
        cargando ? (
          <div className="py-10 flex justify-center text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : null
      ) : (
        <div className={`space-y-4 transition-opacity ${cargando ? "opacity-60" : ""}`}>
          <Tarjeta titulo="Todas las sedes" t={datos.consolidado} destacada />
          {datos.sedes.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {datos.sedes.map((s) => (
                <Tarjeta key={s.sedeId || s.nombre} titulo={s.nombre} t={s} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
