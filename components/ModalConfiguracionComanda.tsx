"use client";

import { useState, useEffect } from "react";
import {
  Printer,
  X,
  Check,
  CheckCircle2,
  Loader2,
  FileText,
  SlidersHorizontal,
  Sparkles,
  HelpCircle,
} from "lucide-react";
import { ConfiguracionComanda } from "@/types";
import {
  CONFIG_COMANDA_DEFECTO,
  obtenerConfiguracionComanda,
  guardarConfiguracionComanda,
  imprimirComanda,
  generarVentaPrueba,
} from "@/lib/impresionComanda";
import BluetoothDirectoPanel from "@/components/BluetoothDirectoPanel";

interface Props {
  abierto: boolean;
  onCerrar: () => void;
  onGuardado?: (config: ConfiguracionComanda) => void;
}

export default function ModalConfiguracionComanda({ abierto, onCerrar, onGuardado }: Props) {
  const [config, setConfig] = useState<ConfiguracionComanda>(CONFIG_COMANDA_DEFECTO);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [probando, setProbando] = useState(false);
  const [mensajeExito, setMensajeExito] = useState(false);
  const [impresorasWindows, setImpresorasWindows] = useState<string[]>([]);

  useEffect(() => {
    if (!abierto) return;

    let cancelado = false;
    setCargando(true);

    // 1. Cargar configuración existente
    obtenerConfiguracionComanda().then((data) => {
      if (!cancelado) {
        setConfig(data);
        setCargando(false);
      }
    });

    // 2. Si estamos en Electron, consultar las impresoras instaladas en Windows
    if (typeof window !== "undefined" && (window as any).electronAPI?.getPrinters) {
      (window as any).electronAPI
        .getPrinters()
        .then((printers: any[]) => {
          if (!cancelado && Array.isArray(printers)) {
            const nombres = printers.map((p) => p.name).filter(Boolean);
            setImpresorasWindows(nombres);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelado = true;
    };
  }, [abierto]);

  // Cerrar con Escape
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && abierto) {
        onCerrar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [abierto, onCerrar]);

  if (!abierto) return null;

  async function handleGuardar() {
    setGuardando(true);
    try {
      const guardada = await guardarConfiguracionComanda(config);
      setMensajeExito(true);
      setTimeout(() => {
        setMensajeExito(false);
        if (onGuardado) onGuardado(guardada);
        onCerrar();
      }, 700);
    } catch (e) {
      alert("Error al guardar la configuración");
    } finally {
      setGuardando(false);
    }
  }

  async function handleProbarImpresion() {
    setProbando(true);
    try {
      const ventaPrueba = generarVentaPrueba();
      await imprimirComanda(ventaPrueba, config);
    } catch (e) {
      console.error(e);
      alert("No se pudo enviar la comanda de prueba.");
    } finally {
      setProbando(false);
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onCerrar();
      }}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
    >
      <div className="bg-zinc-900 border border-zinc-800 sm:rounded-2xl w-full max-w-lg h-full sm:h-auto sm:max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 my-0 sm:my-auto">
        {/* Encabezado Fijo */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-zinc-900 shrink-0 z-10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/10 text-indigo-400 rounded-lg shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-100">Configuración de Comandas</h3>
              <p className="text-xs text-zinc-400">
                Impresora térmica, ancho de papel y automatización
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-600 border border-zinc-700/70 text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
            title="Cerrar (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Contenido con scroll */}
        <div className="p-5 overflow-y-auto flex-1 min-h-0 space-y-5">
          {cargando ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              <span>Cargando configuración...</span>
            </div>
          ) : (
            <>
              {/* INTERRUPTOR PRINCIPAL */}
              <div className="p-4 bg-zinc-950/90 rounded-2xl border border-zinc-800 flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-zinc-100 block">
                    Generación e impresión de comandas
                  </span>
                  <span className="text-[11px] text-zinc-400 block mt-0.5">
                    {config.activada
                      ? "Activa: Se imprimirá la comanda al registrar cada venta."
                      : "Inactiva: No se mandará a imprimir automáticamente."}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, activada: !prev.activada }))}
                  className={`w-14 h-8 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out shrink-0 ${
                    config.activada ? "bg-indigo-600" : "bg-zinc-800 border border-zinc-700"
                  }`}
                >
                  <div
                    className={`bg-white w-6 h-6 rounded-full shadow-md transform transition-transform duration-200 ease-in-out flex items-center justify-center ${
                      config.activada ? "translate-x-6" : "translate-x-0"
                    }`}
                  >
                    {config.activada && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                  </div>
                </button>
              </div>

              {/* SELECCIÓN DE IMPRESORA */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-zinc-200 uppercase tracking-wider block">
                  Impresora de Destino
                </label>

                {impresorasWindows.length > 0 ? (
                  <select
                    value={config.nombreImpresora}
                    onChange={(e) => setConfig((prev) => ({ ...prev, nombreImpresora: e.target.value }))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">(Predeterminada del sistema Windows)</option>
                    {impresorasWindows.map((imp) => (
                      <option key={imp} value={imp}>
                        {imp}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      placeholder="Ej: POS-80, EPSON TM-T20, o déjalo vacío para la predeterminada"
                      value={config.nombreImpresora}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, nombreImpresora: e.target.value }))
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                    />
                    <p className="text-[11px] text-zinc-500">
                      Escribe el nombre con el que aparece tu impresora en Windows, o déjalo en blanco para usar la que tengas marcada por defecto.
                    </p>
                  </div>
                )}
              </div>

              {/* TABLET CON IMPRESORA BLUETOOTH */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider block">
                  Tablet con impresora Bluetooth
                </span>
                <BluetoothDirectoPanel />
              </div>

              {/* ANCHO DEL PAPEL */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-zinc-200 uppercase tracking-wider block">
                  Ancho del Rollo de Papel
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, anchoPapel: "80mm" }))}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      config.anchoPapel === "80mm"
                        ? "bg-indigo-600/20 border-indigo-500 text-white shadow-sm"
                        : "bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-100">80 mm (Estándar)</span>
                      {config.anchoPapel === "80mm" && (
                        <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                      )}
                    </div>
                    <span className="text-[11px] text-zinc-500 block mt-1">
                      El ancho más común en bares y restaurantes.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, anchoPapel: "58mm" }))}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      config.anchoPapel === "58mm"
                        ? "bg-indigo-600/20 border-indigo-500 text-white shadow-sm"
                        : "bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-100">58 mm (Compacto)</span>
                      {config.anchoPapel === "58mm" && (
                        <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                      )}
                    </div>
                    <span className="text-[11px] text-zinc-500 block mt-1">
                      Para impresoras térmicas pequeñas o portátiles.
                    </span>
                  </button>
                </div>
              </div>

              {/* TÍTULO Y OPCIONES DE CONTENIDO */}
              <div className="space-y-3 pt-2 border-t border-zinc-800">
                <div>
                  <label className="text-xs font-medium text-zinc-300 block mb-1">
                    Título de la comanda
                  </label>
                  <input
                    type="text"
                    value={config.tituloComanda}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, tituloComanda: e.target.value }))
                    }
                    placeholder="Ej. COMANDA DE PREPARACIÓN, COCINA, BAR"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-zinc-300 block mb-1">
                      Tamaño de fuente
                    </label>
                    <select
                      value={config.tamanoFuente}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          tamanoFuente: e.target.value as any,
                        }))
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="normal">Normal (Recomendado)</option>
                      <option value="grande">Grande (Fácil lectura)</option>
                      <option value="compacto">Compacto (Ahorro de papel)</option>
                    </select>
                  </div>

                  <div className="flex items-center">
                    <label className="flex items-center gap-2 cursor-pointer mt-5 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={config.incluirPrecios}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            incluirPrecios: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 rounded border-zinc-700 bg-zinc-950 text-indigo-600 focus:ring-0"
                      />
                      <span>Incluir precios y total en la comanda</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* BOTÓN PROBAR IMPRESIÓN */}
              <div className="p-3.5 bg-zinc-950/70 border border-zinc-800/80 rounded-xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <HelpCircle className="w-4 h-4 text-zinc-500 shrink-0" />
                  <span>¿Quieres comprobar el ancho y la alineación?</span>
                </div>
                <button
                  type="button"
                  disabled={probando}
                  onClick={handleProbarImpresion}
                  className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 shrink-0"
                >
                  {probando ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Printer className="w-3.5 h-3.5" />
                  )}
                  <span>Imprimir comanda de prueba</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Footer Fijo */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-zinc-900 shrink-0 flex items-center justify-between z-10">
          <div className="text-[11px] text-zinc-500">
            {config.activada ? "Comandas: Activadas" : "Comandas: Desactivadas"}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCerrar}
              className="py-2 px-4 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold rounded-xl"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={guardando || cargando}
              onClick={handleGuardar}
              className="py-2 px-5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-indigo-600/20 disabled:opacity-50"
            >
              {guardando ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : mensajeExito ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>{mensajeExito ? "Guardado" : "Guardar Configuración"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
