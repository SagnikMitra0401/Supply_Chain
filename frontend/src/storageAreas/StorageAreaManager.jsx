import { useState } from 'react';
import {
  capacityState,
  memberLabel,
  parseCapacityInput,
  sortStorageAreas,
  storageAreaFormError,
} from './storageAreas.js';

// ADR 0019: storageAreas are organization-owned and hubs join them. This panel is the
// operator's own management surface: create a storage area with any name, set or clear
// its capacity, and add or remove member hubs — including "no capacity limit"
// for a yard or staging bay.
export default function StorageAreaManager({
  storageAreas,
  hubs,
  loading,
  error,
  canManage,
  busy,
  actionError,
  notice,
  onCreateStorageArea,
  onUpdateStorageArea,
  onAddHub,
  onRemoveHub,
  onRefresh,
  migration = null,
}) {
  const [form, setForm] = useState({ name: '', capacity: '' });
  const [formError, setFormError] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState('');

  const ordered = sortStorageAreas(storageAreas);

  const submitStorageArea = async (event) => {
    event.preventDefault();
    const problem = storageAreaFormError(form);
    setFormError(problem);
    if (problem) return;

    const created = await onCreateStorageArea({
      name: form.name.trim(),
      capacityUnits: parseCapacityInput(form.capacity).capacityUnits,
    });
    if (created) setForm({ name: '', capacity: '' });
  };

  const submitCapacity = async (storageArea) => {
    const parsed = parseCapacityInput(editValue);
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }

    const saved = await onUpdateStorageArea(storageArea.id, { capacityUnits: parsed.capacityUnits });
    if (saved) setEditing(null);
  };

  return (
    <section className="storage-areas" aria-label="Storage areas">
      <header className="storage-areas__head">
        <div>
          <h2 className="storage-areas__title">Storage areas</h2>
          <p className="storage-areas__hint">
            Storage areas this organization defines. A storage area can serve several hubs and may be
            uncapped.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onRefresh}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {error ? (
        <p className="feedback feedback--error" role="alert">
          {error}
        </p>
      ) : null}
      {actionError ? (
        <p className="feedback feedback--error" role="alert">
          {actionError}
        </p>
      ) : null}
      {notice ? (
        <p className="feedback feedback--notice" role="status">
          {notice}
        </p>
      ) : null}

      {canManage ? (
        <form className="storage-areas__form" onSubmit={submitStorageArea}>
          <label className="field">
            <span>Storage area name</span>
            <input
              value={form.name}
              maxLength={40}
              onChange={(event) =>
                setForm((previous) => ({ ...previous, name: event.target.value }))
              }
              placeholder="e.g. Frozen, Bonded, Yard"
              required
            />
          </label>
          <label className="field">
            <span>Capacity (optional)</span>
            <input
              value={form.capacity}
              inputMode="numeric"
              onChange={(event) =>
                setForm((previous) => ({ ...previous, capacity: event.target.value }))
              }
              placeholder="Blank = uncapped"
            />
          </label>
          <button type="submit" className="btn btn--sm" disabled={busy || !form.name.trim()}>
            Add storage area
          </button>
        </form>
      ) : null}
      {formError ? (
        <p className="feedback feedback--error feedback--inline" role="alert">
          {formError}
        </p>
      ) : null}

      {!loading && ordered.length === 0 && !migration?.required ? (
        <p className="detail__empty">
          No storage areas yet. {canManage ? 'Add the first one above.' : 'An administrator can add one.'}
        </p>
      ) : null}

      {migration?.required ? (
        <p className="feedback feedback--error" role="alert">
          This database still uses the old zone collections, so storage areas cannot be read
          yet. {migration.hint ?? 'Run the N6 migration script with --apply.'}
        </p>
      ) : null}

      <ul className="storage-areas__list">
        {ordered.map((storageArea) => {
          const capacity = capacityState(storageArea);
          const open = expanded === storageArea.id;

          return (
            <li key={storageArea.id} className="storage-areas__item">
              <button
                type="button"
                className="storage-areas__summary"
                aria-expanded={open}
                onClick={() => setExpanded(open ? null : storageArea.id)}
              >
                <span className="storage-areas__name">{storageArea.name}</span>
                <span className={`chip chip--storage-area-${capacity.tone}`}>
                  {capacity.uncapped ? 'Uncapped' : capacity.label}
                </span>
                <span className="storage-areas__members">{memberLabel(storageArea)}</span>
              </button>

              {open ? (
                <div className="storage-areas__body">
                  <div className="facts">
                    <div className="facts__row">
                      <dt>Capacity</dt>
                      <dd>
                        {capacity.uncapped ? 'No capacity limit' : `${storageArea.capacityUnits} units`}
                      </dd>
                    </div>
                    <div className="facts__row">
                      <dt>Member hubs</dt>
                      <dd>
                        {storageArea.hubs?.length
                          ? storageArea.hubs.map((hub) => hub.name ?? hub.id).join(', ')
                          : 'No hubs in this storage area'}
                      </dd>
                    </div>
                  </div>

                  {canManage ? (
                    <>
                      <div className="storage-areas__actions">
                        {editing === storageArea.id ? (
                          <>
                            <label className="field">
                              <span>Capacity (blank = uncapped)</span>
                              <input
                                value={editValue}
                                inputMode="numeric"
                                onChange={(event) => setEditValue(event.target.value)}
                              />
                            </label>
                            <button
                              type="button"
                              className="btn btn--sm"
                              disabled={busy}
                              onClick={() => submitCapacity(storageArea)}
                            >
                              Save capacity
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => setEditing(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--sm"
                            onClick={() => {
                              setEditing(storageArea.id);
                              setEditValue(
                                storageArea.capacityUnits === null ? '' : String(storageArea.capacityUnits),
                              );
                              setFormError(null);
                            }}
                          >
                            Change capacity
                          </button>
                        )}
                      </div>

                      <div className="storage-areas__subsection">
                        <h3 className="storage-areas__subheading">Hubs in this storage area</h3>
                        {storageArea.hubs?.length ? (
                          <ul className="storage-areas__hubs">
                            {storageArea.hubs.map((hub) => (
                              <li key={hub.id} className="storage-areas__hub">
                                <span>{hub.name ?? hub.id}</span>
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--sm"
                                  disabled={busy}
                                  onClick={() => onRemoveHub(storageArea.id, hub.id)}
                                >
                                  Remove
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="detail__empty">This storage area has no hubs yet.</p>
                        )}

                        {hubs.some((hub) => !storageArea.hubs?.some((member) => member.id === hub.id)) ? (
                          <label className="field">
                            <span>Add a hub</span>
                            <select
                              value=""
                              disabled={busy}
                              onChange={(event) => {
                                if (event.target.value) onAddHub(storageArea.id, event.target.value);
                              }}
                            >
                              <option value="">Select a hub…</option>
                              {hubs
                                .filter((hub) => !storageArea.hubs?.some((member) => member.id === hub.id))
                                .map((hub) => (
                                  <option key={hub.id} value={hub.id}>
                                    {hub.name} · {hub.tier}
                                  </option>
                                ))}
                            </select>
                          </label>
                        ) : (
                          <p className="detail__empty">Every hub is already in this storageArea.</p>
                        )}
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
