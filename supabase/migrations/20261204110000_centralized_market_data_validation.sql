begin;

alter table public.latest_rates
    add column data_status text not null default 'stale',
    add column fallback_used boolean not null default false;

update public.latest_rates
set data_status = case
        when is_stale then 'stale'
        when is_estimate then 'estimated'
        else 'live'
    end,
    fallback_used = source_status = 'secondary';

alter table public.latest_rates
    add constraint latest_rates_data_status_check
        check (data_status in ('live', 'stale', 'estimated', 'unavailable')),
    add constraint latest_rates_data_stale_consistency_check
        check (
            (is_stale and data_status in ('stale', 'unavailable'))
            or (not is_stale and data_status in ('live', 'estimated'))
        );

alter table public.rate_history
    add column unit text,
    add column data_status text not null default 'live',
    add column fallback_used boolean not null default false;

update public.rate_history as history
set unit = rate.unit,
    data_status = case
        when history.is_estimate then 'estimated'
        else 'live'
    end,
    fallback_used = history.source_status = 'secondary'
from public.latest_rates as rate
where rate.id = history.rate_id;

alter table public.rate_history
    alter column unit set not null,
    add constraint rate_history_data_status_check
        check (data_status in ('live', 'stale', 'estimated', 'unavailable'));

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
            source_status,
            previous_close,
            market_status,
            change_value,
            change_percent,
            unit,
            data_status,
            fallback_used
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
            new.source_status,
            new.previous_close,
            new.market_status,
            new.change_value,
            new.change_percent,
            new.unit,
            new.data_status,
            new.fallback_used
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
       or new.source_status is distinct from old.source_status
       or new.previous_close is distinct from old.previous_close
       or new.market_status is distinct from old.market_status
       or new.change_value is distinct from old.change_value
       or new.change_percent is distinct from old.change_percent
       or new.unit is distinct from old.unit
       or new.fallback_used is distinct from old.fallback_used
       or (
            new.data_status is distinct from old.data_status
            and new.data_status in ('live', 'estimated')
       ) then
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
            source_status,
            previous_close,
            market_status,
            change_value,
            change_percent,
            unit,
            data_status,
            fallback_used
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
            new.source_status,
            new.previous_close,
            new.market_status,
            new.change_value,
            new.change_percent,
            new.unit,
            new.data_status,
            new.fallback_used
        );
    end if;
    return new;
end;
$$;

drop function public.get_rate_baselines(text, timestamptz, timestamptz);

create function public.get_rate_baselines(
    p_category text,
    p_before timestamptz,
    p_since timestamptz
)
returns table (
    symbol text,
    market_scope text,
    price numeric,
    recorded_at timestamptz,
    currency text,
    unit text
)
language sql
stable
set search_path = pg_catalog
as $$
    select distinct on (history.rate_id)
        rate.symbol,
        rate.market_scope,
        history.price,
        history.recorded_at,
        history.currency,
        history.unit
    from public.rate_history as history
    join public.latest_rates as rate
      on rate.id = history.rate_id
    where rate.category = p_category
      and history.price > 0
      and history.currency is not null
      and history.unit is not null
      and history.data_status in ('live', 'estimated')
      and history.recorded_at >= p_since
      and history.recorded_at <= p_before
    order by
        history.rate_id,
        abs(
            extract(
                epoch from history.recorded_at
                    - (p_since + ((p_before - p_since) / 2.0))
            )
        ),
        history.recorded_at desc;
$$;

revoke all on function public.get_rate_baselines(text, timestamptz, timestamptz)
    from public, anon, authenticated;
grant execute on function public.get_rate_baselines(text, timestamptz, timestamptz)
    to service_role;

comment on column public.latest_rates.data_status is
    'Validated state of the current quote: live, stale, estimated, or unavailable.';
comment on column public.latest_rates.fallback_used is
    'True when the selected quote came from a secondary fallback provider.';
comment on column public.rate_history.data_status is
    'Validated data state captured with the historical quote snapshot.';
comment on column public.rate_history.fallback_used is
    'Whether the historical quote came from a secondary fallback provider.';
comment on function public.get_rate_baselines(text, timestamptz, timestamptz) is
    'Returns the valid historical snapshot closest to the center of the requested time window.';

commit;
