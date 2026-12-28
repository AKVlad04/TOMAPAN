-- Răspunsurile din dicționar semnalate de jucători, pentru viitorul panou de administrare. Nu influențează nicio partidă.
-- Cheia ține o singură raportare de la un jucător pentru aceeași formă scrisă a aceluiași răspuns.
CREATE TABLE answer_reports (
  cat TEXT NOT NULL,
  key TEXT NOT NULL, -- id-ul entității din dicționar
  written TEXT NOT NULL, -- forma scrisă, normalizată: spune care alias e în discuție
  reporter TEXT NOT NULL, -- users.id sau, la invitați, „guest:” + SHA-256 al tokenului de pe telefon
  reason TEXT NOT NULL, -- cheile din REASONS, public/shared/rules.js
  note TEXT, -- explicația jucătorului, doar la motivul „other”: text liber, de afișat mereu escapat
  letter TEXT NOT NULL,
  value TEXT NOT NULL, -- exact cum a fost scris
  name TEXT NOT NULL, -- denumirea din dicționar la data raportării
  created_at INTEGER NOT NULL,
  PRIMARY KEY (cat, key, written, reporter)
) WITHOUT ROWID;
