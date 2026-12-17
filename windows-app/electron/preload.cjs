const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__FREEFALL_DESKTOP__", {
  invoke(channel, args) {
    return ipcRenderer.invoke(channel, args);
  },
  send(channel, args) {
    ipcRenderer.send(channel, args);
  },
  onStateChanged(callback) {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("state:changed", listener);
    return () => ipcRenderer.removeListener("state:changed", listener);
  },
  onSpeak(callback) {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("speech:speak", listener);
    return () => ipcRenderer.removeListener("speech:speak", listener);
  },
  onStopSpeak(callback) {
    const listener = () => callback();
    ipcRenderer.on("speech:stop", listener);
    return () => ipcRenderer.removeListener("speech:stop", listener);
  },
});
