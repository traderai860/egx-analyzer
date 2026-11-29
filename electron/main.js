// EGX Analyzer desktop wrapper: opens the live site in its own window.
const { app, BrowserWindow, shell } = require('electron');

const SITE = 'https://egx-analyzer-eyma.onrender.com';

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    autoHideMenuBar: true,
    backgroundColor: '#131722',
    webPreferences: { contextIsolation: true }
  });
  win.loadURL(SITE);
  // Keep site navigation inside the app; open anything else in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(SITE)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
