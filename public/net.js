// Conexiunea cu camera: reconectare automată și detectarea legăturilor moarte.
const PING_MS = 10_000;
const DEAD_MS = 25_000;
const FATAL = [4001, 4003, 4004]; // înlocuit de altă filă, refuzat, cameră inexistentă

export function connect({ code, token, name, look, onMessage, onOnline, onClosed }) {
  let ws, retry, heardAt;
  let attempts = 0;
  let done = false;

  function open() {
    clearTimeout(retry);
    const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/rooms/${code}/ws`);
    ws = socket;
    heardAt = Date.now();
    socket.onopen = () => socket.send(JSON.stringify({ t: "join", token, name, look }));
    socket.onmessage = (e) => {
      if (ws !== socket) return;
      heardAt = Date.now();
      if (e.data === "pong") return;
      const msg = JSON.parse(e.data);
      if (msg.t === "welcome") {
        attempts = 0;
        onOnline(true);
      }
      onMessage(msg);
    };
    socket.onclose = (e) => {
      if (ws !== socket || done) return;
      ws = null;
      if (FATAL.includes(e.code)) {
        stop();
        return onClosed(e.reason);
      }
      onOnline(false);
      retry = setTimeout(open, Math.min(5000, 500 * 2 ** attempts++));
    };
  }

  // Nu așteptăm onclose: pe o rețea căzută poate întârzia minute întregi.
  function reopen() {
    const old = ws;
    ws = null;
    old?.close();
    onOnline(false);
    open();
  }

  const timer = setInterval(() => {
    if (!ws) return;
    if (Date.now() - heardAt > DEAD_MS) reopen();
    else if (ws.readyState === WebSocket.OPEN) ws.send("ping");
  }, PING_MS);

  // La revenirea în aplicație (telefon blocat, altă aplicație) verificăm imediat legătura.
  function wake() {
    if (document.hidden) return;
    if (ws?.readyState !== WebSocket.OPEN) return reopen();
    const probe = ws;
    const asked = Date.now();
    probe.send("ping");
    setTimeout(() => { if (!done && ws === probe && heardAt < asked) reopen(); }, 3000);
  }
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);

  function stop() {
    done = true;
    clearTimeout(retry);
    clearInterval(timer);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", wake);
  }

  open();
  return {
    send(msg) {
      if (ws?.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
    close() {
      stop();
      ws?.close();
    },
  };
}
