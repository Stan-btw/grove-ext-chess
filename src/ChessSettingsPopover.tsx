import React, { useEffect, useRef, useState } from 'react';
import { Settings, X } from 'lucide-react';
import type { ChessPieceStyle, ChessViewSettings } from './ChessView';

interface Props {
  settings: ChessViewSettings;
  onChange: (patch: Partial<ChessViewSettings>) => void;
}

/**
 * Small popover that lives in the chess window's header. Click the ⚙ button
 * to open/close, click outside or press Escape to dismiss.
 */
export function ChessSettingsPopover({ settings, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen((o) => !o)}
        title="Chess settings"
        aria-label="Chess settings"
        aria-expanded={open}
        style={iconBtnStyle()}
      >
        <Settings size={12} strokeWidth={2} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Chess settings"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            width: 240,
            background: 'var(--card, #14181f)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--r-sm)',
            boxShadow: '0 12px 36px rgba(0,0,0,0.45)',
            padding: 10,
            zIndex: 50,
            fontFamily: 'var(--font-sys)',
            color: 'var(--foreground)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: 6,
              borderBottom: '1px solid var(--c-b1)',
              marginBottom: 8,
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 600 }}>Chess settings</span>
            <button
              onClick={() => setOpen(false)}
              aria-label="Close"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--c-t5)',
                cursor: 'pointer',
                padding: 2,
                display: 'flex',
              }}
            >
              <X size={12} strokeWidth={2} />
            </button>
          </div>

          <Section label="Piece style">
            <Segmented<ChessPieceStyle>
              value={settings.pieceStyle}
              options={[
                { value: 'unicode', label: 'Unicode' },
                { value: 'outlined', label: 'Outlined' },
                { value: 'filled', label: 'Filled' },
              ]}
              onChange={(v) => onChange({ pieceStyle: v })}
            />
          </Section>

          <Toggle
            label="Show coordinates"
            checked={settings.showCoordinates}
            onChange={(v) => onChange({ showCoordinates: v })}
          />
          <Toggle
            label="Highlight last move"
            checked={settings.showLastMove}
            onChange={(v) => onChange({ showLastMove: v })}
          />
          <Toggle
            label="Show legal-move hints"
            checked={settings.showLegalHints}
            onChange={(v) => onChange({ showLegalHints: v })}
          />
          <Toggle
            label="Show check indicator"
            checked={settings.showCheck}
            onChange={(v) => onChange({ showCheck: v })}
          />
          <Toggle
            label="Animations"
            checked={settings.animations}
            onChange={(v) => onChange({ animations: v })}
          />
          <Toggle
            label="Move sounds"
            checked={settings.moveSounds}
            onChange={(v) => onChange({ moveSounds: v })}
          />
        </div>
      )}
    </div>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────────

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div
        style={{
          fontSize: 10,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: 'var(--c-t5)',
          marginBottom: 4,
        }}
      >
        {label}
      </div>
      {children}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        padding: '4px 0',
        cursor: 'pointer',
        fontSize: 11,
        color: 'var(--c-t2)',
      }}
    >
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
      />
    </label>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div
      style={{
        display: 'flex',
        gap: 4,
        background: 'var(--c-badge-bg)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--r-sm)',
        padding: 2,
      }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            style={{
              flex: 1,
              background: active ? 'var(--accent)' : 'transparent',
              color: active ? 'var(--c-t1)' : 'var(--c-t4)',
              border: 'none',
              borderRadius: 4,
              padding: '3px 4px',
              fontFamily: 'var(--font-mono)',
              fontSize: 10,
              cursor: 'pointer',
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function iconBtnStyle(): React.CSSProperties {
  return {
    background: 'var(--c-badge-bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--r-sm)',
    width: 22,
    height: 22,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    color: 'var(--c-t3)',
  };
}
