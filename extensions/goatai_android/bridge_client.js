// Cliente WebSocket da ponte local do Goatai Android (127.0.0.1:27190).
// Usado pelo painel (vídeo + entrada) e pelo service worker (agente da IA).

const GOATAI_BRIDGE_URL = 'ws://127.0.0.1:27190';

class GoataiBridge {
  constructor(path, handlers = {}) {
    this.url = `${GOATAI_BRIDGE_URL}/${path}`;
    this.handlers = handlers;  // {onEvent(obj), onBinary(Uint8Array), onOpen(), onClose()}
    this.ws = null;
    this.pending = new Map();
    this.nextId = 1;
    this.opening = null;
  }

  get connected() {
    return this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  open(timeoutMs = 3000) {
    if (this.connected) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      ws.binaryType = 'arraybuffer';
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error('ponte Android não respondeu'));
        }
      }, timeoutMs);
      ws.onopen = () => {
        clearTimeout(timer);
        settled = true;
        this.ws = ws;
        resolve();
        this.handlers.onOpen?.();
      };
      ws.onerror = () => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          reject(new Error('ponte Android offline (abra o painel Android do Goatai)'));
        }
      };
      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        for (const {reject: rej} of this.pending.values()) rej(new Error('conexão com a ponte caiu'));
        this.pending.clear();
        this.handlers.onClose?.();
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string') {
          this.handlers.onBinary?.(new Uint8Array(e.data));
          return;
        }
        let msg;
        try {
          msg = JSON.parse(e.data);
        } catch (err) {
          return;
        }
        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const {resolve: res, reject: rej} = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.ok) res(msg.result);
          else rej(new Error(msg.error || 'erro na ponte'));
        } else if (msg.event) {
          this.handlers.onEvent?.(msg);
        }
      };
    }).finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  async call(cmd, args = {}, timeoutMs = 60000) {
    await this.open();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`ponte: tempo esgotado em ${cmd}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({id, cmd, args}));
    });
  }

  // Envio sem esperar resposta (toques/teclas do painel).
  send(cmd, args = {}) {
    if (this.connected) this.ws.send(JSON.stringify({cmd, args}));
  }

  close() {
    this.ws?.close();
  }
}
