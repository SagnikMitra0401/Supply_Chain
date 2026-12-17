import { productGlyph, productTone } from './portalState.js';

// C15: every product gets a tile made for it: a flat wash in one of four
// storefront tints and a line drawing chosen from the product's name and SKU.
// It works for any catalogue without photos, and the tint is stable per product.
function Glyph({ kind }) {
  const stroke = {
    stroke: 'currentColor',
    strokeWidth: 2.4,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    fill: 'none',
  };

  if (kind === 'valve') {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <rect x="10" y="52" width="76" height="16" rx="4" fill="currentColor" fillOpacity="0.14" {...stroke} />
        <path d="M24 48v24M72 48v24M48 39v13" {...stroke} />
        <circle cx="48" cy="26" r="13" {...stroke} />
        <circle cx="48" cy="26" r="3.2" fill="currentColor" />
        <path d="M48 13v9M35 26h9M61 26h-9" {...stroke} />
      </svg>
    );
  }

  if (kind === 'gasket') {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <ellipse cx="48" cy="68" rx="30" ry="7" fill="currentColor" fillOpacity="0.1" />
        <circle cx="48" cy="46" r="28" fill="currentColor" fillOpacity="0.14" {...stroke} />
        <circle cx="48" cy="46" r="14" {...stroke} />
        <circle cx="48" cy="46" r="21" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 5" fill="none" />
      </svg>
    );
  }

  if (kind === 'roll') {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <rect x="16" y="26" width="50" height="44" rx="8" fill="currentColor" fillOpacity="0.14" {...stroke} />
        <ellipse cx="66" cy="48" rx="10" ry="22" fill="currentColor" fillOpacity="0.1" {...stroke} />
        <ellipse cx="66" cy="48" rx="4" ry="8" {...stroke} />
        <path d="M66 70c8 6 14 2 16-4" {...stroke} />
      </svg>
    );
  }

  if (kind === 'fitting') {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <polygon points="48,14 78,32 78,64 48,82 18,64 18,32" fill="currentColor" fillOpacity="0.14" {...stroke} />
        <circle cx="48" cy="48" r="16" {...stroke} />
        <circle cx="48" cy="48" r="5" {...stroke} />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <polygon points="48,16 82,32 48,48 14,32" fill="currentColor" fillOpacity="0.16" {...stroke} />
      <path d="M14 32v32l34 16 34-16V32M48 48v32" {...stroke} />
      <path d="m31 24 34 16" stroke="currentColor" strokeWidth="2.2" strokeOpacity="0.7" fill="none" />
    </svg>
  );
}

export default function ProductArt({ product, size = 'card' }) {
  const tone = productTone(product);
  return (
    <span className={`part part--${size} part--tone-${tone}`} aria-hidden="true">
      <Glyph kind={productGlyph(product)} />
    </span>
  );
}
