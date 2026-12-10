import { HttpError } from '../auth/httpError.js';
import { validateCategoryInput, validateProductInput } from '../domain/products.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

export function createProductStore(db) {
  const products = db.collection('products');
  const categories = db.collection('productCategories');

  return {
    async create({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateProductInput(input);
      const now = new Date();
      const document = {
        organizationId: organization,
        ...fields,
        createdAt: now,
        updatedAt: now,
      };

      try {
        const { insertedId } = await products.insertOne(document);
        return { ...document, _id: insertedId };
      } catch (error) {
        if (error?.code === 11000) {
          throw new HttpError(409, 'PRODUCT_SKU_TAKEN', 'This organization already has that SKU.');
        }
        throw error;
      }
    },

    async list({ organizationId, limit = 200 }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      const capped = Math.min(Math.max(Number(limit) || 200, 1), 500);

      return products
        .find({ organizationId: organization })
        .sort({ sku: 1 })
        .limit(capped)
        .toArray();
    },

    async findById({ organizationId, productId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(productId);
      if (!organization || !id) return null;
      return products.findOne({ _id: id, organizationId: organization });
    },

    async listByIds({ organizationId, productIds }) {
      const organization = toObjectId(organizationId);
      const ids = (productIds ?? []).map(toObjectId).filter(Boolean);
      if (!organization || ids.length === 0) return [];
      return products.find({ organizationId: organization, _id: { $in: ids } }).toArray();
    },

    async createCategory({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');
      const fields = validateCategoryInput(input);
      const now = new Date();
      const document = { organizationId: organization, ...fields, createdAt: now, updatedAt: now };

      const { insertedId } = await categories.insertOne(document);
      return { ...document, _id: insertedId };
    },

    async listCategories({ organizationId }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      return categories.find({ organizationId: organization }).sort({ name: 1 }).toArray();
    },
  };
}
