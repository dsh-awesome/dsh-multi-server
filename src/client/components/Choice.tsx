import * as React from 'react';
import { Button, IconChevronDownOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client';

export function Choice<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  disabled: boolean;
  onChange(value: T): void;
}) {
  const [open, setOpen] = React.useState(false);
  const anchor = React.useRef<HTMLButtonElement>(null);
  return (
    <div className="setting-choice">
      <span>{label}</span>
      <Menu
        open={open && !disabled}
        portal
        align="end"
        anchorRef={anchor}
        anchor={
          <Button
            ref={anchor}
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            aria-label={label + ' ' + value}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {value}
            <IconChevronDownOutlineRegular size={13} />
          </Button>
        }
        selectedId={value}
        items={options.map((id) => ({ id, label: id }))}
        onSelect={(id) => {
          onChange(id as T);
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}
