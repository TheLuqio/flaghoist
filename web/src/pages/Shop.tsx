import type { AppUser, Status } from '@flaghoist/sdk';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ShopFront } from '../components/ShopFront';
import { useFlagClient } from '../lib/useFlagClient';

const customers: (AppUser & { name: string; city: string })[] = [
  ['mia', 'Mia', 'Berlin'],
  ['ana', 'Ana', 'Munich'],
  ['noah', 'Noah', 'Hamburg'],
  ['tom', 'Tom', 'Berlin'],
].map(([id, name, city]) => ({ id: id!, name: name!, city: city!, attributes: { city: city! } }));

const statusText: Record<Status, string> = {
  connecting: 'Connecting to Flaghoist',
  live: 'Connected. Change a flag in the dashboard and watch this page.',
  retrying: 'Connection lost. The shop keeps working with the last known flags.',
  rejected: 'This SDK key doesn’t work any more. Open the shop from the dashboard again.',
  closed: 'Disconnected',
};

/** A separate app that uses the SDK exactly like a customer's website would. */
export function Shop() {
  const [params] = useSearchParams();
  const client = useFlagClient(params.get('key') ?? '');
  const [customer, setCustomer] = useState(customers[0]!);
  const status = client?.status ?? 'connecting';
  const isOn = (flag: string) => client?.isOn(flag, customer) ?? false;

  return (
    <main className="shop-page">
      <fieldset className="customers">
        <legend>Shop as</legend>
        {customers.map((item) => (
          <label key={item.id}>
            <input
              type="radio"
              name="customer"
              checked={item.id === customer.id}
              onChange={() => setCustomer(item)}
            />
            <span>
              {item.name}, {item.city}
            </span>
          </label>
        ))}
      </fieldset>
      <ShopFront
        sale={isOn('winter-sale')}
        express={isOn('express-delivery')}
        onePage={isOn('one-page-checkout')}
      />
      <p className={`shop-status ${status}`} role="status">
        {statusText[status]}
      </p>
    </main>
  );
}
