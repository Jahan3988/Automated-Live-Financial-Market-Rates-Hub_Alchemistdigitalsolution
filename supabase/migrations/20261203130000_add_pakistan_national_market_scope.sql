begin;

alter table public.latest_rates
    drop constraint latest_rates_market_scope_check,
    add constraint latest_rates_market_scope_check
        check (
            market_scope in (
                'international',
                'pakistan_interbank',
                'pakistan_open',
                'pakistan_national',
                'sarafa'
            )
        );

comment on column public.latest_rates.market_scope is
    'Geographic/market classification; pakistan_national identifies national Pakistan price schedules such as petroleum.';

commit;
