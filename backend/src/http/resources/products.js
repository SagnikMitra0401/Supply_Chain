function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function idOrNull(value) {
  return value ? String(value) : null;
}

export function toProductResource(product) {
  return {
    id: String(product._id),
    sku: product.sku,
    name: product.name,
    categoryId: idOrNull(product.categoryId),
    unit: product.unit,
    defaultZoneId: idOrNull(product.defaultZoneId),
    shelfLifeDays: product.shelfLifeDays ?? null,
    shelfLifeBufferRatio: product.shelfLifeBufferRatio,
    reorderPointUnits: product.reorderPointUnits ?? null,
    serialised: Boolean(product.serialised),
    status: product.status,
    createdAt: isoOrNull(product.createdAt),
    updatedAt: isoOrNull(product.updatedAt),
  };
}

export function toCategoryResource(category) {
  return {
    id: String(category._id),
    name: category.name,
    parentCategoryId: idOrNull(category.parentCategoryId),
    createdAt: isoOrNull(category.createdAt),
    updatedAt: isoOrNull(category.updatedAt),
  };
}
