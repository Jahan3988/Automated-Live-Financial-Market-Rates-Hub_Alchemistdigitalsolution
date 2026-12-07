begin;

alter table public.latest_rates
    add column price numeric(28, 10),
    add column currency text,
    add column source_url text,
    add column source_timestamp timestamptz,
    add column fetched_at timestamptz,
    add column is_stale boolean not null default true;

alter table public.latest_rates
    add constraint latest_rates_price_check
        check (price is null or price >= 0),
    add constraint latest_rates_currency_check
        check (currency is null or currency ~ '^[A-Z]{3}$'),
    add constraint latest_rates_provenance_check
        check (
            price is null
            or (
                currency is not null
                and source_timestamp is not null
                and fetched_at is not null
                and source_timestamp <= fetched_at + interval '5 minutes'
            )
        );

alter table public.latest_rates
    drop constraint latest_rates_has_price_check,
    add constraint latest_rates_has_price_check
        check (
            price is not null
            or price_usd is not null
            or price_pkr is not null
            or buy_price is not null
            or sell_price is not null
        );

create index latest_rates_fresh_scope_updated_idx
    on public.latest_rates (category, market_scope, updated_at desc)
    where is_stale = false;

alter table public.rate_history
    add column price numeric(28, 10),
    add column currency text,
    add column source_url text,
    add column source_timestamp timestamptz,
    add column fetched_at timestamptz,
    add column buy_price numeric(28, 10),
    add column sell_price numeric(28, 10),
    add constraint rate_history_price_check
        check (price is null or price >= 0),
    add constraint rate_history_buy_price_check
        check (buy_price is null or buy_price >= 0),
    add constraint rate_history_sell_price_check
        check (sell_price is null or sell_price >= 0),
    add constraint rate_history_currency_check
        check (currency is null or currency ~ '^[A-Z]{3}$'),
    add constraint rate_history_provenance_check
        check (
            price is null
            or (
                currency is not null
                and source_timestamp is not null
                and fetched_at is not null
                and source_timestamp <= fetched_at + interval '5 minutes'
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
            sell_price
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
            new.sell_price
        );
    elsif new.price_usd is distinct from old.price_usd
       or new.price_pkr is distinct from old.price_pkr
       or new.price is distinct from old.price
       or new.currency is distinct from old.currency
       or new.buy_price is distinct from old.buy_price
       or new.sell_price is distinct from old.sell_price
       or new.source_timestamp is distinct from old.source_timestamp then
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
            sell_price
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
            new.sell_price
        );
    end if;
    return new;
end;
$$;

comment on column public.latest_rates.price is
    'Unconverted quote amount in currency, suitable for rates whose source currency is not USD or PKR.';
comment on column public.latest_rates.currency is
    'ISO 4217 currency code for price; null only for records created before provenance migration.';
comment on column public.latest_rates.source_timestamp is
    'Timestamp supplied by the upstream source; never inferred from fetched_at.';
comment on column public.latest_rates.fetched_at is
    'UTC instant when this application fetched the source response.';
comment on column public.latest_rates.source_url is
    'Sanitized public source URL used for attribution.';
comment on column public.latest_rates.is_stale is
    'True unless the latest quote was validated as fresh by the ETL process.';
comment on table public.rate_history is
    'Quote snapshots, including source timestamp changes, with native and normalized prices plus provenance.';

commit;
