import type { ComponentProps } from "react";

export function Button({
  className = "",
  ...buttonProps
}: ComponentProps<"button">) {
  return (
    <button
      {...buttonProps}
      className={`${className} win98-button p-2 text-[var(--text-primary)]`}
    />
  );
}
