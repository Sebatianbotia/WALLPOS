"use client";

import { useState, useSyncExternalStore } from "react";
import {
  generarVentaPrueba,
  imprimirComanda,
  obtenerConfiguracionComanda,
} from "@/lib/impresionComanda";
import { seleccionarImpresoraSerial, soportaWebSerial } from "@/lib/escposSerial";
import {
  equipoUsaBluetooth,
  guardarUsoBluetooth,
  suscribirUsoBluetooth,
} from "@/lib/bluetoothDirecto";

const sinCambios = () => () => {};

/** Activa la impresión directa por Bluetooth en el equipo donde se muestra. */
export default function BluetoothDirectoPanel() {
  const activo = useSyncExternalStore(suscribirUsoBluetooth, equipoUsaBluetooth, () => false);
  const compatible = useSyncExternalStore(sinCambios, soportaWebSerial, () => true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function elegir() {
    setOcupado(true);
    setError(null);
    if (await seleccionarImpresoraSerial()) guardarUsoBluetooth(true);
    else {
      setError(
        "No se eligió ninguna impresora. Si no aparece en la lista, emparéjala primero en los ajustes de Bluetooth de la tablet."
      );
    }
    setOcupado(false);
  }

  async function probar() {
    setOcupado(true);
    setError(null);
    const config = await obtenerConfiguracionComanda();
    const ok = await imprimirComanda(generarVentaPrueba(), config);
    if (!ok) setError("No se pudo imprimir la prueba. Revisa que la impresora esté encendida.");
    setOcupado(false);
  }

  if (!compatible) {
    return (
      <p className="text-xs text-zinc-400 leading-relaxed">
        Este navegador no puede conectarse directo a la impresora. Actualiza Chrome desde Play Store
        (versión 138 o posterior) y vuelve a entrar.
      </p>
    );
  }

  return (
    <div className="space-y-2.5 text-xs">
      {activo ? (
        <p className="text-zinc-400 leading-relaxed">
          Activo en este equipo: las comandas salen por Bluetooth sin confirmar.
        </p>
      ) : (
        <ol className="list-decimal pl-4 space-y-1 text-zinc-400 leading-relaxed">
          <li>Enciende la impresora y emparéjala en los ajustes de Bluetooth de la tablet.</li>
          <li>Toca Elegir impresora y selecciónala. Se hace una sola vez.</li>
        </ol>
      )}

      {error && (
        <p role="alert" className="text-rose-300 leading-relaxed">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {activo && (
          <button
            type="button"
            disabled={ocupado}
            onClick={probar}
            className="px-3 py-1.5 rounded-lg bg-zinc-100 text-zinc-950 font-semibold hover:bg-white transition-colors disabled:opacity-50"
          >
            {ocupado ? "Imprimiendo..." : "Imprimir prueba"}
          </button>
        )}
        <button
          type="button"
          disabled={ocupado}
          onClick={elegir}
          className={
            activo
              ? "px-2.5 py-1.5 rounded-lg text-zinc-300 hover:text-zinc-100 disabled:opacity-50"
              : "px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-semibold hover:bg-emerald-400 transition-colors disabled:opacity-50"
          }
        >
          {activo ? "Cambiar impresora" : "Elegir impresora"}
        </button>
        {activo && (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => guardarUsoBluetooth(false)}
            className="px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-zinc-200"
          >
            Desactivar
          </button>
        )}
      </div>
    </div>
  );
}
