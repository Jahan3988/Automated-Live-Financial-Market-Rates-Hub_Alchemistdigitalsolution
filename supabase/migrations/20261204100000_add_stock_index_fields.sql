begin;

alter table public.latest_rates
    add column previous_close numeric(28, 10),
    add column market_status text,
    add constraint latest_rates_previous_close_check
        check (previous_close is null or previous_close >= 0),
    add constraint latest_rates_market_status_check
        check (
            market_status is null
            or market_status in (
                'open',
                'closed',
                'pre_open',
                'post_close',
                'halted',
                'unknown',
                'unavailable'
            )
        );

alter table public.rate_history
    add column previous_close numeric(28, 10),
    add column market_status text,
    add column change_value numeric(28, 10),
    add column change_percent numeric(14, 8),
    add constraint rate_history_previous_close_check
        check (previous_close is null or previous_close >= 0),
    add constraint rate_history_change_value_check
        check (change_value is null or change_value <> 'NaN'::numeric),
    add constraint rate_history_change_percent_check
        check (change_percent is null or change_percent <> 'NaN'::numeric),
    add constraint rate_history_market_status_check
        check (
            market_status is null
            or market_status in (
                'open',
                'closed',
                'pre_open',
                'post_close',
                'halted',
                'unknown',
                'unavailable'
            )
        );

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
            change_percent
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
            new.change_percent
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
       or new.change_percent is distinct from old.change_percent then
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
            change_percent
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
            new.change_percent
        );
    end if;
    return new;
end;
$$;

comment on column public.latest_rates.previous_close is
    'Provider-reported previous closing value for a stock index, in index points.';
comment on column public.latest_rates.market_status is
    'Provider-reported normalized market state for a stock index.';
comment on column public.rate_history.previous_close is
    'Previous closing value captured with the stock index snapshot.';
comment on column public.rate_history.market_status is
    'Normalized market state captured with the stock index snapshot.';
comment on column public.rate_history.change_value is
    'Daily point change captured with the stock index snapshot.';
comment on column public.rate_history.change_percent is
    'Daily percentage change captured with the stock index snapshot.';

commit;
