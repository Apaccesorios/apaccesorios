# Signed uploads for the private catalog import

Apply `supabase/sql/ap-catalog-drafts.sql` and then
`supabase/sql/ap-catalog-import-sign.sql`. Stage and verify draft metadata first,
including exact private image paths. Deploy only this temporary edge function
with `verify_jwt=false`: its own random operator token and service-role-only
SQL manifest check are the authorization. It accepts no CORS option and
cannot read bytes, publish products or sign for any other bucket.

Generate a random operator token locally with `secrets.token_hex(32)` and
its `hashlib.sha256(token.encode()).hexdigest()`. Never print/store the raw
token in migrations, the repository or conversation. Only the 64 hex SHA-256
digest enters SQL (the source prefix must match the staged batch keys):

```sql
insert into ap_catalog_private.ingest_keys(digest,source_prefix,expires_at)
values (decode('<64-hex SHA256 digest>','hex'),'<staged source_key prefix>',
        clock_timestamp()+interval '90 minutes');
```

POST `{"paths":["draft-<uuid>-01.jpg", "..."]}` (up to 16 exact names) with
`Content-Type: application/json` and `X-AP-Import-Token: <raw token>`.
Use the returned `signed_url` for PUT with the original binary body and its
actual image MIME type; never print or persist signed URLs to public logs.
`exists` means the exact private path already has an object. Independently
verify storage metadata against the manifest, including byte size.

Immediately revoke the digest when finished. This stops new signed URLs;
URLs already issued by Supabase are restricted to the named object, cannot
overwrite it, and expire after two hours.

```sql
delete from ap_catalog_private.ingest_keys
where digest=decode('<64-hex SHA256 digest>','hex');
```
