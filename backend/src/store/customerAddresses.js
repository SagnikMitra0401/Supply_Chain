import { HttpError } from '../auth/httpError.js';
import { MAX_ADDRESSES, validateAddressInput } from '../domain/customerAddresses.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

export function createCustomerAddressStore(db) {
  const addresses = db.collection('customerAccountAddresses');

  return {
    async list({ organizationId, customerAccountId }) {
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);
      if (!organization || !account) return [];
      return addresses
        .find({ organizationId: organization, customerAccountId: account })
        .sort({ isDefault: -1, createdAt: 1, _id: 1 })
        .toArray();
    },

    async findOne({ organizationId, customerAccountId, addressId }) {
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);
      const id = toObjectId(addressId);
      if (!organization || !account || !id) return null;
      return addresses.findOne({
        _id: id,
        organizationId: organization,
        customerAccountId: account,
      });
    },

    // The scope is the account, not the id alone: an address of another customer
    // is not found, exactly like a foreign order.
    async requireAddress({ organizationId, customerAccountId, addressId }) {
      const address = await this.findOne({ organizationId, customerAccountId, addressId });
      if (!address) {
        throw new HttpError(404, 'ADDRESS_NOT_FOUND', 'Delivery address was not found.');
      }
      return address;
    },

    async findDefault({ organizationId, customerAccountId }) {
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);
      if (!organization || !account) return null;
      return addresses.findOne({
        organizationId: organization,
        customerAccountId: account,
        isDefault: true,
      });
    },

    async create({ organizationId, customerAccountId, input }) {
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);
      if (!organization || !account) throw new ValidationError('customerAccountId is invalid.');

      const fields = validateAddressInput(input);
      const count = await addresses.countDocuments({
        organizationId: organization,
        customerAccountId: account,
      });
      if (count >= MAX_ADDRESSES) {
        throw new HttpError(
          409,
          'ADDRESS_LIMIT_REACHED',
          `An account can keep at most ${MAX_ADDRESSES} delivery addresses.`,
        );
      }

      const now = new Date();
      const document = {
        organizationId: organization,
        customerAccountId: account,
        ...fields,
        // The first site is the default, so checkout has an address even when the
        // customer does not choose one.
        isDefault: count === 0,
        createdAt: now,
        updatedAt: now,
      };

      const { insertedId } = await addresses.insertOne(document);
      return { ...document, _id: insertedId };
    },

    async setDefault({ organizationId, customerAccountId, addressId }) {
      const address = await this.requireAddress({ organizationId, customerAccountId, addressId });
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);

      await addresses.updateMany(
        { organizationId: organization, customerAccountId: account, isDefault: true },
        { $set: { isDefault: false, updatedAt: new Date() } },
      );
      await addresses.updateOne(
        { _id: address._id },
        { $set: { isDefault: true, updatedAt: new Date() } },
      );

      return this.list({ organizationId: organization, customerAccountId: account });
    },
  };
}
