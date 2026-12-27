// Instalarea ca aplicație și actualizările: versiunea nouă se descarcă în fundal și pornește doar când nu se joacă.
let registration = null;
let replaced = false; // altă filă a pornit deja versiunea nouă

/** `free()`: pagina poate fi reîncărcată acum. `apply` se cheamă când răspunsul s-ar putea schimba, `check` caută și o versiune nouă. */
export function keepUpdated(free) {
  // Pe localhost fișierele se schimbă la fiecare salvare; pentru probe locale se folosește 127.0.0.1.
  if (!navigator.serviceWorker || location.hostname === "localhost") return { apply() {}, check() {} };
  const controlled = Boolean(navigator.serviceWorker.controller);
  const apply = () => {
    if (!free()) return;
    if (replaced) setTimeout(() => { if (free()) location.reload(); }, 300); // „am ieșit din cameră” apucă să plece
    else if (controlled) registration?.waiting?.postMessage("update");
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => { replaced = controlled; apply(); });
  navigator.serviceWorker.register("/sw.js").then((r) => {
    registration = r;
    r.addEventListener("updatefound", () => r.installing?.addEventListener("statechange", apply));
    apply();
  }).catch((e) => console.error("Aplicația nu se poate instala:", e));
  const check = () => { registration?.update().catch(() => { /* fără internet: data viitoare */ }); apply(); };
  // O aplicație lăsată deschisă zile întregi caută versiuni noi când revine pe ecran.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  return { apply, check };
}
