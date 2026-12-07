begin;

alter table public.latest_rates
    add column country_code text,
    add column city text,
    add column is_calculated boolean not null default false,
    add column effective_at timestamptz,
    add constraint latest_rates_change_value_check
        check (change_value is null or change_value <> 'NaN'::numeric),
    add constraint latest_rates_change_percent_check
        check (change_percent is null or change_percent <> 'NaN'::numeric),
    add constraint latest_rates_country_code_check
        check (country_code is null or country_code ~ '^[A-Z]{2}$'),
    add constraint latest_rates_city_check
        check (city is null or btrim(city) <> '');

alter table public.rate_history
    add column country_code text,
    add column city text,
    add column is_calculated boolean not null default false,
    add column effective_at timestamptz,
    add constraint rate_history_country_code_check
        check (country_code is null or country_code ~ '^[A-Z]{2}$'),
    add constraint rate_history_city_check
        check (city is null or btrim(city) <> '');

update public.latest_rates
set is_calculated = is_estimate;

update public.rate_history
set is_calculated = is_estimate;

create index latest_rates_effective_scope_idx
    on public.latest_rates (category, market_scope, effective_at desc)
    where effective_at is not null;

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
            fallback_used,
            country_code,
            city,
            is_calculated,
            effective_at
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
            new.fallback_used,
            new.country_code,
            new.city,
            new.is_calculated,
            new.effective_at
        );
    elsif new.price_usd is distinct from old.price_usd
       or new.price_pkr is distinct from old.price_pkr
       or new.price is distinct from old.price
       or new.currency is distinct from old.currency
       or new.source_name is distinct from old.source_name
       or new.source_url is distinct from old.source_url
       or new.conversion_source_url is distinct from old.conversion_source_url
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
       or new.country_code is distinct from old.country_code
       or new.city is distinct from old.city
       or new.is_calculated is distinct from old.is_calculated
       or new.effective_at is distinct from old.effective_at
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
            fallback_used,
            country_code,
            city,
            is_calculated,
            effective_at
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
            new.fallback_used,
            new.country_code,
            new.city,
            new.is_calculated,
            new.effective_at
        );
    end if;
    return new;
end;
$$;

alter table public.latest_rates enable row level security;
alter table public.rate_history enable row level security;
alter table public.scraper_logs enable row level security;

revoke all on table public.latest_rates, public.rate_history
    from public, anon, authenticated;
grant select on table public.latest_rates, public.rate_history
    to anon, authenticated;

drop policy if exists "Scraper health is readable"
    on public.scraper_logs;
revoke all on table public.scraper_logs
    from public, anon, authenticated;
revoke select (job_name, status, records_updated, execution_ms, ran_at)
    on table public.scraper_logs
    from public, anon, authenticated;
grant all on table public.scraper_logs to service_role;
grant usage, select on sequence public.scraper_logs_id_seq to service_role;

comment on column public.latest_rates.country_code is
    'Optional uppercase ISO 3166-1 alpha-2 country code for the quote market.';
comment on column public.latest_rates.city is
    'Optional city or locality associated with the quote market.';
comment on column public.latest_rates.is_calculated is
    'True when the stored quote value is calculated rather than directly observed.';
comment on column public.latest_rates.effective_at is
    'Time when the quoted value becomes effective, if supplied by its source.';
comment on column public.rate_history.country_code is
    'Country code captured with the historical quote snapshot.';
comment on column public.rate_history.city is
    'City or locality captured with the historical quote snapshot.';
comment on column public.rate_history.is_calculated is
    'Whether the historical quote value was calculated rather than directly observed.';
comment on column public.rate_history.effective_at is
    'Effective time captured with the historical quote snapshot.';
comment on table public.scraper_logs is
    'Synchronization job outcomes. Direct table access is restricted to the service role.';

commit;
