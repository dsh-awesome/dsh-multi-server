import type { ComponentType } from 'react';

type SettingsSlot = 'settings.section' | 'settings.section.icon';
type ConfigSlot = 'plugins.bundle.config' | 'plugins.row.config';

export interface ClientContext {
  slots: {
    inject(slot: SettingsSlot | ConfigSlot, register: () => unknown): void;
    register<P>(
      options:
        | { name: SettingsSlot; id: string; order: number; label?: () => string }
        | { name: ConfigSlot; key: string },
      view: ComponentType<P>,
    ): unknown;
  };
}
