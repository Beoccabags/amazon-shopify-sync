'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { order, offer } = require('../market');
const { batch } = require('../stock');
const money = (amount) => ({ currencyCode: 'EUR', amount });
const listing = {
  sku: 'A',
  summaries: [{ asin: 'XYZ' }],
  attributes: {
    fulfillment_availability: [
      { fulfillment_channel_code: 'DEFAULT', lead_time_to_ship_max_days: 2 },
    ],
  },
  fulfillmentAvailability: [{ fulfillmentChannelCode: 'DEFAULT', quantity: 2 }],
};
test('merchant only, preserve lead time, batch shared inventory', () => {
  const row = offer(listing, 'EU');
  assert.equal(row.settings.lead_time_to_ship_max_days, 2);
  assert.equal(
    offer(
      {
        ...listing,
        fulfillmentAvailability: [{ fulfillmentChannelCode: 'AMAZON_EU' }],
      },
      'EU',
    ),
    undefined,
  );
  assert.equal(
    offer(
      { ...listing, attributes: { parentage_level: [{ value: 'parent' }] } },
      'EU',
    ),
    undefined,
  );
  assert.equal(
    batch(
      [
        { row, desired: 3 },
        { row: { ...row, market: 'B' }, desired: 3 },
      ],
      true,
    ).length,
    1,
  );
});
test('use grand total, split shipping, refuse changed ASIN', () => {
  const input = {
    orderId: '1',
    salesChannel: { marketplaceId: 'EU' },
    fulfillment: { fulfillmentStatus: 'UNSHIPPED', fulfilledBy: 'MERCHANT' },
    proceeds: { grandTotal: money('12.00') },
    orderItems: [
      {
        orderItemId: '1',
        quantityOrdered: 1,
        fulfillment: { quantityFulfilled: 0 },
        product: { sellerSku: 'A', asin: 'XYZ' },
        proceeds: {
          proceedsTotal: money('12.00'),
          breakdowns: [{ type: 'SHIPPING', subtotal: money('2.00') }],
        },
      },
    ],
  };
  assert.equal(order(input, [offer(listing, 'EU')]).items[0].amount, 1000);
  assert.throws(() => order(input, []));
});
