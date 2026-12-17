-- Apply only after the checkout explains that the merchandise is prepaid and
-- the customer pays the carrier separately upon delivery. No freight is added
-- to the merchandise subtotal or the transfer receipt.
update ap_shipping_private.settings
set national_enabled=true
where singleton;
