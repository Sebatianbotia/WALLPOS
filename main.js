const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const { spawn } = require('child_process');
const net = require('net');
const fs = require('fs');

let mainWindow;
let nextProcess;
const logFile = path.join(app.getPath('userData'), 'debug.log');

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.appendFileSync(logFile, line);
  } catch {}
}

// Handlers de impresión para Windows
ipcMain.handle('get-printers', async () => {
  if (!mainWindow) return [];
  try {
    return await mainWindow.webContents.getPrintersAsync();
  } catch (e) {
    log(`Error al obtener impresoras: ${e.message}`);
    return [];
  }
});

ipcMain.handle('print-silent', async (event, payload) => {
  return new Promise((resolve) => {
    try {
      if (!payload || typeof payload.html !== 'string' || payload.html.length > 512 * 1024) {
        log('print-silent rejected invalid html payload');
        resolve(false);
        return;
      }

      const { html, deviceName, width } = payload;
      const printWindow = new BrowserWindow({
        show: false,
        width: width === '58mm' ? 220 : 300,
        height: 600,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          javascript: false,
        },
      });

      printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

      printWindow.webContents.on('did-finish-load', () => {
        const printOptions = {
          silent: true,
          printBackground: true,
          margins: { marginType: 'none' },
        };
        if (typeof deviceName === 'string' && deviceName.trim() && deviceName.length <= 256) {
          printOptions.deviceName = deviceName.trim();
        }

        printWindow.webContents.print(printOptions, (success, failureReason) => {
          printWindow.close();
          if (!success) {
            log(`Silent print warning: ${failureReason}`);
          }
          resolve(success);
        });
      });

      printWindow.webContents.on('did-fail-load', () => {
        printWindow.close();
        resolve(false);
      });
    } catch (err) {
      log(`print-silent exception: ${err.message}`);
      resolve(false);
    }
  });
});

function createWindow(port) {
  if (mainWindow) return;
  const allowedOrigin = `http://127.0.0.1:${port}`;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    autoHideMenuBar: true,
    show: false,
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      if (new URL(targetUrl).origin !== allowedOrigin) {
        log(`Blocked external navigation to: ${targetUrl}`);
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.loadURL(allowedOrigin);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    log('Window shown');
  });

  mainWindow.webContents.on('did-fail-load', (event, code, desc, url) => {
    log(`Failed to load: ${url} - ${code} ${desc}`);
    setTimeout(() => {
      if (mainWindow) mainWindow.loadURL(`http://127.0.0.1:${port}`);
    }, 1000);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function getFreePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function loadEnvFile(filePath, targetEnv) {
  if (!fs.existsSync(filePath)) return;
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      targetEnv[key] = val;
    }
  } catch (err) {
    log(`Warning loading env file: ${err.message}`);
  }
}

app.on('ready', async () => {
  log('App ready');
  try {
    const port = await getFreePort();
    log(`Using port ${port}`);

    const standaloneDir = path.join(__dirname, '.next', 'standalone');
    const serverPath = path.join(standaloneDir, 'server.js');
    log(`Starting Next.js server: ${serverPath}`);

    if (!fs.existsSync(serverPath)) {
      dialog.showErrorBox('Error', `No se encontró el servidor en:\n${serverPath}`);
      app.quit();
      return;
    }

    const fileEnv = {};
    loadEnvFile(path.join(__dirname, '.env'), fileEnv);
    loadEnvFile(path.join(standaloneDir, '.env'), fileEnv);
    loadEnvFile(path.join(__dirname, '.env.local'), fileEnv);
    loadEnvFile(path.join(standaloneDir, '.env.local'), fileEnv);

    const env = {
      ...fileEnv,
      ...process.env,
      PORT: port.toString(),
      HOSTNAME: '127.0.0.1',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
    };

    nextProcess = spawn(process.execPath, [serverPath], { env });

    nextProcess.stdout.on('data', (d) => {
      const text = d.toString();
      log(`stdout: ${text}`);
      // Crear la ventana en cuanto Next.js confirme que está listo
      if (text.includes('Ready') || text.includes('ready') || text.includes('127.0.0.1')) {
        log('Server ready signal received, creating window...');
        setTimeout(() => createWindow(port), 500);
      }
    });

    nextProcess.stderr.on('data', (d) => log(`stderr: ${d}`));
    nextProcess.on('error', (e) => {
      log(`spawn error: ${e.message}`);
      dialog.showErrorBox('Error al iniciar servidor', e.message);
    });
    nextProcess.on('exit', (code) => log(`Next.js exited with code ${code}`));

  } catch (err) {
    log(`Fatal error: ${err.message}`);
    dialog.showErrorBox('Error fatal', err.message);
    app.quit();
  }
});

function setupAutoUpdater() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => log('AutoUpdater: buscando actualizaciones...'));
  autoUpdater.on('update-available', (info) => log(`AutoUpdater: nueva versión disponible (${info.version})`));
  autoUpdater.on('update-not-available', () => log('AutoUpdater: aplicación al día.'));
  autoUpdater.on('error', (err) => log(`AutoUpdater error: ${err ? err.message : 'desconocido'}`));

  autoUpdater.on('update-downloaded', (info) => {
    log(`AutoUpdater: actualización ${info.version} descargada.`);
    dialog
      .showMessageBox(mainWindow || null, {
        type: 'info',
        title: 'Actualización disponible',
        message: `Se descargó la versión ${info.version} de WallPos.`,
        detail: '¿Deseas reiniciar ahora para instalarla? (También se instalará automáticamente al cerrar).',
        buttons: ['Reiniciar ahora', 'Más tarde'],
        defaultId: 0,
      })
      .then((res) => {
        if (res.response === 0) {
          if (nextProcess) nextProcess.kill();
          autoUpdater.quitAndInstall();
        }
      })
      .catch(() => {});
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => log(`AutoUpdater check error: ${err.message}`));
  }, 5000);
}

app.whenReady().then(setupAutoUpdater);

app.on('window-all-closed', () => {
  if (nextProcess) nextProcess.kill();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (nextProcess) nextProcess.kill();
});
