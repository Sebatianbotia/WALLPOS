import {
  anotarUltimoAcceso,
  guardarGlobales,
  leerGlobales,
  leerGlobalesCompartidos,
  generateId,
} from "@/lib/localdb";
import { listarSedes, sedeActualSiHay, usaBaseDeDatos } from "@/lib/almacen";
import { hashPassword, verifyPassword } from "@/lib/password";
import { esAdministrador } from "@/lib/roles";
import { sedeDeSesion } from "@/services/sedes.service";
import { RolUsuario, SesionUsuario, Usuario, UsuarioPublico } from "@/types";
import { cortarTexto } from "@/lib/texto";

/** Duración del token de acceso (24 h): pasado ese tiempo la sesión ya no sirve aunque siga marcada activa. */
const DURACION_TOKEN_MS = 24 * 60 * 60 * 1000;

export const ROLES_VALIDOS: RolUsuario[] = ["superadmin", "admin", "cajero", "mesero", "cocina"];

function toPublico(u: Usuario): UsuarioPublico {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { passwordHash, ...rest } = u;
  return rest;
}

/** Sedes existentes de una lista pedida (sin repetidos). Lanza si alguna no existe. */
export function validarSedeIds(sedeIds: unknown): string[] {
  if (!Array.isArray(sedeIds)) throw new Error("Las sedes del usuario deben ser una lista.");
  const existentes = new Set(listarSedes().map((s) => s._id));
  const ids = [...new Set(sedeIds.map((x) => String(x)))];
  const desconocida = ids.find((id) => !existentes.has(id));
  if (desconocida) throw new Error(`La sede "${desconocida}" no existe.`);
  return ids;
}

/** Las sesiones con las abiertas de ese usuario ya cerradas (se conservan mientras el token viva). */
function sesionesSinLasDe(usuarioId: string): SesionUsuario[] {
  return leerGlobales().sesiones.map((s) => (s.usuarioId === usuarioId && s.activa ? { ...s, activa: false } : s));
}

/** Usuarios y sesiones son globales: no dependen de la sede elegida. */
export const usuariosService = {
  asegurarAdminInicial(): void {
    if (leerGlobalesCompartidos().usuarios.length) return;
    const { usuarios } = leerGlobales();
    if (usuarios.length === 0) {
      const envUser = process.env.ADMIN_USERNAME?.trim() || "admin";
      const envPass = process.env.ADMIN_PASSWORD || "admin123";
      const conSedes = usaBaseDeDatos();
      const adminUser: Usuario = {
        _id: generateId(),
        nombre: "Administrador Principal",
        username: envUser.toLowerCase(),
        passwordHash: hashPassword(envPass),
        // Con base de datos el primer usuario es el dueño: sin él nadie podría crear sedes
        rol: conSedes ? "superadmin" : "admin",
        activo: true,
        creadoEn: new Date().toISOString(),
      };
      if (conSedes) adminUser.sedeIds = listarSedes().map((s) => s._id);
      guardarGlobales({ usuarios: [adminUser] });
    }
  },

  autenticar(username: string, password: string): UsuarioPublico | null {
    this.asegurarAdminInicial();
    const normalizado = username.trim().toLowerCase();
    const usuario = leerGlobalesCompartidos().usuarios.find(
      (u) => u.username.toLowerCase() === normalizado && u.activo
    );
    if (!usuario) return null;

    if (!verifyPassword(password, usuario.passwordHash)) {
      return null;
    }

    return toPublico(usuario);
  },

  obtenerTodos(): UsuarioPublico[] {
    this.asegurarAdminInicial();
    return leerGlobalesCompartidos().usuarios.map(toPublico);
  },

  obtenerPorId(id: string): UsuarioPublico | null {
    this.asegurarAdminInicial();
    const u = leerGlobalesCompartidos().usuarios.find((x) => x._id === id);
    return u ? toPublico(u) : null;
  },

  crear(datos: {
    nombre: string;
    username: string;
    password: string;
    rol: RolUsuario;
    sedeIds?: string[];
  }): UsuarioPublico {
    this.asegurarAdminInicial();
    const nombre = datos.nombre?.trim();
    const username = datos.username?.trim().toLowerCase();
    const password = datos.password || "";
    const rol = datos.rol;

    if (!nombre || nombre.length < 2) {
      throw new Error("El nombre es obligatorio (mínimo 2 caracteres).");
    }
    if (!username || !/^[a-z0-9._-]{3,32}$/.test(username)) {
      throw new Error(
        "El usuario debe tener entre 3 y 32 caracteres (solo letras, números, punto, guion o guion bajo)."
      );
    }
    if (password.length < 4) {
      throw new Error("La contraseña debe tener al menos 4 caracteres.");
    }
    if (!ROLES_VALIDOS.includes(rol)) {
      throw new Error("El rol seleccionado no es válido.");
    }

    const { usuarios } = leerGlobales();
    const existe = usuarios.some((u) => u.username.toLowerCase() === username);
    if (existe) {
      throw new Error(`El usuario "${username}" ya existe.`);
    }

    const nuevo: Usuario = {
      _id: generateId(),
      nombre,
      username,
      passwordHash: hashPassword(password),
      rol,
      activo: true,
      creadoEn: new Date().toISOString(),
    };
    if (datos.sedeIds !== undefined) nuevo.sedeIds = validarSedeIds(datos.sedeIds);

    guardarGlobales({ usuarios: [...usuarios, nuevo] });
    return toPublico(nuevo);
  },

  actualizar(
    id: string,
    datos: {
      nombre?: string;
      rol?: RolUsuario;
      activo?: boolean;
      puedeEntregarObsequios?: boolean;
      password?: string;
      sedeIds?: string[];
    }
  ): UsuarioPublico | null {
    this.asegurarAdminInicial();
    const { usuarios } = leerGlobales();
    const idx = usuarios.findIndex((u) => u._id === id);
    if (idx === -1) return null;

    const actual = usuarios[idx];

    if (datos.rol !== undefined && !ROLES_VALIDOS.includes(datos.rol)) {
      throw new Error("El rol seleccionado no es válido.");
    }

    const proximoRol = datos.rol ?? actual.rol;
    const proximoActivo = datos.activo ?? actual.activo;

    // Evitar dejar el sistema sin al menos un administrador activo (el superadmin cuenta)
    if (
      esAdministrador(actual.rol) &&
      actual.activo &&
      (!esAdministrador(proximoRol) || !proximoActivo)
    ) {
      const otrosAdminsActivos = usuarios.filter(
        (u) => u._id !== id && esAdministrador(u.rol) && u.activo
      );
      if (otrosAdminsActivos.length === 0) {
        throw new Error("Debe existir al menos un administrador activo en el sistema.");
      }
    }
    // Y sin el dueño: nadie más puede crear ni administrar sedes
    if (actual.rol === "superadmin" && actual.activo && (proximoRol !== "superadmin" || !proximoActivo)) {
      const otrosSuper = usuarios.filter((u) => u._id !== id && u.rol === "superadmin" && u.activo);
      if (otrosSuper.length === 0) {
        throw new Error("Debe existir al menos un superadmin activo en el sistema.");
      }
    }

    if (datos.password !== undefined && datos.password.length > 0 && datos.password.length < 4) {
      throw new Error("La nueva contraseña debe tener al menos 4 caracteres.");
    }

    const actualizado: Usuario = {
      ...actual,
      nombre: datos.nombre !== undefined ? datos.nombre.trim() || actual.nombre : actual.nombre,
      rol: proximoRol,
      activo: proximoActivo,
      puedeEntregarObsequios:
        datos.puedeEntregarObsequios !== undefined
          ? Boolean(datos.puedeEntregarObsequios)
          : actual.puedeEntregarObsequios,
      passwordHash:
        datos.password && datos.password.length >= 4
          ? hashPassword(datos.password)
          : actual.passwordHash,
    };
    if (datos.sedeIds !== undefined) actualizado.sedeIds = validarSedeIds(datos.sedeIds);

    usuarios[idx] = actualizado;
    // Desactivarlo cierra sus sesiones abiertas en todos los dispositivos
    const sesiones = !actualizado.activo && actual.activo ? sesionesSinLasDe(id) : undefined;
    guardarGlobales(sesiones ? { usuarios, sesiones } : { usuarios });
    return toPublico(actualizado);
  },

  eliminar(id: string): boolean {
    this.asegurarAdminInicial();
    const { usuarios } = leerGlobales();
    const target = usuarios.find((u) => u._id === id);
    if (!target) return false;

    if (esAdministrador(target.rol) && target.activo) {
      const otrosAdminsActivos = usuarios.filter(
        (u) => u._id !== id && esAdministrador(u.rol) && u.activo
      );
      if (otrosAdminsActivos.length === 0) {
        throw new Error("No puedes eliminar al único administrador activo del sistema.");
      }
    }
    if (target.rol === "superadmin" && target.activo) {
      const otrosSuper = usuarios.filter((u) => u._id !== id && u.rol === "superadmin" && u.activo);
      if (otrosSuper.length === 0) {
        throw new Error("No puedes eliminar al único superadmin activo del sistema.");
      }
    }

    // Sus sesiones se cierran: el token ya no sirve aunque no haya vencido
    guardarGlobales({ usuarios: usuarios.filter((u) => u._id !== id), sesiones: sesionesSinLasDe(id) });
    return true;
  },

  /**
   * Abre una sesión. sedeId = sede donde trabajará (null si tiene varias y aún no elige;
   * undefined en el motor JSON, que tiene una sola).
   */
  registrarSesion(usuario: UsuarioPublico, dispositivo?: string, sedeId?: string | null): SesionUsuario {
    const { sesiones } = leerGlobales();
    const ahora = new Date().toISOString();
    // Limpiar sesiones antiguas (> 7 días). Las cerradas se conservan mientras su token siga
    // vigente: sin el registro, ese token volvería a ser aceptado.
    const limite = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const limiteToken = Date.now() - DURACION_TOKEN_MS;
    const sedeNueva = sedeId === undefined ? sedeActualSiHay() : sedeId;
    const sesionesLimpias = sesiones
      .filter((s) =>
        s.activa
          ? new Date(s.ultimoAcceso).getTime() > limite
          : new Date(s.creadaAt).getTime() > limiteToken
      )
      // Solo puede existir una sesión de cajero por sede: la nueva reemplaza a la anterior
      .map((s) =>
        usuario.rol === "cajero" &&
        s.rol === "cajero" &&
        s.activa &&
        sedeNueva !== null &&
        sedeDeSesion(s) === sedeNueva
          ? { ...s, activa: false }
          : s
      );

    const nueva: SesionUsuario = {
      _id: generateId(),
      usuarioId: usuario._id,
      username: usuario.username,
      nombre: usuario.nombre,
      rol: usuario.rol,
      dispositivo: (dispositivo && cortarTexto(dispositivo, 120)) || "Navegador / Terminal",
      creadaAt: ahora,
      ultimoAcceso: ahora,
      activa: true,
    };
    if (sedeId !== undefined) nueva.sedeId = sedeId;

    guardarGlobales({ sesiones: [nueva, ...sesionesLimpias] });
    return nueva;
  },

  obtenerSesion(sessionId: string): SesionUsuario | null {
    return leerGlobalesCompartidos().sesiones.find((s) => s._id === sessionId) ?? null;
  },

  /**
   * Cambia la sede de una sesión. Si es de cajero, cierra la otra sesión de cajero de esa
   * sede (solo hay una Caja por sede).
   */
  fijarSedeDeSesion(sessionId: string, sedeId: string): SesionUsuario | null {
    const { sesiones } = leerGlobales();
    const propia = sesiones.find((s) => s._id === sessionId);
    if (!propia) return null;
    const actualizada: SesionUsuario = { ...propia, sedeId };
    const siguientes = sesiones.map((s) => {
      if (s._id === sessionId) return actualizada;
      if (propia.rol === "cajero" && s.rol === "cajero" && s.activa && sedeDeSesion(s) === sedeId) {
        return { ...s, activa: false };
      }
      return s;
    });
    guardarGlobales({ sesiones: siguientes });
    return actualizada;
  },

  /**
   * La única sesión de cajero válida de una sede: la más reciente que siga abierta. Sin
   * sede indicada, la de la sede actual.
   */
  obtenerSesionCajero(sedeId: string | null = sedeActualSiHay()): SesionUsuario | null {
    if (sedeId === null) return null;
    const limiteToken = Date.now() - DURACION_TOKEN_MS;
    return leerGlobalesCompartidos().sesiones.reduce<SesionUsuario | null>((vigente, s) => {
      if (!s.activa || s.rol !== "cajero") return vigente;
      if (sedeDeSesion(s) !== sedeId) return vigente;
      const creada = new Date(s.creadaAt).getTime();
      if (!(creada > limiteToken)) return vigente;
      return !vigente || creada > new Date(vigente.creadaAt).getTime() ? s : vigente;
    }, null);
  },

  validarYTocarSesion(sessionId?: string, rol?: RolUsuario): boolean {
    const sesion = sessionId
      ? leerGlobalesCompartidos().sesiones.find((s) => s._id === sessionId)
      : undefined;
    if (rol === "cajero") {
      // La Caja de la sede de esta sesión (o de la sede actual, si la sesión no está)
      const sede = sesion ? sedeDeSesion(sesion) : sedeActualSiHay();
      const vigente = this.obtenerSesionCajero(sede);
      if (vigente && vigente._id !== sessionId) return false;
    }
    if (!sessionId) return true; // Tokens heredados sin jti siguen funcionando hasta expirar
    if (!sesion) return true; // Si aún no existe tras restauración, no bloquear
    if (!sesion.activa) return false;

    // Actualizar ultimoAcceso como máximo una vez cada 60 segundos para evitar escrituras constantes
    const diffMs = Date.now() - new Date(sesion.ultimoAcceso).getTime();
    if (diffMs > 60_000) {
      try {
        // Con PostgreSQL queda en memoria hasta el próximo cambio real (ver anotarUltimoAcceso)
        anotarUltimoAcceso(sessionId, new Date().toISOString());
      } catch {
        // Registrar el último acceso no es crítico: no bloquear la petición
      }
    }
    return true;
  },

  cerrarSesion(sessionId?: string): void {
    if (!sessionId) return;
    const { sesiones } = leerGlobales();
    const idx = sesiones.findIndex((s) => s._id === sessionId);
    if (idx !== -1) {
      sesiones[idx] = { ...sesiones[idx], activa: false };
      guardarGlobales({ sesiones });
    }
  },

  /** Sesiones abiertas. Con sedeId, solo las que trabajan en esa sede. */
  obtenerSesionesActivas(sedeId?: string): SesionUsuario[] {
    return leerGlobales()
      .sesiones.filter((s) => s.activa && (sedeId === undefined || sedeDeSesion(s) === sedeId))
      .sort((a, b) => new Date(b.ultimoAcceso).getTime() - new Date(a.ultimoAcceso).getTime());
  },

  revocarSesion(sessionId: string): boolean {
    const { sesiones } = leerGlobales();
    const idx = sesiones.findIndex((s) => s._id === sessionId);
    if (idx === -1) return false;
    sesiones[idx] = { ...sesiones[idx], activa: false };
    guardarGlobales({ sesiones });
    return true;
  },
};
