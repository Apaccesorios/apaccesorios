-- Release step after the client and admin interface is live.
-- Does not touch original notification toggles or enqueue messages.
update ap_push_private.settings
set credit_payments_enabled=true
where singleton and enrollment_enabled and dispatch_url is not null;
