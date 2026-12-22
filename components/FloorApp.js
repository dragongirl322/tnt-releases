"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DISTRIBUTORS,
  FORMATS,
  ON_ORDER_STATUSES,
  READY_STATUSES,
  STAGES,
  STATUSES,
  canonicalStatus,
  stageByStatus,
  statusIndex,
} from "../lib/constants.js";
import { applyOrderDate, binsSchedule, formatOrderLabel } from "../lib/dates.js";
import OrdersPanel from "./OrdersPanel.js";

const EMPTY_FORM = {
  title: "",
  artist: "",
  distributor: "Alliance",
  format: "LP",
  streetDate: "",
  eta: "",
  orderDate: "",
  qtyOrdered: 1,
  status: "Watch",
  notes: "",
  extraMonth: false,
  kind: "new release",
  barcode: "",
  orderRef: "",
  unitCost: "",
};

const EMPTY_REORDER = {
  title: "",
  artist: "",
  distributor: "Alliance",
  format: "LP",
  streetDate: "",
  eta: "",
  orderDate: "",
  qtyOrdered: 1,
  status: "Ordered",
  notes: "",
  extraMonth: false,
  kind: "reorder",
  barcode: "",
  orderRef: "",
  unitCost: "",
};

function rowKind(release) {
  return release?.kind === "reorder" ? "reorder" : "new release";
}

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

function sortReleases(list) {
  return [...list].sort((a, b) => {
    const byStage = statusIndex(a.status) - statusIndex(b.status);
    if (byStage) return byStage;
    const byDate = (a.streetDate || "9999-99-99").localeCompare(b.streetDate || "9999-99-99");
    if (byDate) return byDate;
    return a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title);
  });
}

function sortReorders(list) {
  return [...list].sort((a, b) => {
    const byStage = statusIndex(a.status) - statusIndex(b.status);
    if (byStage) return byStage;
    const byDate = (a.orderDate || "9999-99-99").localeCompare(b.orderDate || "9999-99-99");
    if (byDate) return byDate;
    return a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title);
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

function matchesQuery(release, query) {
  if (!query) return true;
  const haystack = `${release.title} ${release.artist} ${release.format} ${release.notes} ${release.barcode || ""}`.toLowerCase();
  return haystack.includes(query.trim().toLowerCase());
}

function matchesOrderQuery(release, query) {
  if (!query) return true;
  const haystack = `${release.title} ${release.artist} ${release.format} ${release.notes} ${release.barcode || ""} ${release.orderRef || ""}`.toLowerCase();
  return haystack.includes(query.trim().toLowerCase());
}

function binsCopy(schedule) {
  const when = formatDate(schedule.moveDate);
  if (schedule.state === "due" && schedule.days === 0) return "Move to bins today";
  if (schedule.state === "due") return `Move to bins · ${when}`;
  if (schedule.state === "soon") return `Out of New Releases ${when} · soon`;
  return `Out of New Releases ${when}`;
}

function streetHint(draft) {
  if (!draft?.streetDate) {
    return "New Releases runs 3 months from the street date. Leave this blank if you don't have one yet.";
  }
  const schedule = binsSchedule(draft.streetDate, draft.extraMonth);
  if (!schedule.moveDate) return "Use a real date, or leave it blank.";
  const when = formatDate(schedule.moveDate);
  return draft.extraMonth
    ? `Out of New Releases ${when}, including one extra month.`
    : `Out of New Releases ${when}.`;
}

function BinsLine({ release, onExtraMonth }) {
  const schedule = binsSchedule(release.streetDate, release.extraMonth);
  const keep = !release.extraMonth && (schedule.state === "soon" || schedule.state === "due");
  const undo = Boolean(release.extraMonth);
  if (schedule.state === "missing" && !undo) {
    return <p className="bins missing">No street date</p>;
  }
  return (
    <div className={`bins ${schedule.state}`}>
      <span>{schedule.state === "missing" ? "No street date" : binsCopy(schedule)}</span>
      {release.extraMonth ? <span className="tag">Extra month</span> : null}
      {keep ? (
        <button
          type="button"
          className="bins-action"
          onClick={(event) => {
            event.stopPropagation();
            onExtraMonth(release, true);
          }}
        >
          Keep one more month
        </button>
      ) : null}
      {undo ? (
        <button
          type="button"
          className="bins-action"
          onClick={(event) => {
            event.stopPropagation();
            onExtraMonth(release, false);
          }}
        >
          Undo extra month
        </button>
      ) : null}
    </div>
  );
}

export default function FloorApp() {
  const [booting, setBooting] = useState(true);
  const [pinRequired, setPinRequired] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [tab, setTab] = useState("releases");
  const [releases, setReleases] = useState([]);
  const [reorders, setReorders] = useState([]);
  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [distributor, setDistributor] = useState("all");
  const [orderStatus, setOrderStatus] = useState("open");
  const [orderDistributor, setOrderDistributor] = useState("all");
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [toast, setToast] = useState("");
  const [loadError, setLoadError] = useState("");
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const openOrderForm = useRef(null);

  function notify(message) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2800);
  }

  async function load({ silent = false } = {}) {
    const [boardResponse, orderResponse, headersResponse] = await Promise.all([
      fetch("/api/releases"),
      fetch("/api/releases?kind=reorder"),
      fetch("/api/orders"),
    ]);
    if (boardResponse.status === 401 || orderResponse.status === 401 || headersResponse.status === 401) {
      setUnlocked(false);
      return;
    }
    if (!boardResponse.ok || !orderResponse.ok || !headersResponse.ok) {
      const failed = !boardResponse.ok ? boardResponse : (!orderResponse.ok ? orderResponse : headersResponse);
      if (!silent) setLoadError(await errorMessage(failed));
      return;
    }
    const board = await boardResponse.json();
    const reorderData = await orderResponse.json();
    const headerData = await headersResponse.json();
    setReleases(sortReleases((board.releases || []).filter((release) => rowKind(release) !== "reorder")));
    setReorders(sortReorders(reorderData.releases || []));
    setOrders(headerData.orders || []);
    setLoadError("");
  }

  function selectTab(next) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "on-order") url.searchParams.set("tab", "on-order");
    else if (next === "orders") url.searchParams.set("tab", "orders");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const response = await fetch("/api/session");
        const session = await response.json();
        if (cancel) return;
        setPinRequired(Boolean(session.pinRequired));
        setUnlocked(Boolean(session.unlocked));
        const requested = new URLSearchParams(window.location.search).get("tab");
        setTab(requested === "on-order" ? "on-order" : requested === "orders" ? "orders" : "releases");
        if (session.unlocked) await load();
      } catch {
        if (!cancel) setLoadError("Could not reach the floor board.");
      } finally {
        if (!cancel) setBooting(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!unlocked) return undefined;
    const timer = window.setInterval(() => {
      if (!form && !orderFormOpen) load({ silent: true });
    }, 20000);
    const onFocus = () => {
      if (!form && !orderFormOpen) load({ silent: true });
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [unlocked, form, orderFormOpen]);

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

  const counts = useMemo(() => {
    const base = releases.filter((release) => matchesQuery(release, query));
    const forStatus = base.filter((release) => distributor === "all" || release.distributor === distributor);
    const forDistributor = base.filter((release) => {
      if (statusFilter === "all") return true;
      if (statusFilter === "ready") return READY_STATUSES.includes(release.status);
      return canonicalStatus(release.status) === statusFilter;
    });
    return {
      all: forStatus.length,
      ready: forStatus.filter((release) => READY_STATUSES.includes(release.status)).length,
      statuses: Object.fromEntries(STAGES.map((stage) => [
        stage.label,
        forStatus.filter((release) => canonicalStatus(release.status) === stage.label).length,
      ])),
      distributors: Object.fromEntries(DISTRIBUTORS.map((name) => [
        name,
        forDistributor.filter((release) => release.distributor === name).length,
      ])),
    };
  }, [releases, query, distributor, statusFilter]);

  const visible = useMemo(() => {
    return releases.filter((release) => {
      if (rowKind(release) === "reorder") return false;
      if (!matchesQuery(release, query)) return false;
      if (distributor !== "all" && release.distributor !== distributor) return false;
      if (statusFilter === "ready") return READY_STATUSES.includes(release.status);
      if (statusFilter !== "all") return canonicalStatus(release.status) === statusFilter;
      return true;
    });
  }, [releases, query, distributor, statusFilter]);

  const openOrderCount = useMemo(
    () => reorders.filter((release) => ON_ORDER_STATUSES.includes(release.status)).length,
    [reorders],
  );

  const orderCounts = useMemo(() => {
    const base = reorders.filter((release) => matchesOrderQuery(release, query));
    const forStatus = base.filter((release) => orderDistributor === "all" || release.distributor === orderDistributor);
    const forDistributor = base.filter((release) => {
      if (orderStatus === "all") return true;
      if (orderStatus === "open") return ON_ORDER_STATUSES.includes(release.status);
      return canonicalStatus(release.status) === orderStatus;
    });
    return {
      open: forStatus.filter((release) => ON_ORDER_STATUSES.includes(release.status)).length,
      all: forStatus.length,
      statuses: Object.fromEntries(STAGES.map((stage) => [
        stage.label,
        forStatus.filter((release) => canonicalStatus(release.status) === stage.label).length,
      ])),
      distributors: Object.fromEntries(DISTRIBUTORS.map((name) => [
        name,
        forDistributor.filter((release) => release.distributor === name).length,
      ])),
    };
  }, [reorders, query, orderDistributor, orderStatus]);

  const visibleOrders = useMemo(() => {
    return reorders.filter((release) => {
      if (rowKind(release) !== "reorder") return false;
      if (!matchesOrderQuery(release, query)) return false;
      if (orderDistributor !== "all" && release.distributor !== orderDistributor) return false;
      if (orderStatus === "open") return ON_ORDER_STATUSES.includes(release.status);
      if (orderStatus !== "all") return canonicalStatus(release.status) === orderStatus;
      return true;
    });
  }, [reorders, query, orderDistributor, orderStatus]);

  async function unlock(event) {
    event.preventDefault();
    setPinBusy(true);
    setPinError("");
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      if (!response.ok) {
        setPinError(await errorMessage(response));
        return;
      }
      setUnlocked(true);
      setPin("");
      await load();
    } catch {
      setPinError("Could not check the PIN.");
    } finally {
      setPinBusy(false);
    }
  }

  async function lockBoard() {
    await fetch("/api/auth", { method: "DELETE" });
    setUnlocked(false);
    setReleases([]);
    setReorders([]);
    setOrders([]);
    setSheet(null);
    setForm(null);
  }

  async function moveTo(release, status) {
    if (release.status === status) {
      setSheet(null);
      return;
    }
    const reorder = rowKind(release) === "reorder";
    const source = reorder ? reorders : releases;
    const sort = reorder ? sortReorders : sortReleases;
    const setList = reorder ? setReorders : setReleases;
    const previous = source;
    const orderDate = applyOrderDate(release, { status });
    setList(sort(source.map((item) => (
      item.id === release.id
        ? { ...item, status, orderDate, updatedAt: new Date().toISOString() }
        : item
    ))));
    setSheet(null);
    const response = await fetch(`/api/releases/${release.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (response.status === 401) {
      setUnlocked(false);
      return;
    }
    if (!response.ok) {
      setList(previous);
      notify(await errorMessage(response));
      return;
    }
    const data = await response.json();
    setList((list) => sort(list.map((item) => (
      item.id === data.release.id ? data.release : item
    ))));
  }

  async function setExtraMonth(release, extraMonth) {
    if (Boolean(release.extraMonth) === extraMonth) return;
    const previous = releases;
    setReleases(sortReleases(releases.map((item) => (
      item.id === release.id
        ? { ...item, extraMonth, updatedAt: new Date().toISOString() }
        : item
    ))));
    const response = await fetch(`/api/releases/${release.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ extraMonth }),
    });
    if (response.status === 401) {
      setUnlocked(false);
      return;
    }
    if (!response.ok) {
      setReleases(previous);
      notify(await errorMessage(response));
      return;
    }
    const data = await response.json();
    setReleases((list) => sortReleases(list.map((item) => (
      item.id === data.release.id ? data.release : item
    ))));
  }

  function openCreate() {
    setFormError("");
    setConfirmDelete(false);
    if (tab === "orders") {
      openOrderForm.current?.();
      return;
    }
    setForm({ mode: "create", ...(tab === "on-order" ? EMPTY_REORDER : EMPTY_FORM) });
  }

  function openEdit(release) {
    setFormError("");
    setConfirmDelete(false);
    setSheet(null);
    setForm({ mode: "edit", ...release });
  }

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseStatus(label) {
    setForm((current) => {
      if (!current) return current;
      return { ...current, status: label, orderDate: applyOrderDate(current, { status: label }) };
    });
  }

  async function saveForm(event) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    setFormError("");
    const payload = {
      title: form.title,
      artist: form.artist,
      distributor: form.distributor,
      format: form.format,
      streetDate: form.streetDate,
      eta: form.eta,
      orderDate: form.orderDate || "",
      qtyOrdered: Number(form.qtyOrdered),
      status: form.status,
      notes: form.notes,
      extraMonth: rowKind(form) === "reorder" ? false : Boolean(form.extraMonth),
      kind: rowKind(form),
      barcode: form.barcode || "",
      orderRef: form.orderRef || "",
      unitCost: form.unitCost || "",
    };
    const response = await fetch(form.mode === "create" ? "/api/releases" : `/api/releases/${form.id}`, {
      method: form.mode === "create" ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setSaving(false);
    if (response.status === 401) {
      setUnlocked(false);
      return;
    }
    if (!response.ok) {
      setFormError(await errorMessage(response));
      return;
    }
    const data = await response.json();
    if (rowKind(data.release) === "reorder") {
      setReorders((list) => sortReorders([...list.filter((item) => item.id !== data.release.id), data.release]));
      setReleases((list) => list.filter((item) => item.id !== data.release.id));
    } else {
      setReleases((list) => sortReleases([...list.filter((item) => item.id !== data.release.id), data.release]));
      setReorders((list) => list.filter((item) => item.id !== data.release.id));
    }
    setForm(null);
    const reorder = rowKind(data.release) === "reorder";
    notify(form.mode === "create"
      ? (reorder ? "Reorder added." : "Release added.")
      : (reorder ? "Reorder saved." : "Release saved."));
  }

  async function removeRelease() {
    if (!form?.id) return;
    setSaving(true);
    const response = await fetch(`/api/releases/${form.id}`, { method: "DELETE" });
    setSaving(false);
    if (response.status === 401) {
      setUnlocked(false);
      return;
    }
    if (!response.ok && response.status !== 204) {
      setFormError(await errorMessage(response));
      return;
    }
    if (rowKind(form) === "reorder") {
      setReorders((list) => list.filter((item) => item.id !== form.id));
    } else {
      setReleases((list) => list.filter((item) => item.id !== form.id));
    }
    setForm(null);
    notify(rowKind(form) === "reorder" ? "Reorder removed." : "Release removed.");
  }

  if (booting) return <div className="boot">Opening the floor board…</div>;

  if (!unlocked) {
    return (
      <main className="pin">
        <form onSubmit={unlock}>
          <div className="mark" aria-hidden="true" />
          <h1><span>TNT</span> RELEASES</h1>
          <p>TNT Music Edmonds. Enter the store PIN to open the floor board.</p>
          {pinError ? <p className="banner">{pinError}</p> : null}
          <label>
            Store PIN
            <input
              type="password"
              inputMode="text"
              autoComplete="current-password"
              autoFocus
              value={pin}
              onChange={(event) => setPin(event.target.value)}
            />
          </label>
          <button className="btn" type="submit" disabled={pinBusy || !pin.trim()}>
            {pinBusy ? "Checking…" : "Unlock"}
          </button>
        </form>
      </main>
    );
  }

  const summary = statusFilter === "ready"
    ? `${visible.length} ready to advertise`
    : `${visible.length} on the board`;

  return (
    <main className="app">
      <header className="top">
        <div className="mark" aria-hidden="true" />
        <div className="brand">
          <h1><span>TNT</span> RELEASES</h1>
          <p>TNT Music Edmonds</p>
        </div>
        {pinRequired ? (
          <button className="icon-btn" type="button" onClick={lockBoard} aria-label="Lock board">
            ⌁
          </button>
        ) : null}
        <button
          className="icon-btn primary"
          type="button"
          onClick={openCreate}
          aria-label={tab === "orders" ? "Add order" : tab === "on-order" ? "Add reorder" : "Add release"}
        >
          +
        </button>
      </header>

      <div className="tabs" role="tablist" aria-label="Board">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "releases"}
          className={tab === "releases" ? "on" : ""}
          onClick={() => selectTab("releases")}
        >
          New releases
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "on-order"}
          className={tab === "on-order" ? "on" : ""}
          onClick={() => selectTab("on-order")}
        >
          On order{openOrderCount ? ` ${openOrderCount}` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "orders"}
          className={tab === "orders" ? "on" : ""}
          onClick={() => selectTab("orders")}
        >
          Orders{orders.filter((order) => !order.received).length ? ` ${orders.filter((order) => !order.received).length}` : ""}
        </button>
      </div>

      <input
        className="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={
          tab === "orders"
            ? "Search vendor, order #, tracking, or notes"
            : tab === "on-order"
              ? "Search title, artist, or barcode"
              : "Search title or artist"
        }
        aria-label={
          tab === "orders"
            ? "Search vendor, order number, tracking, or notes"
            : tab === "on-order"
              ? "Search title, artist, or barcode"
              : "Search title or artist"
        }
      />

      {loadError ? <p className="banner">{loadError}</p> : null}

      {tab === "orders" ? (
        <OrdersPanel
          orders={orders}
          query={query}
          notify={notify}
          onAuthLost={() => setUnlocked(false)}
          onOrdersChange={setOrders}
          openCreateRef={openOrderForm}
          onBusyChange={setOrderFormOpen}
          onClearQuery={() => setQuery("")}
        />
      ) : tab === "on-order" ? (
        <>
          <div className="filters">
            <div className="scroller" role="toolbar" aria-label="Filter reorders by status">
              <button type="button" className={orderStatus === "open" ? "chip on" : "chip"} onClick={() => setOrderStatus("open")}>
                Open {orderCounts.open}
              </button>
              <button type="button" className={orderStatus === "all" ? "chip on" : "chip"} onClick={() => setOrderStatus("all")}>
                All {orderCounts.all}
              </button>
              {STAGES.map((stage) => (
                <button
                  key={stage.id}
                  type="button"
                  className={orderStatus === stage.label ? "chip on" : "chip"}
                  onClick={() => setOrderStatus(stage.label)}
                >
                  {stage.label} {orderCounts.statuses[stage.label]}
                </button>
              ))}
            </div>
            <div className="scroller" role="toolbar" aria-label="Filter reorders by distributor">
              <button type="button" className={orderDistributor === "all" ? "chip on" : "chip"} onClick={() => setOrderDistributor("all")}>
                All distributors
              </button>
              {DISTRIBUTORS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={orderDistributor === name ? "chip on" : "chip"}
                  onClick={() => setOrderDistributor(name)}
                >
                  {name} {orderCounts.distributors[name]}
                </button>
              ))}
            </div>
          </div>
          <p className="summary">
            {orderStatus === "open" ? `${visibleOrders.length} still on order` : `${visibleOrders.length} reorders`}
          </p>
          <section className="grid" aria-label="Reorders">
            {visibleOrders.length === 0 ? (
              <div className="empty">
                <h2>Nothing on order</h2>
                <p>Catalog reorders live here. They stay off the New releases board.</p>
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => {
                    setOrderStatus("all");
                    setOrderDistributor("all");
                    setQuery("");
                  }}
                >
                  Show every reorder
                </button>
              </div>
            ) : visibleOrders.map((release) => {
              const stage = stageByStatus(release.status);
              const stageNumber = statusIndex(release.status);
              const selectedStatus = STATUSES.includes(canonicalStatus(release.status))
                ? canonicalStatus(release.status)
                : STAGES[0].label;
              return (
                <article key={release.id} className="card" data-stage={stage.id}>
                  <div className="spine" aria-hidden="true" />
                  <div className="card-body">
                    <div className="card-top">
                      <select
                        className="status-select"
                        aria-label={`Status for ${release.title}`}
                        value={selectedStatus}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => {
                          event.stopPropagation();
                          const next = event.target.value;
                          if (next === selectedStatus) return;
                          moveTo(release, next);
                        }}
                      >
                        {STAGES.map((item) => (
                          <option key={item.id} value={item.label}>{item.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="edit"
                        onClick={(event) => {
                          event.stopPropagation();
                          openEdit(release);
                        }}
                      >
                        Edit
                      </button>
                    </div>
                    <div
                      className="card-main"
                      role="button"
                      tabIndex={0}
                      aria-label={`Move stage for ${release.title}`}
                      onClick={() => setSheet(release)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSheet(release);
                        }
                      }}
                    >
                      <h2>{release.title}</h2>
                      <p className="artist">{release.artist}</p>
                      <div className="meta">
                        <span className="pill quiet">{release.format}</span>
                        <span className={`pill dist-${release.distributor === "Sub Pop" ? "subpop" : release.distributor.toLowerCase()}`}>
                          {release.distributor}
                        </span>
                        <span className="pill quiet">Qty {release.qtyOrdered}</span>
                        {release.unitCost ? <span className="pill quiet">${release.unitCost}</span> : null}
                      </div>
                      <div className="dates">
                        {release.orderDate ? <span className="pill order">{formatOrderLabel(release.orderDate)}</span> : null}
                        {release.eta ? <span className="pill quiet">ETA {formatDate(release.eta)}</span> : null}
                        {release.orderRef ? <span className="pill quiet">Ref {release.orderRef}</span> : null}
                      </div>
                      {release.barcode ? <p className="barcode">{release.barcode}</p> : null}
                      {release.notes ? <p className="notes">{release.notes}</p> : null}
                      <div className="pipes" aria-hidden="true">
                        {STAGES.map((item, index) => (
                          <span key={item.id} className={index <= stageNumber ? "on" : ""} />
                        ))}
                      </div>
                      <p className="when">Updated {ago(release.updatedAt)}</p>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        </>
      ) : (
      <>
      <div className="filters">
        <div className="scroller" role="toolbar" aria-label="Filter by status">
          <button type="button" className={statusFilter === "all" ? "chip on" : "chip"} onClick={() => setStatusFilter("all")}>
            All {counts.all}
          </button>
          <button
            type="button"
            className={statusFilter === "ready" ? "chip ready on" : "chip ready"}
            onClick={() => setStatusFilter("ready")}
          >
            Ready to advertise {counts.ready}
          </button>
          {STAGES.map((stage) => (
            <button
              key={stage.id}
              type="button"
              className={statusFilter === stage.label ? "chip on" : "chip"}
              onClick={() => setStatusFilter(stage.label)}
            >
              {stage.label} {counts.statuses[stage.label]}
            </button>
          ))}
        </div>
        <div className="scroller" role="toolbar" aria-label="Filter by distributor">
          <button type="button" className={distributor === "all" ? "chip on" : "chip"} onClick={() => setDistributor("all")}>
            All distributors
          </button>
          {DISTRIBUTORS.map((name) => (
            <button
              key={name}
              type="button"
              className={distributor === name ? "chip on" : "chip"}
              onClick={() => setDistributor(name)}
            >
              {name} {counts.distributors[name]}
            </button>
          ))}
        </div>
      </div>

      <p className="summary">{summary}</p>

      <section className="grid" aria-label="Releases">
        {visible.length === 0 ? (
          <div className="empty">
            <h2>Nothing in this lane</h2>
            <p>Clear the filters or add a release the floor is tracking.</p>
            <button
              className="btn secondary"
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setDistributor("all");
                setQuery("");
              }}
            >
              Show everything
            </button>
          </div>
        ) : visible.map((release) => {
          const stage = stageByStatus(release.status);
          const stageNumber = statusIndex(release.status);
          const selectedStatus = STATUSES.includes(canonicalStatus(release.status))
            ? canonicalStatus(release.status)
            : STAGES[0].label;
          return (
            <article key={release.id} className="card" data-stage={stage.id}>
              <div className="spine" aria-hidden="true" />
              <div className="card-body">
                <div className="card-top">
                  <select
                    className="status-select"
                    aria-label={`Status for ${release.title}`}
                    value={selectedStatus}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => {
                      event.stopPropagation();
                      const next = event.target.value;
                      if (next === selectedStatus) return;
                      moveTo(release, next);
                    }}
                  >
                    {STAGES.map((item) => (
                      <option key={item.id} value={item.label}>{item.label}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="edit"
                    onClick={(event) => {
                      event.stopPropagation();
                      openEdit(release);
                    }}
                  >
                    Edit
                  </button>
                </div>
                <div
                  className="card-main"
                  role="button"
                  tabIndex={0}
                  aria-label={`Move stage for ${release.title}`}
                  onClick={() => setSheet(release)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSheet(release);
                    }
                  }}
                >
                  <h2>{release.title}</h2>
                  <p className="artist">{release.artist}</p>
                  <div className="meta">
                    <span className="pill quiet">{release.format}</span>
                    <span className={`pill dist-${release.distributor === "Sub Pop" ? "subpop" : release.distributor.toLowerCase()}`}>
                      {release.distributor}
                    </span>
                    <span className="pill quiet">Qty {release.qtyOrdered}</span>
                  </div>
                  <div className="dates">
                    {release.orderDate ? <span className="pill order">{formatOrderLabel(release.orderDate)}</span> : null}
                    {release.streetDate ? <span className="pill quiet">Street {formatDate(release.streetDate)}</span> : null}
                    {release.eta ? <span className="pill quiet">ETA {formatDate(release.eta)}</span> : null}
                  </div>
                  {release.barcode ? <p className="barcode">{release.barcode}</p> : null}
                  {release.notes ? <p className="notes">{release.notes}</p> : null}
                  <div className="pipes" aria-hidden="true">
                    {STAGES.map((item, index) => (
                      <span key={item.id} className={index <= stageNumber ? "on" : ""} />
                    ))}
                  </div>
                  <p className="when">Updated {ago(release.updatedAt)}</p>
                </div>
                <BinsLine release={release} onExtraMonth={setExtraMonth} />
              </div>
            </article>
          );
        })}
      </section>
      </>
      )}

      {sheet ? (
        <div className="overlay" onClick={() => setSheet(null)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stage-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="grab" />
            <h2 id="stage-title">Move stage</h2>
            <p className="sub">{sheet.artist}, {sheet.title}</p>
            <div className="stage-list">
              {STAGES.map((stage, index) => {
                const current = canonicalStatus(sheet.status) === stage.label;
                const next = index === statusIndex(sheet.status) + 1;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    className={`stage${current ? " current" : ""}${next ? " next" : ""}`}
                    onClick={() => moveTo(sheet, stage.label)}
                  >
                    <span>
                      <strong>{stage.label}</strong>
                      <small>{current ? "Current stage" : next ? "Next stage" : stage.hint}</small>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="sheet-links">
              <button className="btn secondary" type="button" onClick={() => setSheet(null)}>Close</button>
              <button className="btn" type="button" onClick={() => openEdit(sheet)}>Edit details</button>
            </div>
          </div>
        </div>
      ) : null}

      {form ? (
        <form className="form-sheet" onSubmit={saveForm}>
          <div className="form-head">
            <div>
              <h2>
                {rowKind(form) === "reorder"
                  ? (form.mode === "create" ? "Add reorder" : "Edit reorder")
                  : (form.mode === "create" ? "Add release" : "Edit release")}
              </h2>
              <p>
                {rowKind(form) === "reorder"
                  ? (form.mode === "create" ? "A catalog title on order. It stays off New releases." : form.artist)
                  : (form.mode === "create" ? "Track it from watch through advertised." : form.artist)}
              </p>
            </div>
            <button className="icon-btn" type="button" onClick={() => setForm(null)} aria-label="Close form">
              ×
            </button>
          </div>
          <div className="form-body">
            {formError ? <p className="banner">{formError}</p> : null}
            <label>
              Title
              <input value={form.title} onChange={(event) => updateField("title", event.target.value)} required maxLength={160} />
            </label>
            <label>
              Artist
              <input value={form.artist} onChange={(event) => updateField("artist", event.target.value)} required maxLength={160} />
            </label>
            <label>
              Distributor
              <div className="seg" role="radiogroup" aria-label="Distributor">
                {DISTRIBUTORS.map((name) => (
                  <button
                    key={name}
                    type="button"
                    role="radio"
                    aria-checked={form.distributor === name}
                    className={form.distributor === name ? "on" : ""}
                    onClick={() => updateField("distributor", name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </label>
            <label>
              Format
              <input
                list="formats"
                value={form.format}
                onChange={(event) => updateField("format", event.target.value)}
                required
                maxLength={40}
              />
              <datalist id="formats">
                {FORMATS.map((format) => <option key={format} value={format} />)}
              </datalist>
            </label>
            <label>
              Barcode
              <input
                value={form.barcode || ""}
                onChange={(event) => updateField("barcode", event.target.value)}
                inputMode="numeric"
                autoComplete="off"
                maxLength={18}
                placeholder="Optional UPC"
              />
            </label>
            <label>
              Order reference
              <input
                value={form.orderRef || ""}
                onChange={(event) => updateField("orderRef", event.target.value)}
                maxLength={80}
                placeholder="Distributor PO or invoice"
              />
            </label>
            <label>
              Unit cost
              <input
                value={form.unitCost || ""}
                onChange={(event) => updateField("unitCost", event.target.value)}
                inputMode="decimal"
                placeholder="Optional, like 8.45"
              />
            </label>
            {rowKind(form) === "reorder" ? null : (
              <>
                <label>
                  Street date
                  <input type="date" value={form.streetDate || ""} onChange={(event) => updateField("streetDate", event.target.value)} />
                  <span className="field-hint">{streetHint(form)}</span>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={Boolean(form.extraMonth)}
                    onChange={(event) => updateField("extraMonth", event.target.checked)}
                  />
                  <span>Keep in New Releases one extra month</span>
                </label>
              </>
            )}
            <label>
              ETA
              <input type="date" value={form.eta || ""} onChange={(event) => updateField("eta", event.target.value)} />
            </label>
            <label>
              Order date
              <input type="date" value={form.orderDate || ""} onChange={(event) => updateField("orderDate", event.target.value)} />
              <span className="field-hint">Filled in with today when you mark this Ordered. You can change it or clear it.</span>
            </label>
            {form.orderDate ? (
              <button className="linkish" type="button" onClick={() => updateField("orderDate", "")}>
                Clear order date
              </button>
            ) : null}
            <label>
              Qty ordered
              <input
                type="number"
                min="0"
                max="999"
                inputMode="numeric"
                value={form.qtyOrdered}
                onChange={(event) => updateField("qtyOrdered", event.target.value)}
                required
              />
            </label>
            <label>
              Status
              <div className="stage-list" role="radiogroup" aria-label="Status">
                {STAGES.map((stage) => (
                  <button
                    key={stage.id}
                    type="button"
                    role="radio"
                    aria-checked={canonicalStatus(form.status) === stage.label}
                    className={`stage${canonicalStatus(form.status) === stage.label ? " current" : ""}`}
                    onClick={() => chooseStatus(stage.label)}
                  >
                    <span>
                      <strong>{stage.label}</strong>
                      <small>{stage.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </label>
            <label>
              Notes
              <textarea value={form.notes || ""} maxLength={2000} onChange={(event) => updateField("notes", event.target.value)} />
            </label>
            {form.mode === "edit" ? (
              <div className="stamps">
                <span>Added {formatStamp(form.createdAt)}</span>
                <span>Updated {formatStamp(form.updatedAt)}</span>
              </div>
            ) : null}
            {form.mode === "edit" ? (
              confirmDelete ? (
                <div className="sheet-links">
                  <button className="btn secondary" type="button" onClick={() => setConfirmDelete(false)}>Keep it</button>
                  <button className="btn danger" type="button" onClick={removeRelease} disabled={saving}>Delete</button>
                </div>
              ) : (
                <button className="btn danger" type="button" onClick={() => setConfirmDelete(true)}>
                  {rowKind(form) === "reorder" ? "Delete reorder" : "Delete release"}
                </button>
              )
            ) : null}
          </div>
          <div className="form-bar">
            <button className="btn secondary" type="button" onClick={() => setForm(null)}>Cancel</button>
            <button className="btn" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          </div>
        </form>
      ) : null}

      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </main>
  );
}
