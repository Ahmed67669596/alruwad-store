import { priceLabel, usdToSdg, formatSdg } from '../lib/format'
import type { Product, Settings } from '../lib/types'

export function ProductImage({ product, large = false }: { product: Product; large?: boolean }) {
  if (product.imageUrl) {
    return <img alt={product.nameAr} src={product.imageUrl} />
  }
  return (
    <span className="card-mark" style={large ? { fontSize: 120 } : undefined}>
      {product.markLetter ?? 'R'}
    </span>
  )
}

export function ProductCard({
  product,
  settings,
  onOpen,
}: {
  product: Product
  settings: Settings
  onOpen: (slug: string) => void
}) {
  const sdg =
    product.priceUsd != null ? usdToSdg(product.priceUsd, settings.exchangeRate) : null
  return (
    <div className="card" onClick={() => onOpen(product.slug)} role="button">
      <div className="card-img">
        <ProductImage product={product} />
      </div>
      <div className="card-name">{product.nameAr}</div>
      <div className="card-price">
        {priceLabel(product.priceKind, product.priceUsd)}
        {product.priceNote ? <small>{product.priceNote}</small> : null}
        {sdg != null && product.priceKind !== 'exact' ? (
          <small>≈ {formatSdg(sdg)}</small>
        ) : null}
      </div>
    </div>
  )
}
