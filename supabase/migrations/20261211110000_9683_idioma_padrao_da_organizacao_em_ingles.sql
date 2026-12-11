-- manifest: organizations.locale passa a nascer 'en' (o fork é English-only). Só o DEFAULT muda: nenhuma linha existente é tocada.
-- New organizations start in English. Existing rows keep their stored language; an admin changes it in
-- Settings › Organization › Language (it drives notices, emails and the AI engine's fixed prompt prose).
alter table public.organizations alter column locale set default 'en';
