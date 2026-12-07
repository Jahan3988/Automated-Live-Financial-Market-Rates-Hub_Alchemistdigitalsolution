begin;

alter table public.latest_rates
    add column conversion_source_url text,
    add column conversion_source_timestamp timestamptz,
    add column is_estimate boolean not null default false,
    add constraint latest_rates_estimate_check
        check (
            not is_estimate
            or (
                category in ('gold', 'silver')
                and market_scope = 'international'
                and currency = 'PKR'
                and price is not null
                and source_url is not null
                and source_timestamp is not null
                and fetched_at is not null
                and conversion_source_url is not null
                and conversion_source_timestamp is not null
            )
        ),
    add constraint latest_rates_conversion_timestamp_check
        check (
            conversion_source_timestamp is null
            or (
                fetched_at is not null
                and conversion_source_timestamp <= fetched_at + interval '5 minutes'
            )
        );

alter table public.rate_history
    add column conversion_source_url text,
    add column conversion_source_timestamp timestamptz,
    add column is_estimate boolean not null default false,
    add constraint rate_history_estimate_check
        check (
            not is_estimate
            or (
                currency = 'PKR'
                and price is not null
                and source_url is not null
                and source_timestamp is not null
                and fetched_at is not null
                and conversion_source_url is not null
                and conversion_source_timestamp is not null
            )
        ),
    add constraint rate_history_conversion_timestamp_check
        check (
            conversion_source_timestamp is null
            or (
                fetched_at is not null
                and conversion_source_timestamp <= fetched_at + interval '5 minutes'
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
            is_estimate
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
            new.is_estimate
        );
    elsif new.price_usd is distinct from old.price_usd
       or new.price_pkr is distinct from old.price_pkr
       or new.price is distinct from old.price
       or new.currency is distinct from old.currency
       or new.buy_price is distinct from old.buy_price
       or new.sell_price is distinct from old.sell_price
       or new.source_timestamp is distinct from old.source_timestamp
       or new.conversion_source_timestamp is distinct from old.conversion_source_timestamp
       or new.is_estimate is distinct from old.is_estimate then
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
            is_estimate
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
            new.is_estimate
        );
    end if;
    return new;
end;
$$;

comment on column public.latest_rates.is_estimate is
    'True for calculated international-to-PKR estimates; these are never local Sarafa quotations.';
comment on column public.latest_rates.conversion_source_url is
    'Attribution URL for the FX source used to calculate an estimate.';
comment on column public.latest_rates.conversion_source_timestamp is
    'Source timestamp for the FX input used to calculate an estimate.';

commit;
