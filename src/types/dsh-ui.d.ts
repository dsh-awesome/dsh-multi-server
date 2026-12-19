declare module '@deepseek-ai/dsh-client-ui-primitives/client' {
  import type {
    ComponentType,
    ComponentPropsWithRef,
    ReactElement,
    ReactNode,
    RefObject,
    PointerEventHandler,
  } from 'react';

  export const Button: ComponentType<
    ComponentPropsWithRef<'button'> & {
      variant?: 'primary' | 'ghost' | 'outline' | 'toolbar';
      size?: 'sm' | 'md';
      icon?: ReactNode;
    }
  >;
  export const Menu: ComponentType<{
    open: boolean;
    anchor: ReactNode;
    anchorRef: RefObject<HTMLElement | null>;
    portal: boolean;
    align: 'end';
    items: { id: string; label: string; icon?: ReactNode }[];
    selectedId?: string;
    onSelect(id: string): void;
    onClose(): void;
  }>;
  interface ToggleProps {
    label: string;
    checked: boolean;
    disabled?: boolean;
    onChange(checked: boolean): void;
  }
  export const Switch: ComponentType<ToggleProps>;
  export const Checkbox: ComponentType<ToggleProps>;
  export function SegmentedControl<Value extends string>(props: {
    id: string;
    label: string;
    options: readonly { value: Value; label: string }[];
    value: Value;
    disabled?: boolean;
    onChange(value: Value): void;
  }): ReactElement;
  export const Modal: ComponentType<{
    open: boolean;
    className?: string;
    contentClassName?: string;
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
    align?: 'end';
    delayMs?: number;
    portal?: boolean;
    onlyWhenClipped?: boolean;
    children: ReactElement;
  }>;
  export const Input: ComponentType<ComponentPropsWithRef<'input'>>;
  export const StateDot: ComponentType<{ state: 'done' | 'error' | 'ongoing' | 'idle' | 'warning'; size?: number }>;
  export const Tag: ComponentType<{ tone: 'neutral' | 'warning' | 'danger'; className?: string; children: ReactNode }>;
  type Icon = ComponentType<{ size?: number; className?: string }>;
  export const MarqueeText: ComponentType<ComponentPropsWithRef<'span'>>;
  export function useHoverMarquee(text: RefObject<HTMLElement | null>): {
    onPointerEnter: PointerEventHandler;
    onPointerLeave: () => void;
  };
  export const IconGlobeOutlineRegular: Icon;
  export const PluginArtworkDefault: Icon;
  export const IconFolderCloseRegular: Icon;
  export const IconFolderOpenRegular: Icon;
  export const IconTriangleRightFillRegular: Icon;
  export const IconNewChatOutlineRegular: Icon;
  export const IconHubOutlineRegular: Icon;
  export const IconChevronLeftOutlineMedium: Icon;
  export const IconChevronDownOutlineRegular: Icon;
  export const IconRefreshOutlineRegular: Icon;
  export const IconDownloadOutlineRegular: Icon;
  export const IconCheckCircleOutlineRegular: Icon;
  export const IconPauseOutlineRegular: Icon;
  export const IconSettingsOutlineRegular: Icon;
  export const IconShieldOutlineRegular: Icon;
  export const IconTrashOutlineRegular: Icon;
  export const IconTerminalOutlineRegular: Icon;
  export const IconCloseOutlineRegular: Icon;
  export const IconPlusOutlineRegular: Icon;
  export const IconChevronRightOutlineRegular: Icon;
  export const IconFolderOpenOutlineRegular: Icon;
  export const IconWarningOutlineRegular: Icon;
  export function isMobileDevice(): boolean;
  export function relativeTime(
    at: number,
    now: number,
  ): { unit: 'now' | 'minutes' | 'hours' | 'days' | 'months' | 'years'; n: number };
}

// The host's Models settings plugin. Multi Server runs it again against a server's DSH.
declare module '@deepseek-ai/dsh-client-ui-settings-models/client' {
  export function apply(ctx: object, config: object): void;
}
