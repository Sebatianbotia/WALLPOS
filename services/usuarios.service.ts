import { leerDbCompartida, readDb, writeDb, generateId } from "@/lib/localdb";
import { hashPassword, verifyPassword } from "@/lib/password";
import { RolUsuario, SesionUsuario, Usuario, UsuarioPublico } from "@/types";

/** Duración del token de acceso (24 h): pasado ese tiempo la sesión ya no sirve aunque siga marcada activa. */
const DURACION_TOKEN_MS = 24 * 60 * 60 * 1000;

const ROLES_VALIDOS: RolUsuario[] = ["admin", "cajero", "mesero", "cocina"];

function toPublico(u: Usuario): UsuarioPublico {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { passwordHash, ...rest } = u;
  return rest;
}

export const usuariosService = {
  asegurarAdminInicial(): void {
    if (leerDbCompartida().usuarios?.length) return;
    const db = readDb();
    if (!Array.isArray(db.usuarios)) {
      db.usuarios = [];
    }

    if (db.usuarios.length === 0) {
      const envUser = process.env.ADMIN_USERNAME?.trim() || "admin";
      const envPass = process.env.ADMIN_PASSWORD || "admin123";
      const adminUser: Usuario = {
        _id: generateId(),
        nombre: "Administrador Principal",
        username: envUser.toLowerCase(),
        passwordHash: hashPassword(envPass),
        rol: "admin",
        activo: true,
        creadoEn: new Date().toISOString(),
      };
      db.usuarios.push(adminUser);
      writeDb(db);
    }
  },

  autenticar(username: string, password: string): UsuarioPublico | null {
    this.asegurarAdminInicial();
    const db = readDb();
    const normalizado = username.trim().toLowerCase();
    const usuario = (db.usuarios || []).find(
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
    const db = readDb();
    return (db.usuarios || []).map(toPublico);
  },

  obtenerPorId(id: string): UsuarioPublico | null {
    this.asegurarAdminInicial();
    const db = leerDbCompartida();
    const u = (db.usuarios || []).find((x) => x._id === id);
    return u ? toPublico(u) : null;
  },

  crear(datos: {
    nombre: string;
    username: string;
    password: string;
    rol: RolUsuario;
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

    const db = readDb();
    const existe = (db.usuarios || []).some((u) => u.username.toLowerCase() === username);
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

    db.usuarios = [...(db.usuarios || []), nuevo];
    writeDb(db);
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
    }
  ): UsuarioPublico | null {
    this.asegurarAdminInicial();
    const db = readDb();
    const usuarios = db.usuarios || [];
    const idx = usuarios.findIndex((u) => u._id === id);
    if (idx === -1) return null;

    const actual = usuarios[idx];

    if (datos.rol !== undefined && !ROLES_VALIDOS.includes(datos.rol)) {
      throw new Error("El rol seleccionado no es válido.");
    }

    const proximoRol = datos.rol ?? actual.rol;
    const proximoActivo = datos.activo ?? actual.activo;

    // Evitar dejar el sistema sin al menos un administrador activo
    if (actual.rol === "admin" && actual.activo && (proximoRol !== "admin" || !proximoActivo)) {
      const otrosAdminsActivos = usuarios.filter(
        (u) => u._id !== id && u.rol === "admin" && u.activo
      );
      if (otrosAdminsActivos.length === 0) {
        throw new Error("Debe existir al menos un administrador activo en el sistema.");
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

    usuarios[idx] = actualizado;
    db.usuarios = usuarios;
    writeDb(db);
    return toPublico(actualizado);
  },

  eliminar(id: string): boolean {
    this.asegurarAdminInicial();
    const db = readDb();
    const usuarios = db.usuarios || [];
    const target = usuarios.find((u) => u._id === id);
    if (!target) return false;

    if (target.rol === "admin" && target.activo) {
      const otrosAdminsActivos = usuarios.filter(
        (u) => u._id !== id && u.rol === "admin" && u.activo
      );
      if (otrosAdminsActivos.length === 0) {
        throw new Error("No puedes eliminar al único administrador activo del sistema.");
      }
    }

    db.usuarios = usuarios.filter((u) => u._id !== id);
    writeDb(db);
    return true;
  },

  registrarSesion(usuario: UsuarioPublico, dispositivo?: string): SesionUsuario {
    const db = readDb();
    const ahora = new Date().toISOString();
    // Limpiar sesiones antiguas (> 7 días). Las cerradas se conservan mientras su token siga
    // vigente: sin el registro, ese token volvería a ser aceptado.
    const limite = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const limiteToken = Date.now() - DURACION_TOKEN_MS;
    const sesionesLimpias = (db.sesiones || [])
      .filter((s) =>
        s.activa
          ? new Date(s.ultimoAcceso).getTime() > limite
          : new Date(s.creadaAt).getTime() > limiteToken
      )
      // Solo puede existir una sesión de cajero: la nueva reemplaza a la anterior
      .map((s) =>
        usuario.rol === "cajero" && s.rol === "cajero" ? { ...s, activa: false } : s
      );

    const nueva: SesionUsuario = {
      _id: generateId(),
      usuarioId: usuario._id,
      username: usuario.username,
      nombre: usuario.nombre,
      rol: usuario.rol,
      dispositivo: dispositivo?.slice(0, 120) || "Navegador / Terminal",
      creadaAt: ahora,
      ultimoAcceso: ahora,
      activa: true,
    };

    db.sesiones = [nueva, ...sesionesLimpias];
    writeDb(db);
    return nueva;
  },

  /** La única sesión de cajero válida: la más reciente que siga abierta. */
  obtenerSesionCajero(): SesionUsuario | null {
    const limiteToken = Date.now() - DURACION_TOKEN_MS;
    return (leerDbCompartida().sesiones || []).reduce<SesionUsuario | null>((vigente, s) => {
      if (!s.activa || s.rol !== "cajero") return vigente;
      const creada = new Date(s.creadaAt).getTime();
      if (!(creada > limiteToken)) return vigente;
      return !vigente || creada > new Date(vigente.creadaAt).getTime() ? s : vigente;
    }, null);
  },

  validarYTocarSesion(sessionId?: string, rol?: RolUsuario): boolean {
    if (rol === "cajero") {
      const vigente = this.obtenerSesionCajero();
      if (vigente && vigente._id !== sessionId) return false;
    }
    if (!sessionId) return true; // Tokens heredados sin jti siguen funcionando hasta expirar
    const sesion = leerDbCompartida().sesiones?.find((s) => s._id === sessionId);
    if (!sesion) return true; // Si aún no existe tras restauración, no bloquear
    if (!sesion.activa) return false;

    // Actualizar ultimoAcceso como máximo una vez cada 60 segundos para evitar escrituras constantes
    const diffMs = Date.now() - new Date(sesion.ultimoAcceso).getTime();
    if (diffMs > 60_000) {
      try {
        const db = readDb();
        db.sesiones = (db.sesiones || []).map((s) =>
          s._id === sessionId ? { ...s, ultimoAcceso: new Date().toISOString() } : s
        );
        writeDb(db);
      } catch {
        // Registrar el último acceso no es crítico: no bloquear la petición
      }
    }
    return true;
  },

  cerrarSesion(sessionId?: string): void {
    if (!sessionId) return;
    const db = readDb();
    const idx = (db.sesiones || []).findIndex((s) => s._id === sessionId);
    if (idx !== -1) {
      db.sesiones![idx] = { ...db.sesiones![idx], activa: false };
      writeDb(db);
    }
  },

  obtenerSesionesActivas(): SesionUsuario[] {
    const db = readDb();
    return (db.sesiones || [])
      .filter((s) => s.activa)
      .sort((a, b) => new Date(b.ultimoAcceso).getTime() - new Date(a.ultimoAcceso).getTime());
  },

  revocarSesion(sessionId: string): boolean {
    const db = readDb();
    const idx = (db.sesiones || []).findIndex((s) => s._id === sessionId);
    if (idx === -1) return false;
    db.sesiones![idx] = { ...db.sesiones![idx], activa: false };
    writeDb(db);
    return true;
  },
};
