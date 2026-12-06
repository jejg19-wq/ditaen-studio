// Ditaen Studio como aplicación de Windows (Electron).
// La ventana solo muestra el editor local; no puede navegar a internet ni usar Node desde la página.
const { app, BrowserWindow, Menu, session, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.ditaen.studio');
  let ventana = null;
  let origen = '';

  const preferencias = { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: !app.isPackaged };

  async function abrir() {
    // Los proyectos del usuario viven en su carpeta personal, fuera del programa y fuera de OneDrive
    // (sincronizar videos pesados a la nube estorba y bloquea archivos).
    const datos = path.join(app.getPath('home'), 'Ditaen Studio');
    fs.mkdirSync(datos, { recursive: true });
    process.env.DITAEN_DATOS = datos;
    process.env.DITAEN_DEMO = app.isPackaged ? path.join(process.resourcesPath, 'demo') : path.join(__dirname, '..', 'demo');

    const { iniciar } = require('../servidor');
    const puerto = await iniciar({ puerto: 4748, alterno: true });
    origen = `http://127.0.0.1:${puerto}`;
    fs.writeFileSync(path.join(datos, '.puerto'), String(puerto)); // para que Claude sepa dónde está el editor abierto

    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, _permiso, responder) => responder(false));

    ventana = new BrowserWindow({
      width: 1500, height: 940, minWidth: 940, minHeight: 620, backgroundColor: '#0b0d12', show: false,
      title: 'Ditaen Studio', icon: path.join(__dirname, 'icono.ico'), autoHideMenuBar: true, webPreferences: preferencias,
    });
    ventana.once('ready-to-show', () => { ventana.maximize(); ventana.show(); });
    ventana.on('closed', () => { ventana = null; });

    // Nada de salir del editor: ni enlaces externos ni ventanas ajenas.
    const propia = (url) => url.startsWith(origen + '/');
    ventana.webContents.on('will-navigate', (e, url) => { if (!propia(url)) e.preventDefault(); });
    ventana.webContents.setWindowOpenHandler(({ url }) => {
      if (propia(url) && url.startsWith(origen + '/m/')) {
        // "Ver video": se abre con el reproductor de Windows.
        const partes = decodeURIComponent(new URL(url).pathname).split('/').filter(Boolean); // m, proyecto, exportados, archivo
        if (partes.length === 4 && partes[2] === 'exportados' && !partes.some((x) => x.includes('..'))) {
          shell.openPath(path.join(datos, 'proyectos', partes[1], 'exportados', path.basename(partes[3])));
        }
      }
      return { action: 'deny' };
    });
    app.on('web-contents-created', (_e, contenido) => {
      contenido.on('will-attach-webview', (e) => e.preventDefault());
    });

    await ventana.loadURL(origen + '/app/');
  }

  app.on('second-instance', () => {
    if (!ventana) return;
    if (ventana.isMinimized()) ventana.restore();
    ventana.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(abrir).catch((e) => {
    dialog.showErrorBox('Ditaen Studio no pudo abrir', String(e && e.message ? e.message : e));
    app.quit();
  });
}
