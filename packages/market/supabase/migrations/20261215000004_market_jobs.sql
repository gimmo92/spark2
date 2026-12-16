-- Scheduling (Supabase only: pg_cron, pgmq, pg_net, Vault). Times in UTC (Rome = UTC+1, +2 in summer).
-- Before running it, create two Vault secrets (SQL editor):
--   select vault.create_secret('https://<project-ref>.supabase.co', 'market_project_url');
--   select vault.create_secret('<same value as the MARKET_INTERNAL_SECRET of the functions>', 'market_internal_secret');
--   select vault.create_secret('<random string, 32+ chars>', 'market_salt');

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists pgmq;

select pgmq.create('market_normalize') where not exists (select 1 from pgmq.list_queues() where queue_name = 'market_normalize');
select pgmq.create('market_collect') where not exists (select 1 from pgmq.list_queues() where queue_name = 'market_collect');

-- Queue access for the functions (the Data API never exposes `market` nor `pgmq`).
create or replace function market.queue_read(q text, vt int, qty int) returns table (msg_id bigint, read_ct int, message jsonb)
language sql as $$ select msg_id, read_ct, message from pgmq.read(q, vt, qty) $$;
create or replace function market.queue_delete(q text, ids bigint[]) returns void
language sql as $$ select pgmq.delete(q, ids) $$;
create or replace function market.queue_size(q text) returns bigint
language sql as $$ select queue_length from pgmq.metrics(q) $$;

-- Calls an Edge Function with the internal secret (asynchronous: pg_net).
create or replace function market.invoke(fn text, body jsonb default '{}') returns bigint language plpgsql security definer as $$
declare url text; secret text;
begin
  select decrypted_secret into url from vault.decrypted_secrets where name = 'market_project_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'market_internal_secret';
  if url is null or secret is null then raise exception 'market vault secrets missing'; end if;
  return net.http_post(
    url := url || '/functions/v1/' || fn,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-market-secret', secret),
    body := body,
    timeout_milliseconds := 10000);
end $$;
revoke all on function market.invoke(text, jsonb) from public;

-- collection: the plan at 01:00, then the worker empties the queue every 5 minutes during the night
select cron.schedule('market-collect-plan',   '0 1 * * *',     $$ select market.invoke('market-collect', '{"mode": "plan"}') $$);
select cron.schedule('market-collect-work',   '*/5 1-4 * * *', $$ select market.invoke('market-collect', '{"mode": "work"}') $$);
-- normalisation: submit / collect Claude batches every 15 minutes
select cron.schedule('market-normalize',      '*/15 * * * *',  $$ select market.invoke('market-normalize', '{}') $$);
-- after collection: companies, customer data, benchmarks + cache
select cron.schedule('market-enrich',         '0 4 * * *',     $$ select market.invoke('market-enrich', '{}') $$);
select cron.schedule('market-internal',       '30 4 * * *',    $$ select market.invoke('market-internal', '{}') $$);
select cron.schedule('market-benchmarks',     '0 5 * * *',     $$ select market.nightly() $$);
-- e-mails: failed / empty runs every morning, summary on Monday
select cron.schedule('market-notify-check',   '30 5 * * *',    $$ select market.invoke('market-notify', '{"mode": "check"}') $$);
select cron.schedule('market-notify-weekly',  '0 6 * * 1',     $$ select market.invoke('market-notify', '{"mode": "weekly"}') $$);
-- Sunday night: proposed roles and suggested priorities
select cron.schedule('market-priorities',     '0 21 * * 0',    $$ select market.propose_roles() $$);
