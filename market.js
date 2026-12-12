'use strict';
const {
  required,
  check,
  request,
  token,
  cents,
  sleep,
  validId,
} = require('./common');
const root = 'https://sellingpartnerapi-eu.amazon.com';
const orders = '/orders/2026-01-01/orders';
function order(data, catalog) {
  const a = data.recipient?.deliveryAddress || {},
    name = (a.name || '').trim().split(/\s+/);
  const lastName = name.pop(),
    market = data.salesChannel?.marketplaceId;
  const f = data.fulfillment;
  check(
    f?.fulfilledBy === 'MERCHANT' &&
      ['UNSHIPPED', 'PARTIALLY_SHIPPED', 'SHIPPED'].includes(
        f.fulfillmentStatus,
      ),
    'order not shippable',
  );
  const currency = data.proceeds?.grandTotal?.currencyCode;
  function money(m) {
    check(m?.currencyCode === currency, 'missing or mixed currency');
    return cents(m.amount);
  }
  const items = data.orderItems.map((i) => {
    const row = catalog.find(
      (r) => r.market === market && r.key === i.product.sellerSku,
    );
    check(row && row.asin === i.product.asin, 'unknown SKU or changed ASIN');
    const shipping = (i.proceeds.breakdowns || [])
      .filter((b) => b.type === 'SHIPPING')
      .reduce((n, b) => n + money(b.subtotal), 0);
    const shipped =
      i.fulfillment?.quantityFulfilled ??
      (f.fulfillmentStatus === 'UNSHIPPED' ? 0 : undefined);
    check(
      Number.isInteger(shipped) && shipped >= 0 && shipped <= i.quantityOrdered,
      'missing fulfilled quantity',
    );
    return {
      ref: i.orderItemId,
      quantity: i.quantityOrdered,
      shipped,
      eans: row.eans,
      sku: row.sku,
      blocked: !!(
        i.cancellation?.cancellationRequest ||
        i.cancellation?.cancellationExecution
      ),
      amount: money(i.proceeds.proceedsTotal) - shipping,
      shipping,
    };
  });
  return {
    id: data.orderId,
    market,
    currency,
    total: money(data.proceeds.grandTotal),
    items,
    partial: f.fulfillmentStatus !== 'UNSHIPPED',
    address: {
      firstName: name.join(' '),
      lastName,
      company: a.companyName,
      address1: a.addressLine1,
      address2: [a.addressLine2, a.addressLine3].filter(Boolean).join(', '),
      zip: a.postalCode,
      city: a.city,
      countryCode: a.countryCode,
    },
  };
}
function offer(i, market) {
  if (i.attributes?.parentage_level?.some((p) => p.value === 'parent')) return;
  const channels = i.fulfillmentAvailability;
  if (
    channels?.length !== 1 ||
    channels[0].fulfillmentChannelCode !== 'DEFAULT'
  )
    return;
  const attrs = i.attributes?.fulfillment_availability;
  if (attrs?.length !== 1 || attrs[0].fulfillment_channel_code !== 'DEFAULT')
    return;
  const asin = i.summaries?.[0]?.asin;
  check(asin && i.sku, 'missing listing identity');
  return {
    key: i.sku,
    asin,
    market,
    stock: channels[0].quantity,
    settings: attrs[0],
    eans: (i.attributes.externally_assigned_product_identifier || [])
      .filter((e) => ['ean', 'gtin', 'upc'].includes(e.type))
      .map((e) => e.value),
  };
}
function connect(markets) {
  const seller = validId(required('AMZ_SELLER_ID'));
  const path = '/listings/2021-08-01/items/' + seller;
  const skip = new Set((process.env.SKIP_SKUS || '').split(','));
  const map = JSON.parse(process.env.SKU_MAP || '{}');
  let access;
  async function call(url, query, body, method = 'GET') {
    access ??= await token(
      'Amazon LWA',
      'https://api.amazon.com/auth/o2/token',
      {
        grant_type: 'refresh_token',
        client_id: required('AMZ_CLIENT_ID'),
        client_secret: required('AMZ_CLIENT_SECRET'),
        refresh_token: required('AMZ_REFRESH_TOKEN'),
      },
    );
    for (let n = 0; ; n++) {
      try {
        return await request(
          'Amazon ' + url.split('/')[1],
          root + url + (query ? '?' + new URLSearchParams(query) : ''),
          {
            method,
            headers: {
              'x-amz-access-token': access,
              'Content-Type': 'application/json',
            },
            body: body ? JSON.stringify(body) : undefined,
          },
        );
      } catch (e) {
        if (!e.message.endsWith('HTTP 429') || n >= 3) throw e;
        await sleep(2500 * (n + 1));
      }
    }
  }
  async function pages(url, q, key, field) {
    const rows = [],
      tokens = new Set();
    for (;;) {
      const r = await call(url, q);
      check(Array.isArray(r[field]), 'missing page');
      rows.push(...r[field]);
      const next = r.pagination?.nextToken;
      if (!next) return rows;
      check(!tokens.has(next) && tokens.size < 500, 'invalid pagination');
      tokens.add(next);
      q[key] = next;
      await sleep(300);
    }
  }
  return {
    async open() {
      const rows = await pages(
        orders,
        {
          marketplaceIds: markets.join(','),
          createdAfter: new Date(Date.now() - 30 * 86400000).toISOString(),
          fulfilledBy: 'MERCHANT',
          fulfillmentStatuses: 'UNSHIPPED,PARTIALLY_SHIPPED,PENDING',
          includedData: 'FULFILLMENT,CANCELLATION',
        },
        'paginationToken',
        'orders',
      );
      this.hold = rows.some(
        (o) =>
          o.fulfillment?.fulfillmentStatus === 'PENDING' ||
          o.orderItems?.some(
            (i) =>
              i.cancellation?.cancellationRequest ||
              i.cancellation?.cancellationExecution,
          ),
      );
      return rows
        .filter((o) => o.fulfillment?.fulfillmentStatus !== 'PENDING')
        .map((o) => o.orderId);
    },
    async get(id, catalog) {
      const { order: data } = await call(orders + '/' + validId(id), {
        includedData: 'RECIPIENT,PROCEEDS,FULFILLMENT,CANCELLATION',
      });
      check(
        data?.orderId === id &&
          markets.includes(data.salesChannel.marketplaceId),
        'wrong order',
      );
      return order(data, catalog);
    },
    async catalog() {
      const all = new Map();
      for (const market of markets) {
        const rows = await pages(
          path,
          {
            marketplaceIds: market,
            includedData: 'attributes,summaries,fulfillmentAvailability',
            pageSize: 20,
          },
          'pageToken',
          'items',
        );
        for (const item of rows) {
          if (skip.has(item.sku)) continue;
          const row = offer(item, market);
          if (row) all.set(market + '/' + row.key, row);
        }
      }
      const list = [...all.values()];
      return list.map((row) => {
        const group = list.filter((r) => r.key === row.key);
        check(
          group.every((r) => r.asin === row.asin),
          'conflicting SKU across markets',
        );
        const override = Object.hasOwn(map, row.key) ? map[row.key] : null;
        return {
          ...row,
          eans: override
            ? [override]
            : [...new Set(group.flatMap((r) => r.eans))],
          sku: override ? undefined : row.key,
        };
      });
    },
    async stock(row, desired) {
      const url = path + '/' + encodeURIComponent(row.key);
      const body = {
        productType: 'PRODUCT',
        patches: [
          {
            op: 'replace',
            path: '/attributes/fulfillment_availability',
            value: [{ ...row.settings, quantity: desired }],
          },
        ],
      };
      const q = { marketplaceIds: row.market };
      const preview = await call(
        url,
        { ...q, mode: 'VALIDATION_PREVIEW' },
        body,
        'PATCH',
      );
      check(preview.status === 'VALID', 'stock preview rejected');
      const r = await call(url, q, body, 'PATCH');
      check(r.status === 'ACCEPTED', 'stock patch rejected');
    },
    async send(o, p) {
      await call(
        '/orders/v0/orders/' + validId(o.id) + '/shipmentConfirmation',
        null,
        {
          marketplaceId: o.market,
          packageDetail: {
            packageReferenceId: p.reference,
            carrierCode: p.carrier,
            carrierName: p.company,
            trackingNumber: p.number,
            shipDate: p.date,
            orderItems: p.items,
          },
        },
        'POST',
      );
    },
  };
}
module.exports = { name: 'Amazon', connect, order, offer };
