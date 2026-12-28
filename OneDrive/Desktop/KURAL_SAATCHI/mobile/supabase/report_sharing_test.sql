-- Checks that the database blocks what it should. Run after report_sharing.sql.
-- Needs three doctor accounts and at least one verified report.
-- It ALWAYS ends with an "error" that lists the results. That is deliberate:
-- the error undoes everything, so nothing is saved.

do $$
declare
  v_admin text := current_user;
  v_report uuid;
  v_draft uuid;
  v_a uuid;  -- owns the report
  v_b uuid;  -- recipient
  v_c uuid;  -- unrelated doctor
  v_share uuid;
  v_test record;
  v_rows integer;
  v_worked boolean;
  v_out text := '';
  v_failed integer := 0;
  v_opened integer;
begin
  select id, doctor_id into v_report, v_a from public.reports where status = 'verified' limit 1;
  select id into v_draft from public.reports where doctor_id = v_a and status <> 'verified' limit 1;
  select id into v_b from public.doctors where id <> v_a order by id limit 1;
  select id into v_c from public.doctors where id not in (v_a, v_b) order by id limit 1;
  if v_report is null or v_c is null then
    raise exception 'TEST NOT RUN: needs one verified report and three doctor accounts';
  end if;
  update public.doctors set username = 'test_' || left(md5(id::text), 12)
  where id in (v_a, v_b, v_c) and username is null;

  perform set_config('request.jwt.claim.sub', v_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_share := public.create_report_share('self-test', v_b, array[v_report], 'Self test', true);

  for v_test in
    select * from (values
      (1, 'Send someone else''s report', v_b, false,
        format('select public.create_report_share(''t1'', %L, array[%L]::uuid[], ''Self test'', true)', v_c, v_report)),
      (2, 'Send an unverified report', v_a, false,
        case when v_draft is not null then
          format('select public.create_report_share(''t2'', %L, array[%L]::uuid[], ''Self test'', true)', v_b, v_draft) end),
      (3, 'Send to yourself', v_a, false,
        format('select public.create_report_share(''t3'', %L, array[%L]::uuid[], ''Self test'', true)', v_a, v_report)),
      (4, 'Send without consent', v_a, false,
        format('select public.create_report_share(''t4'', %L, array[%L]::uuid[], ''Self test'', false)', v_b, v_report)),
      (5, 'Recipient opens before accepting', v_b, false,
        format('select public.get_shared_report(%L, %L)', v_share, v_report)),
      (6, 'Recipient lists reports before accepting', v_b, false,
        format('select * from public.list_share_items(%L)', v_share)),
      (7, 'Third doctor accepts', v_c, false,
        format('select public.respond_to_report_share(%L, true)', v_share)),
      (8, 'Recipient changes status directly', v_b, false,
        format('update public.report_shares set status = ''accepted'' where id = %L', v_share)),
      (9, 'Recipient accepts', v_b, true,
        format('select public.respond_to_report_share(%L, true)', v_share)),
      (10, 'Recipient opens after accepting', v_b, true,
        format('select public.get_shared_report(%L, %L)', v_share, v_report)),
      (11, 'Recipient reads the full report row (conversation)', v_b, false,
        format('select transcript from public.reports where id = %L', v_report)),
      (12, 'Recipient edits the report', v_b, false,
        format('update public.reports set content = content where id = %L', v_report)),
      (13, 'Recipient shares it onwards', v_b, false,
        format('select public.create_report_share(''t13'', %L, array[%L]::uuid[], ''Self test'', true)', v_c, v_report)),
      (14, 'Third doctor opens the report', v_c, false,
        format('select public.get_shared_report(%L, %L)', v_share, v_report)),
      (15, 'Third doctor sees the request', v_c, false,
        format('select 1 from public.report_shares where id = %L', v_share)),
      (16, 'Sender cancels after acceptance', v_a, false,
        format('select public.cancel_report_share(%L)', v_share)),
      (17, 'Doctor reads the audit log', v_b, false,
        'select 1 from public.audit_log')
    ) as t(no, label, doctor, should_work, query)
    order by no
  loop
    if v_test.query is null then
      v_out := v_out || format(E'\n%s. SKIPPED  %s (no unverified report found)', v_test.no, v_test.label);
      continue;
    end if;
    perform set_config('request.jwt.claim.sub', v_test.doctor::text, true);
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_test.doctor, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute v_test.query;
      get diagnostics v_rows = row_count;
      v_worked := v_rows > 0;
    exception when others then
      v_worked := false;
    end;
    execute format('set local role %I', v_admin);

    if v_worked = v_test.should_work then
      v_out := v_out || format(E'\n%s. PASS  %s: %s', v_test.no, v_test.label,
        case when v_worked then 'allowed' else 'blocked' end);
    else
      v_failed := v_failed + 1;
      v_out := v_out || format(E'\n%s. FAIL  %s: %s', v_test.no, v_test.label,
        case when v_worked then 'was allowed' else 'was blocked' end);
    end if;
  end loop;

  select count(*) into v_opened from public.audit_log
  where share_id = v_share and action = 'shared_report_opened';
  if v_opened <> 1 then
    v_failed := v_failed + 1;
  end if;
  v_out := v_out || format(E'\n18. %s  Opening was logged', case when v_opened = 1 then 'PASS' else 'FAIL' end);

  raise exception 'TEST RESULTS: % failed. Nothing was saved.%', v_failed, v_out;
end;
$$;
