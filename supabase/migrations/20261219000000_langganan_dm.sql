-- DMs are open again: accounts that granted the messages permission while DMs were locked were subscribed to comments
-- only. Clearing the mark makes the app subscribe them once more, now with DMs, the next time their owner opens it.
update public.instagram_connections
set webhooks_subscribed_at = null, webhooks_attempted_at = null
where 'instagram_business_manage_messages' = any (scopes);
