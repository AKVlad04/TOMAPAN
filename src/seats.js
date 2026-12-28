// Locurile dintr-o cameră, folosite și de cameră, și de motoarele jocurilor.
export const active = (room) => room.players.filter((p) => !p.left);
export const online = (room) => active(room).filter((p) => p.offlineSince == null);
export const byId = (room, id) => active(room).find((p) => p.id === id);
