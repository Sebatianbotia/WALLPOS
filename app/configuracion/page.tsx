"use client";

import { useState, useEffect, useRef } from "react";
import { ConfiguracionComanda, CloudBackupStatus, CloudBackupFile, ReglaDescuento, UsuarioPublico } from "@/types";
import { DIAS_SEMANA_CORTOS } from "@/lib/descuentos";
import UsuariosRolesPanel from "@/components/UsuariosRolesPanel";
import { useAuth } from "@/components/AuthProvider";
import { esAdministrador } from "@/lib/sedesCliente";
import {
  CONFIG_COMANDA_DEFECTO,
  obtenerConfiguracionComanda,
  guardarConfiguracionComanda,
  imprimirComanda,
  generarVentaPrueba,
} from "@/lib/impresionComanda";
import {
  soportaWebSerial,
  obtenerPuertoSerialAutorizado,
  seleccionarImpresoraSerial,
} from "@/lib/escposSerial";
import BluetoothDirectoPanel from "@/components/BluetoothDirectoPanel";

interface ResumenRespaldo {
  productos: number;
  ventas: number;
  gruposAcompanantes: number;
  mesas: number;
}

interface MetadataRespaldo {
  dbPath: string;
  sizeBytes: number;
  updatedAt: string | null;
  resumen: ResumenRespaldo;
}

interface ArchivoSeleccionado {
  nombreArchivo: string;
  contenido: Record<string, unknown>;
  resumen: ResumenRespaldo;
}

function formatearTamano(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function PaginaConfiguracion() {
  const { moduloCocinaActivo, propinaSugeridaPct, refreshUser } = useAuth();
  const [pestana, setPestana] = useState<"operacion" | "usuarios" | "respaldo" | "comandas">("operacion");
  const [guardandoOperacion, setGuardandoOperacion] = useState(false);
  const [propinaPctInput, setPropinaPctInput] = useState<string>("10");
  const [descuentos, setDescuentos] = useState<ReglaDescuento[]>([]);
  const [descNombre, setDescNombre] = useState("");
  const [descTipo, setDescTipo] = useState<"porcentaje" | "monto_fijo">("porcentaje");
  const [descValor, setDescValor] = useState<string>("10");
  const [descDias, setDescDias] = useState<number[]>([]);
  const [descFecha, setDescFecha] = useState("");
  const [usuariosSistema, setUsuariosSistema] = useState<UsuarioPublico[]>([]);
  const [actualizandoObsequioUserId, setActualizandoObsequioUserId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/usuarios", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data)) {
          setUsuariosSistema(data);
        }
      })
      .catch(() => {});
  }, []);

  async function togglePermisoObsequios(usuario: UsuarioPublico) {
    setActualizandoObsequioUserId(usuario._id);
    setErrorMsg(null);
    try {
      const nuevoEstado = !usuario.puedeEntregarObsequios;
      const res = await fetch(`/api/usuarios/${usuario._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ puedeEntregarObsequios: nuevoEstado }),
      });
      if (!res.ok) throw new Error("No se pudo actualizar el permiso");
      const actualizado: UsuarioPublico = await res.json();
      setUsuariosSistema((prev) =>
        prev.map((u) => (u._id === actualizado._id ? actualizado : u))
      );
      setMensajeExito(
        nuevoEstado
          ? `${usuario.nombre} ahora puede entregar obsequios.`
          : `Se retiró el permiso de obsequios a ${usuario.nombre}.`
      );
    } catch {
      setErrorMsg("Error al actualizar el permiso de obsequios.");
    } finally {
      setActualizandoObsequioUserId(null);
    }
  }

  useEffect(() => {
    setPropinaPctInput(String(propinaSugeridaPct ?? 10));
  }, [propinaSugeridaPct]);

  useEffect(() => {
    fetch("/api/configuracion/restaurante", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.descuentos)) {
          setDescuentos(d.descuentos);
        }
      })
      .catch(() => {});
  }, []);

  async function guardarListaDescuentos(nuevaLista: ReglaDescuento[]) {
    setGuardandoOperacion(true);
    try {
      const res = await fetch("/api/configuracion/restaurante", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ descuentos: nuevaLista }),
      });
      if (!res.ok) throw new Error("No se pudo guardar descuentos");
      const data = await res.json();
      setDescuentos(data.descuentos || nuevaLista);
    } catch {
      setErrorMsg("Error al guardar los descuentos.");
    } finally {
      setGuardandoOperacion(false);
    }
  }

  // Estado Respaldo
  const [metadata, setMetadata] = useState<MetadataRespaldo | null>(null);
  const [cargandoMetadata, setCargandoMetadata] = useState(true);
  const [descargando, setDescargando] = useState(false);
  const [restaurando, setRestaurando] = useState(false);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [archivoPreview, setArchivoPreview] = useState<ArchivoSeleccionado | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Estado Respaldo en la Nube (Cloudflare R2)
  const [cloudStatus, setCloudStatus] = useState<CloudBackupStatus | null>(null);
  const [cargandoCloud, setCargandoCloud] = useState(true);
  const [sincronizandoCloud, setSincronizandoCloud] = useState(false);
  const [listandoCloud, setListandoCloud] = useState(false);
  const [backupsNube, setBackupsNube] = useState<CloudBackupFile[] | null>(null);
  const [backupSeleccionadoNube, setBackupSeleccionadoNube] = useState<CloudBackupFile | null>(null);
  const [restaurandoNube, setRestaurandoNube] = useState(false);
  const [enLinea, setEnLinea] = useState(true);

  // Estado Comandas
  const [configComanda, setConfigComanda] =
    useState<ConfiguracionComanda>(CONFIG_COMANDA_DEFECTO);
  const [cargandoComanda, setCargandoComanda] = useState(true);
  const [guardandoComanda, setGuardandoComanda] = useState(false);
  const [probandoComanda, setProbandoComanda] = useState(false);
  const [impresorasWindows, setImpresorasWindows] = useState<string[]>([]);
  const [serialVinculada, setSerialVinculada] = useState(false);

  useEffect(() => {
    if (soportaWebSerial()) {
      obtenerPuertoSerialAutorizado().then((p) => setSerialVinculada(Boolean(p)));
    }
  }, []);

  useEffect(() => {
    let cancelado = false;

    fetch("/api/respaldo")
      .then(async (res) => {
        if (!res.ok) throw new Error("No se pudo leer el estado actual");
        return (await res.json()) as MetadataRespaldo;
      })
      .then((data) => {
        if (!cancelado) setMetadata(data);
      })
      .catch(() => {
        if (!cancelado) {
          setErrorMsg("No se pudo leer la información actual de la base de datos.");
        }
      })
      .finally(() => {
        if (!cancelado) setCargandoMetadata(false);
      });

    obtenerConfiguracionComanda()
      .then((data) => {
        if (!cancelado) setConfigComanda(data);
      })
      .finally(() => {
        if (!cancelado) setCargandoComanda(false);
      });

    fetch("/api/respaldo/nube", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { status?: CloudBackupStatus };
      })
      .then((data) => {
        if (!cancelado && data?.status) {
          setCloudStatus(data.status);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelado) setCargandoCloud(false);
      });

    if (typeof window !== "undefined") {
      setEnLinea(navigator.onLine);
    }

    const onCloudUpdated = (e: Event) => {
      const detail = (e as CustomEvent<CloudBackupStatus>).detail;
      if (!cancelado && detail) {
        setCloudStatus(detail);
      }
    };

    const onOnline = () => {
      if (!cancelado) setEnLinea(true);
    };

    const onOffline = () => {
      if (!cancelado) setEnLinea(false);
    };

    window.addEventListener("cloud-sync-updated", onCloudUpdated);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    if (typeof window !== "undefined" && (window as any).electronAPI?.getPrinters) {
      (window as any).electronAPI
        .getPrinters()
        .then((printers: any[]) => {
          if (!cancelado && Array.isArray(printers)) {
            setImpresorasWindows(printers.map((p) => p.name).filter(Boolean));
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelado = true;
      window.removeEventListener("cloud-sync-updated", onCloudUpdated);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  async function handleDescargarRespaldo() {
    setDescargando(true);
    setErrorMsg(null);
    setMensajeExito(null);

    try {
      const res = await fetch("/api/respaldo?download=1");
      if (!res.ok) {
        throw new Error("No se pudo generar el archivo de respaldo.");
      }

      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const fecha = new Date().toISOString().slice(0, 10);
      const filename = match?.[1] || `respaldo-gestion-mesas-${fecha}.json`;

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setMensajeExito(`Copia descargada: ${filename}`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Error al descargar la copia de seguridad.");
    } finally {
      setDescargando(false);
    }
  }

  async function handleArchivoSeleccionado(e: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg(null);
    setMensajeExito(null);
    setArchivoPreview(null);

    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("El archivo no contiene un objeto JSON válido.");
      }

      if (!Array.isArray(parsed.productos) || !Array.isArray(parsed.ventas)) {
        throw new Error(
          "Este archivo no es un respaldo válido del sistema (faltan productos o ventas)."
        );
      }

      setArchivoPreview({
        nombreArchivo: file.name,
        contenido: parsed,
        resumen: {
          productos: parsed.productos.length,
          ventas: parsed.ventas.length,
          gruposAcompanantes: Array.isArray(parsed.gruposAcompanantes)
            ? parsed.gruposAcompanantes.length
            : 0,
          mesas: Array.isArray(parsed.mesas) ? parsed.mesas.length : 0,
        },
      });
    } catch (err: any) {
      setErrorMsg(
        err?.message || "No se pudo leer el archivo. Asegúrate de elegir un .json válido."
      );
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function cancelarSeleccionArchivo() {
    setArchivoPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleRestaurar() {
    if (!archivoPreview || restaurando) return;

    setRestaurando(true);
    setErrorMsg(null);
    setMensajeExito(null);

    try {
      const res = await fetch("/api/respaldo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(archivoPreview.contenido),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "No se pudo restaurar la copia de seguridad.");
      }

      if (typeof window !== "undefined" && data.configuracionComanda) {
        localStorage.setItem(
          "nasty_config_comanda",
          JSON.stringify(data.configuracionComanda)
        );
      }

      setMensajeExito("Datos restaurados correctamente. Recargando aplicación...");
      setTimeout(() => {
        window.location.reload();
      }, 900);
    } catch (err: any) {
      setErrorMsg(err?.message || "Ocurrió un error al restaurar el respaldo.");
      setRestaurando(false);
    }
  }

  async function handleGuardarComanda() {
    setGuardandoComanda(true);
    setErrorMsg(null);
    setMensajeExito(null);

    try {
      const guardada = await guardarConfiguracionComanda(configComanda);
      setConfigComanda(guardada);
      setMensajeExito("Configuración guardada correctamente.");
    } catch {
      setErrorMsg("No se pudo guardar la configuración de comandas.");
    } finally {
      setGuardandoComanda(false);
    }
  }

  async function handleProbarImpresion() {
    setProbandoComanda(true);
    setErrorMsg(null);
    try {
      const ventaPrueba = generarVentaPrueba();
      await imprimirComanda(ventaPrueba, configComanda);
    } catch {
      setErrorMsg("No se pudo enviar la comanda de prueba.");
    } finally {
      setProbandoComanda(false);
    }
  }

  async function handleSincronizarNube() {
    if (sincronizandoCloud) return;
    setSincronizandoCloud(true);
    setErrorMsg(null);
    setMensajeExito(null);

    try {
      const res = await fetch("/api/respaldo/nube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
      });

      const data = await res.json();
      if (data?.status) {
        setCloudStatus(data.status);
      }

      if (!res.ok) {
        throw new Error(data?.message || "No se pudo sincronizar con Cloudflare R2.");
      }

      if (data.synced) {
        setMensajeExito(data.message || "Respaldo subido a Cloudflare R2.");
        if (backupsNube !== null) {
          handleListarBackupsNube(true);
        }
      } else {
        setErrorMsg(data.message || "No fue posible sincronizar en este momento.");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "No se pudo contactar con el servidor de respaldo.");
    } finally {
      setSincronizandoCloud(false);
    }
  }

  async function handleListarBackupsNube(silencioso = false) {
    if (listandoCloud) return;
    setListandoCloud(true);
    if (!silencioso) {
      setErrorMsg(null);
      setMensajeExito(null);
    }

    try {
      const res = await fetch("/api/respaldo/nube?list=1", { cache: "no-store" });
      const data = await res.json();

      if (data?.status) {
        setCloudStatus(data.status);
      }

      if (!res.ok) {
        throw new Error(data?.error || "No se pudo consultar las copias en la nube.");
      }

      setBackupsNube(Array.isArray(data.backups) ? data.backups : []);
      setBackupSeleccionadoNube(null);
    } catch (err: any) {
      if (!silencioso) {
        setErrorMsg(err?.message || "Error al consultar las copias en la nube.");
      }
    } finally {
      setListandoCloud(false);
    }
  }

  async function handleRestaurarNube() {
    if (!backupSeleccionadoNube || restaurandoNube) return;
    setRestaurandoNube(true);
    setErrorMsg(null);
    setMensajeExito(null);

    try {
      const res = await fetch("/api/respaldo/nube/restaurar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: backupSeleccionadoNube.key }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "No se pudo restaurar el respaldo de la nube.");
      }

      if (typeof window !== "undefined" && data.configuracionComanda) {
        localStorage.setItem(
          "nasty_config_comanda",
          JSON.stringify(data.configuracionComanda)
        );
      }

      setMensajeExito("Respaldo de la nube restaurado correctamente. Recargando...");
      setTimeout(() => {
        window.location.reload();
      }, 900);
    } catch (err: any) {
      setErrorMsg(err?.message || "Error al restaurar desde la nube.");
      setRestaurandoNube(false);
    }
  }

  function formatearFechaHora(iso: string | null): string {
    if (!iso) return "Nunca";
    try {
      return new Intl.DateTimeFormat("es-CO", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-12">
      {/* Header minimalista */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/70 px-6 pt-7 pb-0 md:px-10">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Configuración
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            Usuarios, roles, respaldo de datos e impresión de comandas
          </p>

          <nav className="flex items-center gap-6 mt-5 overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setPestana("operacion");
                setErrorMsg(null);
                setMensajeExito(null);
              }}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                pestana === "operacion"
                  ? "border-zinc-100 text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Operación y Cocina
            </button>
            <button
              type="button"
              onClick={() => {
                setPestana("usuarios");
                setErrorMsg(null);
                setMensajeExito(null);
              }}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
                pestana === "usuarios"
                  ? "border-zinc-100 text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Usuarios y Roles
            </button>
            <button
              type="button"
              onClick={() => {
                setPestana("respaldo");
                setErrorMsg(null);
                setMensajeExito(null);
              }}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
                pestana === "respaldo"
                  ? "border-zinc-100 text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Respaldo de datos
            </button>
            <button
              type="button"
              onClick={() => {
                setPestana("comandas");
                setErrorMsg(null);
                setMensajeExito(null);
              }}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
                pestana === "comandas"
                  ? "border-zinc-100 text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Impresión de comandas
            </button>
          </nav>
        </div>
      </header>

      {/* Contenido plano sin cards */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-6 py-8 md:px-10">
        {mensajeExito && (
          <div className="mb-6 border-l-2 border-emerald-500 pl-4 py-1 text-xs text-emerald-300">
            {mensajeExito}
          </div>
        )}

        {errorMsg && (
          <div className="mb-6 border-l-2 border-red-500 pl-4 py-1 text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        {pestana === "respaldo" && (
          <div>
            {/* Resumen plano */}
            <section className="pb-7 border-b border-zinc-800/70 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Base de datos local
                </h2>
                {metadata && (
                  <span className="text-xs font-mono text-zinc-500">
                    {formatearTamano(metadata.sizeBytes)}
                  </span>
                )}
              </div>

              {cargandoMetadata ? (
                <p className="text-xs text-zinc-500">Cargando información...</p>
              ) : metadata ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-baseline gap-x-10 gap-y-3">
                    <div>
                      <span className="block text-2xl font-semibold tabular-nums text-zinc-100">
                        {metadata.resumen.productos}
                      </span>
                      <span className="text-xs text-zinc-500">Productos</span>
                    </div>
                    <div>
                      <span className="block text-2xl font-semibold tabular-nums text-zinc-100">
                        {metadata.resumen.ventas}
                      </span>
                      <span className="text-xs text-zinc-500">Ventas</span>
                    </div>
                    <div>
                      <span className="block text-2xl font-semibold tabular-nums text-zinc-100">
                        {metadata.resumen.gruposAcompanantes}
                      </span>
                      <span className="text-xs text-zinc-500">Acompañantes</span>
                    </div>
                  </div>

                  <p className="font-mono text-[11px] text-zinc-500 break-all">
                    {metadata.dbPath}
                  </p>
                </div>
              ) : null}
            </section>

            {/* Exportar */}
            <section className="py-7 border-b border-zinc-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-zinc-100">
                  Descargar copia de seguridad
                </h2>
                <p className="text-xs text-zinc-500 leading-relaxed max-w-md">
                  Exporta un archivo .json con tus productos, ventas, acompañantes y
                  configuración.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDescargarRespaldo}
                disabled={descargando || cargandoMetadata}
                className="px-4 py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                {descargando ? "Generando..." : "Descargar respaldo"}
              </button>
            </section>

            {/* Documentos que la base de datos rechazó: la pantalla los muestra pero no quedaron
                guardados, así que se perderían al reiniciar el servidor */}
            {(cloudStatus?.almacen?.rechazados?.length ?? 0) > 0 && (
              <section className="py-5 border-b border-zinc-800/70">
                <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 space-y-2">
                  <p className="text-sm font-medium text-red-300">
                    {cloudStatus?.almacen?.ultimoError ||
                      `${cloudStatus?.almacen?.rechazados.length} documentos no se pudieron guardar.`}
                  </p>
                  <p className="text-xs text-red-200/80 leading-relaxed">
                    Vuelve a editarlos (por ejemplo, quitando emojis o símbolos raros del texto) para que se
                    guarden. Si no, se perderán cuando el servidor se reinicie.
                  </p>
                  <ul className="text-[11px] text-red-200/70 space-y-0.5">
                    {cloudStatus?.almacen?.rechazados.slice(-10).map((r) => (
                      <li key={`${r.sede}/${r.coleccion}/${r.id}`}>
                        {r.sede} · {r.coleccion} · {r.id} — {r.mensaje}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            )}

            {/* Respaldo en la nube (Cloudflare R2) */}
            <section className="py-7 border-b border-zinc-800/70 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-sm font-medium text-zinc-100">
                      Respaldo en la nube (Cloudflare R2)
                    </h2>
                    {!cargandoCloud && cloudStatus?.configured && (
                      <span
                        className={`text-[11px] font-medium ${
                          !enLinea
                            ? "text-zinc-400"
                            : cloudStatus.pendingSync
                              ? "text-amber-400"
                              : "text-emerald-400"
                        }`}
                      >
                        {!enLinea
                          ? "· Sin conexión"
                          : cloudStatus.pendingSync
                            ? "· Pendiente por subir"
                            : "· Sincronizado"}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-zinc-500 leading-relaxed max-w-md">
                    {cargandoCloud
                      ? "Verificando estado de respaldo en la nube..."
                      : !cloudStatus?.configured
                        ? "Las credenciales de R2 no están configuradas en el servidor."
                        : !enLinea
                          ? "El equipo está sin internet. Puedes seguir trabajando normal; al reconectar se subirá automáticamente."
                          : "Se sincroniza automáticamente cuando hay conexión a internet."}
                  </p>

                  {cloudStatus?.configured && (
                    <div className="text-[11px] text-zinc-500 space-y-0.5 pt-1">
                      <p>
                        Última sincronización:{" "}
                        <span className="text-zinc-300">
                          {formatearFechaHora(cloudStatus.lastSyncedAt)}
                        </span>
                      </p>
                      {cloudStatus.lastError && cloudStatus.pendingSync && (
                        <p className="text-amber-400/90">{cloudStatus.lastError}</p>
                      )}
                    </div>
                  )}
                </div>

                {cloudStatus?.configured && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleSincronizarNube}
                      disabled={sincronizandoCloud || !enLinea}
                      className="px-4 py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {sincronizandoCloud ? "Subiendo..." : "Respaldar ahora"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleListarBackupsNube(false)}
                      disabled={listandoCloud || !enLinea}
                      className="px-4 py-2 rounded-lg border border-zinc-800 hover:border-zinc-700 bg-zinc-900/40 hover:bg-zinc-900 text-zinc-200 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {listandoCloud ? "Consultando..." : "Ver copias en la nube"}
                    </button>
                  </div>
                )}
              </div>

              {backupsNube !== null && (
                <div className="pt-2 space-y-3">
                  {backupsNube.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      Aún no hay copias guardadas en el bucket R2.
                    </p>
                  ) : (
                    <div className="border-t border-zinc-800/70 divide-y divide-zinc-800/60">
                      {backupsNube.map((b) => (
                        <div
                          key={b.key}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium text-zinc-200">
                              {b.label}
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              {formatearFechaHora(b.lastModified)} ·{" "}
                              {formatearTamano(b.sizeBytes)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setBackupSeleccionadoNube(b)}
                            disabled={restaurandoNube}
                            className="px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 bg-zinc-900/40 hover:bg-zinc-900 text-zinc-200 text-xs font-medium transition-colors disabled:opacity-40 self-start sm:self-auto"
                          >
                            Restaurar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {backupSeleccionadoNube && (
                    <div className="border-l-2 border-amber-500 pl-4 py-1 space-y-3">
                      <div className="text-xs space-y-1">
                        <p className="font-medium text-zinc-100">
                          Restaurar: {backupSeleccionadoNube.label}
                        </p>
                        <p className="text-amber-400/90">
                          Se reemplazarán los datos locales actuales. Se guardará una copia
                          previa automática en database.bak.json.
                        </p>
                      </div>
                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={handleRestaurarNube}
                          disabled={restaurandoNube}
                          className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-medium transition-colors disabled:opacity-40"
                        >
                          {restaurandoNube
                            ? "Descargando y restaurando..."
                            : "Confirmar restauración"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setBackupSeleccionadoNube(null)}
                          disabled={restaurandoNube}
                          className="px-3 py-2 text-zinc-400 hover:text-zinc-200 text-xs transition-colors"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Restaurar */}
            <section className="py-7 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-medium text-zinc-100">
                    Restaurar desde copia
                  </h2>
                  <p className="text-xs text-zinc-500 leading-relaxed max-w-md">
                    Importa un respaldo .json previo para recuperar tus datos en esta
                    instalación.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleArchivoSeleccionado}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={restaurando}
                  className="px-4 py-2 rounded-lg border border-zinc-800 hover:border-zinc-700 bg-zinc-900/40 hover:bg-zinc-900 text-zinc-200 text-xs font-medium transition-colors disabled:opacity-40 shrink-0"
                >
                  {archivoPreview ? "Cambiar archivo" : "Seleccionar archivo"}
                </button>
              </div>

              {archivoPreview && (
                <div className="border-l-2 border-amber-500 pl-4 py-1 space-y-3">
                  <div className="text-xs space-y-1">
                    <p className="font-medium text-zinc-100">
                      {archivoPreview.nombreArchivo}
                    </p>
                    <p className="text-zinc-400">
                      {archivoPreview.resumen.productos} productos,{" "}
                      {archivoPreview.resumen.ventas} ventas y{" "}
                      {archivoPreview.resumen.gruposAcompanantes} grupos de acompañantes.
                    </p>
                    <p className="text-amber-400/90">
                      Se reemplazarán los datos actuales. Se guardará una copia previa
                      automática en database.bak.json.
                    </p>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleRestaurar}
                      disabled={restaurando}
                      className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-medium transition-colors disabled:opacity-40"
                    >
                      {restaurando ? "Restaurando..." : "Confirmar restauración"}
                    </button>
                    <button
                      type="button"
                      onClick={cancelarSeleccionArchivo}
                      disabled={restaurando}
                      className="px-3 py-2 text-zinc-400 hover:text-zinc-200 text-xs transition-colors"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Permisos para entregar Obsequios */}
            <section className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-zinc-100">
                  Permisos para entregar Obsequios
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Por defecto solo el Administrador puede acceder a Obsequios. Habilita aquí qué otros usuarios pueden registrar y entregar obsequios.
                </p>
              </div>

              {usuariosSistema.filter((u) => !esAdministrador(u.rol) && u.activo).length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">
                  No hay otros usuarios activos registrados.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/70 border border-zinc-800/80 rounded-xl overflow-hidden bg-zinc-900/20">
                  {usuariosSistema
                    .filter((u) => !esAdministrador(u.rol) && u.activo)
                    .map((u) => {
                      const habilitado = Boolean(u.puedeEntregarObsequios);
                      const cargandoItem = actualizandoObsequioUserId === u._id;
                      return (
                        <div
                          key={u._id}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-zinc-100 truncate">
                              {u.nombre}
                            </p>
                            <p className="text-[11px] text-zinc-500 capitalize">
                              @{u.username} · {u.rol}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={cargandoItem}
                            onClick={() => togglePermisoObsequios(u)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 disabled:opacity-50 ${
                              habilitado ? "bg-emerald-500" : "bg-zinc-700"
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                                habilitado ? "translate-x-5" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </section>
          </div>
        )}

        {pestana === "comandas" && (
          cargandoComanda ? (
            <p className="py-6 text-xs text-zinc-500">Cargando configuración...</p>
          ) : (
          <div>
            {/* Activar / Desactivar */}
            <section className="pb-6 border-b border-zinc-800/70 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-zinc-100">
                  Impresión automática
                </h2>
                <p className="text-xs text-zinc-500">
                  {configComanda.activada
                    ? "Se imprimirá una comanda al registrar cada venta."
                    : "Desactivada. Solo se imprimirá de forma manual."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={configComanda.activada}
                onClick={() =>
                  setConfigComanda((prev) => ({ ...prev, activada: !prev.activada }))
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  configComanda.activada ? "bg-zinc-100" : "bg-zinc-800"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full transition-transform ${
                    configComanda.activada
                      ? "translate-x-6 bg-zinc-950"
                      : "translate-x-1 bg-zinc-400"
                  }`}
                />
              </button>
            </section>

            {/* Impresora */}
            <section className="py-6 border-b border-zinc-800/70 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="space-y-1">
                <label className="text-sm font-medium text-zinc-100 block">
                  Impresora de destino
                </label>
                <p className="text-xs text-zinc-500">
                  Vacío para usar la predeterminada de Windows.
                </p>
              </div>
              {impresorasWindows.length > 0 ? (
                <select
                  value={configComanda.nombreImpresora}
                  onChange={(e) =>
                    setConfigComanda((prev) => ({
                      ...prev,
                      nombreImpresora: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-zinc-500"
                >
                  <option value="">Predeterminada de Windows</option>
                  {impresorasWindows.map((imp) => (
                    <option key={imp} value={imp}>
                      {imp}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="Ej: POS-80, EPSON TM-T20"
                  value={configComanda.nombreImpresora}
                  onChange={(e) =>
                    setConfigComanda((prev) => ({
                      ...prev,
                      nombreImpresora: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              )}
            </section>

            {/* Copias */}
            <section className="py-6 border-b border-zinc-800/70 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <label htmlFor="copias-comanda" className="text-sm font-medium text-zinc-100 block">
                  Copias por comanda
                </label>
                <p className="text-xs text-zinc-500">
                  No aplica a cuentas ni facturas.
                </p>
              </div>
              <select
                id="copias-comanda"
                value={configComanda.copias || 1}
                onChange={(e) =>
                  setConfigComanda((prev) => ({ ...prev, copias: Number(e.target.value) }))
                }
                className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-zinc-500 shrink-0"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </section>

            {/* Ancho de papel */}
            <section className="py-6 border-b border-zinc-800/70 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="text-sm font-medium text-zinc-100 block">
                  Ancho del papel
                </span>
                <p className="text-xs text-zinc-500">
                  Medida del rollo térmico.
                </p>
              </div>
              <div className="inline-flex p-1 rounded-lg bg-zinc-900 border border-zinc-800 shrink-0">
                {(["80mm", "58mm"] as const).map((ancho) => (
                  <button
                    key={ancho}
                    type="button"
                    onClick={() =>
                      setConfigComanda((prev) => ({
                        ...prev,
                        anchoPapel: ancho,
                        anchoImpresionMm: ancho === "58mm" ? 40 : 72,
                      }))
                    }
                    className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      configComanda.anchoPapel === ancho
                        ? "bg-zinc-100 text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {ancho}
                  </button>
                ))}
              </div>
            </section>

            {/* Calibración de ancho útil y margen (para impresoras 58mm/80mm) */}
            <section className="py-6 border-b border-zinc-800/70 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-medium text-zinc-300 block mb-1.5">
                  Ancho útil de impresión (mm)
                </label>
                <input
                  type="number"
                  min={30}
                  max={85}
                  value={
                    configComanda.anchoImpresionMm ??
                    (configComanda.anchoPapel === "58mm" ? 40 : 72)
                  }
                  onChange={(e) =>
                    setConfigComanda((prev) => ({
                      ...prev,
                      anchoImpresionMm: Math.max(
                        30,
                        Math.min(85, Number(e.target.value) || 40)
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-zinc-500"
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Si se corta a la derecha en 58mm, baja a 38–40 mm.
                </p>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-300 block mb-1.5">
                  Margen izquierdo (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={configComanda.margenIzquierdoMm ?? 0}
                  onChange={(e) =>
                    setConfigComanda((prev) => ({
                      ...prev,
                      margenIzquierdoMm: Math.max(
                        0,
                        Math.min(15, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-zinc-500"
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Desplaza el ticket a la derecha si se corta al inicio.
                </p>
              </div>
            </section>

            {/* Tablet con impresora Bluetooth (preferencia de este equipo) */}
            <section className="py-6 border-b border-zinc-800/70 space-y-3">
              <span className="text-sm font-medium text-zinc-100 block">
                Tablet con impresora Bluetooth
              </span>
              <BluetoothDirectoPanel />
            </section>

            {/* Modo de impresión en Caja (sin diálogo tras la 1ª vez) */}
            <section className="py-6 border-b border-zinc-800/70 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-sm font-medium text-zinc-100 block">
                    Modo de impresión en Caja
                  </span>
                  <p className="text-xs text-zinc-500">
                    En modo Directo (ESC/POS), eliges la impresora una sola vez y luego imprime sin abrir el cuadro de impresión.
                  </p>
                </div>
                <div className="inline-flex p-1 rounded-lg bg-zinc-900 border border-zinc-800 shrink-0">
                  {[
                    { id: "navegador", label: "Navegador / PC" },
                    { id: "escpos_serial", label: "Directa Sin Diálogo" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setConfigComanda((prev) => ({
                          ...prev,
                          modoImpresion: m.id as "navegador" | "escpos_serial",
                        }))
                      }
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        (configComanda.modoImpresion || "navegador") === m.id
                          ? "bg-zinc-100 text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {configComanda.modoImpresion === "escpos_serial" && (
                <div className="p-3.5 rounded-lg bg-zinc-950 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block w-2 h-2 rounded-full ${
                          serialVinculada ? "bg-emerald-400" : "bg-amber-400"
                        }`}
                      />
                      <span className="text-xs font-medium text-zinc-200">
                        {serialVinculada
                          ? "Impresora térmica vinculada (impresión silenciosa activa)"
                          : "Pendiente vincular impresora (solo se hace 1 vez)"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                      <span>Baudios:</span>
                      <select
                        value={configComanda.baudRateSerial || 9600}
                        onChange={(e) =>
                          setConfigComanda((prev) => ({
                            ...prev,
                            baudRateSerial: Number(e.target.value) || 9600,
                          }))
                        }
                        className="px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded text-zinc-200"
                      >
                        <option value={9600}>9600</option>
                        <option value={115200}>115200</option>
                      </select>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await seleccionarImpresoraSerial();
                      setSerialVinculada(ok);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-semibold hover:bg-white transition-colors shrink-0"
                  >
                    {serialVinculada ? "Cambiar impresora" : "Vincular impresora (1ª vez)"}
                  </button>
                </div>
              )}
            </section>

            {/* Título, fuente y precios */}
            <section className="py-6 border-b border-zinc-800/70 space-y-5">
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-2">
                  Nombre del negocio (encabezado de factura)
                </label>
                <input
                  type="text"
                  value={configComanda.nombreNegocio ?? "WallPos"}
                  onChange={(e) =>
                    setConfigComanda((prev) => ({
                      ...prev,
                      nombreNegocio: e.target.value,
                    }))
                  }
                  placeholder="WallPos"
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-zinc-400 block mb-2">
                    Título de la comanda
                  </label>
                  <input
                    type="text"
                    value={configComanda.tituloComanda}
                    onChange={(e) =>
                      setConfigComanda((prev) => ({
                        ...prev,
                        tituloComanda: e.target.value,
                      }))
                    }
                    placeholder="COMANDA DE PREPARACIÓN"
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-400 block mb-2">
                    Tamaño de fuente
                  </label>
                  <select
                    value={configComanda.tamanoFuente}
                    onChange={(e) =>
                      setConfigComanda((prev) => ({
                        ...prev,
                        tamanoFuente: e.target.value as ConfiguracionComanda["tamanoFuente"],
                      }))
                    }
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-zinc-500"
                  >
                    <option value="normal">Normal</option>
                    <option value="grande">Grande</option>
                    <option value="compacto">Compacto</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={configComanda.incluirPrecios}
                    onChange={(e) =>
                      setConfigComanda((prev) => ({
                        ...prev,
                        incluirPrecios: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded border-zinc-700 bg-zinc-950 accent-zinc-100 shrink-0"
                  />
                  <span>Incluir precios y total en la comanda</span>
                </label>

                <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={Boolean(configComanda.imprimirFacturaAlCobrar)}
                    onChange={(e) =>
                      setConfigComanda((prev) => ({
                        ...prev,
                        imprimirFacturaAlCobrar: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded border-zinc-700 bg-zinc-950 accent-zinc-100 shrink-0"
                  />
                  <span>Imprimir factura al confirmar cobro</span>
                </label>

                <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={Boolean(configComanda.incluirPropinaEnFactura)}
                    onChange={(e) =>
                      setConfigComanda((prev) => ({
                        ...prev,
                        incluirPropinaEnFactura: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded border-zinc-700 bg-zinc-950 accent-zinc-100 shrink-0"
                  />
                  <span>Incluir propina en la factura</span>
                </label>
              </div>

              <div className="pt-2 border-t border-zinc-800/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-zinc-200">
                    Equipo que imprime las comandas
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Define qué rol recibe e imprime automáticamente las comandas enviadas por los meseros.
                  </p>
                </div>
                <select
                  value={configComanda.rolImpresionComanda || "cajero"}
                  onChange={(e) =>
                    setConfigComanda((prev) => ({
                      ...prev,
                      rolImpresionComanda: e.target.value as "cajero" | "admin",
                    }))
                  }
                  className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-zinc-600 sm:w-52"
                >
                  <option value="cajero">Caja (Por defecto)</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>
            </section>

            {/* Acciones */}
            <section className="pt-6 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleProbarImpresion}
                disabled={probandoComanda}
                className="px-4 py-2 rounded-lg border border-zinc-800 hover:border-zinc-700 bg-zinc-900/40 hover:bg-zinc-900 text-zinc-200 text-xs font-medium transition-colors disabled:opacity-40"
              >
                {probandoComanda ? "Imprimiendo..." : "Imprimir prueba"}
              </button>

              <button
                type="button"
                onClick={handleGuardarComanda}
                disabled={guardandoComanda}
                className="px-4 py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium transition-colors disabled:opacity-40"
              >
                {guardandoComanda ? "Guardando..." : "Guardar cambios"}
              </button>
            </section>
          </div>
          )
        )}

        {pestana === "operacion" && (
          <div className="space-y-6">
            <section className="border-b border-zinc-800/80 pb-6 flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="text-sm font-semibold text-zinc-100">
                  Módulo de Cocina (KDS y estados de preparación)
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed max-w-lg">
                  Actívalo si deseas usar la pantalla de Cocina y los estados de cada plato (Pendiente, Preparando, Listo, Entregado).
                  <br />
                  <strong className="text-zinc-300">Cuando está apagado:</strong> el flujo es directo (Toma de pedido → Imprimir comanda → Cobrar y cerrar mesa), omitiendo todos los estados de cocina.
                </p>
              </div>

              <button
                type="button"
                disabled={guardandoOperacion}
                onClick={async () => {
                  setGuardandoOperacion(true);
                  setErrorMsg(null);
                  setMensajeExito(null);
                  try {
                    const nuevoEstado = !moduloCocinaActivo;
                    const res = await fetch("/api/configuracion/restaurante", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ moduloCocinaActivo: nuevoEstado }),
                    });
                    if (!res.ok) throw new Error("No se pudo guardar");
                    await refreshUser();
                    setMensajeExito(
                      nuevoEstado
                        ? "Módulo de Cocina activado."
                        : "Módulo de Cocina desactivado (flujo directo)."
                    );
                  } catch {
                    setErrorMsg("Error al actualizar la configuración de operación.");
                  } finally {
                    setGuardandoOperacion(false);
                  }
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                  moduloCocinaActivo ? "bg-emerald-500" : "bg-zinc-700"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                    moduloCocinaActivo ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </section>

            {/* Propina sugerida configurable */}
            <section className="border-b border-zinc-800/80 pb-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-zinc-100">
                  Propina sugerida (%)
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed max-w-lg">
                  Porcentaje sugerido que aparecerá en la cuenta de mesa y preseleccionado al cobrar (puedes poner 0% si no manejas propina sugerida).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {[0, 5, 10, 15].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setPropinaPctInput(String(pct))}
                    className={`h-9 px-3 rounded-lg border text-xs font-medium transition-colors ${
                      Number(propinaPctInput) === pct
                        ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                        : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    {pct === 0 ? "Sin propina (0%)" : `${pct}%`}
                  </button>
                ))}

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={propinaPctInput}
                    onChange={(e) => setPropinaPctInput(e.target.value)}
                    className="w-20 h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 text-xs text-zinc-100 text-center tabular-nums"
                  />
                  <span className="text-xs text-zinc-400">%</span>
                </div>

                <button
                  type="button"
                  disabled={guardandoOperacion}
                  onClick={async () => {
                    setGuardandoOperacion(true);
                    setErrorMsg(null);
                    setMensajeExito(null);
                    try {
                      const pctVal = Math.max(0, Math.min(100, Number(propinaPctInput) || 0));
                      const res = await fetch("/api/configuracion/restaurante", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ propinaSugeridaPct: pctVal }),
                      });
                      if (!res.ok) throw new Error("No se pudo guardar");
                      await refreshUser();
                      setMensajeExito(`Propina sugerida actualizada al ${pctVal}%.`);
                    } catch {
                      setErrorMsg("Error al guardar la propina sugerida.");
                    } finally {
                      setGuardandoOperacion(false);
                    }
                  }}
                  className="h-9 px-4 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors disabled:opacity-40"
                >
                  Guardar
                </button>
              </div>
            </section>

            {/* Descuentos para días especiales */}
            <section className="py-6 border-t border-zinc-800/70 space-y-4">
              <div>
                <h3 className="text-sm font-medium text-zinc-100">
                  Descuentos para Días Especiales
                </h3>
                <p className="text-xs text-zinc-500 mt-1">
                  Configura promociones por día de la semana (ej. Miércoles) o una fecha específica para aplicarlas al cobrar.
                </p>
              </div>

              <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={descNombre}
                    onChange={(e) => setDescNombre(e.target.value)}
                    placeholder="Nombre (ej: Miércoles 15%)"
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  />
                  <select
                    value={descTipo}
                    onChange={(e) =>
                      setDescTipo(e.target.value as "porcentaje" | "monto_fijo")
                    }
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="porcentaje">Porcentaje (%)</option>
                    <option value="monto_fijo">Monto fijo ($)</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={descValor}
                    onChange={(e) => setDescValor(e.target.value)}
                    placeholder={descTipo === "porcentaje" ? "Ej: 15" : "Ej: 5000"}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-zinc-400 mr-1">Días:</span>
                    {DIAS_SEMANA_CORTOS.map((dia) => {
                      const sel = descDias.includes(dia.id);
                      return (
                        <button
                          key={dia.id}
                          type="button"
                          onClick={() =>
                            setDescDias((prev) =>
                              sel ? prev.filter((x) => x !== dia.id) : [...prev, dia.id]
                            )
                          }
                          className={`px-2 py-1 rounded text-[11px] border ${
                            sel
                              ? "bg-zinc-100 text-zinc-950 border-zinc-100 font-semibold"
                              : "bg-zinc-950 text-zinc-400 border-zinc-800"
                          }`}
                        >
                          {dia.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-zinc-400">Fecha especial:</span>
                    <input
                      type="date"
                      value={descFecha}
                      onChange={(e) => setDescFecha(e.target.value)}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-100"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!descNombre.trim() || guardandoOperacion}
                    onClick={async () => {
                      const val = Math.max(0, Number(descValor) || 0);
                      const nuevo: ReglaDescuento = {
                        id: crypto.randomUUID(),
                        nombre: descNombre.trim(),
                        tipo: descTipo,
                        valor: val,
                        diasSemana: descDias,
                        fechaEspecial: descFecha || "",
                        activo: true,
                      };
                      await guardarListaDescuentos([...descuentos, nuevo]);
                      setDescNombre("");
                      setDescValor("10");
                      setDescDias([]);
                      setDescFecha("");
                    }}
                    className="h-8 px-4 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold disabled:opacity-40"
                  >
                    + Agregar Descuento
                  </button>
                </div>
              </div>

              {descuentos.length > 0 && (
                <div className="divide-y divide-zinc-800/70 border border-zinc-800 rounded-xl overflow-hidden">
                  {descuentos.map((d) => (
                    <div
                      key={d.id}
                      className="px-4 py-3 bg-zinc-900/30 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-zinc-100">
                          {d.nombre}{" "}
                          <span className="text-amber-400 font-semibold">
                            ({d.tipo === "porcentaje" ? `${d.valor}%` : `$${d.valor.toLocaleString("es-CO")}`})
                          </span>
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {d.fechaEspecial
                            ? `Fecha: ${d.fechaEspecial}`
                            : d.diasSemana && d.diasSemana.length > 0
                            ? `Días: ${DIAS_SEMANA_CORTOS.filter((x) => d.diasSemana?.includes(x.id))
                                .map((x) => x.label)
                                .join(", ")}`
                            : "Todos los días"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            guardarListaDescuentos(
                              descuentos.map((x) =>
                                x.id === d.id ? { ...x, activo: !x.activo } : x
                              )
                            )
                          }
                          className={`px-2.5 py-1 rounded text-[11px] border ${
                            d.activo
                              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                              : "bg-zinc-950 border-zinc-800 text-zinc-500"
                          }`}
                        >
                          {d.activo ? "Activo" : "Inactivo"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            guardarListaDescuentos(descuentos.filter((x) => x.id !== d.id))
                          }
                          className="px-2 py-1 rounded text-[11px] text-red-400 hover:bg-red-500/10"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Permisos para entregar Obsequios */}
            <section className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-zinc-100">
                  Permisos para entregar Obsequios
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Por defecto solo el Administrador puede acceder a Obsequios. Habilita aquí qué otros usuarios pueden registrar y entregar obsequios.
                </p>
              </div>

              {usuariosSistema.filter((u) => !esAdministrador(u.rol) && u.activo).length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">
                  No hay otros usuarios activos registrados.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/70 border border-zinc-800/80 rounded-xl overflow-hidden bg-zinc-900/20">
                  {usuariosSistema
                    .filter((u) => !esAdministrador(u.rol) && u.activo)
                    .map((u) => {
                      const habilitado = Boolean(u.puedeEntregarObsequios);
                      const cargandoItem = actualizandoObsequioUserId === u._id;
                      return (
                        <div
                          key={u._id}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-zinc-100 truncate">
                              {u.nombre}
                            </p>
                            <p className="text-[11px] text-zinc-500 capitalize">
                              @{u.username} · {u.rol}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={cargandoItem}
                            onClick={() => togglePermisoObsequios(u)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 disabled:opacity-50 ${
                              habilitado ? "bg-emerald-500" : "bg-zinc-700"
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                                habilitado ? "translate-x-5" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </section>
          </div>
        )}

        {pestana === "usuarios" && <UsuariosRolesPanel />}
      </main>
    </div>
  );
}
