-- Tax receipts for donations. Volunteers for Humanity issues the official receipts; we collect what
-- they need (donor name, email, mailing address) on our own payment page, because Square's hosted
-- checkout only gives us the payer's name and email, never a street address.

-- receipt_*: what the person paying typed on our site (only when they asked for a receipt).
-- payer_*: what Square reports about the card holder, kept as a cross-check and fallback.
alter table payments
  add column receipt_requested   boolean not null default false,
  add column receipt_name        text,
  add column receipt_email       text,
  add column receipt_address     text,
  add column receipt_city        text,
  add column receipt_province    text,
  add column receipt_postal_code text,
  add column payer_name          text,
  add column payer_email         text,
  add constraint payments_receipt_complete check (
    not receipt_requested or (receipt_name is not null and receipt_email is not null and receipt_address is not null
                              and receipt_city is not null and receipt_province is not null and receipt_postal_code is not null)
  );

-- Square already sent the payer's name and email for payments made before this change; copy them in.
update payments p set
    payer_email = nullif(e.payload #>> '{data,object,payment,buyer_email_address}', ''),
    payer_name  = nullif(trim(concat_ws(' ', e.payload #>> '{data,object,payment,billing_address,first_name}',
                                             e.payload #>> '{data,object,payment,billing_address,last_name}')), '')
  from (select distinct on (payload #>> '{data,object,payment,id}') payload
          from square_events
         where type in ('payment.created', 'payment.updated')
         order by payload #>> '{data,object,payment,id}', received_at desc) e
 where p.square_payment_id = e.payload #>> '{data,object,payment,id}';
