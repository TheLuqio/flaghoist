import { useState } from 'react';

const products = [
  { name: 'Sourdough loaf', note: 'Baked this morning', cents: 450, tint: '#e8b04a' },
  { name: 'Plum jam', note: '250 g jar', cents: 390, tint: '#8c2f5a' },
  { name: 'Coffee beans', note: '500 g, medium roast', cents: 1190, tint: '#5a3a28' },
];

const euros = (cents: number) =>
  (cents / 100).toLocaleString('en-IE', { style: 'currency', currency: 'EUR' });

export interface ShopFeatures {
  sale: boolean;
  express: boolean;
  onePage: boolean;
}

/** A small shop whose parts appear and disappear with three flags. */
export function ShopFront({ sale, express, onePage }: ShopFeatures) {
  const [step, setStep] = useState(0);
  const price = (cents: number) => (sale ? Math.round(cents * 0.8) : cents);
  const steps = ['Address', 'Delivery', 'Payment'];
  const total = products.reduce((sum, product) => sum + price(product.cents), 0);

  return (
    <div className="shop">
      <header>
        <strong>Corner shop</strong>
        <span>3 items in your basket</span>
      </header>
      {sale && <p className="shop-sale">Winter sale: 20% off everything</p>}
      <ul className="shop-products">
        {products.map((product) => (
          <li key={product.name}>
            <span className="shop-swatch" style={{ background: product.tint }} />
            <span>
              <b>{product.name}</b>
              <small>{product.note}</small>
            </span>
            <span className="shop-price">
              {sale && <s>{euros(product.cents)}</s>} {euros(price(product.cents))}
            </span>
          </li>
        ))}
      </ul>
      <p className="shop-delivery">
        {express ? (
          <>
            <b>Express delivery:</b> order now, get it tomorrow
          </>
        ) : (
          'Standard delivery: 3 to 5 days'
        )}
      </p>
      <section className="shop-checkout" aria-label="Checkout">
        {onePage ? (
          <>
            <b>One-page checkout</b>
            <div className="shop-boxes">
              {steps.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
            <button type="button">Pay {euros(total)}</button>
          </>
        ) : (
          <>
            <b>
              Checkout, step {step + 1} of 3: {steps[step]}
            </b>
            <div className="shop-boxes">
              <span>{steps[step]}</span>
            </div>
            <button type="button" onClick={() => setStep((step + 1) % 3)}>
              {step < 2 ? `Continue to ${steps[step + 1]!.toLowerCase()}` : `Pay ${euros(total)}`}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
