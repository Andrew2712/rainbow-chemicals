"use client";
import Image from "next/image";
import { useEffect, useRef } from "react";
const paths = {
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  ship: "M2 15l10 5 10-5-3-2V7H5v6z M9 7V4h6v3 M3 22q3-2 6 0t6 0t6 0",
  tasks: "M6 4h13v17H5V4h3 M9 3h6v4H9z M8 14l2 2 5-5",
  export: "M5 18v2h14v-2 M12 16V3 M6 9l6-6 6 6",
  import: "M5 18v2h14v-2 M12 3v13 M6 10l6 6 6-6",
  report: "M4 20V4 M4 20h17 M8 16v-5 M13 16V6 M18 16v-8",
  team: "M16 21v-2a5 5 0 00-10 0v2 M11 12a4 4 0 100-8 4 4 0 000 8z M18 5a4 4 0 010 7 M19 15q3 1 3 5",
  coin: "M12 21a9 9 0 100-18 9 9 0 000 18z M15 8h-4a2 2 0 000 4h2a2 2 0 010 4H9 M12 6v12",
  bell: "M5 17h14l-2-4V9a5 5 0 00-10 0v4z M10 20q2 2 4 0",
  menu: "M3 6h18 M3 12h18 M3 18h18",
  plus: "M12 4v16 M4 12h16",
  chevron: "M6 9l6 6 6-6",
  clip: "M21 11.5l-8.8 8.8a5 5 0 01-7.1-7.1l9.7-9.7a3.5 3.5 0 015 5L10 18.3a2 2 0 01-2.8-2.8l8.8-8.8",
  lock: "M6 11h12v10H6z M8 11V7a4 4 0 018 0v4",
  upload: "M12 20V4 M6 10l6-6 6 6",
  arrow: "M4 12h15 M13 6l6 6-6 6",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18z M12 7v5l3 2",
  box: "M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10",
  flag: "M5 21V4q4-3 8 0t7 0v10q-4 2-8-1t-7 0",
  logout: "M10 4H4v16h6 M9 12h12 M16 7l5 5-5 5",
  filter: "M3 6h18 M6 12h12 M9 18h6",
};
export function Icon({ name, size = 18 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] || paths.box} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <Image
        src="/rainbow-chemicals.png"
        width={125}
        height={105}
        alt="Rainbow Chemicals"
        unoptimized
      />
    </div>
  );
}
export function Badge({ value }) {
  return (
    <span
      className={"badge " + (value || "").toLowerCase().replaceAll(" ", "-")}
    >
      {value}
    </span>
  );
}
export function Button({ children, icon, ...props }) {
  return (
    <button type="button" {...props}>
      {icon && <Icon name={icon} size={16} />} {children}
    </button>
  );
}
export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Select({ items, ...props }) {
  return (
    <select {...props}>
      {items.map((x) => {
        const [v, l] = Array.isArray(x) ? x : [x, x];
        return (
          <option key={v} value={v}>
            {l}
          </option>
        );
      })}
    </select>
  );
}
export function Modal({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button
          type="button"
          className="plain"
          onClick={close}
          aria-label="Close"
        >
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Empty({ children }) {
  return (
    <div className="empty">
      <Icon name="box" size={26} />
      <p>{children}</p>
    </div>
  );
}
export const day = () => new Date().toISOString().slice(0, 10);
export const showDate = (v) =>
  v
    ? new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(v))
    : "—";
export async function api(path, options) {
  const r = await fetch(path, { ...options, cache: "no-store" });
  const data = await r.json();
  if (!r.ok) {
    const error = new Error(data.error || "Request failed");
    error.status = r.status;
    throw error;
  }
  return data;
}
export const post = (b) =>
  api("/api/ops", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b),
  });
