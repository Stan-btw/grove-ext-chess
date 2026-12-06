import React, { useCallback, useEffect, useState } from 'react';
import {
  defineExtension,
  type ExtensionDashboardProps,
  type ExtensionWindowProps,
  type GroveHostAPI,
} from '@grove/sdk';
import { ChessView, DEFAULT_CHESS_SETTINGS, type ChessViewSettings } from './ChessView';
import { ChessSettingsPopover } from './ChessSettingsPopover';

const SETTINGS_KEY = 'chess-settings';

function ChessSurface({ host, standalone }: { host: GroveHostAPI; standalone?: boolean }) {
  const [settings, setSettings] = useState<ChessViewSettings>(DEFAULT_CHESS_SETTINGS);

  useEffect(() => {
    if (!host.hasCapability('storage')) return;
    void host.storage
      .get<Partial<ChessViewSettings>>(SETTINGS_KEY)
      .then((saved) => {
        if (saved && typeof saved === 'object') {
          setSettings((prev) => ({ ...prev, ...saved }));
        }
      })
      .catch(() => {});
  }, [host]);

  const updateSettings = useCallback(
    (patch: Partial<ChessViewSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (host.hasCapability('storage')) {
          void host.storage.set(SETTINGS_KEY, next).catch(() => {});
        }
        return next;
      });
    },
    [host]
  );

  return (
    <div className="h-full w-full min-h-0 overflow-hidden">
      <ChessView
        onClose={() => {
          if (standalone) void host.closeCurrentWindow();
        }}
        settings={settings}
        standalone={standalone}
        showHistory
        headerRight={<ChessSettingsPopover settings={settings} onChange={updateSettings} />}
      />
    </div>
  );
}

export default defineExtension({
  id: 'chess',
  DashboardView: ({ host }: ExtensionDashboardProps) => <ChessSurface host={host} />,
  windows: {
    chess: ({ host }: ExtensionWindowProps) => <ChessSurface host={host} standalone />,
  },
});
