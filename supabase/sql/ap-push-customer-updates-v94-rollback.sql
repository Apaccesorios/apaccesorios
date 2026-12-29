-- Disable future buyerupdate events and block dispatch of queued new keys.
-- Keep claim/nudge guards, helpers and old shipped compatibility intact.
begin;
update ap_push_private.settings set customer_updates_enabled=false where singleton;
commit;
