import { Component, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { messageOf } from "../lib/api.js";
import { BackIcon, CloseIcon, MinusIcon, PlusIcon } from "./Icons.js";

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="pad pt-6 grid gap-4" role="status" aria-label="Loading">
      <div className="skeleton h-9 w-2/5" />
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-12" />)}
    </div>
  );
}

export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="pad py-10" role="alert">
      <p className="h2">That did not load</p>
      <p className="text-dim mt-2">{messageOf(error)}</p>
      {retry && <button type="button" className="btn mt-5" onClick={retry}>Try again</button>}
    </div>
  );
}

/** Without this, one bad render would leave a blank screen. */
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="pad pt-[calc(var(--top)+40px)]" role="alert">
        <p className="h2">This screen stopped working</p>
        <p className="text-dim mt-2">What you saved is safe.</p>
        <button type="button" className="btn mt-5" onClick={() => window.location.assign("/")}>Open Today</button>
      </div>
    );
  }
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role="alert" className="text-hot font-semibold text-[15px]">{typeof error === "string" ? error : messageOf(error)}</p>;
}

/** The dark board at the top of every inner screen. */
export function Header({ title, back, action, children }: { title: string; back?: string | true; action?: ReactNode; children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <header className="board on-board">
      <div className="flex items-center min-h-11 gap-1">
        {back && (
          <button type="button" className="icon-btn -ml-3" aria-label="Back"
            onClick={() => (back === true ? navigate(-1) : navigate(back))}>
            <BackIcon />
          </button>
        )}
        <h1 className="sign !leading-[1.2] text-[34px] flex-1 clamp">{title}</h1>
        {action}
      </div>
      {children}
    </header>
  );
}

export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={label} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {open && (
        <>
          <div className="flex items-center justify-between mb-3">
            <h2 id={label} className="h2">{title}</h2>
            <button type="button" className="icon-btn -mr-2.5" aria-label="Close" onClick={onClose}><CloseIcon /></button>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <span className="block text-[13px] text-dim mt-1.5">{hint}</span>}
    </label>
  );
}

const parseNumber = (text: string): number | null => {
  const clean = text.replace(",", ".").trim();
  if (!/^\d*\.?\d*$/.test(clean) || clean === "" || clean === ".") return null;
  return Number(clean);
};

type NumberProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number | null;
  onChange: (value: number | null) => void;
  decimals?: number;
};

/** Keeps what was typed while typing, so "1." does not jump to "1". */
export function NumberInput({ value, onChange, decimals = 1, className = "input", ...rest }: NumberProps) {
  const show = (n: number | null) => (n === null ? "" : String(Math.round(n * 10 ** decimals) / 10 ** decimals));
  const [text, setText] = useState(show(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (parseNumber(text) !== value) setText(show(value));
  }
  return (
    <input {...rest} className={`num ${className}`} type="text" autoComplete="off"
      inputMode={decimals === 0 ? "numeric" : "decimal"} value={text}
      onFocus={(e) => { e.currentTarget.select(); rest.onFocus?.(e); }}
      onChange={(e) => {
        const next = e.target.value;
        if (!/^\d*[.,]?\d*$/.test(next)) return;
        setText(next);
        const parsed = parseNumber(next);
        setSeen(parsed);
        onChange(parsed);
      }}
      onBlur={(e) => { setText(show(value)); rest.onBlur?.(e); }} />
  );
}

export function Stepper({ value, step, min = 0, label, onChange, decimals = 1 }: {
  value: number | null; step: number; min?: number; label: string; onChange: (value: number) => void; decimals?: number;
}) {
  const move = (by: number) => {
    const p = 10 ** decimals;
    onChange(Math.max(min, Math.round(((value ?? 0) + by) * p) / p));
  };
  return (
    <div className="flex items-center border border-line rounded-[10px] bg-raise">
      <button type="button" className="icon-btn" aria-label={`Less ${label}`} onClick={() => move(-step)}><MinusIcon size={20} /></button>
      <NumberInput value={value} decimals={decimals} aria-label={label}
        className="w-12 min-h-11 text-center bg-transparent border-0 outline-none font-bold" onChange={(n) => n !== null && onChange(n)} />
      <button type="button" className="icon-btn" aria-label={`More ${label}`} onClick={() => move(step)}><PlusIcon size={20} /></button>
    </div>
  );
}

export function Segments<T extends string | number>({ value, options, label, onChange }: {
  value: T; options: { value: T; label: string }[]; label: string; onChange: (value: T) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

let showToast: (text: string) => void = () => undefined;
export const toast = (text: string) => showToast(text);

export function Toaster() {
  const [text, setText] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    showToast = (next) => {
      clearTimeout(timer);
      setText(next);
      timer = setTimeout(() => setText(""), 2600);
    };
    return () => clearTimeout(timer);
  }, []);
  return <div aria-live="polite">{text && <div className="toast">{text}</div>}</div>;
}

/** Asks before anything is removed. */
export function DeleteButton({ what, onDelete, busy }: { what: string; onDelete: () => void; busy?: boolean }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="btn btn-quiet !text-hot" onClick={() => setSure(true)}>Delete {what}</button>;
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn !border-hot !text-hot" disabled={busy} onClick={onDelete}>Yes, delete</button>
      <button type="button" className="btn" onClick={() => setSure(false)}>Keep it</button>
    </div>
  );
}
