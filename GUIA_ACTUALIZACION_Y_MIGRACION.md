# Guía de Actualización de Versión y Migración de Datos
**Sistema POS - Gestión de Mesas y Ventas**

Esta guía detalla los pasos para actualizar la versión del sistema POS o migrar la información a un computador nuevo sin perder productos, ventas, configuración de caja ni registros previos.

---

## ¿Dónde se guardan los datos del sistema?

Los datos de la aplicación **no** se encuentran dentro de la carpeta donde se instala el programa (`Archivos de programa`). Se almacenan en la carpeta de datos de usuario de Windows:

```text
C:\Users\<TuUsuario>\AppData\Roaming\gestion-mesas-db\database.json
```

> **Atajo rápido en Windows:**  
> Presiona `Windows + R`, escribe `%APPDATA%\gestion-mesas-db` y presiona **Enter** para abrir la carpeta directamente.

---

## Caso 1: Actualización en el MISMO Computador

Cuando se instala una nueva versión (`.msi`) en el mismo computador, Windows y el instalador **conservan intacto** el archivo de datos. Aun así, se recomienda seguir estos 3 pasos preventivos:

### Paso 1: Hacer copia de seguridad preventiva (10 segundos)
1. Cierra el sistema POS si está abierto.
2. Presiona las teclas `Windows + R`.
3. Escribe `%APPDATA%\gestion-mesas-db` y presiona **Enter**.
4. Haz clic derecho sobre el archivo `database.json` y selecciona **Copiar**.
5. Ve a tu **Escritorio** o una **memoria USB** y pégalo como respaldo de seguridad.

### Paso 2: Instalar la nueva versión
1. Ejecuta el nuevo instalador `.msi` entregado.
2. Sigue las instrucciones del asistente de instalación hasta finalizar.

### Paso 3: Abrir el sistema y verificar
1. Abre el sistema POS desde el acceso directo.
2. Comprueba que tus productos, ventas y movimientos de caja aparezcan con normalidad.
3. **Sincronización con la nube (Cloudflare R2):**  
   En cuanto el computador tenga conexión a internet, la nueva versión subirá automáticamente una copia de tus datos a Cloudflare R2 como el primer respaldo en la nube.

---

## Caso 2: Migración a un Computador NUEVO

Si el cliente cambió de equipo o desea trasladar toda la información a otra máquina:

### En el Computador Antiguo:
1. Presiona `Windows + R`, escribe `%APPDATA%\gestion-mesas-db` y presiona **Enter**.
2. Copia el archivo `database.json`.
3. Pégalo en una memoria USB o envíalo por correo/WhatsApp al nuevo computador.

### En el Computador Nuevo:
1. Instala la nueva versión del sistema POS (`.msi`) y ábrelo una vez para que cree las carpetas del sistema.
2. Elige cualquiera de estas **dos formas** para restaurar los datos:

#### Opción A (Desde la propia interfaz del sistema - Recomendada):
1. En el menú lateral izquierdo, haz clic en **Configuración**.
2. En la pestaña **Respaldo y Base de Datos**, busca la sección **Restaurar Copia de Seguridad**.
3. Haz clic en **Seleccionar archivo JSON de respaldo** y elige el archivo `database.json` de tu memoria USB.
4. Revisa el resumen (cantidad de productos y ventas) y haz clic en **Confirmar y Restaurar Base de Datos**.
5. ¡Listo! La pantalla se actualizará con todos los datos.

#### Opción B (Manual en Windows):
1. Cierra el sistema POS en el computador nuevo.
2. Presiona `Windows + R`, escribe `%APPDATA%\gestion-mesas-db` y presiona **Enter**.
3. Pega el archivo `database.json` copiado desde el computador viejo (si te pregunta si deseas reemplazar el archivo existente, haz clic en **Reemplazar**).
4. Abre el sistema POS. Toda la información estará cargada.

---

## Respaldo en la Nube (Cloudflare R2)

Una vez que la nueva versión esté en funcionamiento:

* **Funcionamiento Offline:** Si el computador no tiene internet, el sistema sigue vendiendo y registrando caja en local normalmente. Los datos se guardan al instante en el disco duro.
* **Sincronización Automática:** Cuando el equipo detecte conexión a internet (Wi-Fi, cable o datos compartidos del celular), subirá silenciosamente el respaldo más reciente a Cloudflare R2.
* **Histórico Protegido:** En caso de daño total del disco o pérdida del equipo, los datos siempre estarán disponibles en la nube para restaurarse en un nuevo computador en cuestión de segundos.

---

## Preguntas Frecuentes

### ¿Qué pasa si desinstalo la versión vieja antes de poner la nueva?
El desinstalador de Windows solo elimina los archivos del ejecutable en `Program Files`, **no elimina** la carpeta `%APPDATA%\gestion-mesas-db`. Tus datos seguirán a salvo en la máquina. No obstante, siempre es una buena práctica hacer la copia preventiva del Paso 1.

### ¿Se pueden mezclar datos de dos computadores distintos?
El archivo `database.json` contiene el estado completo del sistema. Al restaurar un archivo sobre otro, este reemplaza la información existente por la del archivo seleccionado.

### ¿Cómo sé que la copia de respaldo es válida?
El archivo `database.json` es un archivo de texto estándar en formato JSON. Al abrirlo o seleccionarlo en la pantalla de **Configuración**, el sistema valida automáticamente que contenga la estructura correcta (productos, ventas y grupos de acompañantes) antes de aplicar cualquier cambio.
