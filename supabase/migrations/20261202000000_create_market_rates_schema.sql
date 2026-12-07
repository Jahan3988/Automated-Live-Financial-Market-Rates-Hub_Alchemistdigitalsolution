begin;

create table public.latest_rates (
    id uuid primary key default gen_random_uuid(),
    category text not null,
    market_scope text not null,
    symbol text not null,
    name text not null,
    purity_karat numeric(4, 2),
    unit text not null,
    buy_price numeric(28, 10),
    sell_price numeric(28, 10),
    price_usd numeric(28, 10),
    price_pkr numeric(28, 10),
    change_value numeric(28, 10),
    change_percent numeric(14, 8),
    source_name text not null,
    updated_at timestamptz not null default now(),
    constraint latest_rates_category_check
        check (category in ('gold', 'silver', 'currency', 'petroleum', 'crypto', 'stock')),
    constraint latest_rates_market_scope_check
        check (market_scope in ('international', 'pakistan_interbank', 'pakistan_open', 'sarafa')),
    constraint latest_rates_symbol_check
        check (symbol = upper(btrim(symbol)) and symbol <> ''),
    constraint latest_rates_name_check
        check (btrim(name) <> ''),
    constraint latest_rates_unit_check
        check (btrim(unit) <> ''),
    constraint latest_rates_source_name_check
        check (btrim(source_name) <> ''),
    constraint latest_rates_purity_karat_check
        check (purity_karat is null or purity_karat between 0 and 24),
    constraint latest_rates_buy_price_check
        check (buy_price is null or buy_price >= 0),
    constraint latest_rates_sell_price_check
        check (sell_price is null or sell_price >= 0),
    constraint latest_rates_price_usd_check
        check (price_usd is null or price_usd >= 0),
    constraint latest_rates_price_pkr_check
        check (price_pkr is null or price_pkr >= 0),
    constraint latest_rates_has_price_check
        check (
            price_usd is not null
            or price_pkr is not null
            or buy_price is not null
            or sell_price is not null
        ),
    constraint latest_rates_category_scope_symbol_key
        unique (category, market_scope, symbol)
);

create table public.rate_history (
    id bigint generated always as identity primary key,
    rate_id uuid not null,
    price_usd numeric(28, 10),
    price_pkr numeric(28, 10),
    recorded_at timestamptz not null default now(),
    constraint rate_history_rate_id_fkey
        foreign key (rate_id)
        references public.latest_rates (id)
        on update cascade
        on delete cascade,
    constraint rate_history_price_usd_check
        check (price_usd is null or price_usd >= 0),
    constraint rate_history_price_pkr_check
        check (price_pkr is null or price_pkr >= 0)
);

create table public.scraper_logs (
    id bigint generated always as identity primary key,
    job_name text not null,
    status text not null,
    records_updated integer not null default 0,
    error_message text,
    execution_ms integer,
    ran_at timestamptz not null default now(),
    constraint scraper_logs_job_name_check
        check (btrim(job_name) <> ''),
    constraint scraper_logs_status_check
        check (status in ('success', 'fallback_used', 'failed')),
    constraint scraper_logs_records_updated_check
        check (records_updated >= 0),
    constraint scraper_logs_execution_ms_check
        check (execution_ms is null or execution_ms >= 0),
    constraint scraper_logs_failed_error_check
        check (status <> 'failed' or nullif(btrim(error_message), '') is not null)
);

create index latest_rates_category_scope_updated_idx
    on public.latest_rates (category, market_scope, updated_at desc);
create index latest_rates_source_name_idx
    on public.latest_rates (source_name);
create index rate_history_rate_recorded_idx
    on public.rate_history (rate_id, recorded_at desc);
create index rate_history_recorded_idx
    on public.rate_history (recorded_at desc);
create index scraper_logs_ran_at_idx
    on public.scraper_logs (ran_at desc);
create index scraper_logs_job_ran_at_idx
    on public.scraper_logs (job_name, ran_at desc);

create function public.set_latest_rate_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    new.updated_at := pg_catalog.clock_timestamp();
    return new;
end;
$$;

create function public.capture_rate_history()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    if tg_op = 'INSERT' then
        insert into public.rate_history (rate_id, price_usd, price_pkr, recorded_at)
        values (new.id, new.price_usd, new.price_pkr, new.updated_at);
    elsif new.price_usd is distinct from old.price_usd
       or new.price_pkr is distinct from old.price_pkr then
        insert into public.rate_history (rate_id, price_usd, price_pkr, recorded_at)
        values (new.id, new.price_usd, new.price_pkr, new.updated_at);
    end if;
    return new;
end;
$$;

revoke all on function public.set_latest_rate_updated_at() from public, anon, authenticated;
revoke all on function public.capture_rate_history() from public, anon, authenticated;

create trigger latest_rates_set_updated_at
before update on public.latest_rates
for each row
execute function public.set_latest_rate_updated_at();

create trigger latest_rates_capture_history
after insert or update on public.latest_rates
for each row
execute function public.capture_rate_history();

alter table public.latest_rates enable row level security;
alter table public.rate_history enable row level security;
alter table public.scraper_logs enable row level security;

revoke all on table public.latest_rates, public.rate_history, public.scraper_logs
    from public, anon, authenticated;

grant select on table public.latest_rates, public.rate_history to anon, authenticated;
grant all on table public.latest_rates, public.rate_history, public.scraper_logs to service_role;
grant usage, select on sequence public.rate_history_id_seq, public.scraper_logs_id_seq to service_role;

create policy "Market rates are readable"
    on public.latest_rates
    for select
    to anon, authenticated
    using (true);

create policy "Rate history is readable"
    on public.rate_history
    for select
    to anon, authenticated
    using (true);

comment on table public.latest_rates is
    'Current rate per category, market scope, and canonical uppercase symbol. Publicly readable; writes are reserved for trusted server-side ingestion.';
comment on column public.latest_rates.change_value is
    '24-hour absolute change in the rate feed''s canonical unit; maintained by the trusted ingestion process.';
comment on column public.latest_rates.change_percent is
    '24-hour percentage change; maintained by the trusted ingestion process.';
comment on table public.rate_history is
    'USD/PKR price snapshots recorded automatically on insert and when either price changes.';
comment on table public.scraper_logs is
    'Synchronization job outcomes. Access is reserved for the trusted service role.';

commit;
