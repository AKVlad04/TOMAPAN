-- M10: la Telepatie jucătorii pot uni prin vot un răspuns necunoscut cu unul din dicționar; propunerea ține minte al cui alias ar fi.
ALTER TABLE proposals ADD COLUMN alias_of TEXT;
ALTER TABLE proposals ADD COLUMN alias_name TEXT;
