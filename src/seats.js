// Locurile dintr-o cameră, folosite și de cameră, și de motoarele jocurilor.
/** Toți cei din cameră, cu tot cu spectatorii unui turneu Party. */
export const present = (room) => room.players.filter((p) => !p.left);
export const seatOf = (room, id) => present(room).find((p) => p.id === id);
export const here = (room) => present(room).filter((p) => p.offlineSince == null);
// Motoarele văd doar jucătorii: cine a intrat într-un turneu început e spectator (`watching`).
export const active = (room) => present(room).filter((p) => !p.watching);
export const online = (room) => active(room).filter((p) => p.offlineSince == null);
export const byId = (room, id) => active(room).find((p) => p.id === id);
