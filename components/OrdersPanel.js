"use client";

import { useEffect, useMemo, useState } from "react";
import { DISTRIBUTORS } from "../lib/constants.js";
import { trackingInfo } from "../lib/tracking.js";

const EMPTY_ORDER = {
  vendor: "Alliance",
  orderNumber: "",
  total: "",
  orderDate: "",
  eta: "",
  shipTo: "store",
  trackingNumber: "",
  invoicePrinted: false,
  received: false,
  notes: "",
};

function formatDate(iso) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatStamp(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function ago(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Date.now() - then) / 1000;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  const days = Math.floor(seconds / 86400);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

function shipLabel(shipTo) {
  return shipTo === "home" ? "Home" : "Store";
}

function matchesOrderHeaderQuery(order, query) {
  if (!query) return true;
  const haystack = `${order.vendor} ${order.orderNumber || ""} ${order.trackingNumber || ""} ${order.notes || ""}`.toLowerCase();
  return haystack.includes(query.trim().toLowerCase());
}

function sortOrders(list) {
  return [...list].sort((a, b) => {
    if (Boolean(a.received) !== Boolean(b.received)) return a.received ? 1 : -1;
    const byEta = (a.eta || "9999-99-99").localeCompare(b.eta || "9999-99-99");
    if (byEta) return byEta;
    const byDate = (b.orderDate || "").localeCompare(a.orderDate || "");
    if (byDate) return byDate;
    return a.vendor.localeCompare(b.vendor) || (a.orderNumber || "").localeCompare(b.orderNumber || "");
  });
}

async function errorMessage(response) {
  try {
    const data = await response.json();
    return data.error || "Something went wrong.";
  } catch {
    return "Something went wrong.";
  }
}

function TrackingActions({ trackingNumber, onCopied }) {
  const info = trackingInfo(trackingNumber);
  if (!info.copyable) return null;

  async function copyNumber(event) {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(info.number);
      onCopied?.("Tracking number copied.");
    } catch {
      onCopied?.("Could not copy the tracking number.");
    }
  }

  return (
    <div className="track-row">
      <span className="pill quiet">{info.carrier ? `${info.carrier} ${info.number}` : info.number}</span>
      <button type="button" className="linkish compact" onClick={copyNumber}>Copy</button>
      {info.url ? (
        <a
          className="linkish compact"
          href={info.url}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
        >
          Track
        </a>
      ) : null}
    </div>
  );
}

export default function OrdersPanel({
  orders,
  query,
  notify,
  onAuthLost,
  onOrdersChange,
  openCreateRef,
  onBusyChange,
  onClearQuery,
}) {
  const [statusFilter, setStatusFilter] = useState("open");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [shipFilter, setShipFilter] = useState("all");
  const [sheet, setSheet] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const vendors = useMemo(() => {
    const extra = orders
      .map((order) => order.vendor)
      .filter((name) => name && !DISTRIBUTORS.includes(name));
    return [...DISTRIBUTORS, ...[...new Set(extra)].sort((a, b) => a.localeCompare(b))];
  }, [orders]);

  const counts = useMemo(() => {
    const base = orders.filter((order) => matchesOrderHeaderQuery(order, query));
    const forStatus = base.filter((order) => {
      if (vendorFilter !== "all" && order.vendor !== vendorFilter) return false;
      if (shipFilter !== "all" && order.shipTo !== shipFilter) return false;
      return true;
    });
    const forVendor = base.filter((order) => {
      if (statusFilter === "open" && order.received) return false;
      if (statusFilter === "received" && !order.received) return false;
      if (shipFilter !== "all" && order.shipTo !== shipFilter) return false;
      return true;
    });
    const forShip = base.filter((order) => {
      if (statusFilter === "open" && order.received) return false;
      if (statusFilter === "received" && !order.received) return false;
      if (vendorFilter !== "all" && order.vendor !== vendorFilter) return false;
      return true;
    });
    return {
      open: forStatus.filter((order) => !order.received).length,
      received: forStatus.filter((order) => order.received).length,
      all: forStatus.length,
      vendors: Object.fromEntries(vendors.map((name) => [
        name,
        forVendor.filter((order) => order.vendor === name).length,
      ])),
      store: forShip.filter((order) => order.shipTo !== "home").length,
      home: forShip.filter((order) => order.shipTo === "home").length,
      shipAll: forShip.length,
    };
  }, [orders, query, statusFilter, vendorFilter, shipFilter, vendors]);

  const visible = useMemo(() => {
    return sortOrders(orders.filter((order) => {
      if (!matchesOrderHeaderQuery(order, query)) return false;
      if (vendorFilter !== "all" && order.vendor !== vendorFilter) return false;
      if (shipFilter !== "all" && order.shipTo !== shipFilter) return false;
      if (statusFilter === "open") return !order.received;
      if (statusFilter === "received") return Boolean(order.received);
      return true;
    }));
  }, [orders, query, statusFilter, vendorFilter, shipFilter]);

  useEffect(() => {
    if (!sheet && !form) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event) => {
      if (event.key === "Escape") {
        setSheet(null);
        if (!saving) setForm(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [sheet, form, saving]);

  useEffect(() => {
    if (!sheet) return;
    const fresh = orders.find((order) => order.id === sheet.id);
    if (fresh) setSheet(fresh);
  }, [orders, sheet?.id]);

  useEffect(() => {
    onBusyChange?.(Boolean(form));
    return () => onBusyChange?.(false);
  }, [form, onBusyChange]);

  function replaceOrder(next) {
    onOrdersChange(sortOrders(orders.map((order) => (order.id === next.id ? next : order))));
    setSheet((current) => (current?.id === next.id ? next : current));
  }

  async function patchOrder(order, patch, optimistic) {
    const previous = orders;
    if (optimistic) {
      onOrdersChange(sortOrders(orders.map((item) => (
        item.id === order.id ? { ...item, ...optimistic, updatedAt: new Date().toISOString() } : item
      ))));
    }
    const response = await fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (response.status === 401) {
      onAuthLost();
      return null;
    }
    if (!response.ok) {
      onOrdersChange(previous);
      notify(await errorMessage(response));
      return null;
    }
    const data = await response.json();
    replaceOrder(data.order);
    return data.order;
  }

  function openCreate() {
    setFormError("");
    setForm({ mode: "create", ...EMPTY_ORDER });
  }

  useEffect(() => {
    if (!openCreateRef) return undefined;
    openCreateRef.current = openCreate;
    return () => {
      if (openCreateRef.current === openCreate) openCreateRef.current = null;
    };
  });

  function openEdit(order) {
    setFormError("");
    setSheet(null);
    setForm({ mode: "edit", ...order });
  }

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveForm(event) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    setFormError("");
    const payload = {
      vendor: form.vendor,
      orderNumber: form.orderNumber || "",
      total: form.total || "",
      orderDate: form.orderDate || "",
      eta: form.eta || "",
      shipTo: form.shipTo === "home" ? "home" : "store",
      trackingNumber: form.trackingNumber || "",
      invoicePrinted: Boolean(form.invoicePrinted),
      received: Boolean(form.received),
      notes: form.notes || "",
    };
    const response = await fetch(form.mode === "create" ? "/api/orders" : `/api/orders/${form.id}`, {
      method: form.mode === "create" ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setSaving(false);
    if (response.status === 401) {
      onAuthLost();
      return;
    }
    if (!response.ok) {
      setFormError(await errorMessage(response));
      return;
    }
    const data = await response.json();
    onOrdersChange(sortOrders([...orders.filter((item) => item.id !== data.order.id), data.order]));
    setForm(null);
    notify(form.mode === "create" ? "Order added." : "Order saved.");
  }

  const summary = statusFilter === "open"
    ? `${visible.length} open ${visible.length === 1 ? "order" : "orders"}`
    : statusFilter === "received"
      ? `${visible.length} received ${visible.length === 1 ? "order" : "orders"}`
      : `${visible.length} ${visible.length === 1 ? "order" : "orders"}`;

  return (
    <>
      <div className="filters">
        <div className="scroller" role="toolbar" aria-label="Filter orders by status">
          <button type="button" className={statusFilter === "open" ? "chip on" : "chip"} onClick={() => setStatusFilter("open")}>
            Open {counts.open}
          </button>
          <button type="button" className={statusFilter === "received" ? "chip on" : "chip"} onClick={() => setStatusFilter("received")}>
            Received {counts.received}
          </button>
          <button type="button" className={statusFilter === "all" ? "chip on" : "chip"} onClick={() => setStatusFilter("all")}>
            All {counts.all}
          </button>
        </div>
        <div className="scroller" role="toolbar" aria-label="Filter orders by vendor">
          <button type="button" className={vendorFilter === "all" ? "chip on" : "chip"} onClick={() => setVendorFilter("all")}>
            All vendors
          </button>
          {vendors.map((name) => (
            <button
              key={name}
              type="button"
              className={vendorFilter === name ? "chip on" : "chip"}
              onClick={() => setVendorFilter(name)}
            >
              {name} {counts.vendors[name] || 0}
            </button>
          ))}
        </div>
        <div className="scroller" role="toolbar" aria-label="Filter orders by ship to">
          <button type="button" className={shipFilter === "all" ? "chip on" : "chip"} onClick={() => setShipFilter("all")}>
            All {counts.shipAll}
          </button>
          <button type="button" className={shipFilter === "store" ? "chip on" : "chip"} onClick={() => setShipFilter("store")}>
            Store {counts.store}
          </button>
          <button type="button" className={shipFilter === "home" ? "chip on" : "chip"} onClick={() => setShipFilter("home")}>
            Home {counts.home}
          </button>
        </div>
      </div>

      <p className="summary">{summary}</p>

      <section className="grid" aria-label="Orders">
        {visible.length === 0 ? (
          <div className="empty">
            <h2>{query.trim() ? "No matching orders" : statusFilter === "open" ? "No open orders" : "Nothing in this lane"}</h2>
            <p>
              {query.trim()
                ? "Clear the search or filters to see more orders."
                : "Whole distributor orders live here. Received orders stay saved under Received."}
            </p>
            <button
              className="btn secondary"
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setVendorFilter("all");
                setShipFilter("all");
                onClearQuery?.();
              }}
            >
              Show every order
            </button>
          </div>
        ) : visible.map((order) => (
          <article key={order.id} className="card" data-stage={order.received ? "received" : "ordered"}>
            <div className="spine" aria-hidden="true" />
            <div className="card-body">
              <div className="card-top">
                <div className="order-toggles">
                  <button
                    type="button"
                    className={order.invoicePrinted ? "toggle on" : "toggle"}
                    aria-pressed={order.invoicePrinted}
                    onClick={(event) => {
                      event.stopPropagation();
                      patchOrder(order, { invoicePrinted: !order.invoicePrinted }, { invoicePrinted: !order.invoicePrinted });
                    }}
                  >
                    Invoice printed
                  </button>
                  <button
                    type="button"
                    className={order.received ? "toggle on" : "toggle"}
                    aria-pressed={order.received}
                    onClick={(event) => {
                      event.stopPropagation();
                      patchOrder(
                        order,
                        { received: !order.received },
                        { received: !order.received, receivedAt: !order.received ? new Date().toISOString() : "" },
                      );
                    }}
                  >
                    Order received
                  </button>
                </div>
                <button
                  type="button"
                  className="edit"
                  onClick={(event) => {
                    event.stopPropagation();
                    openEdit(order);
                  }}
                >
                  Edit
                </button>
              </div>
              <div
                className="card-main"
                role="button"
                tabIndex={0}
                aria-label={`Open order ${order.vendor}${order.orderNumber ? ` ${order.orderNumber}` : ""}`}
                onClick={() => setSheet(order)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSheet(order);
                  }
                }}
              >
                <h2>{order.vendor}</h2>
                <p className="artist">{order.orderNumber ? `Order ${order.orderNumber}` : "No order number yet"}</p>
                <div className="meta">
                  <span className={`pill ship-${order.shipTo === "home" ? "home" : "store"}`}>{shipLabel(order.shipTo)}</span>
                  {order.total ? <span className="pill quiet">${order.total}</span> : null}
                  {order.linkedCount ? (
                    <span className="pill quiet">{order.linkedCount} {order.linkedCount === 1 ? "title" : "titles"}</span>
                  ) : null}
                </div>
                <div className="dates">
                  {order.orderDate ? <span className="pill order">Ordered {formatDate(order.orderDate)}</span> : null}
                  {order.eta ? <span className="pill quiet">ETA {formatDate(order.eta)}</span> : null}
                </div>
                {order.trackingNumber ? <TrackingActions trackingNumber={order.trackingNumber} onCopied={notify} /> : null}
                {order.notes ? <p className="notes">{order.notes}</p> : null}
                <p className="when">Updated {ago(order.updatedAt)}</p>
              </div>
            </div>
          </article>
        ))}
      </section>

      {sheet ? (
        <div className="overlay" onClick={() => setSheet(null)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="grab" />
            <h2 id="order-title">{sheet.vendor}</h2>
            <p className="sub">{sheet.orderNumber ? `Order ${sheet.orderNumber}` : "No order number yet"}</p>
            <div className="detail-grid">
              {sheet.total ? <p><strong>Total</strong> ${sheet.total}</p> : null}
              {sheet.orderDate ? <p><strong>Ordered</strong> {formatDate(sheet.orderDate)}</p> : null}
              {sheet.eta ? <p><strong>ETA</strong> {formatDate(sheet.eta)}</p> : null}
              <p><strong>Ship to</strong> {shipLabel(sheet.shipTo)}</p>
              <p><strong>Invoice</strong> {sheet.invoicePrinted ? "Printed" : "Not printed"}</p>
              <p><strong>Received</strong> {sheet.received ? (sheet.receivedAt ? formatStamp(sheet.receivedAt) : "Yes") : "Still open"}</p>
            </div>
            {sheet.trackingNumber ? <TrackingActions trackingNumber={sheet.trackingNumber} onCopied={notify} /> : null}
            {sheet.notes ? <p className="notes detail-notes">{sheet.notes}</p> : null}
            <div className="linked-block">
              <h3>Linked titles</h3>
              {sheet.linkedTitles?.length ? (
                <ul className="linked-list">
                  {sheet.linkedTitles.map((title) => (
                    <li key={title.id}>
                      <strong>{title.title}</strong>
                      <span>{title.artist} · {title.format} · {title.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="quiet-copy">
                  {sheet.orderNumber
                    ? "No titles on the board use this vendor and order number yet."
                    : "Add an order number to match titles that share this vendor and reference."}
                </p>
              )}
            </div>
            <div className="stamps">
              <span>Added {formatStamp(sheet.createdAt)}</span>
              <span>Updated {formatStamp(sheet.updatedAt)}</span>
            </div>
            <div className="sheet-links">
              <button className="btn secondary" type="button" onClick={() => setSheet(null)}>Close</button>
              <button className="btn" type="button" onClick={() => openEdit(sheet)}>Edit</button>
            </div>
          </div>
        </div>
      ) : null}

      {form ? (
        <form className="form-sheet" onSubmit={saveForm}>
          <div className="form-head">
            <div>
              <h2>{form.mode === "create" ? "Add order" : "Edit order"}</h2>
              <p>{form.mode === "create" ? "A whole distributor order. Titles stay on their own cards." : form.vendor}</p>
            </div>
            <button className="icon-btn" type="button" onClick={() => setForm(null)} aria-label="Close form">
              ×
            </button>
          </div>
          <div className="form-body">
            {formError ? <p className="banner">{formError}</p> : null}
            <label>
              Vendor
              <input
                value={form.vendor}
                onChange={(event) => updateField("vendor", event.target.value)}
                required
                maxLength={80}
                placeholder="Alliance, URP, Sub Pop, or another vendor"
              />
              <div className="vendor-picks" role="group" aria-label="Vendor suggestions">
                {vendors.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={form.vendor === name ? "chip on" : "chip"}
                    onClick={() => updateField("vendor", name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </label>
            <label>
              Order number
              <input
                value={form.orderNumber || ""}
                onChange={(event) => updateField("orderNumber", event.target.value)}
                maxLength={80}
                placeholder="Distributor PO or invoice"
              />
            </label>
            <label>
              Total
              <input
                value={form.total || ""}
                onChange={(event) => updateField("total", event.target.value)}
                inputMode="decimal"
                placeholder="Optional, like 248.50"
              />
            </label>
            <label>
              Order date
              <input type="date" value={form.orderDate || ""} onChange={(event) => updateField("orderDate", event.target.value)} />
            </label>
            <label>
              ETA
              <input type="date" value={form.eta || ""} onChange={(event) => updateField("eta", event.target.value)} />
            </label>
            <label>
              Ship to
              <div className="seg" role="radiogroup" aria-label="Ship to">
                {["store", "home"].map((place) => (
                  <button
                    key={place}
                    type="button"
                    role="radio"
                    aria-checked={form.shipTo === place}
                    className={form.shipTo === place ? "on" : ""}
                    onClick={() => updateField("shipTo", place)}
                  >
                    {shipLabel(place)}
                  </button>
                ))}
              </div>
            </label>
            <label>
              Tracking number
              <input
                value={form.trackingNumber || ""}
                onChange={(event) => updateField("trackingNumber", event.target.value)}
                maxLength={80}
                placeholder="Optional"
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={Boolean(form.invoicePrinted)}
                onChange={(event) => updateField("invoicePrinted", event.target.checked)}
              />
              <span>Invoice printed</span>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={Boolean(form.received)}
                onChange={(event) => updateField("received", event.target.checked)}
              />
              <span>Order received</span>
            </label>
            <p className="field-hint">Marking the whole order received does not change title stages on New releases or On order.</p>
            <label>
              Notes
              <textarea value={form.notes || ""} maxLength={2000} onChange={(event) => updateField("notes", event.target.value)} />
            </label>
            {form.mode === "edit" ? (
              <div className="stamps">
                <span>Added {formatStamp(form.createdAt)}</span>
                <span>Updated {formatStamp(form.updatedAt)}</span>
                {form.receivedAt ? <span>Received {formatStamp(form.receivedAt)}</span> : null}
              </div>
            ) : null}
          </div>
          <div className="form-bar">
            <button className="btn secondary" type="button" onClick={() => setForm(null)}>Cancel</button>
            <button className="btn" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          </div>
        </form>
      ) : null}

    </>
  );
}
