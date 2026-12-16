declare module '@deepseek-ai/dsh-client-ui-primitives/client' {
  import type { ComponentType, ComponentPropsWithRef, ReactElement, ReactNode } from 'react';

  export const Button: ComponentType<
    ComponentPropsWithRef<'button'> & {
      variant?: 'primary' | 'ghost' | 'outline' | 'toolbar';
      size?: 'sm' | 'md';
      icon?: ReactNode;
    }
  >;
  export interface SegmentedTab<Value extends string> {
    value: Value;
    label: ReactNode;
    id: string;
    panelId: string;
  }
  export function SegmentedTabs<Value extends string>(props: {
    items: readonly [SegmentedTab<Value>, ...SegmentedTab<Value>[]];
    value: Value;
    onChange: (value: Value) => void;
    label: string;
    size?: 'sm' | 'md';
  }): ReactNode;
  export const Modal: ComponentType<{
    open: boolean;
    title: string;
    closeLabel: string;
    onClose: () => void;
    description?: string;
    backdropBlur?: boolean;
    footer?: ReactNode;
    children?: ReactNode;
  }>;
  export const Tooltip: ComponentType<{
    label: string;
    side?: 'top' | 'bottom' | 'left' | 'right';
    delayMs?: number;
    portal?: boolean;
    children: ReactElement;
  }>;
  export const Input: ComponentType<ComponentPropsWithRef<'input'>>;
  export const StateDot: ComponentType<{ state: 'done' | 'error' | 'ongoing' | 'idle' | 'warning'; size?: number }>;
  type Icon = ComponentType<{ size?: number }>;
  // Regular is the host's default weight. Medium marks navigation: the settings rail and back controls.
  export const IconHubOutlineMedium: Icon;
  export const IconChevronLeftOutlineMedium: Icon;
  export const IconHubOutlineRegular: Icon;
  export const IconTerminalOutlineRegular: Icon;
  export const IconCloseOutlineRegular: Icon;
  export const IconWifiOffOutlineRegular: Icon;
  export const IconCheckOutlineRegular: Icon;
  export const IconPlusOutlineRegular: Icon;
  export const IconChevronRightOutlineRegular: Icon;
  export const IconCopyOutlineRegular: Icon;
  export const IconEyeOutlineRegular: Icon;
  export const IconEyeOffOutlineRegular: Icon;
  export const IconSendOutlineRegular: Icon;
  export const IconRefreshOutlineRegular: Icon;
  export const IconFolderOpenOutlineRegular: Icon;
  export function isMobileDevice(): boolean;
}
