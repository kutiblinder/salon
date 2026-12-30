-- Logo salona: slika iz media istog salona. Bez logoa sajt prikazuje naziv.
ALTER TABLE media ADD CONSTRAINT media_id_organization_id_key UNIQUE (id, organization_id);

ALTER TABLE organizations ADD COLUMN logo_media_id bigint;
ALTER TABLE organizations
  ADD CONSTRAINT organizations_logo_media_fkey
  FOREIGN KEY (logo_media_id, id) REFERENCES media (id, organization_id) ON DELETE SET NULL (logo_media_id);
