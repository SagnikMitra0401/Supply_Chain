import { CUSTOMER_STAGE_FOR_JOURNEY, customerView } from '../../domain/customerView.js';
import { cancellationLabel } from '../../domain/cancellation.js';

function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// C12: one estimate, with the basis the customer can understand. The latest leg
// date wins, so a split delivery reads as one arrival; without a leg date the
// window the customer asked for is the only basis; without either there is no
// estimate, and the customer is told so plainly.
export function estimateFor(order = {}) {
  const dated = (order.shipments ?? [])
    .filter((shipment) => shipment.expectedDeliveryAt)
    .map((shipment) => ({ shipment, time: new Date(shipment.expectedDeliveryAt).getTime() }))
    .filter((entry) => !Number.isNaN(entry.time));
  if (dated.length === 0) {
    const requested = order.requestedDeliveryTo ? new Date(order.requestedDeliveryTo) : null;
    if (requested && !Number.isNaN(requested.getTime())) {
      return { at: requested.toISOString(), basis: 'requested' };
    }
    return { at: null, basis: null };
  }

  const latest = dated.reduce((best, entry) => (entry.time > best.time ? entry : best), dated[0]);
  const requestedTime = order.requestedDeliveryTo
    ? new Date(order.requestedDeliveryTo).getTime()
    : null;
  let basis = null;
  if (requestedTime !== null && requestedTime === latest.time) basis = 'requested';
  else if (dated.some((entry) => entry.shipment.transportServiceId)) basis = 'service';
  return { at: new Date(latest.time).toISOString(), basis };
}

function viewFor({ order, journey }) {
  const view = customerView({ journey, order, shipments: order.shipments ?? [] });
  for (const stage of journey?.stages ?? []) {
    const key = CUSTOMER_STAGE_FOR_JOURNEY[stage.key];
    const step = view.steps.find((entry) => entry.key === key);
    if (step && stage.at) step.at = stage.at;
  }
  // C12: a moving delivery leg is the "Out for delivery" milestone. Several
  // parts of one delivery read as one entry with the latest time.
  const moving = (order.shipments ?? []).filter(
    (shipment) => shipment.kind !== 'transfer' && shipment.status === 'in_transit',
  );
  if (moving.length > 0) {
    const times = moving
      .map((shipment) => new Date(shipment.updatedAt ?? shipment.createdAt ?? NaN).getTime())
      .filter((time) => !Number.isNaN(time));
    const step = view.steps.find((entry) => entry.key === 'out_for_delivery');
    if (step && times.length > 0) step.at = new Date(Math.max(...times)).toISOString();
  }
  return view;
}

// C7: the cart is returned with product facts only. A customer never sees a
// hub, a batch or a stock figure behind a line.
// C9: a saved site as the customer sees it. The point stays on the server; the
// picker only needs a name and the option to make it the usual site.
export function toPortalAddress(address) {
  return {
    id: String(address.id ?? address._id),
    label: address.label,
    contactName: address.contactName ?? null,
    contactPhone: address.contactPhone ?? null,
    isDefault: address.isDefault === true,
  };
}

export function toPortalCart({ cart = null, productById = new Map() } = {}) {
  const lines = (cart?.lines ?? []).map((line) => {
    const product = productById.get(String(line.productId));
    return {
      productId: String(line.productId),
      sku: product?.sku ?? null,
      name: product?.name ?? 'Item no longer listed',
      unit: product?.unit ?? 'each',
      quantity: line.quantity,
      updatedAt: isoOrNull(line.updatedAt),
    };
  });

  return {
    version: cart?.version ?? 0,
    updatedAt: isoOrNull(cart?.updatedAt),
    lines,
    totalUnits: lines.reduce((sum, line) => sum + line.quantity, 0),
  };
}

export function toPortalOrderSummary({ order, journey = null }) {
  const view = viewFor({ order, journey });
  const lines = order.lines ?? [];

  return {
    id: String(order.id ?? order._id),
    // C11: the number the customer reads and quotes. `reference` stays for the
    // operator's own lookup.
    orderNumber: order.orderNumber ?? null,
    reference: order.reference,
    customerReference: order.customerReference ?? null,
    placedAt: isoOrNull(order.createdAt),
    promiseAt: estimateFor(order).at,
    stage: view.stage,
    stageLabel: view.label,
    delayed: view.delayed,
    acceptance: order.acceptance?.state ?? 'accepted',
    lineCount: lines.length,
    totalUnits: lines.reduce((sum, line) => sum + (line.quantity ?? 0), 0),
  };
}

export function toPortalOrderDetail({ order, journey = null, carrierById = new Map() }) {
  const view = viewFor({ order, journey });
  const lines = order.lines ?? [];
  const timeline = view.steps
    .filter((step) => step.at)
    .map((step) => ({ label: step.label, at: step.at, note: null }));
  if (view.stage === 'cancelled') {
    const reason = cancellationLabel(order.cancellation?.reasonCode);
    timeline.push({
      label: reason ? `Cancelled: ${reason}` : 'Cancelled',
      at: isoOrNull(order.cancellation?.at ?? order.updatedAt),
      note: order.cancellation?.note ?? null,
    });
  }
  // C12: the latest meaningful time the Track panel shows, across the reached
  // milestones and the cancellation when there is one.
  const latestAt = timeline.reduce(
    (latest, entry) => (entry.at && (!latest || entry.at > latest) ? entry.at : latest),
    null,
  );

  return {
    ...toPortalOrderSummary({ order, journey }),
    destination: {
      point: order.destination?.point ?? null,
      label: order.destination?.label ?? null,
    },
    // The site the order was placed for, copied at placement. The label is the
    // only part the customer needs to read here.
    deliveryAddress: {
      id: order.customerAddressId ? String(order.customerAddressId) : null,
      label: order.deliveryAddress?.label ?? order.destination?.label ?? null,
    },
    view,
    // C12: the estimate and its basis, and the time of the latest milestone.
    estimate: estimateFor(order),
    latestAt,
    lines: lines.map((line) => ({
      // C10: the product id lets the customer rebuild the cart from a past order.
      productId: line.productId ? String(line.productId) : null,
      sku: line.sku ?? null,
      name: line.productName ?? line.sku ?? 'Item',
      quantity: line.quantity,
    })),
    // One row per physical movement, without the hub chain behind it.
    shipments: (order.shipments ?? []).map((shipment) => ({
      reference: shipment.reference,
      carrier: carrierById.get(String(shipment.carrierId ?? '')) ?? null,
      estimatedDeliveryAt: isoOrNull(shipment.expectedDeliveryAt),
      deliveredAt: isoOrNull(shipment.deliveredAt),
      status: shipment.deliveredAt
        ? 'delivered'
        : shipment.status === 'in_transit'
          ? 'in_transit'
          : 'preparing',
      leg: shipment.kind === 'transfer' ? 'hub_transfer' : 'delivery',
    })),
    // C14: the stored reason is shown with the order; older cancelled orders
    // without one keep a plain "Cancelled" entry.
    cancellation: order.cancellation
      ? {
          reasonCode: order.cancellation.reasonCode ?? null,
          reasonLabel: cancellationLabel(order.cancellation.reasonCode),
          note: order.cancellation.note ?? null,
          at: isoOrNull(order.cancellation.at),
        }
      : null,
    timeline,
  };
}
