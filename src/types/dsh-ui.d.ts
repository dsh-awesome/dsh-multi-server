declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react';
  export function createPortal(children: ReactNode, container: Element): ReactPortal;
}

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
    items: { id: string; label: string; icon: ReactNode }[];
    onSelect(id: string): void;
    onClose(): void;
  }>;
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
    align?: 'end';
    delayMs?: number;
    portal?: boolean;
    children: ReactElement;
  }>;
  export const Input: ComponentType<ComponentPropsWithRef<'input'>>;
  export const StateDot: ComponentType<{ state: 'done' | 'error' | 'ongoing' | 'idle' | 'warning'; size?: number }>;
  export const Tag: ComponentType<{ tone: 'neutral' | 'warning' | 'danger'; children: ReactNode }>;
  type Icon = ComponentType<{ size?: number; className?: string }>;
  export const MarqueeText: ComponentType<ComponentPropsWithRef<'span'>>;
  export function useHoverMarquee(text: RefObject<HTMLElement | null>): {
    onPointerEnter: PointerEventHandler;
    onPointerLeave: () => void;
  };
  export const IconGlobeOutlineRegular: Icon;
  export const IconFolderCloseRegular: Icon;
  export const IconFolderOpenRegular: Icon;
  export const IconTriangleRightFillRegular: Icon;
  export const IconNewChatOutlineRegular: Icon;
  export const IconHubOutlineMedium: Icon;
  export const IconChevronLeftOutlineMedium: Icon;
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
