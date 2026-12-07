begin;

create table public.market_sync_locks (
    lock_key text primary key
        check (lock_key in ('gold', 'silver', 'currency', 'petroleum', 'crypto', 'stock')),
    owner_token uuid not null,
    expires_at timestamptz not null
);

alter table public.market_sync_locks enable row level security;
revoke all on table public.market_sync_locks from public, anon, authenticated;
grant select, insert, update, delete on table public.market_sync_locks to service_role;

create function public.try_acquire_market_sync_lock(
    p_lock_key text,
    p_owner_token uuid,
    p_ttl_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    acquired boolean;
begin
    if p_ttl_seconds < 30 or p_ttl_seconds > 600 then
        raise exception 'p_ttl_seconds must be between 30 and 600';
    end if;

    insert into public.market_sync_locks (lock_key, owner_token, expires_at)
    values (
        p_lock_key,
        p_owner_token,
        clock_timestamp() + make_interval(secs => p_ttl_seconds)
    )
    on conflict (lock_key) do update
        set owner_token = excluded.owner_token,
            expires_at = excluded.expires_at
        where public.market_sync_locks.expires_at <= clock_timestamp()
    returning true into acquired;

    return coalesce(acquired, false);
end;
$$;

create function public.release_market_sync_lock(
    p_lock_key text,
    p_owner_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    deleted_count integer;
begin
    delete from public.market_sync_locks
    where lock_key = p_lock_key
      and owner_token = p_owner_token;
    get diagnostics deleted_count = row_count;
    return deleted_count = 1;
end;
$$;

revoke all on function public.try_acquire_market_sync_lock(text, uuid, integer)
    from public, anon, authenticated;
revoke all on function public.release_market_sync_lock(text, uuid)
    from public, anon, authenticated;
grant execute on function public.try_acquire_market_sync_lock(text, uuid, integer)
    to service_role;
grant execute on function public.release_market_sync_lock(text, uuid)
    to service_role;

comment on table public.market_sync_locks is
    'Short-lived per-category leases that prevent overlapping market-data jobs.';
comment on function public.try_acquire_market_sync_lock(text, uuid, integer) is
    'Atomically acquires a category lease or reclaims it after its expiry.';
comment on function public.release_market_sync_lock(text, uuid) is
    'Releases a category lease only when the caller still owns it.';

commit;
