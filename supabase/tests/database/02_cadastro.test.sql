-- =============================================================================
-- Hook "before user created": os três modos de cadastro (ADR 0011).
-- =============================================================================
begin;
select plan(7);

delete from private.signup_allowlist;
insert into private.signup_allowlist (email) values ('Convidada@Exemplo.test');

update private.app_settings set signup_mode = 'allowlist';
select is(
  private.before_user_created('{"user": {"email": "convidada@exemplo.test"}}'),
  '{}'::jsonb,
  'allowlist: e-mail da lista entra (sem diferenciar maiúsculas)'
);
select is(
  private.before_user_created('{"user": {"email": "estranho@exemplo.test"}}') -> 'error' ->> 'http_code',
  '403',
  'allowlist: e-mail fora da lista é recusado'
);
select is(
  private.before_user_created('{"user": {}}') -> 'error' ->> 'http_code',
  '403',
  'allowlist: cadastro sem e-mail é recusado'
);

update private.app_settings set signup_mode = 'closed';
select is(
  private.before_user_created('{"user": {"email": "convidada@exemplo.test"}}') -> 'error' ->> 'http_code',
  '403',
  'closed: nem quem está na lista entra'
);

update private.app_settings set signup_mode = 'open';
select is(
  private.before_user_created('{"user": {"email": "qualquer@exemplo.test"}}'),
  '{}'::jsonb,
  'open: qualquer e-mail entra'
);

select throws_ok(
  $$update private.app_settings set signup_mode = 'aberto'$$,
  '23514', null,
  'modo de cadastro só aceita open, allowlist ou closed'
);

select throws_ok(
  $$insert into private.app_settings (id) values (false)$$,
  '23514', null,
  'só existe uma linha de configuração'
);

select * from finish();
rollback;
