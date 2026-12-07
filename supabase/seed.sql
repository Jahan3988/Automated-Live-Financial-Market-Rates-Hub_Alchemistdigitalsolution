begin;

set local time zone 'UTC';

create temporary table seed_rate_inputs (
    category text not null,
    market_scope text not null,
    symbol text not null,
    name text not null,
    purity_karat numeric(4, 2),
    unit text not null,
    price numeric(28, 10) not null,
    currency text not null,
    price_usd numeric(28, 10),
    price_pkr numeric(28, 10),
    buy_price numeric(28, 10),
    sell_price numeric(28, 10),
    country_code text,
    city text,
    market_status text,
    daily_change_fraction numeric not null,
    daily_trend numeric not null,
    daily_volatility numeric not null,
    primary key (category, market_scope, symbol)
) on commit drop;

insert into seed_rate_inputs (
    category,
    market_scope,
    symbol,
    name,
    purity_karat,
    unit,
    price,
    currency,
    price_usd,
    price_pkr,
    buy_price,
    sell_price,
    country_code,
    city,
    market_status,
    daily_change_fraction,
    daily_trend,
    daily_volatility
)
values
    ('gold', 'international', 'XAU/USD/TROY_OUNCE', 'XAU/USD sample spot per troy ounce (not live)', null, 'USD_per_troy_ounce', 3300, 'USD', 3300, null, null, null, null, null, null, 0.0020, 0.0005, 0.0080),
    ('gold', 'international', 'XAU/USD/GRAM', 'XAU/USD sample spot per gram (not live)', null, 'USD_per_gram', 3300::numeric / 31.1034768, 'USD', 3300::numeric / 31.1034768, null, null, null, null, null, null, 0.0020, 0.0005, 0.0080),

    ('gold', 'sarafa', 'XAU-PKR-24K-TOLA', '24K gold sample per tola (Karachi; not live)', 24, 'PKR_per_tola', 3300::numeric / 31.1034768 * 11.664 * 280, 'PKR', 3300::numeric / 31.1034768 * 11.664, 3300::numeric / 31.1034768 * 11.664 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),
    ('gold', 'sarafa', 'XAU-PKR-24K-10G', '24K gold sample per 10 grams (Karachi; not live)', 24, 'PKR_per_10_grams', 3300::numeric / 31.1034768 * 10 * 280, 'PKR', 3300::numeric / 31.1034768 * 10, 3300::numeric / 31.1034768 * 10 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),
    ('gold', 'sarafa', 'XAU-PKR-22K-TOLA', '22K gold sample per tola (Karachi; not live)', 22, 'PKR_per_tola', 3300::numeric / 31.1034768 * 11.664 * 22 / 24 * 280, 'PKR', 3300::numeric / 31.1034768 * 11.664 * 22 / 24, 3300::numeric / 31.1034768 * 11.664 * 22 / 24 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),
    ('gold', 'sarafa', 'XAU-PKR-22K-10G', '22K gold sample per 10 grams (Karachi; not live)', 22, 'PKR_per_10_grams', 3300::numeric / 31.1034768 * 10 * 22 / 24 * 280, 'PKR', 3300::numeric / 31.1034768 * 10 * 22 / 24, 3300::numeric / 31.1034768 * 10 * 22 / 24 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),
    ('gold', 'sarafa', 'XAU-PKR-21K-TOLA', '21K gold sample per tola (Karachi; not live)', 21, 'PKR_per_tola', 3300::numeric / 31.1034768 * 11.664 * 21 / 24 * 280, 'PKR', 3300::numeric / 31.1034768 * 11.664 * 21 / 24, 3300::numeric / 31.1034768 * 11.664 * 21 / 24 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),
    ('gold', 'sarafa', 'XAU-PKR-21K-10G', '21K gold sample per 10 grams (Karachi; not live)', 21, 'PKR_per_10_grams', 3300::numeric / 31.1034768 * 10 * 21 / 24 * 280, 'PKR', 3300::numeric / 31.1034768 * 10 * 21 / 24, 3300::numeric / 31.1034768 * 10 * 21 / 24 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),
    ('gold', 'sarafa', 'XAU-PKR-18K-TOLA', '18K gold sample per tola (Karachi; not live)', 18, 'PKR_per_tola', 3300::numeric / 31.1034768 * 11.664 * 18 / 24 * 280, 'PKR', 3300::numeric / 31.1034768 * 11.664 * 18 / 24, 3300::numeric / 31.1034768 * 11.664 * 18 / 24 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),
    ('gold', 'sarafa', 'XAU-PKR-18K-10G', '18K gold sample per 10 grams (Karachi; not live)', 18, 'PKR_per_10_grams', 3300::numeric / 31.1034768 * 10 * 18 / 24 * 280, 'PKR', 3300::numeric / 31.1034768 * 10 * 18 / 24, 3300::numeric / 31.1034768 * 10 * 18 / 24 * 280, null, null, 'PK', 'Karachi', null, 0.0018, 0.0005, 0.0080),

    ('silver', 'international', 'XAG/USD/TROY_OUNCE', 'XAG/USD sample spot per troy ounce (not live)', null, 'USD_per_troy_ounce', 35, 'USD', 35, null, null, null, null, null, null, 0.0015, 0.0003, 0.0150),
    ('silver', 'international', 'XAG/USD/GRAM', 'XAG/USD sample spot per gram (not live)', null, 'USD_per_gram', 35::numeric / 31.1034768, 'USD', 35::numeric / 31.1034768, null, null, null, null, null, null, 0.0015, 0.0003, 0.0150),
    ('silver', 'sarafa', 'XAG-PKR-TOLA', 'Silver sample per tola (Karachi; not live)', null, 'PKR_per_tola', 35::numeric / 31.1034768 * 11.664 * 280, 'PKR', 35::numeric / 31.1034768 * 11.664, 35::numeric / 31.1034768 * 11.664 * 280, null, null, 'PK', 'Karachi', null, 0.0015, 0.0003, 0.0150),
    ('silver', 'sarafa', 'XAG-PKR-10G', 'Silver sample per 10 grams (Karachi; not live)', null, 'PKR_per_10_grams', 35::numeric / 31.1034768 * 10 * 280, 'PKR', 35::numeric / 31.1034768 * 10, 35::numeric / 31.1034768 * 10 * 280, null, null, 'PK', 'Karachi', null, 0.0015, 0.0003, 0.0150),

    ('currency', 'pakistan_interbank', 'USD/PKR', 'US Dollar / PKR interbank sample (not live)', null, 'PKR_per_USD', (279.80 + 280.20) / 2, 'PKR', null, (279.80 + 280.20) / 2, 279.80, 280.20, 'PK', null, null, 0.0004, 0.0001, 0.0010),
    ('currency', 'pakistan_interbank', 'EUR/PKR', 'Euro / PKR interbank sample (not live)', null, 'PKR_per_EUR', (302.10 + 302.70) / 2, 'PKR', null, (302.10 + 302.70) / 2, 302.10, 302.70, 'PK', null, null, 0.0004, 0.0001, 0.0010),
    ('currency', 'pakistan_interbank', 'GBP/PKR', 'British Pound / PKR interbank sample (not live)', null, 'PKR_per_GBP', (355.20 + 356.00) / 2, 'PKR', null, (355.20 + 356.00) / 2, 355.20, 356.00, 'PK', null, null, 0.0004, 0.0001, 0.0010),
    ('currency', 'pakistan_interbank', 'SAR/PKR', 'Saudi Riyal / PKR interbank sample (not live)', null, 'PKR_per_SAR', (74.55 + 74.79) / 2, 'PKR', null, (74.55 + 74.79) / 2, 74.55, 74.79, 'PK', null, null, 0.0004, 0.0001, 0.0010),
    ('currency', 'pakistan_interbank', 'AED/PKR', 'UAE Dirham / PKR interbank sample (not live)', null, 'PKR_per_AED', (76.12 + 76.36) / 2, 'PKR', null, (76.12 + 76.36) / 2, 76.12, 76.36, 'PK', null, null, 0.0004, 0.0001, 0.0010),
    ('currency', 'pakistan_open', 'USD/PKR', 'US Dollar / PKR open-market sample (not live)', null, 'PKR_per_USD', (280.50 + 281.10) / 2, 'PKR', null, (280.50 + 281.10) / 2, 280.50, 281.10, 'PK', null, null, 0.0005, 0.0001, 0.0012),
    ('currency', 'pakistan_open', 'EUR/PKR', 'Euro / PKR open-market sample (not live)', null, 'PKR_per_EUR', (303.00 + 304.00) / 2, 'PKR', null, (303.00 + 304.00) / 2, 303.00, 304.00, 'PK', null, null, 0.0005, 0.0001, 0.0012),
    ('currency', 'pakistan_open', 'GBP/PKR', 'British Pound / PKR open-market sample (not live)', null, 'PKR_per_GBP', (356.00 + 357.60) / 2, 'PKR', null, (356.00 + 357.60) / 2, 356.00, 357.60, 'PK', null, null, 0.0005, 0.0001, 0.0012),
    ('currency', 'pakistan_open', 'SAR/PKR', 'Saudi Riyal / PKR open-market sample (not live)', null, 'PKR_per_SAR', (74.80 + 75.04) / 2, 'PKR', null, (74.80 + 75.04) / 2, 74.80, 75.04, 'PK', null, null, 0.0005, 0.0001, 0.0012),
    ('currency', 'pakistan_open', 'AED/PKR', 'UAE Dirham / PKR open-market sample (not live)', null, 'PKR_per_AED', (76.34 + 76.58) / 2, 'PKR', null, (76.34 + 76.58) / 2, 76.34, 76.58, 'PK', null, null, 0.0005, 0.0001, 0.0012),

    ('petroleum', 'pakistan_national', 'PETROL_SUPER', 'Petrol (Super) sample per liter (not live)', null, 'PKR_per_liter', 266, 'PKR', null, 266, null, null, 'PK', null, null, 0.0002, 0.0000, 0.0008),
    ('petroleum', 'pakistan_national', 'HIGH_SPEED_DIESEL', 'High-Speed Diesel sample per liter (not live)', null, 'PKR_per_liter', 272, 'PKR', null, 272, null, null, 'PK', null, null, 0.0002, 0.0000, 0.0008),
    ('petroleum', 'pakistan_national', 'KEROSENE_OIL', 'Kerosene Oil sample per liter (not live)', null, 'PKR_per_liter', 180, 'PKR', null, 180, null, null, 'PK', null, null, 0.0002, 0.0000, 0.0008),
    ('petroleum', 'pakistan_national', 'LIGHT_DIESEL_OIL', 'Light Diesel Oil sample per liter (not live)', null, 'PKR_per_liter', 166, 'PKR', null, 166, null, null, 'PK', null, null, 0.0002, 0.0000, 0.0008),

    ('crypto', 'international', 'BTC', 'Bitcoin sample USD market (not live)', null, 'USD_per_coin', 95000, 'USD', 95000, 95000 * 280, null, null, null, null, null, 0.0010, 0.0008, 0.0300),
    ('crypto', 'international', 'ETH', 'Ethereum sample USD market (not live)', null, 'USD_per_coin', 3250, 'USD', 3250, 3250 * 280, null, null, null, null, null, 0.0008, 0.0006, 0.0350),
    ('crypto', 'international', 'USDT', 'Tether sample USD market (not live)', null, 'USD_per_coin', 1, 'USD', 1, 280, null, null, null, null, null, 0.0000, 0.0000, 0.0010),

    ('stock', 'pakistan_national', 'KSE-100', 'PSX KSE-100 Index sample (not live)', null, 'index_points', 124500, 'XXX', null, null, null, null, 'PK', null, 'closed', 600::numeric / 123900, 0.0004, 0.0120);

do $$
declare
    sample_source constant text := 'SAMPLE DATA (NOT LIVE)';
    seed_day timestamptz := date_trunc('day', statement_timestamp());
    sample_rate_count integer;
    sample_log_count integer;
begin
    perform pg_advisory_xact_lock(79043122, 1309);

    if (select count(*) from seed_rate_inputs) <> 32 then
        raise exception 'Sample seed definition must contain exactly 32 current-rate inputs.';
    end if;

    if exists (
        select 1
        from seed_rate_inputs as input
        join public.latest_rates as existing
          on existing.category = input.category
         and existing.market_scope = input.market_scope
         and existing.symbol = input.symbol
        where existing.source_name <> sample_source
    ) then
        raise exception
            'Sample seed aborted: one or more sample keys already belong to non-sample market data. No records were changed.';
    end if;

    if exists (
        select 1
        from seed_rate_inputs as input
        join public.latest_rates as existing
          on existing.id = md5(input.category || '|' || input.market_scope || '|' || input.symbol)::uuid
        where existing.source_name <> sample_source
           or existing.category <> input.category
           or existing.market_scope <> input.market_scope
           or existing.symbol <> input.symbol
    ) then
        raise exception
            'Sample seed aborted: a stable sample identifier conflicts with a non-sample rate. No records were changed.';
    end if;

    if exists (
        select 1
        from public.scraper_logs
        where id between -910005 and -910001
          and job_name not in (
              'sample-seed:gold-collection',
              'sample-seed:currency-collection',
              'sample-seed:petroleum-collection',
              'sample-seed:crypto-collection',
              'sample-seed:stock-index-collection'
          )
    ) then
        raise exception
            'Sample seed aborted: a stable sample log identifier conflicts with a non-sample log. No records were changed.';
    end if;

    insert into public.latest_rates as existing_latest (
        id,
        category,
        market_scope,
        symbol,
        name,
        purity_karat,
        unit,
        price,
        currency,
        price_usd,
        price_pkr,
        buy_price,
        sell_price,
        change_value,
        change_percent,
        previous_close,
        market_status,
        source_name,
        source_status,
        source_url,
        source_timestamp,
        fetched_at,
        is_stale,
        is_estimate,
        data_status,
        fallback_used,
        country_code,
        city,
        is_calculated,
        effective_at,
        updated_at
    )
    select
        md5(input.category || '|' || input.market_scope || '|' || input.symbol)::uuid,
        input.category,
        input.market_scope,
        input.symbol,
        input.name,
        input.purity_karat,
        input.unit,
        input.price,
        input.currency,
        input.price_usd,
        input.price_pkr,
        input.buy_price,
        input.sell_price,
        input.price - input.price / (1 + input.daily_change_fraction),
        input.daily_change_fraction * 100,
        input.price / (1 + input.daily_change_fraction),
        input.market_status,
        sample_source,
        'reference',
        null,
        seed_day,
        seed_day + interval '5 minutes',
        true,
        false,
        'stale',
        false,
        input.country_code,
        input.city,
        true,
        null,
        seed_day
    from seed_rate_inputs as input
    on conflict (category, market_scope, symbol) do update
    set name = excluded.name,
        purity_karat = excluded.purity_karat,
        unit = excluded.unit,
        price = excluded.price,
        currency = excluded.currency,
        price_usd = excluded.price_usd,
        price_pkr = excluded.price_pkr,
        buy_price = excluded.buy_price,
        sell_price = excluded.sell_price,
        change_value = excluded.change_value,
        change_percent = excluded.change_percent,
        previous_close = excluded.previous_close,
        market_status = excluded.market_status,
        source_name = excluded.source_name,
        source_status = excluded.source_status,
        source_url = excluded.source_url,
        source_timestamp = excluded.source_timestamp,
        fetched_at = excluded.fetched_at,
        is_stale = excluded.is_stale,
        is_estimate = excluded.is_estimate,
        data_status = excluded.data_status,
        fallback_used = excluded.fallback_used,
        country_code = excluded.country_code,
        city = excluded.city,
        is_calculated = excluded.is_calculated,
        effective_at = excluded.effective_at
    where existing_latest.source_name = excluded.source_name
      and row(
          existing_latest.name,
          existing_latest.purity_karat,
          existing_latest.unit,
          existing_latest.price,
          existing_latest.currency,
          existing_latest.price_usd,
          existing_latest.price_pkr,
          existing_latest.buy_price,
          existing_latest.sell_price,
          existing_latest.change_value,
          existing_latest.change_percent,
          existing_latest.previous_close,
          existing_latest.market_status,
          existing_latest.source_name,
          existing_latest.source_status,
          existing_latest.source_url,
          existing_latest.source_timestamp,
          existing_latest.fetched_at,
          existing_latest.is_stale,
          existing_latest.is_estimate,
          existing_latest.data_status,
          existing_latest.fallback_used,
          existing_latest.country_code,
          existing_latest.city,
          existing_latest.is_calculated,
          existing_latest.effective_at
      ) is distinct from row(
          excluded.name,
          excluded.purity_karat,
          excluded.unit,
          excluded.price,
          excluded.currency,
          excluded.price_usd,
          excluded.price_pkr,
          excluded.buy_price,
          excluded.sell_price,
          excluded.change_value,
          excluded.change_percent,
          excluded.previous_close,
          excluded.market_status,
          excluded.source_name,
          excluded.source_status,
          excluded.source_url,
          excluded.source_timestamp,
          excluded.fetched_at,
          excluded.is_stale,
          excluded.is_estimate,
          excluded.data_status,
          excluded.fallback_used,
          excluded.country_code,
          excluded.city,
          excluded.is_calculated,
          excluded.effective_at
      );

    with sample_rates as (
        select
            latest.id as rate_id,
            input.*,
            row_number() over (
                order by input.category, input.market_scope, input.symbol
            )::double precision * 0.37 as phase
        from seed_rate_inputs as input
        join public.latest_rates as latest
          on latest.category = input.category
         and latest.market_scope = input.market_scope
         and latest.symbol = input.symbol
        where latest.source_name = sample_source
    ),
    dated_rates as (
        select
            sample_rates.*,
            dates.recorded_at + interval '12 hours' as recorded_at,
            (seed_day::date - dates.recorded_at::date)::integer as day_offset
        from sample_rates
        cross join lateral generate_series(
            seed_day - interval '30 days',
            seed_day - interval '1 day',
            interval '1 day'
        ) as dates(recorded_at)
    ),
    priced_rates as (
        select
            dated_rates.*,
            greatest(
                0.5::double precision,
                1::double precision
                    - daily_trend::double precision * day_offset
                    + daily_volatility::double precision * (
                        0.55 * sin(day_offset * 0.61 + phase)
                        + 0.45 * cos(day_offset * 0.23 + phase)
                    )
            ) as price_factor
        from dated_rates
    ),
    calculated_rates as (
        select
            priced_rates.*,
            round(price * price_factor::numeric, 10) as history_price,
            lag(round(price * price_factor::numeric, 10)) over (
                partition by rate_id
                order by recorded_at
            ) as previous_history_price
        from priced_rates
    )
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
        source_name,
        country_code,
        city,
        is_calculated,
        effective_at
    )
    select
        calculated_rates.rate_id,
        round(calculated_rates.price_usd * calculated_rates.price_factor::numeric, 10),
        round(calculated_rates.price_pkr * calculated_rates.price_factor::numeric, 10),
        calculated_rates.recorded_at,
        calculated_rates.history_price,
        calculated_rates.currency,
        null,
        calculated_rates.recorded_at,
        calculated_rates.recorded_at + interval '5 minutes',
        round(calculated_rates.buy_price * calculated_rates.price_factor::numeric, 10),
        round(calculated_rates.sell_price * calculated_rates.price_factor::numeric, 10),
        null,
        null,
        false,
        'reference',
        case
            when calculated_rates.category = 'stock'
                then calculated_rates.previous_history_price
            else null
        end,
        calculated_rates.market_status,
        calculated_rates.history_price - calculated_rates.previous_history_price,
        case
            when calculated_rates.previous_history_price > 0 then
                (calculated_rates.history_price - calculated_rates.previous_history_price)
                    / calculated_rates.previous_history_price * 100
            else null
        end,
        calculated_rates.unit,
        'stale',
        false,
        sample_source,
        calculated_rates.country_code,
        calculated_rates.city,
        true,
        null
    from calculated_rates
    where not exists (
        select 1
        from public.rate_history as existing
        where existing.rate_id = calculated_rates.rate_id
          and existing.recorded_at = calculated_rates.recorded_at
          and existing.source_name = sample_source
    );

    insert into public.scraper_logs as existing_log (
        id,
        job_name,
        status,
        records_updated,
        error_message,
        execution_ms,
        ran_at
    ) overriding system value
    values
        (-910001, 'sample-seed:gold-collection', 'success', 10, null, 842, seed_day),
        (-910002, 'sample-seed:currency-collection', 'fallback_used', 10, 'Sample fallback-source outcome (demonstration only).', 1260, seed_day),
        (-910003, 'sample-seed:petroleum-collection', 'success', 4, null, 531, seed_day),
        (-910004, 'sample-seed:crypto-collection', 'failed', 0, 'Sample upstream-timeout failure (demonstration only).', 30000, seed_day),
        (-910005, 'sample-seed:stock-index-collection', 'success', 1, null, 614, seed_day)
    on conflict (id) do update
    set job_name = excluded.job_name,
        status = excluded.status,
        records_updated = excluded.records_updated,
        error_message = excluded.error_message,
        execution_ms = excluded.execution_ms,
        ran_at = excluded.ran_at
    where existing_log.job_name like 'sample-seed:%'
      and row(
          existing_log.job_name,
          existing_log.status,
          existing_log.records_updated,
          existing_log.error_message,
          existing_log.execution_ms,
          existing_log.ran_at
      ) is distinct from row(
          excluded.job_name,
          excluded.status,
          excluded.records_updated,
          excluded.error_message,
          excluded.execution_ms,
          excluded.ran_at
      );

    select count(*)
    into sample_rate_count
    from public.latest_rates
    where source_name = sample_source;

    if sample_rate_count <> 32 then
        raise exception 'Sample seed verification failed: expected 32 sample latest_rates rows, found %.', sample_rate_count;
    end if;

    if exists (
        select 1
        from public.latest_rates as latest
        where latest.source_name = sample_source
          and (
              select count(*)
              from public.rate_history as history
              where history.rate_id = latest.id
                and history.source_name = sample_source
          ) < 31
    ) then
        raise exception 'Sample seed verification failed: each sample rate must have at least 31 sample history snapshots.';
    end if;

    if exists (
        select 1
        from public.rate_history as history
        left join public.latest_rates as latest on latest.id = history.rate_id
        where history.source_name = sample_source
          and latest.id is null
    ) then
        raise exception 'Sample seed verification failed: an orphan sample rate_history row was found.';
    end if;

    if exists (
        select 1
        from public.rate_history
        where source_name = sample_source
        group by rate_id, recorded_at
        having count(*) > 1
    ) then
        raise exception 'Sample seed verification failed: duplicate sample history timestamps were found.';
    end if;

    if exists (
        select 1
        from public.latest_rates
        where source_name = sample_source
        group by category, market_scope, symbol
        having count(*) > 1
    ) then
        raise exception 'Sample seed verification failed: duplicate sample latest-rate keys were found.';
    end if;

    select count(*)
    into sample_log_count
    from public.scraper_logs
    where id between -910005 and -910001
      and job_name like 'sample-seed:%';

    if sample_log_count <> 5 then
        raise exception 'Sample seed verification failed: expected 5 stable sample scraper logs, found %.', sample_log_count;
    end if;

    if exists (
        select 1
        from public.scraper_logs
        where job_name like 'sample-seed:%'
        group by job_name
        having count(*) > 1
    ) then
        raise exception 'Sample seed verification failed: duplicate sample scraper jobs were found.';
    end if;
end;
$$;

select
    (
        select count(*)
        from public.latest_rates
        where source_name = 'SAMPLE DATA (NOT LIVE)'
    ) as sample_latest_rates,
    (
        select count(*)
        from public.rate_history
        where source_name = 'SAMPLE DATA (NOT LIVE)'
    ) as sample_rate_history,
    (
        select count(*)
        from public.scraper_logs
        where id between -910005 and -910001
          and job_name like 'sample-seed:%'
    ) as sample_scraper_logs,
    (
        select count(*)
        from public.rate_history as history
        left join public.latest_rates as latest on latest.id = history.rate_id
        where history.source_name = 'SAMPLE DATA (NOT LIVE)'
          and latest.id is null
    ) as orphan_sample_history,
    (
        select count(*)
        from (
            select rate_id, recorded_at
            from public.rate_history
            where source_name = 'SAMPLE DATA (NOT LIVE)'
            group by rate_id, recorded_at
            having count(*) > 1
        ) as duplicates
    ) as duplicate_sample_history_groups;

commit;
