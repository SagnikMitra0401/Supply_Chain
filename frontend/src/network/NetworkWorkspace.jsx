import { useState } from 'react';
import NetworkView from './NetworkView.jsx';
import InventoryView from '../fulfillment/InventoryView.jsx';
import StorageAreaManager from '../storageAreas/StorageAreaManager.jsx';

// C3: five top-level tabs became three. The facility is the object that owns
// both its geography and its stock, so the old Network, Inventory and Storage
// areas tabs now sit under one Network workspace. The views themselves are
// composed unchanged.
const TABS = [
  { id: 'network', label: 'Network' },
  { id: 'stock', label: 'Stock' },
  { id: 'storageAreas', label: 'Storage areas' },
];

export default function NetworkWorkspace({
  canWrite,
  hubs,
  storageAreas,
  storageAreaState,
  canManageStorageAreas,
  onRefreshStorageAreas,
  onCreateStorageArea,
  onUpdateStorageArea,
  onAddHubToStorageArea,
  onRemoveHubFromStorageArea,
}) {
  const [tab, setTab] = useState('network');

  return (
    <section className="fulfillment" aria-label="Network">
      <header className="fulfillment__head">
        <div>
          <h2 className="fulfillment__title">Network</h2>
          <p className="fulfillment__hint">
            One workspace for the geographic network and the stock inside it. Pick a hub to see
            where it sits, then switch to Stock for its ledger.
          </p>
        </div>
      </header>

      <div className="fulfillment__subtabs" role="tablist" aria-label="Network workspace">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            className="fulfillment__subtab"
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {tab === 'network' ? <NetworkView canWrite={canWrite} /> : null}

      {tab === 'stock' ? (
        <InventoryView
          hubs={hubs}
          storageAreas={storageAreas}
          canWrite={canWrite}
          migration={storageAreaState.migration}
        />
      ) : null}

      {tab === 'storageAreas' ? (
        <StorageAreaManager
          storageAreas={storageAreas}
          hubs={hubs}
          loading={storageAreaState.loading}
          error={storageAreaState.error}
          canManage={canManageStorageAreas}
          busy={storageAreaState.busy}
          actionError={storageAreaState.actionError}
          notice={storageAreaState.notice}
          onCreateStorageArea={onCreateStorageArea}
          onUpdateStorageArea={onUpdateStorageArea}
          onAddHub={onAddHubToStorageArea}
          onRemoveHub={onRemoveHubFromStorageArea}
          onRefresh={onRefreshStorageAreas}
          migration={storageAreaState.migration}
        />
      ) : null}
    </section>
  );
}
