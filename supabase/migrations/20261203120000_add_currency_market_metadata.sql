begin;

alter table public.latest_rates
    add column source_status text not null default 'unknown',
    add constraint latest_rates_source_status_check
        check (source_status in ('primary', 'secondary', 'reference', 'unknown'));

alter table public.rate_history
    add column source_status text not null default 'unknown',
    add constraint rate_history_source_status_check
        check (source_status in ('primary', 'secondary', 'reference', 'unknown'));

create or replace function public.capture_rate_history()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    if tg_op = 'INSERT' then
        insert into public.rate_history (
            rate_id,
            price_usd,
            price_pkr,
            recorded_at,
            price,
            currency,
            source_url,
            source_timestamp,
            fetched_at,
            buy_price,
            sell_price,
            conversion_source_url,
            conversion_source_timestamp,
            is_estimate,
            source_status
        )
        values (
            new.id,
            new.price_usd,
            new.price_pkr,
            new.updated_at,
            new.price,
            new.currency,
            new.source_url,
            new.source_timestamp,
            new.fetched_at,
            new.buy_price,
            new.sell_price,
            new.conversion_source_url,
            new.conversion_source_timestamp,
            new.is_estimate,
            new.source_status
        );
    elsif new.price_usd is distinct from old.price_usd
       or new.price_pkr is distinct from old.price_pkr
       or new.price is distinct from old.price
       or new.currency is distinct from old.currency
       or new.buy_price is distinct from old.buy_price
       or new.sell_price is distinct from old.sell_price
       or new.source_timestamp is distinct from old.source_timestamp
       or new.conversion_source_timestamp is distinct from old.conversion_source_timestamp
       or new.is_estimate is distinct from old.is_estimate
       or new.source_status is distinct from old.source_status then
        insert into public.rate_history (
            rate_id,
            price_usd,
            price_pkr,
            recorded_at,
            price,
            currency,
            source_url,
            source_timestamp,
            fetched_at,
            buy_price,
            sell_price,
            conversion_source_url,
            conversion_source_timestamp,
            is_estimate,
            source_status
        )
        values (
            new.id,
            new.price_usd,
            new.price_pkr,
            new.updated_at,
            new.price,
            new.currency,
            new.source_url,
            new.source_timestamp,
            new.fetched_at,
            new.buy_price,
            new.sell_price,
            new.conversion_source_url,
            new.conversion_source_timestamp,
            new.is_estimate,
            new.source_status
        );
    end if;
    return new;
end;
$$;

create or replace function public.get_rate_baselines(
    p_category text,
    p_before timestamptz,
    p_since timestamptz
)
returns table (
    symbol text,
    market_scope text,
    price numeric,
    recorded_at timestamptz
)
language sql
stable
set search_path = pg_catalog
as $$
    select distinct on (history.rate_id)
        rate.symbol,
        rate.market_scope,
        history.price,
        history.recorded_at
    from public.rate_history as history
    join public.latest_rates as rate
      on rate.id = history.rate_id
    where rate.category = p_category
      and history.price is not null
      and history.recorded_at >= p_since
      and history.recorded_at <= p_before
    order by history.rate_id, history.recorded_at desc;
$$;

revoke all on function public.get_rate_baselines(text, timestamptz, timestamptz)
    from public, anon, authenticated;
grant execute on function public.get_rate_baselines(text, timestamptz, timestamptz)
    to service_role;

comment on column public.latest_rates.source_status is
    'Selected source tier: primary, secondary, reference-only, or unknown.';
comment on column public.rate_history.source_status is
    'Selected source tier at the time of this quote snapshot.';
comment on function public.get_rate_baselines(text, timestamptz, timestamptz) is
    'Returns the latest historical price per rate in a requested time window for trusted ETL 24-hour change calculation.';

commit;
