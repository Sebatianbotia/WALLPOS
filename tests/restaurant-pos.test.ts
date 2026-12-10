import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Configurar directorio temporal aislado antes de cargar servicios
const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-test-"));
process.env.WALLPOS_DB_DIR = tempDbDir;
process.env.ADMIN_USERNAME = "admin";
process.env.ADMIN_PASSWORD = "testpassword123";

import { usuariosService } from "../services/usuarios.service";
import { categoriasService } from "../services/categorias.service";
import { productosService } from "../services/productos.service";
import { mesasService } from "../services/mesas.service";
import { ordenesService } from "../services/ordenes.service";
import { cajaService } from "../services/caja.service";
import { ventasService } from "../services/ventas.service";
import { balanceService } from "../services/balance.service";
import { mergeDbSchemas } from "../lib/dbMerge";
import { readDb } from "../lib/localdb";
import { hasPermission, canAccessPage } from "../lib/roles";

test.after(() => {
  fs.rmSync(tempDbDir, { recursive: true, force: true });
});

test("1. Sistema multi-usuario y RBAC (Admin, Cajero, Mesero, Cocina)", () => {
  // Bootstrap admin desde env
  const admin = usuariosService.autenticar("admin", "testpassword123");
  assert.ok(admin, "El admin inicial debe autenticarse");
  assert.equal(admin.rol, "admin");

  // Crear usuarios con distintos roles
  const cajero = usuariosService.crear({
    nombre: "Carlos Cajero",
    username: "cajero1",
    password: "pass1234",
    rol: "cajero",
  });
  const mesero = usuariosService.crear({
    nombre: "María Mesera",
    username: "mesero1",
    password: "pass1234",
    rol: "mesero",
  });
  const cocina = usuariosService.crear({
    nombre: "Pedro Chef",
    username: "chef1",
    password: "pass1234",
    rol: "cocina",
  });

  assert.equal(cajero.rol, "cajero");
  assert.equal(mesero.rol, "mesero");
  assert.equal(cocina.rol, "cocina");

  // Autenticación válida e inválida
  assert.ok(usuariosService.autenticar("mesero1", "pass1234"));
  assert.equal(usuariosService.autenticar("mesero1", "wrong"), null);

  // No se puede eliminar al último admin
  assert.throws(() => usuariosService.eliminar(admin._id), /único administrador/);

  // Permisos por rol
  assert.equal(hasPermission("admin", "gestionar_usuarios"), true);
  assert.equal(hasPermission("cajero", "cobrar_orden"), true);
  assert.equal(hasPermission("cajero", "gestionar_usuarios"), false);
  assert.equal(hasPermission("mesero", "tomar_pedidos"), true);
  assert.equal(hasPermission("mesero", "cobrar_orden"), false);
  assert.equal(hasPermission("cocina", "operar_cocina"), true);
  assert.equal(hasPermission("cocina", "gestionar_caja"), false);

  // Acceso a rutas por rol
  assert.equal(canAccessPage("cocina", "/cocina"), true);
  assert.equal(canAccessPage("cocina", "/caja"), false);
  assert.equal(canAccessPage("mesero", "/mesas/mesa-1"), true);
  assert.equal(canAccessPage("mesero", "/ventas"), false);
});

test("2. Menú de restaurante con categorías, áreas y disponibilidad (sin inventario)", () => {
  const cat = categoriasService.crear({ nombre: "Parrilla", color: "amber" });
  assert.ok(cat._id);

  const churrasco = productosService.crear("Churrasco 300g", 45000, [], {
    categoriaId: cat._id,
    areaPreparacion: "cocina",
    disponible: true,
  });
  const limonada = productosService.crear("Limonada Cerezada", 9000, [], {
    areaPreparacion: "bar",
    disponible: true,
  });

  assert.equal(churrasco.areaPreparacion, "cocina");
  assert.equal(limonada.areaPreparacion, "bar");
  assert.equal(churrasco.disponible, true);

  // Marcar como agotado sin manejo de inventario
  const agotado = productosService.actualizar(limonada._id, { disponible: false });
  assert.equal(agotado?.disponible, false);
});

test("3. Ciclo completo de Mesa -> Rondas -> Cocina -> Transferencia -> Pre-cuenta -> Cobro Mixto", () => {
  const mapaInicial = mesasService.obtenerMapa();
  assert.ok(mapaInicial.zonas.length >= 3);
  assert.ok(mapaInicial.mesas.length >= 10);

  const mesa1 = mapaInicial.mesas.find((m) => m._id === "mesa-1")!;
  const mesa2 = mapaInicial.mesas.find((m) => m._id === "mesa-2")!;
  assert.equal(mesa1.estado, "libre");

  // Abrir mesa 1
  const apertura = mesasService.abrirMesa(mesa1._id, {
    meseroNombre: "María Mesera",
    comensales: 4,
    cliente: "Familia Gómez",
  });
  assert.equal(apertura.mesa.estado, "ocupada");
  assert.equal(apertura.orden.estado, "abierta");

  const prod = productosService.crear("Bandeja Paisa", 35000, [], {
    areaPreparacion: "cocina",
  });
  const bebida = productosService.crear("Cerveza Artesanal", 12000, [], {
    areaPreparacion: "bar",
  });

  // Ronda 1
  const r1 = ordenesService.agregarItems(apertura.orden._id, [
    { idProducto: prod._id, cantidad: 2, notas: "Sin morcilla" },
  ]);
  assert.equal(r1.orden.rondaActual, 1);
  assert.equal(r1.orden.subtotal, 70000);
  assert.equal(r1.nuevosItems[0].estadoCocina, "pendiente");

  // Ronda 2
  const r2 = ordenesService.agregarItems(apertura.orden._id, [
    { idProducto: bebida._id, cantidad: 2 },
  ]);
  assert.equal(r2.orden.rondaActual, 2);
  assert.equal(r2.orden.subtotal, 94000);

  // Flujo en Cocina (KDS)
  const itemCocina = r2.orden.items[0];
  const enPrep = ordenesService.actualizarEstadoCocina(apertura.orden._id, {
    itemId: itemCocina.itemId,
    estado: "preparando",
  });
  assert.equal(enPrep.items[0].estadoCocina, "preparando");

  const listo = ordenesService.actualizarEstadoCocina(apertura.orden._id, {
    itemId: itemCocina.itemId,
    estado: "listo",
  });
  assert.equal(listo.items[0].estadoCocina, "listo");
  assert.ok(listo.items[0].listoAt);

  // Transferir Mesa 1 -> Mesa 2
  const transferencia = mesasService.transferirMesa(mesa1._id, mesa2._id);
  assert.equal(transferencia.origen.estado, "libre");
  assert.equal(transferencia.destino.estado, "ocupada");
  assert.equal(transferencia.orden.mesaId, mesa2._id);

  // Pedir cuenta en Mesa 2
  const preCuenta = mesasService.solicitarCuenta(mesa2._id);
  assert.equal(preCuenta.mesa.estado, "cuenta_pedida");
  assert.equal(preCuenta.orden.estado, "cuenta_pedida");

  // Cobrar con descuento, propina y pago mixto (Efectivo + Transferencia)
  // Subtotal = 94,000, Descuento = 4,000, Propina = 10,000 => Total = 100,000
  const cobro = ordenesService.cobrarOrden(apertura.orden._id, {
    metodoPago: "mixto",
    descuento: 4000,
    propina: 10000,
    pagos: [
      { metodoPago: "efectivo", monto: 60000 },
      { metodoPago: "transferencia", monto: 40000 },
    ],
    cajeroNombre: "Carlos Cajero",
  });

  assert.equal(cobro.orden.estado, "pagada");
  assert.equal(cobro.venta.total, 100000);
  assert.equal(cobro.venta.mesaNombre, mesa2.nombre);
  assert.equal(cobro.venta.cajeroNombre, "Carlos Cajero");

  // Verificar que Mesa 2 quedó libre
  const mesa2Post = mesasService.obtenerPorId(mesa2._id)!;
  assert.equal(mesa2Post.estado, "libre");
  assert.equal(mesa2Post.ordenActualId, null);

  // Verificar que Caja registró los 2 ingresos separados (60,000 efectivo y 40,000 transferencia)
  const { metricas } = cajaService.obtenerMovimientos();
  assert.equal(metricas.totalIngresosEfectivo, 60000);
  assert.equal(metricas.totalIngresosTransferencia, 40000);
  assert.equal(metricas.totalIngresos, 100000);

  // Verificar que Ventas refleja la venta
  const ventasRes = ventasService.obtenerTodas();
  assert.equal(ventasRes.ventas.length, 1);
  assert.equal(ventasRes.metricas.totalRecaudado, 100000);
});

test("4. Orden Para Llevar / Domicilio directa a Cocina", () => {
  const pizza = productosService.crear("Pizza Margarita", 28000, [], {
    areaPreparacion: "cocina",
  });

  const ordenLlevar = ordenesService.crearOrdenDirecta({
    tipoServicio: "domicilio",
    cliente: "Juan Domicilio",
    notas: "Apartamento 302",
    items: [{ idProducto: pizza._id, cantidad: 1 }],
    meseroNombre: "Carlos Cajero",
  });

  assert.equal(ordenLlevar.tipoServicio, "domicilio");
  assert.equal(ordenLlevar.estado, "abierta");
  assert.equal(ordenLlevar.total, 28000);
  assert.equal(ordenLlevar.items[0].estadoCocina, "pendiente");
});

test("5. Crear mesa sin capacidad y actualizar posición (posX, posY) en plano interactivo", () => {
  const mesaNueva = mesasService.crearMesa({
    nombre: "VIP 1",
    zonaId: "zona-salon",
  });
  assert.ok(mesaNueva._id);
  assert.equal(typeof mesaNueva.posX, "number");
  assert.equal(typeof mesaNueva.posY, "number");

  const movida = mesasService.actualizarMesa(mesaNueva._id, {
    posX: 340,
    posY: 220,
    ancho: 240,
    alto: 140,
  });
  assert.equal(movida?.posX, 340);
  assert.equal(movida?.posY, 220);
  assert.equal(movida?.ancho, 240);
  assert.equal(movida?.alto, 140);
});

test("6. Elementos arquitectónicos del plano (Caja, Entrada, Cocina, Muro)", () => {
  const caja = mesasService.crearElementoPlano({
    tipo: "caja",
    etiqueta: "Caja Principal",
    zonaId: "zona-salon",
  });
  const entrada = mesasService.crearElementoPlano({
    tipo: "entrada",
    zonaId: "zona-salon",
  });
  const cocina = mesasService.crearElementoPlano({
    tipo: "cocina",
    zonaId: "zona-salon",
  });

  assert.equal(caja.etiqueta, "Caja Principal");
  assert.equal(entrada.tipo, "entrada");
  assert.equal(cocina.tipo, "cocina");

  const movido = mesasService.actualizarElementoPlano(caja._id, { posX: 600, posY: 40 });
  assert.equal(movido?.posX, 600);
  assert.equal(movido?.posY, 40);

  const mapa = mesasService.obtenerMapa();
  assert.equal(mapa.elementosPlano.length, 3);

  assert.equal(mesasService.eliminarElementoPlano(entrada._id), true);
  assert.equal(mesasService.obtenerMapa().elementosPlano.length, 2);
});

test("7. Gestión de sesiones activas y revocación remota", () => {
  const mesero = usuariosService.autenticar("mesero1", "pass1234")!;
  const sesion = usuariosService.registrarSesion(mesero, "Tablet Salón");
  assert.equal(sesion.activa, true);
  assert.equal(usuariosService.validarYTocarSesion(sesion._id), true);

  const activas = usuariosService.obtenerSesionesActivas();
  assert.ok(activas.some((s) => s._id === sesion._id));

  assert.equal(usuariosService.revocarSesion(sesion._id), true);
  assert.equal(usuariosService.validarYTocarSesion(sesion._id), false);
});

test("8. Consistencia y merge entre terminal Mesero y terminal Admin (R2)", () => {
  const baseDb = readDb();

  // Simular terminal Mesero abriendo Mesa 3
  const localDb = structuredClone(baseDb);
  localDb.ordenes = [
    ...(localDb.ordenes || []),
    {
      _id: "ord-mesero-1",
      codigo: "ORD-M1",
      tipoServicio: "mesa",
      mesaId: "mesa-3",
      mesaNombre: "Mesa 3",
      meseroNombre: "María Mesera",
      estado: "abierta",
      items: [],
      rondaActual: 1,
      subtotal: 25000,
      descuento: 0,
      propina: 0,
      total: 25000,
      creadaAt: "2026-12-01T15:00:00.000Z",
      actualizadaAt: "2026-12-01T15:01:00.000Z",
    },
  ];
  localDb.mesas = localDb.mesas.map((m) =>
    m._id === "mesa-3"
      ? { ...m, estado: "ocupada", ordenActualId: "ord-mesero-1", meseroNombre: "María Mesera" }
      : m
  );

  // Simular terminal Admin registrando un producto nuevo y una venta nueva en paralelo
  const remoteDb = structuredClone(baseDb);
  remoteDb.productos.push({
    _id: "prod-admin-nuevo",
    nombre: "Limonada Hierbabuena",
    precio: 8000,
    disponible: true,
    areaPreparacion: "bar",
  });
  remoteDb.ventas.push({
    _id: "vta-admin-1",
    codigo: "VTA-9999",
    fechaHora: "2026-12-01T15:02:00.000Z",
    cliente: "Mostrador",
    metodoPago: "efectivo",
    items: [],
    total: 16000,
  });

  const merged = mergeDbSchemas(localDb, remoteDb, true);
  assert.ok(merged.ordenes?.some((o) => o._id === "ord-mesero-1"));
  assert.equal(merged.mesas.find((m) => m._id === "mesa-3")?.estado, "ocupada");
  assert.ok(merged.productos.some((p) => p._id === "prod-admin-nuevo"));
  assert.ok(merged.ventas.some((v) => v._id === "vta-admin-1"));
});

test("9. Informe completo de Balance (Ingresos, Egresos, Métodos de pago, Flujo Diario y Top Productos)", () => {
  cajaService.crearMovimiento({
    tipo: "egreso",
    monto: 30000,
    motivo: "Compra de insumos",
    metodoPago: "efectivo",
  });
  cajaService.crearMovimiento({
    tipo: "ingreso",
    monto: 20000,
    motivo: "Base inicial de caja",
    metodoPago: "efectivo",
  });

  const informe = balanceService.generarInforme({ periodo: "todos" });
  // Ingresos previos (100,000 de test 3) + 20,000 manual = 120,000
  assert.equal(informe.resumen.totalIngresos, 120000);
  assert.equal(informe.resumen.ingresosPorVentas, 100000);
  assert.equal(informe.resumen.ingresosManuales, 20000);
  assert.equal(informe.resumen.totalEgresos, 30000);
  assert.equal(informe.resumen.balanceNeto, 90000);
  assert.equal(informe.resumen.totalPropinas, 10000);
  assert.equal(informe.resumen.totalDescuentos, 4000);
  assert.ok(informe.egresosPorMotivo.some((e) => e.motivo === "Compra de insumos" && e.total === 30000));
  assert.ok(informe.flujoDiario.length >= 1);
  assert.ok(informe.topProductos.length >= 1);
  assert.equal(canAccessPage("admin", "/balance"), true);
  assert.equal(canAccessPage("cajero", "/balance"), true);
  assert.equal(canAccessPage("mesero", "/balance"), false);
});
