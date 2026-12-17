function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toCustomerAccountResource(account) {
  return {
    id: String(account._id ?? account.id),
    code: account.code,
    name: account.name,
    status: account.status,
    contacts: (account.contacts ?? []).map((contact) => ({
      name: contact.name,
      email: contact.email ?? null,
      phone: contact.phone ?? null,
    })),
    defaultDestination: account.defaultDestination
      ? {
          point: account.defaultDestination.point ?? null,
          label: account.defaultDestination.label ?? null,
        }
      : null,
    createdAt: isoOrNull(account.createdAt),
    updatedAt: isoOrNull(account.updatedAt),
  };
}
